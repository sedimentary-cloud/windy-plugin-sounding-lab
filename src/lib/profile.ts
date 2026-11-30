/**
 * Turns a Windy v3 point-forecast payload (the `sounding` include) into a
 * plain, testable profile. Only the fields we actually use are typed, so this
 * module has no dependency on @windy/* and can run in Node tests.
 */

import {
    C2K,
    dewPointFromVapourPressure,
    G,
    K2C,
    mixingRatioFromDewPoint,
    RD,
    relativeHumidity,
    satVapourPressure,
    standardHeight,
    toUV,
    virtualTemperature,
    windAtHeight,
    type ProfileLevel,
} from './thermo';

export interface SoundingHash {
    [key: string]: number[] | undefined;
    dewPoint?: number[];
    ts?: number[];
}

export interface SoundingPayloadLike {
    data: {
        ts?: number[];
        pressure: number[];
        temperature: number[];
        wind: number[];
        windDir: number[];
    };
    header?: {
        availableLevels?: string[];
        /** Model terrain elevation (m ASL). */
        elevation?: number;
    };
    sounding?: SoundingHash;
}

export interface Profile {
    levels: ProfileLevel[];
    /** m ASL */
    elevation: number;
    /** hPa */
    surfacePressure: number;
    /** ms */
    ts: number;
}

const isValidTemperature = (v: number | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Level ids actually present in the response.
 *
 * The backend does not always return `header.availableLevels` (the v3
 * `include` parameter can drop it), but every per-level field encodes the
 * level in its key (`temp-850h`), so we can rebuild the list from there.
 */
export const availableLevelsOf = (payload: SoundingPayloadLike | null): string[] => {
    const declared = payload?.header?.availableLevels ?? [];
    if (declared.length > 0) {
        return declared;
    }

    const found = new Set<string>();
    for (const key of Object.keys(payload?.sounding ?? {})) {
        const match = /^(?:temp|dewPoint|gh|wind|windDir|rh)-(.+)$/.exec(key);
        if (match) {
            found.add(match[1]);
        }
    }

    const pressureLevels = Array.from(found)
        .filter(id => id.endsWith('h') && Number.isFinite(parseInt(id, 10)))
        .sort((a, b) => parseInt(b, 10) - parseInt(a, 10));

    return ['surface', ...pressureLevels];
};

/**
 * The v3 point-forecast response can arrive wrapped in more than one way
 * depending on client version. Pick the object that actually owns `sounding`.
 */
export const pickSoundingPayload = (response: unknown): SoundingPayloadLike | null => {
    const r = response as Record<string, any> | null;
    const candidates = [r, r?.data, r?.data?.data, r?.data?.data?.data];
    const picked =
        candidates.find(c => c && typeof c === 'object' && c.sounding) ??
        candidates.find(c => c && typeof c === 'object' && c.header) ??
        r?.data ??
        r;
    return (picked as SoundingPayloadLike) ?? null;
};

/** True when the response actually contains a sounding section. */
export const hasSounding = (payload: SoundingPayloadLike | null): boolean =>
    !!payload?.sounding && Object.keys(payload.sounding).length > 0;

/** Number of `wind-*` / `temp-*` style keys, for diagnostics in the UI. */
export const soundingKeys = (payload: SoundingPayloadLike | null): string[] =>
    payload?.sounding ? Object.keys(payload.sounding).sort() : [];

/**
 * Build one vertical profile for time index `index`.
 *
 * Heights are converted from geopotential height (ASL) to AGL by subtracting
 * the station elevation. Missing levels (-1 / NaN) are dropped.
 */
export const buildProfile = (
    payload: SoundingPayloadLike,
    index: number,
    elevation: number,
): Profile => {
    const s = payload.sounding;
    const ts = payload.data.ts ?? s?.ts ?? [];
    if (!s) {
        return { levels: [], elevation, surfacePressure: NaN, ts: ts[index] ?? NaN };
    }

    // The model's own terrain height is consistent with gh-<level>; a DEM lookup
    // can differ by tens of metres, so prefer the header when present.
    const headerElevation = payload.header?.elevation;
    const groundElevation =
        typeof headerElevation === 'number' &&
        Number.isFinite(headerElevation) &&
        headerElevation > -500
            ? headerElevation
            : elevation;

    // Real surface airmass. On current responses `data.temperature` /
    // `data.pressure` are MSL-reduced, so the model's `surface` level is the
    // authoritative source and the data fields are only a fallback.
    const surfaceT = s['temp-surface']?.[index];
    const surfaceTd = s['dewPoint-surface']?.[index] ?? s['dewpoint-surface']?.[index];
    const surfaceRh = s['rh-surface']?.[index];
    const surfaceWs = s['wind-surface']?.[index];
    const surfaceWd = s['windDir-surface']?.[index];

    const tSfcK = isValidTemperature(surfaceT) ? surfaceT : payload.data.temperature[index];
    const tdSfcK = isValidTemperature(surfaceTd) ? surfaceTd : s.dewPoint?.[index];
    const wsSfc =
        typeof surfaceWs === 'number' && Number.isFinite(surfaceWs) && surfaceWs >= 0
            ? surfaceWs
            : payload.data.wind[index];
    const wdSfc =
        typeof surfaceWd === 'number' && Number.isFinite(surfaceWd) && surfaceWd >= 0
            ? surfaceWd
            : payload.data.windDir[index];

    const levels: ProfileLevel[] = [];

    for (const lvl of availableLevelsOf(payload)) {
        if (!lvl.endsWith('h')) {
            continue; // 'surface' is handled separately below
        }
        const p = parseInt(lvl, 10);
        if (!Number.isFinite(p) || p <= 0) {
            continue;
        }

        const t = s[`temp-${lvl}`]?.[index];
        const rh = s[`rh-${lvl}`]?.[index];
        const tdRaw = s[`dewPoint-${lvl}`]?.[index];
        const ws = s[`wind-${lvl}`]?.[index];
        const wd = s[`windDir-${lvl}`]?.[index];
        const gh = s[`gh-${lvl}`]?.[index];

        // Some responses omit per-level dew points; RH is enough to rebuild them.
        let td = tdRaw;
        if (
            !isValidTemperature(td) &&
            isValidTemperature(t) &&
            typeof rh === 'number' &&
            Number.isFinite(rh) &&
            rh > 0
        ) {
            const vapourPressure = (rh / 100) * satVapourPressure(K2C(t));
            td = C2K(dewPointFromVapourPressure(vapourPressure));
        }

        if (!isValidTemperature(t) || !isValidTemperature(td)) {
            continue;
        }

        const heightAsl =
            typeof gh === 'number' && Number.isFinite(gh) && gh > -500
                ? gh
                : standardHeight(p);
        const z = heightAsl - groundElevation;

        // Below the station (or nonsense) — never plot it. The surface point is
        // added separately with z = 0.
        if (!Number.isFinite(z) || z < -1 || z > 20000) {
            continue;
        }

        const speed = typeof ws === 'number' && Number.isFinite(ws) && ws >= 0 ? ws : NaN;
        const dir = typeof wd === 'number' && Number.isFinite(wd) && wd >= 0 ? wd : NaN;
        const wind =
            Number.isFinite(speed) && Number.isFinite(dir)
                ? toUV(speed, dir)
                : { u: NaN, v: NaN };

        levels.push({
            p,
            z,
            t: K2C(t),
            td: K2C(td),
            rh:
                typeof rh === 'number' && Number.isFinite(rh) && rh >= 0
                    ? rh
                    : relativeHumidity(K2C(t), K2C(td)),
            ws: speed,
            wd: dir,
            u: wind.u,
            v: wind.v,
        });
    }

    levels.sort((a, b) => a.z - b.z);

    // Station pressure: extrapolate the lowest real level down to z = 0 with the
    // hypsometric equation. `data.pressure` is MSL-reduced, so it is only a
    // fallback when there is no usable level.
    let pSfc = payload.data.pressure[index] / 100;
    const lowest = levels[0] ?? null;

    if (lowest && isValidTemperature(tSfcK) && isValidTemperature(tdSfcK)) {
        const wSfc = mixingRatioFromDewPoint(K2C(tdSfcK), lowest.p);
        const tvSfc = virtualTemperature(tSfcK, wSfc);
        const tvLow = virtualTemperature(
            C2K(lowest.t),
            mixingRatioFromDewPoint(lowest.td, lowest.p),
        );
        const tvMean = (tvSfc + tvLow) / 2;

        if (Number.isFinite(tvMean) && tvMean > 150) {
            const derived =
                lowest.z <= 1
                    ? lowest.p
                    : lowest.p * Math.exp((G * lowest.z) / (RD * tvMean));

            if (Number.isFinite(derived) && derived >= 300 && derived <= 1100) {
                pSfc = derived;
            }
        }
    }

    if (lowest && Number.isFinite(pSfc) && pSfc < lowest.p) {
        pSfc = lowest.p;
    }

    const aboveGround = levels.filter(
        level => !(Number.isFinite(pSfc) && pSfc > 0 && level.p > pSfc - 0.5),
    );

    // Surface / 10 m point, using the model surface values at the station.
    if (
        Number.isFinite(pSfc) &&
        isValidTemperature(tSfcK) &&
        isValidTemperature(tdSfcK) &&
        Number.isFinite(wsSfc) &&
        Number.isFinite(wdSfc)
    ) {
        const wind = toUV(wsSfc, wdSfc);
        aboveGround.push({
            p: pSfc,
            z: 0,
            t: K2C(tSfcK),
            td: K2C(tdSfcK),
            rh:
                typeof surfaceRh === 'number' &&
                Number.isFinite(surfaceRh) &&
                surfaceRh >= 0
                    ? surfaceRh
                    : relativeHumidity(K2C(tSfcK), K2C(tdSfcK)),
            ws: wsSfc,
            wd: wdSfc,
            u: wind.u,
            v: wind.v,
        });
    }

    const sorted = aboveGround
        .filter(l => Number.isFinite(l.u) && Number.isFinite(l.v))
        .sort((a, b) => a.z - b.z)
        // drop duplicated heights (surface vs first model level can collide)
        .filter((l, i, arr) => i === 0 || l.z - arr[i - 1].z > 5);

    return {
        levels: sorted,
        elevation: groundElevation,
        surfacePressure: pSfc,
        ts: ts[index] ?? NaN,
    };
};

/**
 * Index of the timestamp closest to `ts` (no tolerance), or -1 for an empty
 * grid / invalid timestamp. Used to follow Windy's own timeline.
 */
export const closestTimestampIndex = (grid: number[], ts: number): number => {
    if (!Number.isFinite(ts) || ts <= 0 || grid.length === 0) {
        return -1;
    }
    let best = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < grid.length; i++) {
        const diff = Math.abs(grid[i] - ts);
        if (diff < bestDiff) {
            bestDiff = diff;
            best = i;
        }
    }
    return best;
};

/** Closest timestamp, but only when it is within `toleranceMs` of `ts`. */
export const nearestTimestampIndex = (
    grid: number[],
    ts: number,
    toleranceMs = 3 * 3600_000,
): number => {
    const index = closestTimestampIndex(grid, ts);
    return index >= 0 && Math.abs(grid[index] - ts) <= toleranceMs ? index : -1;
};

/** Sample the wind profile on a regular height grid (m AGL). */
export const sampleWindProfile = (
    levels: ProfileLevel[],
    z0: number,
    z1: number,
    step: number,
): { z: number; u: number; v: number }[] => {
    const out: { z: number; u: number; v: number }[] = [];
    if (levels.length === 0 || step <= 0) {
        return out;
    }
    for (let z = z0; z <= z1 + 1e-6; z += step) {
        const w = windAtHeight(levels, z);
        out.push({ z, u: w.u, v: w.v });
    }
    return out;
};

/**
 * Sounding indices derived from the profile.
 *
 * Formulas follow the NWS/SPC definitions:
 *  - LI / SI / K / TT / SWEAT: NWS "Definitions of Atmospheric Variables"
 *    https://www.weather.gov/ffc/gloss2
 *  - SHIP: SPC https://origin-east-www-spc.woc.noaa.gov/exper/soundings/help/ship.html
 *  - STP (fixed): SPC https://origin-east-www-spc.woc.noaa.gov/exper/soundings/help/stp.html
 *
 * Every index returns null with a reason when the sounding lacks the levels
 * or data it needs — callers must show "n/a" instead of a made-up number.
 */

import {
    G,
    bulkShear,
    bunkersMotion,
    heightAtPressure,
    liftParcel,
    mixingRatioFromDewPoint,
    relativeHumidity,
    saturationMixingRatio,
    stormRelativeHelicity,
    windLength,
    type ParcelPathPoint,
    type ParcelResult,
    type ProfileLevel,
} from './thermo';

export interface IndexValue {
    value: number | null;
    reason?: string;
}

export interface SoundingIndices {
    li: IndexValue;
    si: IndexValue;
    ki: IndexValue;
    tt: IndexValue;
    sweat: IndexValue;
    brn: IndexValue;
    ship: IndexValue;
    stp: IndexValue;
    ehi: IndexValue;
    pwat: IndexValue;
    /** Height of the 0 °C level, metres AGL. */
    fzl: IndexValue;
    /** Height of the −20 °C level, metres AGL. */
    minus20: IndexValue;
    lapse75: IndexValue;
}

const na = (reason: string): IndexValue => ({ value: null, reason });
const value = (v: number, reason = ''): IndexValue =>
    Number.isFinite(v) ? { value: v } : na(reason || 'not computable');

interface Sample {
    t: number;
    td: number;
    z: number;
    u: number;
    v: number;
}

/** Linear-in-log-pressure sample of the profile at an arbitrary pressure. */
const sampleAt = (levels: ProfileLevel[], pHpa: number): Sample | null => {
    if (levels.length < 2 || !Number.isFinite(pHpa)) {
        return null;
    }
    if (pHpa > levels[0].p + 0.5 || pHpa < levels[levels.length - 1].p - 0.5) {
        return null;
    }
    if (pHpa >= levels[0].p) {
        const l = levels[0];
        return { t: l.t, td: l.td, z: l.z, u: l.u, v: l.v };
    }

    for (let i = 0; i < levels.length - 1; i++) {
        const a = levels[i];
        const b = levels[i + 1];
        if (pHpa <= a.p && pHpa >= b.p) {
            const span = Math.log(a.p) - Math.log(b.p);
            const f = span > 0 ? (Math.log(a.p) - Math.log(pHpa)) / span : 0;
            return {
                t: a.t + (b.t - a.t) * f,
                td: a.td + (b.td - a.td) * f,
                z: a.z + (b.z - a.z) * f,
                u: a.u + (b.u - a.u) * f,
                v: a.v + (b.v - a.v) * f,
            };
        }
    }

    return null;
};

const parcelTempAt = (path: ParcelPathPoint[], pHpa: number): number | null => {
    if (path.length === 0) {
        return null;
    }
    if (pHpa > path[0].p + 0.5 || pHpa < path[path.length - 1].p - 0.5) {
        return null;
    }

    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        if (pHpa <= a.p && pHpa >= b.p) {
            const span = a.p - b.p;
            const f = span > 0 ? (a.p - pHpa) / span : 0;
            return a.t + (b.t - a.t) * f;
        }
    }

    return path[path.length - 1].t;
};

const windAtPressure = (sample: Sample | null): { speed: number; dir: number } | null => {
    if (!sample) {
        return null;
    }
    const speed = Math.hypot(sample.u, sample.v);
    const dir = ((Math.atan2(-sample.u, -sample.v) * 180) / Math.PI + 360) % 360;
    return { speed, dir };
};

/** First crossing of `targetC` (from the ground up), as a height AGL. */
const crossingHeight = (levels: ProfileLevel[], targetC: number): IndexValue => {
    if (levels.length < 2) {
        return na('needs at least two levels');
    }
    if (levels[0].t <= targetC) {
        return na(`surface is at or below ${targetC} °C`);
    }

    for (let i = 0; i < levels.length - 1; i++) {
        const a = levels[i];
        const b = levels[i + 1];
        if (a.t === b.t) {
            continue;
        }
        if ((a.t - targetC) * (b.t - targetC) <= 0) {
            const f = (targetC - a.t) / (b.t - a.t);
            return { value: a.z + f * (b.z - a.z) };
        }
    }

    return na(`no ${targetC} °C level in this sounding`);
};

export const computeIndices = (
    levels: ProfileLevel[],
    parcels: ParcelResult[],
): SoundingIndices => {
    const s850 = sampleAt(levels, 850);
    const s700 = sampleAt(levels, 700);
    const s500 = sampleAt(levels, 500);

    const sb = parcels[0] ?? null;
    const mu = parcels[1] ?? null;
    const ml = parcels[2] ?? null;

    // --- Lifted Index (mean-layer parcel vs environment at 500 hPa) ---
    const li = (() => {
        if (!ml) {
            return na('needs a mean-layer parcel');
        }
        if (!s500) {
            return na('needs 500 hPa data');
        }
        const parcelT = parcelTempAt(ml.path, 500);
        return parcelT === null ? na('needs 500 hPa data') : value(parcelT - s500.t);
    })();

    // --- Showalter Index (850 hPa parcel lifted to 500 hPa) ---
    const si = (() => {
        if (!s850 || !s500) {
            return na('needs 850 and 500 hPa data');
        }
        const parcel: ProfileLevel = {
            ...levels[0],
            p: 850,
            z: s850.z,
            t: s850.t,
            td: s850.td,
            rh: relativeHumidity(s850.t, s850.td),
        };
        const path = liftParcel(parcel, 100).map(pt => ({ p: pt.p, t: pt.tK - 273.15 }));
        const parcelT = parcelTempAt(path, 500);
        return parcelT === null ? na('needs 500 hPa data') : value(parcelT - s500.t);
    })();

    // --- K index and Total Totals ---
    const ki = (() => {
        if (!s850 || !s700 || !s500) {
            return na('needs 850, 700 and 500 hPa data');
        }
        return value(s850.t - s500.t + s850.td - (s700.t - s700.td));
    })();

    const tt = (() => {
        if (!s850 || !s500) {
            return na('needs 850 and 500 hPa data');
        }
        return value(s850.t + s850.td - 2 * s500.t);
    })();

    const sweat = (() => {
        const w850 = windAtPressure(s850);
        const w500 = windAtPressure(s500);
        if (tt.value === null || !w850 || !w500 || !s850) {
            return na('needs 850/500 hPa temperature, moisture and wind');
        }
        const tdTerm = s850.td >= 0 ? 12 * s850.td : 0;
        const ttTerm = tt.value >= 49 ? 20 * (tt.value - 49) : 0;
        const windTerm = 2 * (w850.speed * 1.94384) + w500.speed * 1.94384;
        const dirTerm =
            125 * (Math.sin(((w500.dir - w850.dir) * Math.PI) / 180) + 0.2);
        return value(tdTerm + ttTerm + windTerm + dirTerm);
    })();

    // --- Bulk Richardson Number (surface parcel) ---
    const brn = (() => {
        if (!sb) {
            return na('needs a surface parcel');
        }
        const shear = windLength(bulkShear(levels, 0, 6000));
        if (!(shear > 1)) {
            return na('needs 0–6 km shear');
        }
        return value(sb.cape / (0.5 * shear * shear));
    })();

    // --- Significant Hail Parameter (SPC) ---
    const ship = (() => {
        if (!mu || !s500 || !s700) {
            return na('needs MU CAPE, 700–500 hPa lapse rate and 500 hPa data');
        }
        const lapse = (s700.t - s500.t) / ((s500.z - s700.z) / 1000);
        if (!Number.isFinite(lapse) || s500.z <= s700.z) {
            return na('needs 700 and 500 hPa heights');
        }
        const mixingRatioGkg = saturationMixingRatio(mu.originTd, mu.originP) * 1000;
        const shear = windLength(bulkShear(levels, 0, 6000));
        const raw =
            (mu.cape * mixingRatioGkg * lapse * -s500.t * shear) / 44_000_000;
        return value(Math.max(0, raw));
    })();

    // --- Significant Tornado Parameter (fixed version, SPC) ---
    const stp = (() => {
        if (!sb || !ml) {
            return na('needs surface and mean-layer parcels');
        }
        const lclZ = heightAtPressure(levels, ml.lcl);
        const motion = bunkersMotion(levels).rm;
        const srh01 = stormRelativeHelicity(levels, motion, 0, 1000);
        const shear = windLength(bulkShear(levels, 0, 6000));
        if (!Number.isFinite(lclZ) || !(shear > 0)) {
            return na('needs ML LCL and 0–6 km shear');
        }
        const lclTerm = Math.min(1, Math.max(0, (2000 - lclZ) / 1000));
        const raw = (sb.cape / 1500) * (srh01 / 150) * (shear / 20) * lclTerm;
        return value(Math.max(0, raw));
    })();

    // --- Energy-Helicity Index (MU CAPE, 0–3 km SRH) ---
    const ehi = (() => {
        if (!mu) {
            return na('needs MU CAPE');
        }
        const motion = bunkersMotion(levels).rm;
        const srh03 = stormRelativeHelicity(levels, motion, 0, 3000);
        return value((mu.cape * srh03) / 160_000);
    })();

    // --- Precipitable water over the available column ---
    const pwat = (() => {
        if (levels.length < 2) {
            return na('needs at least two levels');
        }
        let total = 0;
        for (let i = 0; i < levels.length - 1; i++) {
            const a = levels[i];
            const b = levels[i + 1];
            const wa = mixingRatioFromDewPoint(a.td, a.p);
            const wb = mixingRatioFromDewPoint(b.td, b.p);
            const qa = wa / (1 + wa);
            const qb = wb / (1 + wb);
            const dp = (a.p - b.p) * 100;
            total += ((qa + qb) / 2) * dp;
        }
        return value(total / G);
    })();

    const fzl = crossingHeight(levels, 0);
    const minus20 = crossingHeight(levels, -20);

    const lapse75 = (() => {
        if (!s700 || !s500 || s500.z <= s700.z) {
            return na('needs 700 and 500 hPa data');
        }
        return value((s700.t - s500.t) / ((s500.z - s700.z) / 1000));
    })();

    return { li, si, ki, tt, sweat, brn, ship, stp, ehi, pwat, fzl, minus20, lapse75 };
};

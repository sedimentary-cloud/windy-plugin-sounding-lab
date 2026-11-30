/**
 * Live numerical cross-check against Open-Meteo (independent of Windy).
 *
 * Open-Meteo serves pressure-level forecasts plus its own `cape` value. We
 * rebuild a sounding from the same raw fields, run our own parcel/CAPE code,
 * and compare. This is not expected to match exactly (different parcel
 * definition, different model), but a factor-of-a-few agreement is a strong
 * signal that the physics and unit handling are right.
 *
 * Run with:  npm run check:live
 */

import {
    bulkShear,
    bunkersMotion,
    capeCin,
    deriveMetrics,
    heightAtPressure,
    stormRelativeHelicity,
    windLength,
    type ProfileLevel,
} from '../src/lib/thermo';
import { buildProfile, type SoundingPayloadLike } from '../src/lib/profile';

declare const process: { exit(code?: number): void };

const LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150];

const LOCATIONS = [
    { name: 'Darwin, AU', lat: -12.46, lon: 130.84 },
    { name: 'Manaus, BR', lat: -3.1, lon: -60.0 },
    { name: 'Singapore', lat: 1.35, lon: 103.82 },
    { name: 'Guilin, CN', lat: 25.27, lon: 110.29 },
    { name: 'Oklahoma, US', lat: 35.47, lon: -97.51 },
    { name: 'Prague, CZ', lat: 50.08, lon: 14.44 },
];

interface OpenMeteoResponse {
    elevation: number;
    hourly: Record<string, (number | null)[]>;
}

const hardFailures: string[] = [];

const fail = (msg: string): void => {
    hardFailures.push(msg);
};

const fetchJson = async (url: string): Promise<OpenMeteoResponse> => {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as OpenMeteoResponse;
};

const buildPayload = (hourly: Record<string, (number | null)[]>, hours: number[]): SoundingPayloadLike => {
    const sounding: Record<string, number[]> = {};
    const availableLevels = ['surface'];

    for (const p of LEVELS) {
        const key = `${p}h`;
        const t = hourly[`temperature_${p}hPa`] ?? [];
        const td = hourly[`dew_point_${p}hPa`] ?? [];
        const gh = hourly[`geopotential_height_${p}hPa`] ?? [];
        const ws = hourly[`wind_speed_${p}hPa`] ?? [];
        const wd = hourly[`wind_direction_${p}hPa`] ?? [];

        sounding[`temp-${key}`] = hours.map(i => (t[i] === null ? NaN : (t[i] as number) + 273.15));
        sounding[`dewPoint-${key}`] = hours.map(i => (td[i] === null ? NaN : (td[i] as number) + 273.15));
        sounding[`gh-${key}`] = hours.map(i => (gh[i] === null ? NaN : (gh[i] as number)));
        sounding[`wind-${key}`] = hours.map(i => (ws[i] === null ? NaN : (ws[i] as number)));
        sounding[`windDir-${key}`] = hours.map(i => (wd[i] === null ? NaN : (wd[i] as number)));

        availableLevels.push(key);
    }

    return {
        data: {
            ts: hours.map(() => Date.now()),
            pressure: hours.map(i => ((hourly.surface_pressure?.[i] ?? 1013) as number) * 100),
            temperature: hours.map(i => ((hourly.temperature_2m?.[i] ?? 0) as number) + 273.15),
            wind: hours.map(i => (hourly.wind_speed_10m?.[i] ?? 0) as number),
            windDir: hours.map(i => (hourly.wind_direction_10m?.[i] ?? 0) as number),
        },
        header: { availableLevels },
        sounding: {
            ...sounding,
            dewPoint: hours.map(i => ((hourly.dew_point_2m?.[i] ?? 0) as number) + 273.15),
        },
    };
};

const fmt = (v: number, d = 0): string => (Number.isFinite(v) ? v.toFixed(d) : '–');

const main = async (): Promise<void> => {
    const rows: string[] = [];

    for (const loc of LOCATIONS) {
        const vars: string[] = [];
        for (const p of LEVELS) {
            vars.push(
                `temperature_${p}hPa`,
                `dew_point_${p}hPa`,
                `wind_speed_${p}hPa`,
                `wind_direction_${p}hPa`,
                `geopotential_height_${p}hPa`,
            );
        }
        vars.push(
            'temperature_2m',
            'dew_point_2m',
            'surface_pressure',
            'wind_speed_10m',
            'wind_direction_10m',
            'cape',
            'convective_inhibition',
        );

        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
            `&hourly=${vars.join(',')}&wind_speed_unit=ms&forecast_days=2&timezone=UTC`;

        let data: OpenMeteoResponse;
        try {
            data = await fetchJson(url);
        } catch (error) {
            console.log(`${loc.name}: fetch failed (${(error as Error).message})`);
            continue;
        }

        const hourly = data.hourly;
        const n = hourly.temperature_2m?.length ?? 0;
        const hours = Array.from({ length: n }, (_, i) => i);
        const payload = buildPayload(hourly, hours);
        const refCape = hourly.cape ?? [];

        // Pick the hour with the largest reference CAPE, so we compare a
        // meaningful (convective) profile instead of a calm one.
        let bestHour = 0;
        let bestRef = -1;
        for (let i = 0; i < n; i++) {
            const c = refCape[i] ?? 0;
            if (c > bestRef) {
                bestRef = c;
                bestHour = i;
            }
        }

        const profile = buildProfile(payload, bestHour, data.elevation);
        if (profile.levels.length < 6) {
            fail(`${loc.name}: only ${profile.levels.length} usable levels`);
            continue;
        }

        const cc = capeCin(profile.levels);
        const bunkers = bunkersMotion(profile.levels);
        const srh01 = stormRelativeHelicity(profile.levels, bunkers.rm, 0, 1000);
        const srh03 = stormRelativeHelicity(profile.levels, bunkers.rm, 0, 3000);
        const shear06 = windLength(bulkShear(profile.levels, 0, 6000));
        const lclZ = heightAtPressure(profile.levels, cc.lcl);
        const t850 = profile.levels.find(l => l.p === 850)?.t ?? NaN;
        const t500 = profile.levels.find(l => l.p === 500)?.t ?? NaN;
        const ratio = bestRef > 1 ? cc.cape / bestRef : NaN;

        // hard sanity checks
        if (!(cc.cape >= 0) || !Number.isFinite(cc.cape)) {
            fail(`${loc.name}: CAPE is not a finite positive number (${cc.cape})`);
        }
        if (!Number.isFinite(t850) || t850 < -45 || t850 > 45) {
            fail(`${loc.name}: 850 hPa temperature out of range (${t850})`);
        }
        if (!Number.isFinite(t500) || t500 < -65 || t500 > 15) {
            fail(`${loc.name}: 500 hPa temperature out of range (${t500})`);
        }
        if (!(lclZ > -200 && lclZ < 6000)) {
            fail(`${loc.name}: LCL height out of range (${lclZ})`);
        }
        if (shear06 < 0 || shear06 > 80) {
            fail(`${loc.name}: 0-6 km shear out of range (${shear06})`);
        }

        // loose agreement with the reference CAPE
        if (bestRef > 300 && (!(ratio > 0.2) || !(ratio < 5))) {
            fail(`${loc.name}: CAPE ratio ${fmt(ratio, 2)} outside [0.2, 5] (ours ${fmt(cc.cape)}, ref ${fmt(bestRef)})`);
        }

        rows.push(
            [
                loc.name.padEnd(14),
                `CAPE ${fmt(cc.cape).padStart(5)} / ${fmt(bestRef).padStart(5)} J/kg`,
                `ratio ${fmt(ratio, 2).padStart(4)}`,
                `CIN ${fmt(cc.cin).padStart(4)}`,
                `LCL ${fmt(lclZ).padStart(4)} m`,
                `T850 ${fmt(t850, 1).padStart(5)}`,
                `T500 ${fmt(t500, 1).padStart(6)}`,
                `shear06 ${fmt(shear06, 1).padStart(4)}`,
                `SRH01 ${fmt(srh01).padStart(4)}`,
                `SRH03 ${fmt(srh03).padStart(4)}`,
                `hr ${String(bestHour).padStart(2)}`,
            ].join('  '),
        );

        // property: a warmer surface parcel must not reduce CAPE
        const warmer: ProfileLevel[] = profile.levels.map((l, i) => (i === 0 ? { ...l, t: l.t + 1 } : l));
        const warmer2: ProfileLevel[] = profile.levels.map((l, i) => (i === 0 ? { ...l, t: l.t + 2 } : l));
        const c1 = capeCin(warmer).cape;
        const c2 = capeCin(warmer2).cape;
        if (!(c1 >= cc.cape - 5 && c2 >= c1 - 5)) {
            fail(`${loc.name}: CAPE is not monotonic with surface heating (${fmt(cc.cape)} -> ${fmt(c1)} -> ${fmt(c2)})`);
        }

        // property: storm-relative helicity must change with storm motion
        const shifted = deriveMetrics(profile.levels, { u: bunkers.rm.u + 10, v: bunkers.rm.v });
        if (Math.abs(shifted.srh01 - srh01) < 1) {
            fail(`${loc.name}: SRH does not react to storm motion`);
        }
    }

    console.log('Live cross-check against Open-Meteo (surface parcel vs their CAPE)\n');
    console.log(rows.join('\n'));
    console.log('');

    if (hardFailures.length > 0) {
        console.log('FAILURES:');
        for (const f of hardFailures) {
            console.log(`  - ${f}`);
        }
        process.exit(1);
    }
    console.log(`All ${LOCATIONS.length} locations passed the sanity checks.`);
};

void main();

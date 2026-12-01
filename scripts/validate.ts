/**
 * Numerical validation for the pure physics used by the plugin.
 *
 * Run with:  npm test
 *
 * Every check is either
 *  - an analytic identity (thermodynamics, geometry), or
 *  - an independent cross-check (e.g. two different LCL formulations), or
 *  - a synthetic profile with a known expected answer.
 */

import {
    bulkShear,
    bunkersMotion,
    capeCin,
    C2K,
    criticalAngle,
    dewPointFromVapourPressure,
    buildCustomParcel,
    deriveMetrics,
    EPS,
    G,
    heightAtPressure,
    K2C,
    RD,
    lcl,
    liftParcel,
    meanLayerParcel,
    mostUnstableParcel,
    computeParcels,
    meanWind,
    moistLapseRate,
    relativeHumidity,
    saturationMixingRatio,
    satVapourPressure,
    standardHeight,
    stormRelativeHelicity,
    temperatureAtTheta,
    theta,
    toSpeedDir,
    toUV,
    virtualTemperature,
    wetBulbPotentialTemperature,
    wetBulbTemperature,
    windAtHeight,
    windLength,
    type ProfileLevel,
} from '../src/lib/thermo';
import {
    availableLevelsOf,
    buildProfile,
    closestTimestampIndex,
    nearestTimestampIndex,
    pickSoundingPayload,
    sampleWindProfile,
    type SoundingPayloadLike,
} from '../src/lib/profile';
import { makeTransform, mixingRatioLines, moistAdiabats, P_BOTTOM, P_TOP } from '../src/lib/skewt';
import { buildBarb } from '../src/lib/barbs';
import { nearestLevelByPressure, nearestPointIndex } from '../src/lib/interaction';
import { groupModelOptions, modelLabel, pickDefaultModel, sanitizeModelOptions } from '../src/lib/models';
import { computeIndices } from '../src/lib/indices';
import { chooseRingStep, fitHodographView, ringMaximum } from '../src/lib/hodograph';

declare const process: { exit(code?: number): void };

let passed = 0;
let failed = 0;
const lines: string[] = [];

const check = (name: string, condition: boolean, info = ''): void => {
    if (condition) {
        passed++;
        lines.push(`  ok   ${name}${info ? `  (${info})` : ''}`);
    } else {
        failed++;
        lines.push(`  FAIL ${name}${info ? `  (${info})` : ''}`);
    }
};

const near = (name: string, actual: number, expected: number, tol: number, unit = ''): void => {
    const ok = Number.isFinite(actual) && Math.abs(actual - expected) <= tol;
    check(
        name,
        ok,
        `actual=${actual.toFixed(3)}${unit} expected=${expected.toFixed(3)}${unit} ±${tol}`,
    );
};

const within = (name: string, actual: number, min: number, max: number, unit = ''): void => {
    check(name, Number.isFinite(actual) && actual >= min && actual <= max, `${actual.toFixed(2)}${unit} in [${min}, ${max}]`);
};

const level = (p: number, z: number, t: number, td: number, ws = 0, wd = 0): ProfileLevel => {
    const { u, v } = toUV(ws, wd);
    return { p, z, t, td, rh: relativeHumidity(t, td), ws, wd, u, v };
};

const section = (title: string): void => {
    lines.push('');
    lines.push(title);
};

// ---------------------------------------------------------------- thermodynamics

section('Thermodynamics');
near('e_s(20°C)', satVapourPressure(20), 2339, 12, ' Pa');
near('e_s(0°C)', satVapourPressure(0), 611.2, 1, ' Pa');
near('e_s(-20°C)', satVapourPressure(-20), 125.6, 5, ' Pa');
near('w_s(20°C, 1000 hPa)', saturationMixingRatio(20, 1000) * 1000, 14.9, 0.4, ' g/kg');
near('Td round trip', dewPointFromVapourPressure(satVapourPressure(12.3)), 12.3, 1e-6, ' °C');
near('RH(30, 20)', relativeHumidity(30, 20), 55.05, 0.6, ' %');
near('theta(300 K, 1000 hPa)', theta(300, 1000), 300, 1e-9);
near('theta(300 K, 500 hPa)', theta(300, 500), 365.72, 0.05);
near('dry adiabat round trip', temperatureAtTheta(theta(273.15, 850), 850), 273.15, 1e-9);
near(
    'moist lapse at 20°C/1000 hPa',
    (moistLapseRate(C2K(20), 1000) * 100 * 1000) / 8.3,
    4.4,
    0.5,
    ' K/km',
);

section('LCL: Bolton vs parcel intersection');
{
    const t = 30;
    const td = 20;
    const p = 1000;
    const bolton = lcl(t, td, p);

    // independent: walk a dry adiabat upward, find T_parcel == Td(w0)
    const theta0 = theta(C2K(t), p);
    const w0 = saturationMixingRatio(td, p);
    let cross = NaN;
    let prevDiff = NaN;
    for (let pp = p; pp >= 500; pp -= 1) {
        const tParcel = K2C(temperatureAtTheta(theta0, pp));
        const e = (w0 * pp * 100) / (EPS + w0);
        const tdParcel = dewPointFromVapourPressure(e);
        const diff = tParcel - tdParcel;
        if (Number.isFinite(prevDiff) && prevDiff > 0 && diff <= 0) {
            cross = pp;
            break;
        }
        prevDiff = diff;
    }
    near('parcel crosses saturation at Bolton p_LCL', cross, bolton.p, 5, ' hPa');
    near('Bolton p_LCL(30/20, 1000)', bolton.p, 864, 5, ' hPa');
    near('parcel temperature at LCL', temperatureAtTheta(theta0, bolton.p), bolton.tK, 0.6, ' K');
}

// ---------------------------------------------------------------- parcel / CAPE

section('Parcel & CAPE (synthetic profiles)');
{
    const surface = level(1000, 0, 25, 15);
    const parcel = liftParcel(surface, 150);

    const parcelAt = (pHpa: number) => {
        if (pHpa >= parcel[0].p) {
            return parcel[0];
        }
        const last = parcel[parcel.length - 1];
        if (pHpa <= last.p) {
            return last;
        }
        let lo = 0;
        let hi = parcel.length - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (parcel[mid].p >= pHpa) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        const a = parcel[lo];
        const b = parcel[hi];
        const f = (a.p - pHpa) / (a.p - b.p);
        return { tK: a.tK + (b.tK - a.tK) * f, w: a.w + (b.w - a.w) * f };
    };

    const PRESSURES = [1000, 950, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150];

    // Environment exactly equal to the parcel: zero buoyancy at every level.
    const envLevels: ProfileLevel[] = PRESSURES.map(p => {
        const q = parcelAt(p);
        const e = (q.w * p * 100) / (EPS + q.w);
        return level(p, standardHeight(p), K2C(q.tK), dewPointFromVapourPressure(e));
    });

    const zero = capeCin(envLevels);
    check('parcel == environment -> CAPE ≈ 0', zero.cape < 2, `CAPE=${zero.cape.toFixed(2)} J/kg`);
    check('parcel == environment -> CIN ≈ 0', zero.cin < 2, `CIN=${zero.cin.toFixed(2)} J/kg`);

    // Cool the environment above 900 hPa by 3 K. The parcel is unchanged, so
    // buoyancy is ≈ 3 K over that layer and CAPE becomes analytic:
    //   CAPE = Rd * dTv * ln(p_LFC / p_top)
    const cold = envLevels.map(l => (l.p <= 900 ? { ...l, t: l.t - 3 } : l));
    const hot = capeCin(cold);
    const lfcP = PRESSURES.find(p => p <= zero.lcl) ?? 850;
    const expected = 287.04 * 3 * Math.log(lfcP / PRESSURES[PRESSURES.length - 1]);
    near('3 K buoyancy layer -> CAPE', hot.cape, expected, 80, ' J/kg');
    check(
        'LFC is at/below the LCL',
        hot.lfc <= zero.lcl + 1,
        `LFC=${hot.lfc.toFixed(0)} hPa LCL=${zero.lcl.toFixed(0)} hPa`,
    );

    // Moist adiabat sanity: 20°C / Td 10°C lifted to 500 hPa
    const sfc2 = level(1000, 0, 20, 10);
    const p2 = liftParcel(sfc2, 150);
    const at500 = p2.reduce((best, pt) =>
        Math.abs(pt.p - 500) < Math.abs(best.p - 500) ? pt : best,
    );
    within('parcel at 500 hPa from 20/10°C', K2C(at500.tK), -25, -5, ' °C');
}

// ---------------------------------------------------------------- kinematics

section('Wind vectors');
{
    const west = toUV(10, 270);
    near('dir 270 -> u', west.u, 10, 1e-9);
    near('dir 270 -> v', west.v, 0, 1e-9);
    const north = toUV(10, 0);
    near('dir 0 -> u', north.u, 0, 1e-9);
    near('dir 0 -> v (blows south)', north.v, -10, 1e-9);
    const east = toUV(10, 90);
    near('dir 90 -> u (blows west)', east.u, -10, 1e-9);

    const vec = toUV(13.5, 245);
    const rt = toSpeedDir(vec.u, vec.v);
    near('speed round trip', rt.speed, 13.5, 1e-9);
    near('direction round trip', rt.dir, 245, 1e-9);
}

section('Hodograph geometry');
{
    // Clockwise half circle, radius 10, from 0 to 3 km.
    const circle: ProfileLevel[] = [];
    for (let z = 0; z <= 3000; z += 100) {
        const angle = (-Math.PI * z) / 3000;
        circle.push({
            p: 1000 - z / 10,
            z,
            t: 20,
            td: 5,
            rh: 40,
            ws: 10,
            wd: 0,
            u: 10 * Math.cos(angle),
            v: 10 * Math.sin(angle),
        });
    }
    const srh = stormRelativeHelicity(circle, { u: 0, v: 0 }, 0, 3000);
    near('SRH of clockwise half circle (R=10)', srh, Math.PI * 100, 2, ' m²/s²');

    const ccw = circle.map(l => ({ ...l, v: -l.v }));
    const srhCcw = stormRelativeHelicity(ccw, { u: 0, v: 0 }, 0, 3000);
    near('counter-clockwise circle -> negative SRH', srhCcw, -Math.PI * 100, 2, ' m²/s²');

    // Straight hodograph: v = z / 300 (0 -> 20 m/s at 6 km)
    const straight: ProfileLevel[] = [];
    for (let z = 0; z <= 6000; z += 100) {
        straight.push({
            p: 1000 - z / 10,
            z,
            t: 20,
            td: 5,
            rh: 40,
            ws: z / 300,
            wd: 180,
            u: 0,
            v: z / 300,
        });
    }
    const bunkers = bunkersMotion(straight);
    near('0-6 km mean wind', bunkers.mean.v, 10, 0.05);
    near('Bunkers RM u (7.5 m/s right of shear)', bunkers.rm.u, 7.5, 0.05);
    near('Bunkers LM u', bunkers.lm.u, -7.5, 0.05);
    near('Bunkers RM v', bunkers.rm.v, 10, 0.05);

    near('bulk shear 0-6 km', windLength(bulkShear(straight, 0, 6000)), 20, 0.05);

    // Critical angle: 0-500 m shear = (0,5), surface wind = (0,0).
    const angled: ProfileLevel[] = [
        level(1000, 0, 20, 5, 0, 0),
        level(950, 500, 20, 5, 0, 0),
        level(500, 6000, 20, 5, 0, 0),
    ];
    angled[0] = { ...angled[0], u: 0, v: 0, ws: 0, wd: 0 };
    angled[1] = { ...angled[1], u: 0, v: 5, ws: 5, wd: 270 };
    angled[2] = { ...angled[2], u: 10, v: 0, ws: 10, wd: 270 };

    near('critical angle 90° (inflow perpendicular to shear)', criticalAngle(angled, { u: 5, v: 0 }), 90, 1e-9, '°');
    near('critical angle 0° (inflow parallel to shear)', criticalAngle(angled, { u: 0, v: 5 }), 0, 1e-9, '°');
    near('critical angle 180° (inflow opposite to shear)', criticalAngle(angled, { u: 0, v: -5 }), 180, 1e-9, '°');
    check('calm storm-relative inflow gives NaN', Number.isNaN(criticalAngle(angled, { u: 0, v: 0 })));

    // MetPy's documented example (shifted so the first level is z=0):
    // wind speeds in kt, storm motion u=v=7 kt, expected 67.094°.
    const mpP = [1000, 925, 850, 700, 500, 400];
    const mpZ = [250, 700, 1500, 3100, 5720, 7120].map(z => z - 250);
    const mpDir = [165, 180, 190, 210, 220, 250];
    const mpSpd = [5, 15, 20, 30, 50, 60].map(v => v * 0.514444);
    const mpLevels = mpP.map((p, i) => level(p, mpZ[i], 20, 5, mpSpd[i], mpDir[i]));
    const storm = { u: 7 * 0.514444, v: 7 * 0.514444 };
    near('MetPy critical angle example', criticalAngle(mpLevels, storm), 67.094, 0.1, '°');
}

section('Profile helpers');
{
    const levels = [level(1000, 0, 20, 10), level(850, 1500, 10, 0), level(500, 5600, -20, -30)];
    near('wind at 750 m', windAtHeight(levels, 750).u, 0, 1e-9);
    near('height of 925 hPa', heightAtPressure(levels, 925), 750, 1e-9, ' m');
    near('mean wind 0-6 km', meanWind(levels, 0, 6000).u, 0, 1e-9);
    near('ISA height of 500 hPa', standardHeight(500), 5574, 40, ' m');
    near('ISA height of 850 hPa', standardHeight(850), 1457, 30, ' m');
}

section('Skew-T geometry');
{
    const tf = makeTransform();
    near('yNorm at bottom', tf.yNorm(P_BOTTOM), 0, 1e-9);
    near('yNorm at top', tf.yNorm(P_TOP), 1, 1e-9);
    near('isotherm shift across full height', tf.xOf(0, P_TOP) - tf.xOf(0, P_BOTTOM), 60.5, 1e-9, ' °C');
    check(
        'domain spans -40…40 °C',
        tf.domainX[0] === -40 && tf.domainX[1] === 40,
        `domainX=${tf.domainX.join(', ')}`,
    );

    const moist = moistAdiabats(P_BOTTOM, P_TOP);
    const first = moist[0];
    let monotonic = true;
    for (let i = 1; i < first.length; i++) {
        if (first[i].t > first[i - 1].t + 1e-6) {
            monotonic = false;
        }
    }
    check('moist adiabats get colder with height', monotonic);

    const mix = mixingRatioLines(P_BOTTOM, P_TOP);
    const mixLine = mix[2];
    check(
        'mixing ratio lines get colder with height',
        mixLine[mixLine.length - 1].t < mixLine[0].t,
        `${mixLine[0].t.toFixed(1)} -> ${mixLine[mixLine.length - 1].t.toFixed(1)} °C`,
    );
}

// ---------------------------------------------------------------- profile builder

section('buildProfile from a synthetic payload');
{
    const payload: SoundingPayloadLike = {
        data: {
            ts: [1_700_000_000_000, 1_700_010_800_000],
            pressure: [101325, 101000],
            temperature: [288.15, 287.15],
            wind: [4, 4],
            windDir: [200, 200],
        },
        header: { availableLevels: ['surface', '850h', '700h', '500h'] },
        sounding: {
            ts: [1_700_000_000_000, 1_700_010_800_000],
            dewPoint: [283.15, 282.15],
            'temp-850h': [281.15, 280.15],
            'dewPoint-850h': [275.15, 274.15],
            'rh-850h': [70, 72],
            'gh-850h': [1500, 1500],
            'wind-850h': [10, 10],
            'windDir-850h': [270, 270],
            'cloud-850h': [30, 30],
            'temp-700h': [-1, -1], // invalid on purpose
            'dewPoint-700h': [-1, -1],
            'gh-700h': [-1, -1],
            'wind-700h': [-1, -1],
            'windDir-700h': [-1, -1],
            'temp-500h': [253.15, 252.15],
            'dewPoint-500h': [243.15, 242.15],
            'rh-500h': [45, 46],
            'gh-500h': [5600, 5600],
            'wind-500h': [20, 20],
            'windDir-500h': [240, 240],
        },
    };

    const profile = buildProfile(payload, 1, 300);

    check('invalid 700 hPa level dropped', !profile.levels.some(l => l.p === 700));
    check('three levels kept', profile.levels.length === 3, `got ${profile.levels.length}`);
    // Surface pressure is extrapolated down from the lowest real level (850 hPa
    // at 1200 m AGL) with the hypsometric equation, not taken from MSL data.
    const wSfc = saturationMixingRatio(K2C(282.15), 850);
    const wLow = saturationMixingRatio(1, 850);
    const tvMean =
        (virtualTemperature(287.15, wSfc) + virtualTemperature(C2K(7), wLow)) / 2;
    const expectedSurfaceP = 850 * Math.exp((G * 1200) / (RD * tvMean));
    near('surface pressure derived hypsometrically', profile.surfacePressure, expectedSurfaceP, 0.5, ' hPa');
    near('surface is the lowest level', profile.levels[0].z, 0, 1e-9, ' m');
    near('850 hPa height is AGL', profile.levels[1].z, 1200, 1e-9, ' m');
    near('850 hPa temperature', profile.levels[1].t, 7, 0.01, ' °C');
    near('850 hPa RH from payload', profile.levels[1].rh, 72, 0.01, ' %');
    near('850 hPa u (wind from 270)', profile.levels[1].u, 10, 1e-9);
    near('850 hPa v', profile.levels[1].v, 0, 1e-9);
    near(
        'surface u (4 m/s from 200)',
        profile.levels[0].u,
        -4 * Math.sin((200 * Math.PI) / 180),
        1e-6,
    );

    const sampled = sampleWindProfile(profile.levels, 0, 6000, 500);
    check('sampled grid has 13 points', sampled.length === 13, `got ${sampled.length}`);
    near('wind at 1200 m', windAtHeight(profile.levels, 1200).u, 10, 1e-9);
}

section('Surface uses the real station airmass, not MSL fields');
{
    const payload: SoundingPayloadLike = {
        data: {
            ts: [1_700_000_000_000],
            pressure: [101325],
            temperature: [288.15], // 15 °C — MSL-like value, must be ignored
            wind: [10],
            windDir: [200],
        },
        header: { availableLevels: ['surface', '850h', '700h'], elevation: 1500 },
        sounding: {
            dewPoint: [285.15],
            'temp-surface': [278.15], // 5 °C at the station
            'dewPoint-surface': [273.15], // 0 °C
            'rh-surface': [70],
            'wind-surface': [4],
            'windDir-surface': [180],
            'temp-850h': [279.15],
            'dewPoint-850h': [274.15],
            'rh-850h': [75],
            'gh-850h': [1500],
            'wind-850h': [6],
            'windDir-850h': [190],
            'temp-700h': [271.15],
            'dewPoint-700h': [263.15],
            'gh-700h': [3000],
            'wind-700h': [12],
            'windDir-700h': [210],
        },
    };

    const profile = buildProfile(payload, 0, 1000); // header elevation must win

    near('header elevation wins over the fallback', profile.elevation, 1500, 1e-9, ' m');
    near('surface temperature is the model surface value', profile.levels[0].t, 5, 1e-9, ' °C');
    near('surface dew point is the model surface value', profile.levels[0].td, 0, 1e-9, ' °C');
    near('surface RH is the model surface value', profile.levels[0].rh, 70, 1e-9, ' %');
    near('surface pressure comes from the 850 hPa level at z=0', profile.levels[0].p, 850, 1e-9, ' hPa');
    near('surface wind uses wind-surface', profile.levels[0].ws, 4, 1e-9, ' m/s');
    near('surface wind direction uses windDir-surface', profile.levels[0].wd, 180, 1e-9, '°');
    check(
        'MSL temperature/pressure are not used for the surface point',
        Math.abs(profile.levels[0].t - 15) > 1 && profile.levels[0].p < 900,
        `T=${profile.levels[0].t} p=${profile.levels[0].p}`,
    );
}

section('High terrain: below-ground pressure levels are dropped');
{
    // Station at 1500 m (surface pressure 850 hPa), but the model also returns
    // extrapolated 1000/950/900/850 hPa levels.
    const payload: SoundingPayloadLike = {
        data: {
            ts: [1_700_000_000_000],
            pressure: [85000],
            temperature: [288.15],
            wind: [5],
            windDir: [200],
        },
        header: { availableLevels: ['surface', '1000h', '950h', '900h', '850h', '700h', '500h'] },
        sounding: {
            dewPoint: [283.15],
            'temp-1000h': [298.15],
            'dewPoint-1000h': [290.15],
            'gh-1000h': [110],
            'wind-1000h': [8],
            'windDir-1000h': [200],
            'temp-950h': [295.15],
            'dewPoint-950h': [288.15],
            'gh-950h': [540],
            'wind-950h': [9],
            'windDir-950h': [200],
            'temp-900h': [292.15],
            'dewPoint-900h': [286.15],
            'gh-900h': [990],
            'wind-900h': [10],
            'windDir-900h': [210],
            'temp-850h': [289.15],
            'dewPoint-850h': [284.15],
            'gh-850h': [1500],
            'wind-850h': [12],
            'windDir-850h': [210],
            'temp-700h': [281.15],
            'dewPoint-700h': [270.15],
            'gh-700h': [3000],
            'wind-700h': [15],
            'windDir-700h': [220],
            'temp-500h': [253.15],
            'dewPoint-500h': [243.15],
            'gh-500h': [5600],
            'wind-500h': [20],
            'windDir-500h': [230],
        },
    };

    const profile = buildProfile(payload, 0, 1500);

    check(
        'no model level at or below the surface pressure',
        profile.levels.slice(1).every(l => l.p < 849.5),
        profile.levels.map(l => l.p).join(','),
    );
    check(
        'only the real levels remain (surface + 700 + 500)',
        profile.levels.length === 3,
        `got ${profile.levels.length}: ${profile.levels.map(l => l.p).join(',')}`,
    );
    near('profile starts at the surface', profile.levels[0].p, 850, 1e-9, ' hPa');
    near('surface is at z=0', profile.levels[0].z, 0, 1e-9, ' m');
    near('700 hPa height is AGL', profile.levels[1].z, 1500, 1e-9, ' m');
}

section('Response wrapping and level discovery (header may be missing)');
{
    const dataHash = {
        ts: [1_700_000_000_000],
        pressure: [101325],
        temperature: [288.15],
        wind: [5],
        windDir: [200],
        dewPoint: [283.15],
    };
    const sounding = {
        dewPoint: [283.15],
        'temp-850h': [281.15],
        'dewPoint-850h': [275.15],
        'gh-850h': [1500],
        'rh-850h': [70],
        'wind-850h': [10],
        'windDir-850h': [270],
        'temp-500h': [253.15],
        'dewPoint-500h': [243.15],
        'gh-500h': [5600],
        'wind-500h': [20],
        'windDir-500h': [240],
    };

    const body = { data: dataHash, header: { availableLevels: ['surface', '850h', '500h'] }, sounding };
    const wrapped = { status: 200, data: body };
    const doubleWrapped = { data: { data: dataHash, sounding } };

    check('unwraps HttpPayload', pickSoundingPayload(wrapped) === body);
    check('keeps a bare body', pickSoundingPayload(body) === body);
    check(
        'unwraps a double-wrapped body',
        pickSoundingPayload(doubleWrapped)?.sounding === sounding,
    );

    check(
        'levels derived from sounding keys when header is absent',
        availableLevelsOf({ data: dataHash, sounding }).join(',') === 'surface,850h,500h',
        availableLevelsOf({ data: dataHash, sounding }).join(','),
    );

    const noHeaderProfile = buildProfile({ data: dataHash, sounding }, 0, 0);
    check(
        'buildProfile works without header',
        noHeaderProfile.levels.length === 3,
        `${noHeaderProfile.levels.length} levels`,
    );

    const rhOnly = {
        data: dataHash,
        sounding: {
            dewPoint: [283.15],
            'temp-850h': [281.15],
            'rh-850h': [70],
            'gh-850h': [1500],
            'wind-850h': [10],
            'windDir-850h': [270],
        },
    };
    const rhProfile = buildProfile(rhOnly, 0, 0);
    check(
        'dew point rebuilt from RH when dewPoint-<lvl> is missing',
        rhProfile.levels.length === 2 && Math.abs(rhProfile.levels[1].td - 2.5) < 1,
        rhProfile.levels[1] ? `Td=${rhProfile.levels[1].td.toFixed(1)}` : 'level missing',
    );
}

section('Keeping the forecast hour when switching points');
{
    const H = 3600_000;
    const grid = [1_700_000_000_000, 1_700_000_000_000 + 3 * H, 1_700_000_000_000 + 6 * H];

    check('same timestamp is kept', nearestTimestampIndex(grid, grid[1]) === 1);
    check(
        'smaller model grid offsets still match',
        nearestTimestampIndex(grid, grid[2] + 20 * 60_000) === 2,
    );
    check('far away timestamp is rejected', nearestTimestampIndex(grid, grid[2] + 30 * H) === -1);
    check(
        'closest index clamps far timestamps (timeline out of range)',
        closestTimestampIndex(grid, grid[2] + 30 * H) === 2,
    );
    check('empty grid is rejected', nearestTimestampIndex([], grid[0]) === -1);
    check('NaN timestamp is rejected', nearestTimestampIndex(grid, NaN) === -1);
}

section('Wind barbs (4 m/s full, 2 m/s half, 20 m/s flag)');
{
    const calm = buildBarb(500, 300, 270, 0.5);
    check('calm wind is drawn as a circle', calm.calm === true && calm.d === '');

    const ten = buildBarb(500, 300, 270, 10);
    check(
        '10 m/s -> 2 full + 1 half',
        ten.elements.fulls === 2 && ten.elements.halves === 1 && ten.elements.flags === 0,
        JSON.stringify(ten.elements),
    );

    const twenty = buildBarb(500, 300, 270, 20);
    check(
        '20 m/s -> one flag',
        twenty.elements.flags === 1 && twenty.elements.fulls === 0 && twenty.elements.halves === 0,
        JSON.stringify(twenty.elements),
    );

    const west = buildBarb(500, 300, 270, 10);
    const tip = west.points[1];
    check(
        'staff points toward the source (west wind -> left)',
        tip.x < 490 && Math.abs(tip.y - 300) < 1e-6,
        `tip=(${tip.x.toFixed(1)}, ${tip.y.toFixed(1)})`,
    );
    check(
        'westerly barbs are on the north side',
        west.points.some(p => p.y < 300 - 3),
    );

    const north = buildBarb(500, 300, 0, 10);
    check(
        'north wind staff points up',
        north.points[1].y < 300 && Math.abs(north.points[1].x - 500) < 1e-6,
    );
    check(
        'north wind barbs point east',
        north.points.some(p => p.x > 500 + 3),
    );

    const hundred = buildBarb(500, 300, 260, 100);
    check(
        '100 m/s -> 5 flags',
        hundred.elements.flags === 5 && hundred.elements.fulls === 0 && hundred.elements.halves === 0,
        JSON.stringify(hundred.elements),
    );

    // Every element must sit on the staff (0..staff along the source
    // direction), never spill past the anchor — that is what used to be
    // clipped at the chart edge.
    for (const speed of [40, 60, 80, 100, 120]) {
        const dir = 260;
        const g = buildBarb(500, 300, dir, speed);
        const rad = (dir * Math.PI) / 180;
        const ux = Math.sin(rad);
        const uy = -Math.cos(rad);
        const proj = g.points.map(p => (p.x - 500) * ux + (p.y - 300) * uy);
        const min = Math.min(...proj);
        const max = Math.max(...proj);
        check(
            `all elements fit on the staff at ${speed} m/s`,
            min >= -0.01 && max <= g.staff + 0.01,
            `proj=[${min.toFixed(1)}, ${max.toFixed(1)}] staff=${g.staff.toFixed(1)}`,
        );
    }

    let inside = true;
    let worst = 0;
    for (let dir = 0; dir < 360; dir += 10) {
        for (let spd = 0; spd <= 80; spd += 2) {
            const g = buildBarb(500, 300, dir, spd);
            for (const p of g.points) {
                const extent = Math.max(Math.abs(p.x - 500), Math.abs(p.y - 300));
                worst = Math.max(worst, extent);
                if (extent > 40) {
                    inside = false;
                }
            }
        }
    }
    check('barbs stay within 40 px of the anchor', inside, `worst=${worst.toFixed(1)} px`);
}

section('SB / MU / ML parcels');
{
    const levels = [
        level(1000, 0, 20, 12),
        level(950, 500, 24, 23),
        level(850, 1500, 12, 6),
        level(700, 3000, 2, -4),
        level(500, 5600, -14, -24),
        level(300, 9200, -38, -50),
    ];

    const mu = mostUnstableParcel(levels);
    check('MU parcel is the moist 950 hPa level', mu?.p === 950, `p=${mu?.p}`);

    const ml = meanLayerParcel(levels);
    check(
        'ML parcel lies between the layer values',
        !!ml && ml.t > 20 && ml.t < 25 && ml.td > 12 && ml.td < 23,
        ml ? `T=${ml.t.toFixed(1)} Td=${ml.td.toFixed(1)}` : 'null',
    );

    const parcels = computeParcels(levels);
    check('three parcels are produced', parcels.length === 3, parcels.map(p => p.kind).join(','));
    check(
        'paths start at each parcel origin',
        parcels.every(p => Math.abs(p.path[0].p - p.originP) < 0.01),
        parcels.map(p => `${p.kind}:${p.path[0].p.toFixed(0)}/${p.originP.toFixed(0)}`).join(' '),
    );
    check(
        'paths reach the top of the chart',
        parcels.every(p => p.path[p.path.length - 1].p <= 110),
    );
    check(
        'CAPE is finite and non-negative for all parcels',
        parcels.every(p => Number.isFinite(p.cape) && p.cape >= 0),
    );
    check(
        'MU parcel starts above the surface',
        parcels[1].originP < parcels[0].originP - 1,
        `MU ${parcels[1].originP} hPa, SB ${parcels[0].originP} hPa`,
    );
    check(
        'parcel temperatures decrease upward',
        parcels.every(p => p.path[0].t > p.path[p.path.length - 1].t),
    );
    check(
        'MUCAPE exceeds SBCAPE for this elevated unstable layer',
        parcels[1].cape > parcels[0].cape,
        `MU=${parcels[1].cape.toFixed(0)} SB=${parcels[0].cape.toFixed(0)} J/kg`,
    );
}

section('Hodograph ring grid adapts to the wind range');
{
    check(
        '5 m/s -> 2 m/s rings, outer 6',
        chooseRingStep(5) === 2 && ringMaximum(5, 2) === 6,
        `${chooseRingStep(5)}/${ringMaximum(5, chooseRingStep(5))}`,
    );
    check(
        '20 m/s -> 5 m/s rings, outer 20',
        chooseRingStep(20) === 5 && ringMaximum(20, 5) === 20,
        `${chooseRingStep(20)}/${ringMaximum(20, chooseRingStep(20))}`,
    );
    check(
        '60 m/s -> 20 m/s rings, outer 60',
        chooseRingStep(60) === 20 && ringMaximum(60, 20) === 60,
        `${chooseRingStep(60)}/${ringMaximum(60, chooseRingStep(60))}`,
    );
    check(
        '80 m/s -> 20 m/s rings, outer 80',
        chooseRingStep(80) === 20 && ringMaximum(80, 20) === 80,
        `${chooseRingStep(80)}/${ringMaximum(80, chooseRingStep(80))}`,
    );
    check(
        '120 m/s -> 50 m/s rings, outer 150',
        chooseRingStep(120) === 50 && ringMaximum(120, 50) === 150,
        `${chooseRingStep(120)}/${ringMaximum(120, chooseRingStep(120))}`,
    );

    let valid = true;
    for (let max = 1; max <= 200; max += 1) {
        const step = chooseRingStep(max);
        const outer = ringMaximum(max, step);
        const rings = Math.round(outer / step);
        if (outer < max || rings < 2 || rings > 6) {
            valid = false;
        }
    }
    check('outer ring always contains the data with 2-6 rings', valid);
}

section('Hodograph view fitting (pan + zoom around the trace)');
{
    const fitted = fitHodographView([{ u: 15, v: 15 }, { u: 25, v: 25 }], 172);
    check(
        'view centres on the data midpoint',
        fitted.cu === 20 && fitted.cv === 20,
        `centre=(${fitted.cu}, ${fitted.cv})`,
    );
    near('scale fits the span with padding', fitted.scale, 172 / (10 * 0.72), 1e-9);

    const degenerate = fitHodographView([{ u: 3, v: 4 }], 172);
    near('single point falls back to minSpan', degenerate.scale, 172 / (8 * 0.72), 1e-9);

    const withOrigin = fitHodographView(
        [
            { u: 10, v: 10 },
            { u: 30, v: 20 },
            { u: 0, v: 0 },
        ],
        172,
    );
    check(
        'true origin is included in the fitted box',
        withOrigin.cu === 15 && withOrigin.cv === 10,
        `centre=(${withOrigin.cu}, ${withOrigin.cv})`,
    );

    let allInside = true;
    for (let i = 0; i < 200; i++) {
        const points = Array.from({ length: 8 }, () => ({
            u: (Math.random() - 0.5) * 80,
            v: (Math.random() - 0.5) * 80,
        }));
        points.push({ u: 0, v: 0 });
        const view = fitHodographView(points, 172);
        for (const p of points) {
            const dx = (p.u - view.cu) * view.scale;
            const dy = (p.v - view.cv) * view.scale;
            if (Math.hypot(dx, dy) > 172) {
                allInside = false;
            }
        }
    }
    check('all fitted points stay inside the ring radius', allInside);
}

section('Custom parcel from a clicked Skew-T point');
{
    const levels = [
        level(1000, 0, 20, 10),
        level(850, 1500, 10, 2),
        level(700, 3000, 0, -8),
        level(500, 5600, -20, -30),
    ];

    const custom = buildCustomParcel(levels, 850, 20);
    check('custom parcel is built', !!custom);

    if (custom) {
        near('moisture comes from the environmental Td', custom.td, 2, 1e-9);
        near(
            'surface T follows the dry adiabat',
            custom.surfaceT,
            K2C(temperatureAtTheta(theta(C2K(20), 850), 1000)),
            0.05,
        );

        const w = saturationMixingRatio(2, 850);
        const e = (w * 1000 * 100) / (EPS + w);
        near('surface Td follows the constant mixing ratio', custom.surfaceTd, dewPointFromVapourPressure(e), 1e-9);
        near('surface RH is consistent', custom.surfaceRh, relativeHumidity(custom.surfaceT, custom.surfaceTd), 1e-9);
        near(
            'dry-adiabat extension ends at the surface T',
            custom.belowT[custom.belowT.length - 1].t,
            custom.surfaceT,
            0.05,
        );
        const mixTop = custom.mixLine[custom.mixLine.length - 1];
        const mixAtClickLevel = custom.mixLine.reduce((best, pt) =>
            Math.abs(pt.p - 850) < Math.abs(best.p - 850) ? pt : best,
        );
        const pathAtLcl = custom.path.reduce((best, pt) =>
            Math.abs(pt.p - custom.lcl) < Math.abs(best.p - custom.lcl) ? pt : best,
        );

        near(
            'mixing-ratio line starts at the surface Td',
            custom.mixLine[0].t,
            custom.surfaceTd,
            1e-9,
        );
        near(
            'mixing-ratio line passes through the clicked-level dew point',
            mixAtClickLevel.t,
            2,
            0.2,
        );
        near('mixing-ratio line reaches the LCL', mixTop.p, custom.lcl, 1e-9);
        near(
            'mixing-ratio line meets the parcel curve at the LCL',
            mixTop.t,
            pathAtLcl.t,
            0.25,
        );
        check(
            'ascent starts at the clicked point',
            Math.abs(custom.path[0].p - 850) < 0.01 && Math.abs(custom.path[0].t - 20) < 0.01,
        );
    }

    const atSurface = buildCustomParcel(levels, 1000, 25);
    if (atSurface) {
        near('clicking the surface preserves T', atSurface.surfaceT, 25, 1e-9);
        near('surface Td equals the surface dew point', atSurface.surfaceTd, 10, 1e-6);
        near('surface RH matches T/Td', atSurface.surfaceRh, relativeHumidity(25, 10), 1e-9);
    } else {
        check('surface click builds a parcel', false);
    }

    check('clicks below the surface are rejected', buildCustomParcel(levels, 1050, 10) === null);

    const supersaturated = buildCustomParcel(levels, 700, -10);
    check(
        'parcel Td is capped at the clicked T',
        !!supersaturated && supersaturated.td <= -10,
        supersaturated ? `Td=${supersaturated.td.toFixed(2)}` : 'null',
    );
}

section('Wet-bulb temperature (Tw)');
{
    near('saturated air: Tw = T', wetBulbTemperature(20, 20, 1000), 20, 1e-6, ' °C');

    const tw = wetBulbTemperature(30, 15, 1000);
    check('Tw lies between Td and T', tw > 15 && tw < 30, `${tw.toFixed(2)} °C`);
    check('Tw is below T when unsaturated', wetBulbTemperature(20, 10, 850) < 20, `${wetBulbTemperature(20, 10, 850).toFixed(2)} °C`);
    check(
        'drier air has a lower Tw',
        wetBulbTemperature(30, 5, 1000) < wetBulbTemperature(30, 20, 1000),
        `${wetBulbTemperature(30, 5, 1000).toFixed(2)} < ${wetBulbTemperature(30, 20, 1000).toFixed(2)} °C`,
    );
}

section('Wet-bulb potential temperature (θw)');
{
    near(
        'saturated air at 1000 hPa has θw = T',
        wetBulbPotentialTemperature(20, 20, 1000),
        20,
        1e-6,
        ' °C',
    );

    const saturatedPath = liftParcel(level(1000, 0, 20, 20), 500, 10);
    const values = saturatedPath.map(pt =>
        wetBulbPotentialTemperature(K2C(pt.tK), K2C(pt.tK), pt.p),
    );
    const min = Math.min(...values);
    const max = Math.max(...values);
    check(
        'θw is conserved along a moist adiabat',
        max - min < 0.5,
        `${min.toFixed(2)}..${max.toFixed(2)} °C`,
    );

    check(
        'moister air has a higher θw',
        wetBulbPotentialTemperature(20, 18, 850) >
            wetBulbPotentialTemperature(20, 10, 850),
        `${wetBulbPotentialTemperature(20, 18, 850).toFixed(2)} > ${wetBulbPotentialTemperature(20, 10, 850).toFixed(2)} °C`,
    );

    check(
        'a warmer saturated level has a higher θw',
        wetBulbPotentialTemperature(20, 20, 850) >
            wetBulbPotentialTemperature(20, 20, 1000),
        `${wetBulbPotentialTemperature(20, 20, 850).toFixed(2)} > ${wetBulbPotentialTemperature(20, 20, 1000).toFixed(2)} °C`,
    );
}

section('Sounding indices (NWS / SPC formulas)');
{
    const levels = [
        level(1000, 0, 25, 18, 8, 200),
        level(850, 1500, 15, 10, 12, 210),
        level(700, 3000, 5, 0, 16, 220),
        level(500, 5600, -15, -25, 22, 240),
        level(300, 9200, -40, -55, 30, 250),
    ];
    const parcels = computeParcels(levels);
    const idx = computeIndices(levels, parcels);

    near('TT = T850 + Td850 - 2*T500', idx.tt.value ?? NaN, 55, 1e-9);
    near('K = T850 - T500 + Td850 - (T700 - Td700)', idx.ki.value ?? NaN, 35, 1e-9);
    near('700-500 hPa lapse rate', idx.lapse75.value ?? NaN, 20 / 2.6, 1e-9, ' °C/km');
    // Piecewise-linear between the real levels: 5 °C at 3000 m -> -15 °C at 5600 m
    near('0 °C level', idx.fzl.value ?? NaN, 3650, 1e-6, ' m');
    near('-20 °C level', idx.minus20.value ?? NaN, 6320, 1e-6, ' m');
    check('PWAT is positive', (idx.pwat.value ?? 0) > 0, `${idx.pwat.value?.toFixed(1)} mm`);
    check('LI is available', idx.li.value !== null, `${idx.li.value?.toFixed(2)}`);
    check('SI is available', idx.si.value !== null, `${idx.si.value?.toFixed(2)}`);
    check('BRN is available', idx.brn.value !== null, `${idx.brn.value?.toFixed(1)}`);

    const s500 = levels.find(l => l.p === 500)!;
    const mu = parcels[1];
    const lapse = 20 / 2.6;
    const shear = windLength(bulkShear(levels, 0, 6000));
    const mr = saturationMixingRatio(mu.originTd, mu.originP) * 1000;
    const expectedShip = Math.max(0, (mu.cape * mr * lapse * -s500.t * shear) / 44_000_000);
    near('SHIP matches the SPC formula', idx.ship.value ?? NaN, expectedShip, 1e-9);

    const ml = parcels[2];
    const lclZ = heightAtPressure(levels, ml.lcl);
    const motion = bunkersMotion(levels).rm;
    const srh1 = stormRelativeHelicity(levels, motion, 0, 1000);
    const lclTerm = Math.min(1, Math.max(0, (2000 - lclZ) / 1000));
    const expectedStp = Math.max(
        0,
        (parcels[0].cape / 1500) * (srh1 / 150) * (shear / 20) * lclTerm,
    );
    near('STP (fixed) matches the SPC formula', idx.stp.value ?? NaN, expectedStp, 1e-9);

    // Data ending below 500 hPa -> n/a with a reason, never a fake number.
    const truncated = levels.filter(l => l.p >= 600);
    const sparseIdx = computeIndices(truncated, computeParcels(truncated));
    check(
        'LI reports n/a without 500 hPa',
        sparseIdx.li.value === null && !!sparseIdx.li.reason,
        sparseIdx.li.reason,
    );
    check('K reports n/a without 500 hPa', sparseIdx.ki.value === null, sparseIdx.ki.reason);
    check('TT reports n/a without 500 hPa', sparseIdx.tt.value === null);
    check('SHIP reports n/a without 500 hPa', sparseIdx.ship.value === null);
    check(
        'unavailable indices carry a human-readable reason',
        !!sparseIdx.li.reason && sparseIdx.li.reason.length > 0,
        sparseIdx.li.reason,
    );

    const warm = [
        level(1000, 0, 30, 20),
        level(850, 1500, 20, 10),
        level(700, 3000, 10, 0),
        level(500, 5600, 1, -10),
    ];
    const warmIdx = computeIndices(warm, computeParcels(warm));
    check(
        '0 °C level reports n/a when the sounding stays above freezing',
        warmIdx.fzl.value === null && !!warmIdx.fzl.reason,
        warmIdx.fzl.reason,
    );
}

section('Forecast model options follow the location');
{
    const options = sanitizeModelOptions([
        'ecmwf',
        'gfs',
        'hrrrConus',
        'cams',
        'camsEu',
        'ecmwfWaves',
        'icon',
    ]);
    check(
        'air-quality and wave products are removed',
        options.join(',') === 'ecmwf,gfs,hrrrConus,icon',
        options.join(','),
    );

    const groups = groupModelOptions(['ecmwf', 'gfs', 'hrrrConus', 'hrrrAlaska', 'iconD2']);
    check(
        'global and local models are grouped',
        groups.global.join(',') === 'ecmwf,gfs' && groups.local.join(',') === 'hrrrConus,hrrrAlaska,iconD2',
        JSON.stringify(groups),
    );

    check('default prefers ECMWF', pickDefaultModel(['gfs', 'ecmwf', 'icon']) === 'ecmwf');
    check('default falls back to GFS', pickDefaultModel(['icon', 'gfs']) === 'gfs');
    check('default falls back to the first option', pickDefaultModel(['hrrrConus', 'iconD2']) === 'hrrrConus');
    check('empty list falls back to ECMWF', pickDefaultModel([]) === 'ecmwf');

    check('common models get friendly labels', modelLabel('hrrrConus') === 'HRRR (CONUS)');
    check('unknown labels keep the ident', modelLabel('ukv') === 'UKV');
}

section('Hover proximity helpers');
{
    const levels = [
        level(1000, 0, 20, 10),
        level(850, 1500, 10, 2),
        level(700, 3000, 0, -8),
        level(500, 5600, -20, -30),
    ];

    check('860 hPa snaps to the 850 hPa level', nearestLevelByPressure(levels, 860)?.p === 850);
    check('540 hPa snaps to the 500 hPa level', nearestLevelByPressure(levels, 540)?.p === 500);
    check('925 hPa snaps to 1000 hPa (log distance)', nearestLevelByPressure(levels, 925)?.p === 1000);
    check('invalid pressure returns null', nearestLevelByPressure(levels, NaN) === null);

    const points = [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 30, y: 30 },
    ];
    check('nearest point within radius', nearestPointIndex(points, 2, 2, 20) === 0);
    check('nearest point outside radius', nearestPointIndex(points, 20, 20, 2) === -1);
}

section('Derived metrics on a realistic unstable profile');
{
    const levels = [
        level(1000, 0, 28, 22, 8, 160),
        level(950, 500, 24, 20, 12, 180),
        level(850, 1500, 18, 15, 18, 210),
        level(700, 3000, 8, 0, 22, 240),
        level(500, 5600, -12, -22, 28, 250),
        level(300, 9200, -38, -50, 35, 260),
        level(200, 12000, -55, -70, 40, 265),
    ];
    const metrics = deriveMetrics(levels, { u: 8, v: 5 });
    within('SBCAPE in a plausible range', metrics.cape, 200, 4000, ' J/kg');
    within('LCL height', metrics.lclZ, 300, 2500, ' m');
    within('0-6 km shear', metrics.shear06Mag, 10, 50, ' m/s');
    check('SRH 0-1 km is finite', Number.isFinite(metrics.srh01), `${metrics.srh01.toFixed(0)}`);
    check('critical angle 0..180', metrics.criticalAngle >= 0 && metrics.criticalAngle <= 180);
    lines.push(
        `  info CAPE=${metrics.cape.toFixed(0)} J/kg  CIN=${metrics.cin.toFixed(0)}  LCL=${metrics.lclZ.toFixed(0)} m  shear06=${metrics.shear06Mag.toFixed(1)} m/s  SRH01=${metrics.srh01.toFixed(0)}  SRH03=${metrics.srh03.toFixed(0)}`,
    );
}

// ---------------------------------------------------------------- report

lines.push('');
if (failed > 0) {
    console.log(lines.join('\n'));
    console.log(`\n${failed} check(s) FAILED, ${passed} passed`);
    process.exit(1);
} else {
    console.log(lines.join('\n'));
    console.log(`\nAll ${passed} checks passed`);
}

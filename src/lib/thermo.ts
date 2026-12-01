/**
 * Pure atmospheric thermodynamics. No Windy imports, no DOM: everything here
 * can be unit tested in Node.
 *
 * Conventions:
 *  - temperature in °C unless the name says K (e.g. `theta` takes K)
 *  - pressure in hPa unless the name says Pa
 *  - wind in m/s, direction in degrees (meteorological: where wind comes FROM)
 *  - heights in metres AGL
 */

export const RD = 287.04; // J/(kg K)
export const EPS = 0.622;
export const CPD = 1004.0; // J/(kg K)
export const G = 9.80665;
export const KAPPA = RD / CPD; // ≈ 0.2854
export const P_REF = 1000; // hPa

export const K2C = (t: number) => t - 273.15;
export const C2K = (t: number) => t + 273.15;

/** Saturation vapour pressure over water, Pa (Bolton 1980). */
export const satVapourPressure = (tC: number): number =>
    611.2 * Math.exp((17.67 * tC) / (tC + 243.5));

/** Dew point from vapour pressure, °C (inverse of Bolton). */
export const dewPointFromVapourPressure = (ePa: number): number => {
    const l = Math.log(Math.max(ePa, 1e-6) / 611.2);
    return (243.5 * l) / (17.67 - l);
};

/** Mixing ratio (kg/kg) from vapour pressure (Pa) and pressure (hPa). */
export const mixingRatio = (ePa: number, pHpa: number): number =>
    (EPS * ePa) / Math.max(pHpa * 100 - ePa, 1e-6);

/** Saturation mixing ratio (kg/kg). */
export const saturationMixingRatio = (tC: number, pHpa: number): number =>
    mixingRatio(satVapourPressure(tC), pHpa);

/** Mixing ratio (kg/kg) from dew point. */
export const mixingRatioFromDewPoint = (tdC: number, pHpa: number): number =>
    mixingRatio(satVapourPressure(tdC), pHpa);

/** Relative humidity (%) from T and Td. */
export const relativeHumidity = (tC: number, tdC: number): number =>
    (100 * satVapourPressure(tdC)) / satVapourPressure(tC);

/** Potential temperature (K) from temperature (K) and pressure (hPa). */
export const theta = (tK: number, pHpa: number): number => tK * Math.pow(P_REF / pHpa, KAPPA);

/** Temperature (K) on a dry adiabat at a given pressure (hPa). */
export const temperatureAtTheta = (thetaK: number, pHpa: number): number =>
    thetaK * Math.pow(pHpa / P_REF, KAPPA);

/** Latent heat of vaporisation (J/kg), mild temperature dependence. */
export const latentHeat = (tK: number): number => 2.501e6 - 2370 * (tK - 273.15);

/**
 * Saturated (moist) adiabatic lapse rate dT/dp, K/Pa.
 * Standard pseudoadiabatic approximation.
 */
export const moistLapseRate = (tK: number, pHpa: number): number => {
    const rs = saturationMixingRatio(K2C(tK), pHpa);
    const lv = latentHeat(tK);
    const numerator = RD * tK + lv * rs;
    const denominator = pHpa * 100 * (CPD + (lv * lv * rs * EPS) / (RD * tK * tK));
    return numerator / denominator;
};

/** Virtual temperature (K) from temperature (K) and mixing ratio (kg/kg). */
export const virtualTemperature = (tK: number, w: number): number =>
    (tK * (1 + w / EPS)) / (1 + w);

export interface Lcl {
    /** hPa */
    p: number;
    /** °C */
    t: number;
    /** K */
    tK: number;
}

/**
 * Lifting condensation level of a surface parcel (Bolton 1980, eq. 21/22).
 */
export const lcl = (tC: number, tdC: number, pHpa: number): Lcl => {
    const tK = C2K(tC);
    const tdK = C2K(tdC);
    const tLclK = 1 / (1 / (tdK - 56) + Math.log(tK / tdK) / 800) + 56;
    const pLcl = pHpa * Math.pow(tLclK / tK, 1 / KAPPA);
    return { p: pLcl, t: K2C(tLclK), tK: tLclK };
};

export interface Wind {
    u: number;
    v: number;
}

/** Meteorological direction (from) + speed -> u/v components. */
export const toUV = (speed: number, dirFromDeg: number): Wind => {
    const r = (dirFromDeg * Math.PI) / 180;
    return { u: -speed * Math.sin(r), v: -speed * Math.cos(r) };
};

/** u/v -> speed and meteorological direction (from), 0..360. */
export const toSpeedDir = (u: number, v: number): { speed: number; dir: number } => {
    const speed = Math.hypot(u, v);
    const dir = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;
    return { speed, dir };
};

export const addWind = (a: Wind, b: Wind): Wind => ({ u: a.u + b.u, v: a.v + b.v });
export const scaleWind = (a: Wind, k: number): Wind => ({ u: a.u * k, v: a.v * k });
export const subWind = (a: Wind, b: Wind): Wind => ({ u: a.u - b.u, v: a.v - b.v });
export const windLength = (a: Wind): number => Math.hypot(a.u, a.v);

/** Rotate a vector by -90° (to the right of its direction). */
export const rotateRight = (a: Wind): Wind => ({ u: a.v, v: -a.u });

export interface ProfileLevel {
    /** hPa */
    p: number;
    /** m AGL */
    z: number;
    /** °C */
    t: number;
    /** °C */
    td: number;
    /** % */
    rh: number;
    /** m/s */
    ws: number;
    /** deg (from) */
    wd: number;
    u: number;
    v: number;
}

/**
 * Linear interpolation of the wind profile at a given height.
 * `levels` must be sorted by ascending z. Clamps outside the profile.
 */
export const windAtHeight = (levels: ProfileLevel[], z: number): Wind => {
    if (levels.length === 0) {
        return { u: 0, v: 0 };
    }
    if (z <= levels[0].z) {
        return { u: levels[0].u, v: levels[0].v };
    }
    const last = levels[levels.length - 1];
    if (z >= last.z) {
        return { u: last.u, v: last.v };
    }
    let i = 0;
    while (i < levels.length - 1 && levels[i + 1].z < z) {
        i++;
    }
    const a = levels[i];
    const b = levels[i + 1];
    const span = b.z - a.z;
    const f = span > 0 ? (z - a.z) / span : 0;
    return { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f };
};

/** Pressure -> height (m AGL) by linear interpolation between profile levels. */
export const heightAtPressure = (levels: ProfileLevel[], pHpa: number): number => {
    if (levels.length === 0) {
        return 0;
    }
    // levels are sorted by ascending z, i.e. descending p
    if (pHpa >= levels[0].p) {
        return levels[0].z;
    }
    const top = levels[levels.length - 1];
    if (pHpa <= top.p) {
        return top.z;
    }
    for (let i = 0; i < levels.length - 1; i++) {
        const a = levels[i];
        const b = levels[i + 1];
        if (pHpa <= a.p && pHpa >= b.p) {
            const span = a.p - b.p;
            const f = span > 0 ? (a.p - pHpa) / span : 0;
            return a.z + (b.z - a.z) * f;
        }
    }
    return top.z;
};

/** Height-weighted mean wind between two heights. */
export const meanWind = (levels: ProfileLevel[], z0: number, z1: number): Wind => {
    const samples = 24;
    let sumU = 0;
    let sumV = 0;
    for (let i = 0; i <= samples; i++) {
        const z = z0 + ((z1 - z0) * i) / samples;
        const w = windAtHeight(levels, z);
        sumU += w.u;
        sumV += w.v;
    }
    return { u: sumU / (samples + 1), v: sumV / (samples + 1) };
};

/** Bulk shear vector V(z1) - V(z0). */
export const bulkShear = (levels: ProfileLevel[], z0: number, z1: number): Wind =>
    subWind(windAtHeight(levels, z1), windAtHeight(levels, z0));

/**
 * Storm-relative helicity (m^2/s^2) between two heights, discrete
 * Davies-Jones form. Positive for a clockwise (veering) hodograph.
 */
export const stormRelativeHelicity = (
    levels: ProfileLevel[],
    motion: Wind,
    z0: number,
    z1: number,
): number => {
    const samples = 60;
    let srh = 0;
    let prev: Wind | null = null;
    for (let i = 0; i <= samples; i++) {
        const z = z0 + ((z1 - z0) * i) / samples;
        const w = windAtHeight(levels, z);
        if (prev) {
            srh += (w.u - motion.u) * (prev.v - motion.v) - (prev.u - motion.u) * (w.v - motion.v);
        }
        prev = w;
    }
    return srh;
};

export interface BunkersMotion {
    /** Right mover */
    rm: Wind;
    /** Left mover */
    lm: Wind;
    /** 0-6 km mean wind */
    mean: Wind;
    /** 0-6 km shear vector */
    shear: Wind;
}

/**
 * Bunkers et al. (2000) supercell motion: 0-6 km mean wind plus/minus
 * 7.5 m/s perpendicular to the 0-6 km shear vector.
 */
export const bunkersMotion = (levels: ProfileLevel[]): BunkersMotion => {
    const mean = meanWind(levels, 0, 6000);
    const shear = bulkShear(levels, 0, 6000);
    const len = windLength(shear);
    if (len < 0.1) {
        return { rm: mean, lm: mean, mean, shear };
    }
    const perp = scaleWind(rotateRight(shear), 7.5 / len);
    return { rm: addWind(mean, perp), lm: subWind(mean, perp), mean, shear };
};

/**
 * Critical angle (Esterheld & Giuliano 2008): angle in degrees (0..180)
 * between the storm-relative inflow vector at the surface and the
 * surface-0.5 km shear vector.
 *
 * The inflow vector is `storm motion - surface wind`, matching MetPy's
 * `critical_angle`. Angles near 90 deg mean the low-level inflow is almost
 * perpendicular to the shear vector (streamwise vorticity).
 */
export const criticalAngle = (levels: ProfileLevel[], motion: Wind): number => {
    const low = bulkShear(levels, 0, 500);
    const surface = windAtHeight(levels, 0);
    const inflow = { u: motion.u - surface.u, v: motion.v - surface.v };

    const lowMag = Math.hypot(low.u, low.v);
    const inflowMag = Math.hypot(inflow.u, inflow.v);
    if (!(lowMag > 0.1) || !(inflowMag > 0.1)) {
        return NaN;
    }

    const cos = (low.u * inflow.u + low.v * inflow.v) / (lowMag * inflowMag);
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
};

export interface ParcelPoint {
    p: number;
    tK: number;
    w: number;
}

/**
 * Lift a surface parcel: dry adiabatically up to the LCL, then along the
 * moist adiabat, down to `pTop` hPa (default 100).
 */
export const liftParcel = (surface: ProfileLevel, pTop = 100, dp = 2): ParcelPoint[] => {
    const { p: p0, t: t0, td: td0 } = surface;
    const lclP = Math.max(Math.min(lcl(t0, td0, p0).p, p0), pTop);
    const theta0 = theta(C2K(t0), p0);
    const w0 = saturationMixingRatio(td0, p0);

    const points: ParcelPoint[] = [];

    for (let p = p0; p > lclP; p -= dp) {
        points.push({ p, tK: temperatureAtTheta(theta0, p), w: w0 });
    }

    let tK = temperatureAtTheta(theta0, lclP);
    for (let p = lclP; p >= pTop; p -= dp) {
        points.push({ p, tK, w: saturationMixingRatio(K2C(tK), p) });
        tK += moistLapseRate(tK, p) * -dp * 100;
    }

    return points;
};

export interface CapeCin {
    /** J/kg */
    cape: number;
    /** J/kg, positive number */
    cin: number;
    /** hPa, NaN when there is no LFC */
    lfc: number;
    /** hPa, NaN when there is no EL */
    el: number;
    /** hPa */
    lcl: number;
}

const parcelAt = (parcel: ParcelPoint[], pHpa: number): { tK: number; w: number } => {
    if (pHpa >= parcel[0].p) {
        return parcel[0];
    }
    const last = parcel[parcel.length - 1];
    if (pHpa <= last.p) {
        return last;
    }
    // parcel is sorted by descending pressure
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
    const span = a.p - b.p;
    const f = span > 0 ? (a.p - pHpa) / span : 0;
    return { tK: a.tK + (b.tK - a.tK) * f, w: a.w + (b.w - a.w) * f };
};

/**
 * Surface-based CAPE / CIN by integrating buoyancy over ln(p).
 * Uses virtual temperature so that moisture contributes correctly.
 */
/**
 * CAPE/CIN for an arbitrary parcel lifted from `levels[startIndex]`.
 * Levels below the origin are ignored (used for MUCAPE).
 */
export const capeCinForParcel = (
    levels: ProfileLevel[],
    parcel: ProfileLevel,
    startIndex = 0,
): CapeCin => {
    if (levels.length < 3) {
        return { cape: 0, cin: 0, lfc: NaN, el: NaN, lcl: NaN };
    }

    const index = Math.min(Math.max(startIndex, 0), levels.length - 1);
    const lifted = liftParcel(parcel, 100);
    const lclP = lcl(parcel.t, parcel.td, parcel.p).p;

    const buoyancy: number[] = levels.map((level, i) => {
        if (i < index) {
            return 0;
        }
        const p = parcelAt(lifted, level.p);
        const tvParcel = virtualTemperature(p.tK, p.w);
        const tvEnv = virtualTemperature(C2K(level.t), mixingRatioFromDewPoint(level.td, level.p));
        return tvParcel - tvEnv;
    });

    // LFC: first level above the LCL with positive buoyancy.
    let lfcIdx = -1;
    for (let i = index; i < levels.length; i++) {
        if (levels[i].p <= lclP && buoyancy[i] > 0.05) {
            lfcIdx = i;
            break;
        }
    }

    if (lfcIdx < 0) {
        return { cape: 0, cin: 0, lfc: NaN, el: NaN, lcl: lclP };
    }

    let elIdx = lfcIdx;
    for (let i = lfcIdx; i < levels.length; i++) {
        if (buoyancy[i] > 0.05) {
            elIdx = i;
        }
    }

    let cape = 0;
    let cin = 0;

    for (let i = index; i < levels.length - 1; i++) {
        const dLnP = Math.log(levels[i].p) - Math.log(levels[i + 1].p);
        const b = (buoyancy[i] + buoyancy[i + 1]) / 2;
        const contribution = RD * b * dLnP;

        if (i >= lfcIdx && i < elIdx) {
            cape += Math.max(contribution, 0);
        } else if (i < lfcIdx) {
            cin += Math.min(contribution, 0);
        }
    }

    return {
        cape,
        cin: Math.abs(cin),
        lfc: levels[lfcIdx].p,
        el: elIdx > lfcIdx ? levels[elIdx].p : NaN,
        lcl: lclP,
    };
};

/** Surface-based CAPE/CIN. */
export const capeCin = (levels: ProfileLevel[]): CapeCin =>
    levels.length > 0
        ? capeCinForParcel(levels, levels[0], 0)
        : { cape: 0, cin: 0, lfc: NaN, el: NaN, lcl: NaN };

/**
 * Equivalent potential temperature (K), Bolton-style approximation.
 * Only used to rank parcels, so a monotonic value is enough.
 */
export const equivalentPotentialTemperature = (tC: number, tdC: number, pHpa: number): number => {
    const parcelLcl = lcl(tC, tdC, pHpa);
    const th = theta(C2K(tC), pHpa);
    const r = mixingRatioFromDewPoint(tdC, pHpa);
    return th * Math.exp((latentHeat(parcelLcl.tK) * r) / (CPD * parcelLcl.tK));
};

/**
 * Wet-bulb temperature Tw (°C): the temperature a saturated parcel at the same
 * pressure would have with the same θe as the ambient air (adiabatic
 * saturation temperature). It lies between the dew point and the temperature.
 */
export const wetBulbTemperature = (tC: number, tdC: number, pHpa: number): number => {
    if (
        !Number.isFinite(tC) ||
        !Number.isFinite(tdC) ||
        !Number.isFinite(pHpa) ||
        pHpa <= 0
    ) {
        return NaN;
    }

    const target = equivalentPotentialTemperature(tC, tdC, pHpa);
    if (!Number.isFinite(target)) {
        return NaN;
    }

    let lo = -150;
    let hi = 80;
    for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        const value = equivalentPotentialTemperature(mid, mid, pHpa);
        if (value < target) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    return (lo + hi) / 2;
};

/**
 * Wet-bulb potential temperature θw (°C): descend from the wet-bulb state to
 * 1000 hPa along the same moist lapse rate used by `liftParcel`.
 */
export const wetBulbPotentialTemperature = (
    tC: number,
    tdC: number,
    pHpa: number,
): number => {
    const tw = wetBulbTemperature(tC, tdC, pHpa);
    if (!Number.isFinite(tw)) {
        return NaN;
    }

    let tK = C2K(tw);
    const dp = 2;

    if (pHpa < P_REF) {
        for (let p = pHpa; p < P_REF; p += dp) {
            const step = Math.min(dp, P_REF - p);
            tK += moistLapseRate(tK, p) * step * 100;
        }
    } else if (pHpa > P_REF) {
        for (let p = pHpa; p > P_REF; p -= dp) {
            const step = Math.min(dp, p - P_REF);
            tK -= moistLapseRate(tK, p) * step * 100;
        }
    }

    return K2C(tK);
};

/**
 * Most unstable parcel: highest theta-e among the *existing sounding levels*
 * in the lowest `maxZ` metres AGL (no dense height interpolation).
 */
export const mostUnstableParcel = (levels: ProfileLevel[], maxZ = 3000): ProfileLevel | null => {
    let best: ProfileLevel | null = null;
    let bestThetaE = Number.NEGATIVE_INFINITY;

    for (const level of levels) {
        if (level.z > maxZ || !Number.isFinite(level.t) || !Number.isFinite(level.td)) {
            continue;
        }
        const thetaE = equivalentPotentialTemperature(level.t, level.td, level.p);
        if (thetaE > bestThetaE) {
            bestThetaE = thetaE;
            best = level;
        }
    }

    return best;
};

/**
 * Mean-layer parcel: pressure-weighted mean potential temperature and mixing
 * ratio over the lowest `depthHpa`, lifted from the surface pressure.
 */
export const meanLayerParcel = (levels: ProfileLevel[], depthHpa = 100): ProfileLevel | null => {
    if (levels.length === 0) {
        return null;
    }

    const base = levels[0];
    const top = Math.max(base.p - depthHpa, levels[levels.length - 1].p);
    const layer = levels.filter(l => l.p >= top - 1e-6 && l.p <= base.p + 1e-6);

    if (layer.length < 2) {
        return base;
    }

    let sumTheta = 0;
    let sumQ = 0;
    let sumWeight = 0;

    for (let i = 0; i < layer.length - 1; i++) {
        const a = layer[i];
        const b = layer[i + 1];
        const weight = Math.abs(a.p - b.p);
        if (weight <= 0) {
            continue;
        }
        const thetaAvg = (theta(C2K(a.t), a.p) + theta(C2K(b.t), b.p)) / 2;
        const qAvg =
            (mixingRatioFromDewPoint(a.td, a.p) + mixingRatioFromDewPoint(b.td, b.p)) / 2;
        sumTheta += thetaAvg * weight;
        sumQ += qAvg * weight;
        sumWeight += weight;
    }

    if (sumWeight <= 0) {
        return base;
    }

    const thetaMean = sumTheta / sumWeight;
    const qMean = sumQ / sumWeight;
    const t = K2C(temperatureAtTheta(thetaMean, base.p));
    const e = (qMean * base.p * 100) / (EPS + qMean);
    const td = dewPointFromVapourPressure(e);

    return {
        ...base,
        z: 0,
        t,
        td,
        rh: relativeHumidity(t, td),
    };
};

export interface ParcelPathPoint {
    p: number;
    t: number;
}

export interface ParcelResult {
    kind: 'SB' | 'MU' | 'ML';
    originP: number;
    originT: number;
    originTd: number;
    cape: number;
    cin: number;
    lfc: number;
    el: number;
    lcl: number;
    path: ParcelPathPoint[];
}

/** SB / MU / ML parcels, ready for plotting and for the metrics table. */
export const computeParcels = (levels: ProfileLevel[]): ParcelResult[] => {
    if (levels.length < 3) {
        return [];
    }

    const sb = levels[0];
    const mu = mostUnstableParcel(levels) ?? sb;
    const ml = meanLayerParcel(levels) ?? sb;
    const muIndex = Math.max(0, levels.indexOf(mu));

    const build = (
        kind: ParcelResult['kind'],
        parcel: ProfileLevel,
        startIndex: number,
    ): ParcelResult => {
        const cc = capeCinForParcel(levels, parcel, startIndex);
        return {
            kind,
            originP: parcel.p,
            originT: parcel.t,
            originTd: parcel.td,
            cape: cc.cape,
            cin: cc.cin,
            lfc: cc.lfc,
            el: cc.el,
            lcl: cc.lcl,
            path: liftParcel(parcel, 100).map(pt => ({ p: pt.p, t: K2C(pt.tK) })),
        };
    };

    return [build('SB', sb, 0), build('MU', mu, muIndex), build('ML', ml, 0)];
};

export interface DerivedMetrics {
    cape: number;
    cin: number;
    lclP: number;
    lclZ: number;
    shear06: Wind;
    shear06Mag: number;
    shear01Mag: number;
    mean06: Wind;
    srh01: number;
    srh03: number;
    rm: Wind;
    lm: Wind;
    criticalAngle: number;
}

export const deriveMetrics = (levels: ProfileLevel[], motion: Wind): DerivedMetrics => {
    const cc = capeCin(levels);
    const shear06 = bulkShear(levels, 0, 6000);
    const bunkers = bunkersMotion(levels);

    return {
        cape: cc.cape,
        cin: cc.cin,
        lclP: cc.lcl,
        lclZ: heightAtPressure(levels, cc.lcl),
        shear06,
        shear06Mag: windLength(shear06),
        shear01Mag: windLength(bulkShear(levels, 0, 1000)),
        mean06: bunkers.mean,
        srh01: stormRelativeHelicity(levels, motion, 0, 1000),
        srh03: stormRelativeHelicity(levels, motion, 0, 3000),
        rm: bunkers.rm,
        lm: bunkers.lm,
        criticalAngle: criticalAngle(levels, motion),
    };
};

/** Standard atmosphere height (m ASL) of a pressure level, for chart labels. */
export const standardHeight = (pHpa: number): number =>
    44330 * (1 - Math.pow(pHpa / 1013.25, 0.1903));

/** Linear-in-log-pressure interpolation of the environmental dew point. */
export const dewPointAtPressure = (levels: ProfileLevel[], pHpa: number): number => {
    if (levels.length === 0) {
        return NaN;
    }
    if (pHpa >= levels[0].p) {
        return levels[0].td;
    }
    const last = levels[levels.length - 1];
    if (pHpa <= last.p) {
        return last.td;
    }
    for (let i = 0; i < levels.length - 1; i++) {
        const a = levels[i];
        const b = levels[i + 1];
        if (pHpa <= a.p && pHpa >= b.p) {
            const span = Math.log(a.p) - Math.log(b.p);
            const f = span > 0 ? (Math.log(a.p) - Math.log(pHpa)) / span : 0;
            return a.td + (b.td - a.td) * f;
        }
    }
    return last.td;
};

export interface CustomParcel {
    /** Pressure / temperature of the clicked starting point. */
    p: number;
    t: number;
    /** Environmental dew point at that pressure (defines the mixing ratio). */
    td: number;
    surfacePressure: number;
    surfaceT: number;
    surfaceTd: number;
    surfaceRh: number;
    lcl: number;
    /** Parcel ascent from the clicked point to the top of the chart. */
    path: ParcelPathPoint[];
    /** Dry adiabat from the clicked point down to the surface. */
    belowT: ParcelPathPoint[];
    /** Constant mixing ratio line from the surface up to the LCL. */
    mixLine: ParcelPathPoint[];
}

/**
 * Build a "what if" parcel from a clicked (p, T) point.
 *
 * Temperature comes from the click; the mixing ratio comes from the
 * environmental dew point at that pressure (the Td curve at that level).
 * Below the click the parcel is extended to the surface along a dry adiabat
 * (temperature) and a constant mixing ratio line (dew point).
 */
export const buildCustomParcel = (
    levels: ProfileLevel[],
    pPick: number,
    tPick: number,
): CustomParcel | null => {
    if (levels.length < 2 || !Number.isFinite(pPick) || !Number.isFinite(tPick)) {
        return null;
    }

    const surfacePressure = levels[0].p;
    if (!(surfacePressure > 0) || pPick > surfacePressure + 0.5 || pPick < 100 || pPick > 1100) {
        return null;
    }

    const tdEnv = dewPointAtPressure(levels, pPick);
    if (!Number.isFinite(tdEnv)) {
        return null;
    }
    // Never let the parcel start supersaturated.
    const td = Math.min(tdEnv, tPick - 0.05);

    const thetaK = theta(C2K(tPick), pPick);
    const w = saturationMixingRatio(td, pPick);

    const surfaceT = K2C(temperatureAtTheta(thetaK, surfacePressure));
    const eSurface = (w * surfacePressure * 100) / (EPS + w);
    const surfaceTd = dewPointFromVapourPressure(eSurface);
    const surfaceRh = relativeHumidity(surfaceT, surfaceTd);

    const parcel: ProfileLevel = {
        ...levels[0],
        p: pPick,
        z: heightAtPressure(levels, pPick),
        t: tPick,
        td,
        rh: relativeHumidity(tPick, td),
        ws: NaN,
        wd: NaN,
        u: NaN,
        v: NaN,
    };

    const path = liftParcel(parcel, 100).map(pt => ({ p: pt.p, t: K2C(pt.tK) }));
    const parcelLcl = lcl(tPick, td, pPick);

    const belowT: ParcelPathPoint[] = [];
    const steps = 40;

    for (let i = 0; i <= steps; i++) {
        const p = pPick + ((surfacePressure - pPick) * i) / steps;
        belowT.push({ p, t: K2C(temperatureAtTheta(thetaK, p)) });
    }

    // Constant mixing ratio line: from the surface dew point, through the
    // clicked level's dew point, all the way up to the LCL, where it meets the
    // parcel temperature curve (Td becomes equal to T).
    const mixLine: ParcelPathPoint[] = [];
    const mixTop = Number.isFinite(parcelLcl.p) && parcelLcl.p < pPick ? parcelLcl.p : pPick;

    for (let i = 0; i <= steps; i++) {
        const p = surfacePressure + ((mixTop - surfacePressure) * i) / steps;
        const e = (w * p * 100) / (EPS + w);
        mixLine.push({ p, t: dewPointFromVapourPressure(e) });
    }

    if (mixTop < pPick && mixLine.length > 0) {
        // Snap the top to the LCL so the line ends exactly on the parcel curve.
        mixLine[mixLine.length - 1] = { p: parcelLcl.p, t: parcelLcl.t };
    }

    return {
        p: pPick,
        t: tPick,
        td,
        surfacePressure,
        surfaceT,
        surfaceTd,
        surfaceRh,
        lcl: parcelLcl.p,
        path,
        belowT,
        mixLine,
    };
};

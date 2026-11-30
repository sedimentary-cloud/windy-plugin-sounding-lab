/**
 * Geometry for a T-ln(p) diagram. All functions return points in the
 * meteorological space (temperature °C, pressure hPa); mapping to pixels is
 * the component's job.
 */

import {
    dewPointFromVapourPressure,
    EPS,
    K2C,
    moistLapseRate,
    temperatureAtTheta,
} from './thermo';

export const P_BOTTOM = 1050;
export const P_TOP = 150;
/** Horizontal shift, in °C, of an isotherm across the full chart height. */
export const SKEW = 60.5;

export interface Point {
    t: number;
    p: number;
}

export interface SkewTransform {
    pBottom: number;
    pTop: number;
    skew: number;
    /** 0 at the bottom of the chart, 1 at the top */
    yNorm: (p: number) => number;
    /** Pseudo-temperature coordinate, before mapping to pixels */
    xOf: (tC: number, p: number) => number;
    domainX: [number, number];
}

export const makeTransform = (
    pBottom = P_BOTTOM,
    pTop = P_TOP,
    skew = SKEW,
): SkewTransform => {
    const lnSpan = Math.log(pBottom / pTop);
    const yNorm = (p: number) => Math.log(pBottom / p) / lnSpan;
    const xOf = (tC: number, p: number) => tC + skew * yNorm(p);
    // Bottom axis spans -40…40 °C.
    return { pBottom, pTop, skew, yNorm, xOf, domainX: [-40, 40] };
};

export const PRESSURE_TICKS = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150];
export const TEMPERATURE_TICKS = [-80, -70, -60, -50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50];

const sample = (pBottom: number, pTop: number, step: number, tOf: (p: number) => number): Point[] => {
    const points: Point[] = [];
    for (let p = pBottom; p >= pTop; p -= step) {
        const t = tOf(p);
        if (Number.isFinite(t)) {
            points.push({ t, p });
        }
    }
    return points;
};

export const isotherms = (pBottom: number, pTop: number): Point[][] =>
    TEMPERATURE_TICKS.map(t => sample(pBottom, pTop, 25, () => t));

export const dryAdiabats = (pBottom: number, pTop: number): Point[][] => {
    const lines: Point[][] = [];
    for (let thetaK = 250; thetaK <= 460; thetaK += 10) {
        lines.push(sample(pBottom, pTop, 25, p => K2C(temperatureAtTheta(thetaK, p))));
    }
    return lines;
};

export const moistAdiabats = (pBottom: number, pTop: number): Point[][] => {
    const lines: Point[][] = [];
    for (let startC = -30; startC <= 40; startC += 5) {
        const points: Point[] = [];
        let tK = startC + 273.15;
        for (let p = pBottom; p >= pTop; p -= 10) {
            points.push({ t: K2C(tK), p });
            tK += moistLapseRate(tK, p) * -10 * 100;
            if (tK < 150) {
                break;
            }
        }
        lines.push(points);
    }
    return lines;
};

export const mixingRatioLines = (pBottom: number, pTop: number): Point[][] => {
    const lines: Point[][] = [];
    for (const grams of [0.4, 1, 2, 4, 8, 12, 16, 20]) {
        const w = grams / 1000;
        lines.push(
            sample(pBottom, pTop, 25, p => {
                const e = (w * p * 100) / (EPS + w);
                return dewPointFromVapourPressure(e);
            }),
        );
    }
    return lines;
};

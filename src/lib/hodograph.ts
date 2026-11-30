/**
 * Ring grid for the hodograph: pick a "nice" step so that the outer ring is a
 * round number just above the strongest wind, with roughly `targetRings`
 * circles.
 */

export const RING_STEPS = [1, 2, 5, 10, 20, 25, 50, 100];

export const chooseRingStep = (max: number, targetRings = 4): number => {
    const target = Math.max(max, 0.1) / targetRings;
    return RING_STEPS.find(step => step >= target) ?? RING_STEPS[RING_STEPS.length - 1];
};

/** Smallest multiple of `step` that contains `max`, with at least two rings. */
export const ringMaximum = (max: number, step: number): number =>
    Math.max(step * 2, Math.ceil(max / step) * step);

export interface HodographPoint {
    u: number;
    v: number;
}

export interface HodographView {
    /** Screen position of the (u, v) origin is derived from cu/cv. */
    cu: number;
    cv: number;
    scale: number;
}

/**
 * Fit the plotted vectors into a circle of radius `radius`.
 *
 * The view centres on the data (plus the true origin, so the speed rings stay
 * meaningful) and `padding` < 1 zooms the trace up; 0.72 leaves ~40% margin.
 */
export const fitHodographView = (
    points: HodographPoint[],
    radius: number,
    minSpan = 8,
    padding = 0.72,
): HodographView => {
    const finite = points.filter(p => Number.isFinite(p.u) && Number.isFinite(p.v));

    if (finite.length === 0) {
        return { cu: 0, cv: 0, scale: radius / (minSpan * padding) };
    }

    let minU = Number.POSITIVE_INFINITY;
    let maxU = Number.NEGATIVE_INFINITY;
    let minV = Number.POSITIVE_INFINITY;
    let maxV = Number.NEGATIVE_INFINITY;

    for (const p of finite) {
        minU = Math.min(minU, p.u);
        maxU = Math.max(maxU, p.u);
        minV = Math.min(minV, p.v);
        maxV = Math.max(maxV, p.v);
    }

    const span = Math.max(maxU - minU, maxV - minV, minSpan);

    return {
        cu: (minU + maxU) / 2,
        cv: (minV + maxV) / 2,
        scale: radius / (span * padding),
    };
};

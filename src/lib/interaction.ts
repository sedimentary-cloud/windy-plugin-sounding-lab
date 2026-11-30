/**
 * Small helpers for proximity-based hover readouts.
 */

import type { ProfileLevel } from './thermo';

/**
 * Closest sounding level by pressure (logarithmic distance). The result is a
 * real level — no interpolation to the cursor's exact pressure.
 */
export const nearestLevelByPressure = (
    levels: ProfileLevel[],
    pHpa: number,
): ProfileLevel | null => {
    if (!Number.isFinite(pHpa) || pHpa <= 0) {
        return null;
    }

    let best: ProfileLevel | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    const target = Math.log(pHpa);

    for (const level of levels) {
        if (!Number.isFinite(level.p) || level.p <= 0) {
            continue;
        }
        const distance = Math.abs(Math.log(level.p) - target);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = level;
        }
    }

    return best;
};

/**
 * Index of the closest point within `maxDistance` px, or -1 when nothing is
 * close enough.
 */
export const nearestPointIndex = (
    points: { x: number; y: number }[],
    x: number,
    y: number,
    maxDistance: number,
): number => {
    let best = -1;
    let bestDistance = maxDistance;

    for (let i = 0; i < points.length; i++) {
        const distance = Math.hypot(points[i].x - x, points[i].y - y);
        if (distance <= bestDistance) {
            bestDistance = distance;
            best = i;
        }
    }

    return best;
};

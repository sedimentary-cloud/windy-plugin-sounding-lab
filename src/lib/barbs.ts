/**
 * Wind barb geometry (pure, DOM-free, testable).
 *
 * Convention: Chinese synoptic charts — full barb 4 m/s, half barb 2 m/s,
 * triangle 20 m/s. For the 5 m/s variant set FULL = 5, HALF = 2.5, FLAG = 25.
 *
 * Screen coordinates: +x east, +y south. The staff points toward the direction
 * the wind comes FROM. In the Northern Hemisphere the barbs are on the right
 * hand side when looking from the station toward the source.
 */

export const BARB_FULL = 4;
export const BARB_HALF = 2;
export const BARB_FLAG = 20;

const FEATHER = 7.5;
const HALF_FEATHER = 4;
const STAFF_BASE = 18;
const STAFF_MAX = 34;
// Element spacing is deliberately tight (~35% less than the old 5/7 px) so a
// 100 m/s jet (five 20 m/s flags) still fits on the staff instead of spilling
// past the anchor.
const SPACING = 3.25;
const FLAG_SPACING = 4.5;
const FLAG_BASE = 4.5;

export interface BarbPoint {
    x: number;
    y: number;
}

export interface BarbGeometry {
    /** SVG path data; empty for calm wind. */
    d: string;
    /** Wind rounded to zero: draw a circle instead. */
    calm: boolean;
    /** All vertices, useful for bounds tests. */
    points: BarbPoint[];
    elements: { flags: number; fulls: number; halves: number };
    /** Length of the staff in px, along the wind-source direction. */
    staff: number;
}

export const buildBarb = (x: number, y: number, dir: number, speed: number): BarbGeometry => {
    const rounded = Math.round(speed / BARB_HALF) * BARB_HALF;

    if (!(rounded >= BARB_HALF)) {
        return {
            d: '',
            calm: true,
            points: [{ x, y }],
            elements: { flags: 0, fulls: 0, halves: 0 },
            staff: 0,
        };
    }

    const rad = (dir * Math.PI) / 180;
    const ux = Math.sin(rad); // toward the source, east component
    const uy = -Math.cos(rad); // toward the source, south component
    const fx = Math.cos(rad); // barb side, east component
    const fy = Math.sin(rad); // barb side, south component

    let rest = rounded;
    const flags = Math.floor(rest / BARB_FLAG);
    rest -= flags * BARB_FLAG;
    const fulls = Math.floor(rest / BARB_FULL);
    rest -= fulls * BARB_FULL;
    const halves = rest >= BARB_HALF ? 1 : 0;

    // Grow the staff so every element fits on it; never let a flag hang past
    // the anchor (that is what used to get clipped at the chart edge).
    const required = flags * FLAG_SPACING + (fulls + halves) * SPACING;
    const staff = Math.min(STAFF_MAX, Math.max(STAFF_BASE, required + 3));
    const tip: BarbPoint = { x: x + ux * staff, y: y + uy * staff };

    const at = (d: number): BarbPoint => ({ x: tip.x - ux * d, y: tip.y - uy * d });
    const feather = (p: BarbPoint, len: number): BarbPoint => ({
        x: p.x + fx * len,
        y: p.y + fy * len,
    });
    const xy = (p: BarbPoint) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

    const points: BarbPoint[] = [{ x, y }, tip];
    const parts = [`M${xy({ x, y })}L${xy(tip)}`];
    let cursor = 0;

    for (let i = 0; i < flags; i++) {
        const a = at(cursor);
        const b = at(cursor + FLAG_BASE);
        const q = feather(a, FEATHER);
        parts.push(`M${xy(a)}L${xy(q)}L${xy(b)}Z`);
        points.push(a, q, b);
        cursor += FLAG_SPACING;
    }

    for (let i = 0; i < fulls; i++) {
        const a = at(cursor);
        const q = feather(a, FEATHER);
        parts.push(`M${xy(a)}L${xy(q)}`);
        points.push(a, q);
        cursor += SPACING;
    }

    for (let i = 0; i < halves; i++) {
        const a = at(cursor);
        const q = feather(a, HALF_FEATHER);
        parts.push(`M${xy(a)}L${xy(q)}`);
        points.push(a, q);
        cursor += SPACING;
    }

    return {
        d: parts.join(' '),
        calm: false,
        points,
        elements: { flags, fulls, halves },
        staff,
    };
};

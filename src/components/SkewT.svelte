<script lang="ts">
    import {
        dryAdiabats,
        isotherms,
        makeTransform,
        mixingRatioLines,
        moistAdiabats,
        P_BOTTOM,
        P_TOP,
        PRESSURE_TICKS,
        TEMPERATURE_TICKS,
    } from '../lib/skewt';
    import { buildBarb } from '../lib/barbs';
    import { nearestLevelByPressure } from '../lib/interaction';
    import { heightAtPressure, standardHeight } from '../lib/thermo';

    import type { Profile } from '../lib/profile';
    import { onDestroy } from 'svelte';

    import {
        wetBulbTemperature,
        type CustomParcel,
        type ParcelResult,
        type ProfileLevel,
    } from '../lib/thermo';

    export let profile: Profile;
    export let lclP: number | undefined = undefined;
    export let parcels: ParcelResult[] = [];
    export let visible: Record<'SB' | 'MU' | 'ML', boolean> = { SB: true, MU: true, ML: true };
    export let customParcel: CustomParcel | null = null;
    export let onpick: ((pick: { p: number; t: number }) => void) | undefined = undefined;

    let svgEl: SVGSVGElement;
    let hover: { x: number; y: number; level: ProfileLevel } | null = null;
    // Touch has no hover: a tap pins the nearest level readout until the next tap.
    let pinnedHover: { x: number; y: number; level: ProfileLevel } | null = null;
    let pressTimer: ReturnType<typeof setTimeout> | null = null;
    let pressOrigin: { x: number; y: number } | null = null;
    let longPressFired = false;

    $: activeHover = pinnedHover ?? hover;

    // Portrait chart with a wind-barb column on the right.
    const VIEW_W = 600;
    const VIEW_H = 760;
    // 44 px at the top keeps a 150 hPa barb (34 px staff + feathers) inside
    // the canvas; 60 px at the bottom leaves room for the temperature labels.
    const M = { top: 44, bottom: 60, left: 12 };
    const PLOT_RIGHT = 470;
    const BARB_X = 506;
    const LABEL_X = 548;
    const CLIP_ID = 'skewt-plot-clip';

    // Pressure levels that get text labels (grid lines are still drawn for all).
    const LABELED_PRESSURES = [1000, 850, 700, 500, 300, 200, 150];

    // Barbs are laid out in the column right of the plot; dense levels are
    // thinned so the staffs do not overlap.
    const BARB_MIN_GAP = 18;

    const tf = makeTransform();
    const plotW = PLOT_RIGHT - M.left;
    const plotH = VIEW_H - M.top - M.bottom;

    const sx = (v: number) =>
        M.left + ((v - tf.domainX[0]) / (tf.domainX[1] - tf.domainX[0])) * plotW;
    const sy = (v: number) => VIEW_H - M.bottom - v * plotH;

    const px = (t: number, p: number) => sx(tf.xOf(t, p));
    const py = (p: number) => sy(tf.yNorm(p));

    const toPath = (points: { t: number; p: number }[]): string =>
        points
            .map(
                (pt, i) =>
                    `${i === 0 ? 'M' : 'L'}${px(pt.t, pt.p).toFixed(1)},${py(pt.p).toFixed(1)}`,
            )
            .join(' ');

    // Static background, computed once per plugin instance.
    const bg = {
        isotherms: isotherms(P_BOTTOM, P_TOP).map(toPath),
        dry: dryAdiabats(P_BOTTOM, P_TOP).map(toPath),
        moist: moistAdiabats(P_BOTTOM, P_TOP).map(toPath),
        mixing: mixingRatioLines(P_BOTTOM, P_TOP).map(toPath),
    };

    $: hasProfile = (profile?.levels?.length ?? 0) > 1;

    // Height labels use the real geopotential height of this sounding; the
    // standard atmosphere is only a fallback when there is no data yet.
    $: pressureTicks = PRESSURE_TICKS.map(p => {
        const z = hasProfile ? heightAtPressure(profile.levels, p) : standardHeight(p);
        return { p, y: py(p), height: `${(z / 1000).toFixed(2)}k` };
    });

    $: pressureLabels = pressureTicks.filter(t => LABELED_PRESSURES.includes(t.p));

    const localPoint = (event: MouseEvent | PointerEvent) => {
        const rect = svgEl.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
            y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
        };
    };

    const insidePlot = (x: number, y: number): boolean =>
        x >= M.left && x <= PLOT_RIGHT && y >= M.top && y <= VIEW_H - M.bottom;

    /** Snap to the real sounding level closest to the pointer's pressure. */
    const levelAt = (x: number, y: number): ProfileLevel | null => {
        if (!hasProfile || !insidePlot(x, y)) {
            return null;
        }
        const plotBottom = VIEW_H - M.bottom;
        const yNorm = (plotBottom - y) / plotH;
        const pHpa = P_BOTTOM * Math.exp(-yNorm * Math.log(P_BOTTOM / P_TOP));
        return nearestLevelByPressure(profile.levels, pHpa);
    };

    const pinAt = (x: number, y: number) => {
        const level = levelAt(x, y);
        pinnedHover = level ? { x, y, level } : null;
    };

    const pinAtEvent = (event: PointerEvent) => {
        if (!svgEl) {
            return;
        }
        const { x, y } = localPoint(event);
        pinAt(x, y);
    };

    /** A starting (pressure, temperature) for a custom parcel. */
    const parcelAt = (x: number, y: number): { p: number; t: number } | null => {
        if (!hasProfile || !insidePlot(x, y)) {
            return null;
        }

        const plotBottom = VIEW_H - M.bottom;
        const yNorm = (plotBottom - y) / plotH;
        const pHpa = P_BOTTOM * Math.exp(-yNorm * Math.log(P_BOTTOM / P_TOP));

        // Below the station there is no ground to extrapolate to.
        if (profile.levels.length > 0 && pHpa > profile.levels[0].p + 0.5) {
            return null;
        }

        const xNorm = tf.domainX[0] + ((x - M.left) / plotW) * (tf.domainX[1] - tf.domainX[0]);
        return { p: pHpa, t: xNorm - tf.skew * yNorm };
    };

    /** Mouse/pen hover only; touch gets a pinned readout instead. */
    const onHover = (event: PointerEvent) => {
        if (event.pointerType === 'touch' || !hasProfile || !svgEl) {
            return;
        }
        pinnedHover = null;
        const { x, y } = localPoint(event);
        const level = levelAt(x, y);
        hover = level ? { x, y, level } : null;
    };

    const clearPress = () => {
        if (pressTimer !== null) {
            clearTimeout(pressTimer);
        }
        pressTimer = null;
        pressOrigin = null;
    };

    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType !== 'touch' || !hasProfile || !svgEl) {
            return;
        }
        const { x, y } = localPoint(event);
        if (!insidePlot(x, y)) {
            pinnedHover = null;
            return;
        }

        pressOrigin = { x, y };
        longPressFired = false;
        pressTimer = setTimeout(() => {
            pressTimer = null;
            longPressFired = true;
            const pick = parcelAt(x, y);
            if (pick) {
                onpick?.(pick);
            }
            pinAt(x, y);
        }, 550);
    };

    const onPointerMove = (event: PointerEvent) => {
        if (event.pointerType !== 'touch') {
            onHover(event);
            return;
        }
        if (pressTimer !== null && pressOrigin) {
            const { x, y } = localPoint(event);
            if (Math.hypot(x - pressOrigin.x, y - pressOrigin.y) > 8) {
                clearPress();
            }
        }
    };

    const onPointerUp = (event: PointerEvent) => {
        if (event.pointerType === 'touch') {
            const { x, y } = localPoint(event);
            const moved =
                pressOrigin !== null &&
                Math.hypot(x - pressOrigin.x, y - pressOrigin.y) > 8;

            if (pressTimer !== null) {
                clearPress();
                if (!moved && !longPressFired) {
                    pinAtEvent(event);
                }
            } else {
                longPressFired = false;
            }
            return;
        }

        if (event.button !== 0 || !svgEl) {
            return;
        }
        const { x, y } = localPoint(event);
        const pick = parcelAt(x, y);
        if (pick) {
            onpick?.(pick);
        }
    };

    const onPointerLeave = () => {
        clearPress();
        hover = null;
    };

    const onPointerCancel = () => {
        clearPress();
        longPressFired = false;
    };

    let lastProfile: unknown = null;
    $: if (profile !== lastProfile) {
        lastProfile = profile;
        hover = null;
        pinnedHover = null;
        clearPress();
    }

    onDestroy(clearPress);

    const temperatureTicks = TEMPERATURE_TICKS.filter(t => t >= -40 && t <= 40).map(t => ({
        t,
        x: px(t, P_BOTTOM),
        // Keep the edge labels inside the chart.
        anchor: t === 40 ? 'end' : t === -40 ? 'start' : 'middle',
    }));

    $: levels = profile?.levels ?? [];
    $: tPath = toPath(levels.map(l => ({ t: l.t, p: l.p })));
    $: tdPath = toPath(levels.map(l => ({ t: l.td, p: l.p })));
    $: twPath = toPath(
        levels
            .map(l => ({ p: l.p, t: wetBulbTemperature(l.t, l.td, l.p) }))
            .filter(pt => Number.isFinite(pt.t)),
    );
    $: areaPath =
        levels.length > 1
            ? `${tPath} ${levels
                  .slice()
                  .reverse()
                  .map(l => `L${px(l.td, l.p).toFixed(1)},${py(l.p).toFixed(1)}`)
                  .join(' ')} Z`
            : '';
    $: lclY = lclP && Number.isFinite(lclP) ? py(lclP) : null;

    // Dense model levels near the surface would overlap, so keep the lowest
    // level of each cluster and drop the rest.
    $: barbs = (() => {
        const out: { p: number; y: number; d: string; calm: boolean }[] = [];
        let lastY = Number.POSITIVE_INFINITY;

        for (const level of levels) {
            if (!Number.isFinite(level.ws) || !Number.isFinite(level.wd)) {
                continue;
            }
            const y = py(level.p);
            if (!Number.isFinite(y) || lastY - y < BARB_MIN_GAP) {
                continue;
            }
            const geom = buildBarb(BARB_X, y, level.wd, level.ws);
            out.push({ p: level.p, y, d: geom.d, calm: geom.calm });
            lastY = y;
        }

        return out;
    })();
</script>

<svg
    bind:this={svgEl}
    viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
    class="chart"
    role="img"
    aria-label="Skew-T diagram"
    on:pointerdown={onPointerDown}
    on:pointermove={onPointerMove}
    on:pointerup={onPointerUp}
    on:pointercancel={onPointerCancel}
    on:pointerleave={onPointerLeave}
>
    <defs>
        <clipPath id={CLIP_ID}>
            <rect x={M.left} y={M.top} width={plotW} height={plotH} />
        </clipPath>
    </defs>

    <rect x="0" y="0" width={VIEW_W} height={VIEW_H} fill="transparent" />

    <!-- Everything that belongs to the plot stays inside the plot rectangle. -->
    <g clip-path={`url(#${CLIP_ID})`}>
        <g>
            {#each bg.mixing as d}<path {d} class="mixing" />{/each}
            {#each bg.dry as d}<path {d} class="dry" />{/each}
            {#each bg.moist as d}<path {d} class="moist" />{/each}
            {#each bg.isotherms as d}<path {d} class="isotherm" />{/each}
        </g>

        <g class="grid">
            {#each pressureTicks as tick}
                <line x1={M.left} x2={PLOT_RIGHT} y1={tick.y} y2={tick.y} />
            {/each}
        </g>

        {#if areaPath}<path d={areaPath} class="area" />{/if}
        {#if tdPath}<path d={tdPath} class="dewpoint" />{/if}
        {#if tPath}<path d={tPath} class="temperature" />{/if}
        {#if twPath}<path d={twPath} class="wet-bulb" />{/if}

        <g class="parcels">
            {#each parcels.filter(p => visible[p.kind]) as parcel}
                <path d={toPath(parcel.path)} class={`parcel parcel-${parcel.kind}`} />
            {/each}
            {#each parcels.filter(p => p.kind === 'MU' && visible.MU) as parcel}
                <circle
                    cx={px(parcel.originT, parcel.originP)}
                    cy={py(parcel.originP)}
                    r="2.2"
                    class="parcel-origin"
                />
            {/each}
        </g>

        {#if customParcel}
            <path d={toPath(customParcel.path)} class="custom-curve" />
            <path d={toPath(customParcel.belowT)} class="custom-dry" />
            <path d={toPath(customParcel.mixLine)} class="custom-mix" />
            <circle
                cx={px(customParcel.t, customParcel.p)}
                cy={py(customParcel.p)}
                r="3"
                class="custom-start"
            />
            <circle
                cx={px(customParcel.surfaceT, customParcel.surfacePressure)}
                cy={py(customParcel.surfacePressure)}
                r="2.8"
                class="custom-surface"
            />
            <circle
                cx={px(customParcel.surfaceTd, customParcel.surfacePressure)}
                cy={py(customParcel.surfacePressure)}
                r="2.8"
                class="custom-surface dew"
            />
        {/if}

        {#if activeHover}
            <line
                x1={M.left}
                x2={PLOT_RIGHT}
                y1={py(activeHover.level.p)}
                y2={py(activeHover.level.p)}
                class="hover-line"
            />
            <circle
                cx={px(activeHover.level.t, activeHover.level.p)}
                cy={py(activeHover.level.p)}
                r="3.5"
                class="hover-dot temp"
            />
            <circle
                cx={px(activeHover.level.td, activeHover.level.p)}
                cy={py(activeHover.level.p)}
                r="3.5"
                class="hover-dot dew"
            />
        {/if}

        {#if lclY !== null}
            <line x1={M.left} x2={PLOT_RIGHT} y1={lclY} y2={lclY} class="lcl" />
            <text x={M.left + 4} y={lclY - 4} class="lcl-label">LCL</text>
        {/if}
    </g>

    <g class="axis">
        {#each pressureLabels as tick}
            <text x={LABEL_X} y={tick.y + 4} class="p-label">{tick.p}</text>
            <text x={LABEL_X} y={tick.y + 20} class="h-label">{tick.height}</text>
        {/each}
        {#each temperatureTicks as tick}
            <text x={tick.x} y={VIEW_H - 30} class="t-label" text-anchor={tick.anchor}>
                {tick.t}
            </text>
        {/each}
    </g>

    <g class="barbs">
        {#each barbs as barb}
            {#if barb.calm}
                <circle cx={BARB_X} cy={barb.y} r="2.4" class="calm" />
            {:else}
                <path d={barb.d} />
            {/if}
        {/each}
    </g>

    <text x={M.left} y={20} class="axis-title">Skew-T · T-ln(p)</text>

    {#if activeHover}
        {@const l = activeHover.level}
        {@const boxW = 250}
        {@const boxH = 46}
        {@const bx = Math.min(Math.max(activeHover.x + 14, M.left + 4), PLOT_RIGHT - boxW - 4)}
        {@const by = Math.min(Math.max(activeHover.y - boxH - 10, M.top + 4), VIEW_H - M.bottom - boxH - 4)}
        <g class="tooltip" pointer-events="none">
            <rect x={bx} y={by} width={boxW} height={boxH} rx="4" />
            <text x={bx + 8} y={by + 17} class="tip-main">
                {`${l.p.toFixed(0)} hPa · ${(l.z / 1000).toFixed(2)} km`}
            </text>
            <text x={bx + 8} y={by + 35} class="tip-sub">
                {`T ${l.t.toFixed(1)}°  Td ${l.td.toFixed(1)}°  RH ${
                    Number.isFinite(l.rh) ? l.rh.toFixed(0) : '–'
                }%`}
            </text>
        </g>
    {/if}
</svg>

<style>
    .chart {
        width: 100%;
        height: auto;
        display: block;
        background: #1c1f24;
        border-radius: 6px;
        touch-action: manipulation;
        user-select: none;
        -webkit-touch-callout: none;
    }

    path {
        fill: none;
        stroke-linecap: round;
    }

    .isotherm {
        stroke: rgba(255, 255, 255, 0.13);
        stroke-width: 0.8;
        stroke-dasharray: 4 4;
    }
    .dry {
        stroke: rgba(120, 170, 255, 0.16);
        stroke-width: 0.8;
    }
    .moist {
        stroke: rgba(255, 150, 90, 0.18);
        stroke-width: 0.8;
    }
    .mixing {
        stroke: rgba(110, 220, 175, 0.2);
        stroke-width: 0.8;
        stroke-dasharray: 1 4;
    }

    .grid line {
        stroke: rgba(255, 255, 255, 0.09);
        stroke-width: 0.8;
    }

    text {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        fill: #98a2b3;
    }
    .p-label {
        font-size: 13.5px;
        fill: #cfd6e1;
    }
    .h-label {
        font-size: 12px;
        opacity: 0.55;
    }
    .t-label {
        font-size: 13.5px;
    }
    .axis-title {
        font-size: 13.5px;
        opacity: 0.5;
    }

    .temperature {
        stroke: #ff6b5b;
        stroke-width: 2;
    }
    .dewpoint {
        stroke: #4fc3f7;
        stroke-width: 2;
    }
    .wet-bulb {
        stroke: #9aa0a6;
        stroke-width: 1.2;
        stroke-dasharray: 4 4;
        opacity: 0.85;
    }
    .area {
        fill: rgba(255, 107, 91, 0.12);
        stroke: none;
    }

    .parcel {
        fill: none;
        stroke-width: 1.4;
        opacity: 0.95;
    }
    .parcel-SB {
        stroke: #ffb84d;
    }
    .parcel-MU {
        stroke: #d17bff;
        stroke-dasharray: 6 3;
    }
    .parcel-ML {
        stroke: #7ee787;
        stroke-dasharray: 2 3;
    }
    .parcel-origin {
        fill: #d17bff;
    }

    .barbs path {
        stroke: #cfd6e1;
        stroke-width: 1.1;
        stroke-linejoin: round;
    }
    .barbs .calm {
        fill: none;
        stroke: #cfd6e1;
        stroke-width: 1.1;
    }

    .custom-curve {
        stroke: #ffffff;
        stroke-width: 1.6;
    }
    .custom-dry {
        stroke: rgba(255, 255, 255, 0.55);
        stroke-width: 0.9;
        stroke-dasharray: 5 3;
    }
    .custom-mix {
        stroke: rgba(140, 220, 255, 0.8);
        stroke-width: 0.9;
        stroke-dasharray: 2 3;
    }
    .custom-start {
        fill: #ffffff;
    }
    .custom-surface {
        fill: #ffffff;
    }
    .custom-surface.dew {
        fill: #8fdcff;
    }

    .hover-line {
        stroke: rgba(255, 255, 255, 0.3);
        stroke-width: 0.8;
        stroke-dasharray: 3 3;
    }
    .hover-dot.temp {
        fill: #ff6b5b;
    }
    .hover-dot.dew {
        fill: #4fc3f7;
    }

    .tooltip rect {
        fill: rgba(16, 18, 22, 0.94);
        stroke: rgba(255, 255, 255, 0.18);
        stroke-width: 0.8;
    }
    .tooltip text {
        font-size: 12px;
    }
    .tip-main {
        fill: #e6e9ef;
    }
    .tip-sub {
        fill: #b8c2d0;
    }

    .lcl {
        stroke: rgba(255, 255, 255, 0.45);
        stroke-width: 0.8;
        stroke-dasharray: 3 3;
    }
    .lcl-label {
        font-size: 12px;
        fill: #e6e9ef;
    }
</style>

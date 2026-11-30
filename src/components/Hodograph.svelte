<script lang="ts">
    import { chooseRingStep, fitHodographView, ringMaximum } from '../lib/hodograph';
    import { nearestPointIndex } from '../lib/interaction';
    import { toSpeedDir, windAtHeight, type ProfileLevel, type Wind } from '../lib/thermo';

    export let levels: ProfileLevel[] = [];
    export let motion: Wind = { u: 0, v: 0 };
    export let rm: Wind | null = null;
    export let lm: Wind | null = null;
    export let formatSpeed: (mps: number) => string = v => `${v.toFixed(0)} m/s`;
    export let speedUnit = 'm/s';
    export let onmotionchange: ((w: Wind) => void) | undefined = undefined;

    const VIEW_W = 420;
    const VIEW_H = 420;
    const CX = VIEW_W / 2;
    const CY = VIEW_H / 2;
    const R = 172;
    // Spokes start at the (possibly off-centre) origin, so they must be long
    // enough to cross the whole clipped circle; anything beyond is clipped.
    const SPOKE_LEN = R * 2.2;

    const MARKERS = [500, 1000, 3000, 6000, 9000, 12000];
    const CLIP_ID = 'hodo-plot-clip';
    const GRADIENT_ID = 'hodo-height-gradient';
    const LEGEND_STOPS = [0, 3000, 6000, 9000, 12000];

    let svgEl: SVGSVGElement;
    let dragging = false;
    type HoverState = {
        x: number;
        y: number;
        sample: { z: number; u: number; v: number; x: number; y: number };
    };

    let hover: HoverState | null = null;
    // Touch has no hover: tapping the trace pins the nearest sample readout.
    let pinnedHover: HoverState | null = null;
    $: activeHover = pinnedHover ?? hover;

    const heightColor = (z: number): string =>
        `hsl(${205 - 205 * (z / 12000)}, 85%, 62%)`;

    $: topZ = levels.length > 0 ? levels[levels.length - 1].z : 0;
    $: sampleTop = Math.min(12000, Math.max(500, topZ));
    $: samples = Array.from({ length: Math.round(sampleTop / 250) + 1 }, (_, i) => {
        const z = i * 250;
        const w = windAtHeight(levels, z);
        return { z, u: w.u, v: w.v };
    });

    $: markerWinds = MARKERS.filter(z => z <= topZ + 50).map(z => {
        const w = windAtHeight(levels, z);
        return { z, u: w.u, v: w.v };
    });

    // Fit the view to the data, including the true origin so that the speed
    // rings stay anchored to (0, 0) and remain readable.
    $: view = fitHodographView(
        [
            ...samples.map(s => ({ u: s.u, v: s.v })),
            ...markerWinds.map(m => ({ u: m.u, v: m.v })),
            { u: 0, v: 0 },
            ...(rm ? [rm] : []),
            ...(lm ? [lm] : []),
        ],
        R,
    );

    $: originPt = {
        x: CX + (0 - view.cu) * view.scale,
        y: CY - (0 - view.cv) * view.scale,
    };

    $: originVisible = Math.hypot(originPt.x - CX, originPt.y - CY) < R - 10;

    $: trace = samples.map(s => ({
        z: s.z,
        u: s.u,
        v: s.v,
        x: CX + (s.u - view.cu) * view.scale,
        y: CY - (s.v - view.cv) * view.scale,
    }));

    $: segments = trace.slice(0, -1).map((a, i) => {
        const b = trace[i + 1];
        return {
            d: `M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)}`,
            color: heightColor((a.z + b.z) / 2),
        };
    });

    $: markers = markerWinds.map(m => ({
        z: m.z,
        x: CX + (m.u - view.cu) * view.scale,
        y: CY - (m.v - view.cv) * view.scale,
        color: heightColor(m.z),
    }));

    $: sfc = windAtHeight(levels, 0);
    $: v6 = windAtHeight(levels, 6000);

    $: shear = {
        x1: CX + (sfc.u - view.cu) * view.scale,
        y1: CY - (sfc.v - view.cv) * view.scale,
        x2: CX + (v6.u - view.cu) * view.scale,
        y2: CY - (v6.v - view.cv) * view.scale,
    };

    $: motionPt = {
        x: CX + (motion.u - view.cu) * view.scale,
        y: CY - (motion.v - view.cv) * view.scale,
    };
    $: rmPt = rm
        ? {
              x: CX + (rm.u - view.cu) * view.scale,
              y: CY - (rm.v - view.cv) * view.scale,
          }
        : null;
    $: lmPt = lm
        ? {
              x: CX + (lm.u - view.cu) * view.scale,
              y: CY - (lm.v - view.cv) * view.scale,
          }
        : null;

    // Ring grid still uses absolute wind speed from the true origin.
    $: rawMax = Math.max(
        1,
        ...samples.map(s => Math.hypot(s.u, s.v)),
        Math.hypot(motion.u, motion.v),
        ...(rm ? [Math.hypot(rm.u, rm.v)] : []),
    );
    $: step = chooseRingStep(rawMax);
    $: maxSpeed = ringMaximum(rawMax, step);

    // Ring labels walk around the circle until they find a spot inside the
    // plot that does not collide with an already placed label.
    $: rings = (() => {
        const angles = [45, 135, 225, 315, 0, 90, 180, 270];
        const placed: { x: number; y: number }[] = [];

        return Array.from({ length: Math.floor(maxSpeed / step) }, (_, i) => (i + 1) * step).map(
            v => {
                const r = v * view.scale;
                let label: { x: number; y: number } | null = null;

                for (const deg of angles) {
                    const rad = (deg * Math.PI) / 180;
                    const x = originPt.x + r * Math.cos(rad);
                    const y = originPt.y - r * Math.sin(rad);

                    if (Math.hypot(x - CX, y - CY) > R - 14) {
                        continue;
                    }
                    if (placed.some(p => Math.hypot(p.x - x, p.y - y) < 22)) {
                        continue;
                    }

                    label = { x, y };
                    placed.push(label);
                    break;
                }

                return { v, r, label };
            },
        );
    })();

    $: spokes = Array.from({ length: 12 }, (_, i) => (i * 30 * Math.PI) / 180);

    const setFromEvent = (event: PointerEvent) => {
        if (!onmotionchange || !svgEl) {
            return;
        }
        const rect = svgEl.getBoundingClientRect();
        const x = ((event.clientX - rect.left) * VIEW_W) / rect.width;
        const y = ((event.clientY - rect.top) * VIEW_H) / rect.height;
        const u = view.cu + (x - CX) / view.scale;
        const v = view.cv - (y - CY) / view.scale;
        onmotionchange({ u, v });
    };

    const localPoint = (event: PointerEvent) => {
        const rect = svgEl.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
            y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
        };
    };

    const onDown = (event: PointerEvent) => {
        if (!onmotionchange || !svgEl) {
            return;
        }
        const { x, y } = localPoint(event);
        // Only the C marker drags; a tap anywhere else is for inspecting.
        if (Math.hypot(x - motionPt.x, y - motionPt.y) > 22) {
            return;
        }
        dragging = true;
        hover = null;
        pinnedHover = null;
        (event.currentTarget as SVGSVGElement).setPointerCapture?.(event.pointerId);
        setFromEvent(event);
    };

    const onMove = (event: PointerEvent) => {
        if (dragging) {
            setFromEvent(event);
            return;
        }
        if (!svgEl || event.pointerType === 'touch') {
            return;
        }

        const { x, y } = localPoint(event);
        const index = nearestPointIndex(trace, x, y, 28);
        hover = index >= 0 ? { x, y, sample: trace[index] } : null;
    };

    const onUp = (event: PointerEvent) => {
        if (dragging) {
            dragging = false;
            return;
        }
        if (event.pointerType !== 'touch' || !svgEl) {
            return;
        }

        const { x, y } = localPoint(event);
        const index = nearestPointIndex(trace, x, y, 28);
        pinnedHover = index >= 0 ? { x, y, sample: trace[index] } : null;
    };

    const onLeave = () => {
        dragging = false;
        hover = null;
    };

    const onCancel = () => {
        dragging = false;
    };

    let lastLevels: unknown = null;
    $: if (levels !== lastLevels) {
        lastLevels = levels;
        pinnedHover = null;
    }
</script>

<svg
    bind:this={svgEl}
    viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
    class="chart"
    class:dragging
    role="img"
    aria-label="Hodograph"
    on:pointerdown={onDown}
    on:pointermove={onMove}
    on:pointerup={onUp}
    on:pointercancel={onCancel}
    on:pointerleave={onLeave}
>
    <defs>
        <clipPath id={CLIP_ID}>
            <circle cx={CX} cy={CY} r={R} />
        </clipPath>
        <linearGradient id={GRADIENT_ID} x1="0" y1="0" x2="1" y2="0">
            {#each LEGEND_STOPS as z}
                <stop offset={z / 12000} stop-color={heightColor(z)} />
            {/each}
        </linearGradient>
    </defs>

    <rect x="0" y="0" width={VIEW_W} height={VIEW_H} fill="transparent" />

    <!-- height legend, top-left corner (outside the plot circle) -->
    <g class="height-legend">
        <text x="10" y="14" class="legend-title">height</text>
        <rect x="10" y="19" width="86" height="6" rx="2" fill={`url(#${GRADIENT_ID})`} />
        <text x="10" y="37" class="legend-tick">0</text>
        <text x="51" y="37" class="legend-tick">6</text>
        <text x="82" y="37" class="legend-tick">12 km</text>
    </g>

    <g clip-path={`url(#${CLIP_ID})`}>
        <!-- absolute-speed rings around the true origin -->
        <g class="rings">
            {#each rings as ring}
                <circle cx={originPt.x} cy={originPt.y} r={ring.r} />
            {/each}
        </g>

        <!-- directional spokes radiate from the true origin, like the rings -->
        <g class="spokes">
            {#each spokes as a}
                <line
                    x1={originPt.x - Math.cos(a) * SPOKE_LEN}
                    y1={originPt.y + Math.sin(a) * SPOKE_LEN}
                    x2={originPt.x + Math.cos(a) * SPOKE_LEN}
                    y2={originPt.y - Math.sin(a) * SPOKE_LEN}
                />
            {/each}
        </g>

        <g class="trace">
            {#each segments as seg}
                <path d={seg.d} stroke={seg.color} />
            {/each}
        </g>

        <!-- origin marker -->
        {#if originVisible}
            <g class="origin">
                <line x1={originPt.x - 3} y1={originPt.y} x2={originPt.x + 3} y2={originPt.y} />
                <line x1={originPt.x} y1={originPt.y - 3} x2={originPt.x} y2={originPt.y + 3} />
            </g>
        {/if}

        <line x1={shear.x1} y1={shear.y1} x2={shear.x2} y2={shear.y2} class="shear" />

        <g class="markers">
            {#each markers as m}
                <circle cx={m.x} cy={m.y} r="3" fill={m.color} />
            {/each}
        </g>

        {#if rmPt}
            <g class="rm">
                <circle cx={rmPt.x} cy={rmPt.y} r="4" />
                <text x={rmPt.x + 7} y={rmPt.y + 12}>RM</text>
            </g>
        {/if}
        {#if lmPt}
            <g class="lm">
                <circle cx={lmPt.x} cy={lmPt.y} r="4" />
                <text x={lmPt.x + 7} y={lmPt.y + 12}>LM</text>
            </g>
        {/if}

        <g class="motion">
            <circle cx={motionPt.x} cy={motionPt.y} r="6.5" />
            <line x1={motionPt.x - 10} y1={motionPt.y} x2={motionPt.x + 10} y2={motionPt.y} />
            <line x1={motionPt.x} y1={motionPt.y - 10} x2={motionPt.x} y2={motionPt.y + 10} />
            <text x={motionPt.x + 12} y={motionPt.y - 8}>C</text>
        </g>

        {#if activeHover}
            <circle cx={activeHover.sample.x} cy={activeHover.sample.y} r="5" class="hover-ring" />
        {/if}
    </g>

    <g clip-path={`url(#${CLIP_ID})`} class="ring-labels">
        {#each rings as ring}
            {#if ring.label}
                <text x={ring.label.x} y={ring.label.y}>{formatSpeed(ring.v)}</text>
            {/if}
        {/each}
    </g>

    <g class="compass">
        <text x={CX} y={CY - R - 8} class="dir">N</text>
        <text x={CX + R + 12} y={CY + 4} class="dir">E</text>
        <text x={CX} y={CY + R + 18} class="dir">S</text>
        <text x={CX - R - 14} y={CY + 4} class="dir">W</text>
    </g>

    <text x="8" y={VIEW_H - 8} class="hint">tap trace to inspect · drag C to move storm motion</text>

    {#if activeHover}
        {@const s = activeHover.sample}
        {@const speed = Math.hypot(s.u, s.v)}
        {@const dir = toSpeedDir(s.u, s.v).dir}
        {@const boxW = 200}
        {@const boxH = 44}
        {@const bx = Math.min(Math.max(activeHover.x + 12, 8), VIEW_W - boxW - 8)}
        {@const by = Math.min(Math.max(activeHover.y - boxH - 10, 8), VIEW_H - boxH - 8)}
        <g class="tooltip" pointer-events="none">
            <rect x={bx} y={by} width={boxW} height={boxH} rx="4" />
            <text x={bx + 8} y={by + 17} class="tip-main">
                {`${(s.z / 1000).toFixed(2)} km · ${formatSpeed(speed)} ${speedUnit}`}
            </text>
            <text x={bx + 8} y={by + 34} class="tip-sub">
                {`wind from ${dir.toFixed(1)}°`}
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
        touch-action: none;
        cursor: crosshair;
    }
    .chart.dragging {
        cursor: grabbing;
    }

    .rings circle {
        fill: none;
        stroke: rgba(255, 255, 255, 0.13);
        stroke-width: 0.8;
    }

    .spokes line {
        stroke: rgba(255, 255, 255, 0.07);
        stroke-width: 0.7;
    }

    text {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        fill: #98a2b3;
    }
    .dir {
        font-size: 16px;
        text-anchor: middle;
        fill: #cfd6e1;
    }

    .trace path {
        fill: none;
        stroke-width: 2;
        stroke-linecap: round;
    }

    .origin line {
        stroke: rgba(255, 255, 255, 0.55);
        stroke-width: 1;
    }

    .shear {
        stroke: rgba(255, 214, 102, 0.85);
        stroke-width: 1.2;
        stroke-dasharray: 4 3;
    }

    .markers circle {
        stroke: #1c1f24;
        stroke-width: 1;
    }

    .ring-labels text {
        font-size: 12px;
        fill: #98a2b3;
        opacity: 0.8;
    }

    .rm circle {
        fill: #ff6b5b;
    }
    .rm text {
        fill: #ff9c91;
        font-size: 13px;
    }
    .lm circle {
        fill: #4fc3f7;
    }
    .lm text {
        fill: #8fd8fb;
        font-size: 13px;
    }

    .motion circle {
        fill: none;
        stroke: #ffffff;
        stroke-width: 1.6;
    }
    .motion line {
        stroke: #ffffff;
        stroke-width: 1.2;
    }
    .motion text {
        fill: #ffffff;
        font-size: 15px;
    }

    .legend-title {
        font-size: 11px;
        fill: #cfd6e1;
        opacity: 0.8;
    }
    .legend-tick {
        font-size: 10px;
        fill: #98a2b3;
    }

    .hover-ring {
        fill: none;
        stroke: #ffffff;
        stroke-width: 1.4;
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

    .hint {
        font-size: 12px;
        opacity: 0.45;
    }
</style>

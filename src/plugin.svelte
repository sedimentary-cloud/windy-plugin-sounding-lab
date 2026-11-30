<div class="plugin__mobile-header">
    {title}
</div>

<section class="plugin__content">
    <div
        class="plugin__title plugin__title--chevron-back"
        on:click={() => bcast.emit('rqstOpen', 'menu')}
    >
        {title}
        <div class="plugin__title__subtitle">
            {place || '…'} · {lat.toFixed(2)}, {lon.toFixed(2)}
            {#if status === 'ready'} · {Math.round(elevation)} m ASL{/if}
        </div>
    </div>

    <div class="controls">
        <select bind:value={model} on:change={onModelChange}>
            {#if modelGroups.global.length > 0}
                <optgroup label="global">
                    {#each modelGroups.global as m}
                        <option value={m}>{modelLabel(m)}</option>
                    {/each}
                </optgroup>
            {/if}
            {#if modelGroups.local.length > 0}
                <optgroup label="local / high resolution">
                    {#each modelGroups.local as m}
                        <option value={m}>{modelLabel(m)}</option>
                    {/each}
                </optgroup>
            {/if}
        </select>
        <span class="time" class:loading={status === 'loading'}>
            {status === 'loading' ? 'loading…' : timeLabel}
        </span>
    </div>

    {#if modelNotice}
        <p class="note small warn">{modelNotice}</p>
    {/if}

    {#if status === 'ready' && timelineDiffers}
        <p class="note small warn">
            Windy timeline {timelineLabel} · nearest sounding step {timeLabel}
        </p>
    {/if}

    {#if status === 'loading'}
        <div class="skeleton" aria-busy="true">
            <div class="skeleton-chart skew"></div>
            <div class="skeleton-chart hodo"></div>
            <p class="note">
                Loading sounding for {place || `${lat.toFixed(2)}, ${lon.toFixed(2)}`}…
            </p>
        </div>
    {:else if status === 'error'}
        <p class="note error">{error}</p>
        {#if rawKeys.length > 0}
            <p class="note small">response keys: {rawKeys.join(', ')}</p>
        {/if}
        <div class="actions">
            <button class="reset" on:click={retry}>retry</button>
            <button class="reset" on:click={logDiagnostics}>log payload</button>
        </div>
    {:else if status === 'ready' && levels.length < 2}
        <p class="note">
            No usable sounding levels. Try another model, or check that this point is covered.
        </p>
        <div class="actions">
            <button class="reset" on:click={retry}>retry</button>
            <button class="reset" on:click={logDiagnostics}>log payload</button>
        </div>
    {:else if status === 'ready'}
        <p class="note small valid-line">
            valid {timeLabel}{stepLabel ? ` · ${stepLabel}` : ''}
        </p>

        <SkewT
            profile={profile}
            lclP={derived?.lclP}
            {parcels}
            visible={parcelVisibility}
            {customParcel}
            onpick={pick => (customPick = pick)}
        />

        {#if parcels.length === 3}
            <div class="parcel-toggles">
                <span class="toggle-label">Parcels</span>
                <button
                    type="button"
                    class="parcel-toggle sb"
                    class:on={showSb}
                    aria-pressed={showSb}
                    title="show or hide the SB parcel curve"
                    on:click={() => (showSb = !showSb)}
                >
                    SB
                </button>
                <button
                    type="button"
                    class="parcel-toggle mu"
                    class:on={showMu}
                    aria-pressed={showMu}
                    title="show or hide the MU parcel curve"
                    on:click={() => (showMu = !showMu)}
                >
                    MU
                </button>
                <button
                    type="button"
                    class="parcel-toggle ml"
                    class:on={showMl}
                    aria-pressed={showMl}
                    title="show or hide the ML parcel curve"
                    on:click={() => (showMl = !showMl)}
                >
                    ML
                </button>
            </div>
        {/if}

        {#if customParcel}
            <div class="custom-parcel">
                <div class="cp-head">
                    <b>custom parcel @ {customParcel.p.toFixed(0)} hPa · {customParcel.t.toFixed(1)}°C</b>
                    <button class="reset" on:click={() => (customPick = null)}>clear</button>
                </div>
                <div class="cp-body">
                    surface T {customParcel.surfaceT.toFixed(1)}°C · Td
                    {customParcel.surfaceTd.toFixed(1)}°C · RH
                    {customParcel.surfaceRh.toFixed(0)}%
                </div>
                <div class="cp-note">
                    T from the click; moisture from the environmental Td. Mixing-ratio line ends at
                    the LCL ({customParcel.lcl.toFixed(0)} hPa).
                </div>
            </div>
        {/if}

        <p class="note small">
            Parcels: <span class="p-sb">SB</span> · <span class="p-mu">MU</span> ·
            <span class="p-ml">ML</span> · <span class="tw-key">Tw (gray dashed)</span> ·
            wind barbs 4/2/20 m/s (CMA)
        </p>

        <Hodograph
            {levels}
            {motion}
            rm={derived?.rm ?? null}
            lm={derived?.lm ?? null}
            formatSpeed={ringLabel}
            speedUnit={metrics.wind.metric}
            onmotionchange={onMotionChange}
        />

        {#if manualMotion}
            <button class="reset wide" on:click={() => (manualMotion = null)}>
                reset storm motion to Bunkers
            </button>
        {/if}

        <div class="metrics-header">
            <span>Indices &amp; parameters</span>
            {#if indices}
                <span class="metrics-hint">n/a = not enough levels/data · hover the value</span>
            {/if}
        </div>

        {#if derived}
            {#if parcels.length === 3 && (showSb || showMu || showMl)}
                <div class="metric-group">
                    <div class="group-title">CAPE / CIN</div>
                    <div class="metrics">
                        {#if showSb}
                            <div><span>SBCAPE</span><b>{num(parcels[0].cape)} J/kg</b></div>
                            <div><span>SBCIN</span><b>{num(parcels[0].cin)} J/kg</b></div>
                        {/if}
                        {#if showMu}
                            <div><span>MUCAPE</span><b>{num(parcels[1].cape)} J/kg</b></div>
                            <div><span>MUCIN</span><b>{num(parcels[1].cin)} J/kg</b></div>
                        {/if}
                        {#if showMl}
                            <div><span>MLCAPE</span><b>{num(parcels[2].cape)} J/kg</b></div>
                            <div><span>MLCIN</span><b>{num(parcels[2].cin)} J/kg</b></div>
                        {/if}
                    </div>
                </div>
            {/if}

            <div class="metric-group">
                <div class="group-title">Levels &amp; moisture</div>
                <div class="metrics">
                    <div>
                        <span>LCL</span>
                        <b>{num(derived.lclZ / 1000, 2)} km / {num(derived.lclP)} hPa</b>
                    </div>
                    <div><span>Surface p</span><b>{num(profile.surfacePressure)} hPa</b></div>
                    {#if indices}
                        <div>
                            <span>0 °C level</span>
                            <b title={indexReason(indices.fzl)}>{fmtIndex(indices.fzl, 0, ' m')}</b>
                        </div>
                        <div>
                            <span>−20 °C level</span>
                            <b title={indexReason(indices.minus20)}>{fmtIndex(indices.minus20, 0, ' m')}</b>
                        </div>
                        <div>
                            <span>PWAT</span>
                            <b title={indexReason(indices.pwat)}>{fmtIndex(indices.pwat, 1, ' mm')}</b>
                        </div>
                        <div>
                            <span>LR 700–500</span>
                            <b title={indexReason(indices.lapse75)}>{fmtIndex(indices.lapse75, 1, ' °C/km')}</b>
                        </div>
                    {/if}
                </div>
            </div>

            <div class="metric-group">
                <div class="group-title">Wind &amp; shear</div>
                <div class="metrics">
                    <div><span>0–6 km shear</span><b>{speed(derived.shear06Mag)}</b></div>
                    <div><span>0–1 km shear</span><b>{speed(derived.shear01Mag)}</b></div>
                    <div><span>SRH 0–1 km</span><b>{num(derived.srh01)} m²/s²</b></div>
                    <div><span>SRH 0–3 km</span><b>{num(derived.srh03)} m²/s²</b></div>
                    <div><span>Storm motion</span><b>{motionLabel}</b></div>
                    <div><span>Critical angle</span><b>{num(derived.criticalAngle)}°</b></div>
                </div>
            </div>

            {#if indices}
                <div class="metric-group">
                    <div class="group-title">Stability indices</div>
                    <div class="metrics">
                        <div><span>LI</span><b title={indexReason(indices.li)}>{fmtIndex(indices.li)}</b></div>
                        <div><span>SI</span><b title={indexReason(indices.si)}>{fmtIndex(indices.si)}</b></div>
                        <div><span>K</span><b title={indexReason(indices.ki)}>{fmtIndex(indices.ki)}</b></div>
                        <div><span>TT</span><b title={indexReason(indices.tt)}>{fmtIndex(indices.tt)}</b></div>
                        <div><span>SWEAT</span><b title={indexReason(indices.sweat)}>{fmtIndex(indices.sweat, 0)}</b></div>
                        <div><span>BRN</span><b title={indexReason(indices.brn)}>{fmtIndex(indices.brn)}</b></div>
                    </div>
                </div>

                <div class="metric-group">
                    <div class="group-title">Severe composites</div>
                    <div class="metrics">
                        <div><span>SHIP</span><b title={indexReason(indices.ship)}>{fmtIndex(indices.ship, 2)}</b></div>
                        <div><span>STP (fixed)</span><b title={indexReason(indices.stp)}>{fmtIndex(indices.stp, 2)}</b></div>
                        <div><span>EHI</span><b title={indexReason(indices.ehi)}>{fmtIndex(indices.ehi, 2)}</b></div>
                    </div>
                </div>
            {/if}
        {/if}

        <p class="note small">
            Time follows Windy's timeline. Parcels: SB (surface), MU (most unstable in the
            lowest 3 km), ML (mean of the lowest 100 hPa), virtual temperature correction.
            Tap charts to inspect; click or long-press the Skew-T to trace a custom parcel;
            drag the C marker on the hodograph to move the storm.
        </p>
    {:else}
        <p class="note">Click the map to load a sounding.</p>
    {/if}
</section>

<script lang="ts">
    import bcast from '@windy/broadcast';
    import { getElevation, getPointForecastData } from '@windy/fetch';
    import { getMyLatestPos } from '@windy/geolocation';
    import { setUrl } from '@windy/location';
    import * as modelsModule from '@windy/models';
    import store from '@windy/store';
    import { centerMap, map, markers } from '@windy/map';
    import metrics from '@windy/metrics';
    import * as reverse from '@windy/reverseName';
    import { singleclick } from '@windy/singleclick';
    import { isValidLatLonObj } from '@windy/utils';

    import { onDestroy, onMount } from 'svelte';

    import Hodograph from './components/Hodograph.svelte';
    import SkewT from './components/SkewT.svelte';

    import {
        availableLevelsOf,
        buildProfile,
        closestTimestampIndex,
        hasSounding,
        pickSoundingPayload,
        soundingKeys,
        type Profile,
        type SoundingPayloadLike,
    } from './lib/profile';
    import {
        buildCustomParcel,
        bunkersMotion,
        computeParcels,
        deriveMetrics,
        toSpeedDir,
        type Wind,
    } from './lib/thermo';
    import { groupModelOptions, modelLabel, pickDefaultModel, sanitizeModelOptions } from './lib/models';
    import { computeIndices, type IndexValue } from './lib/indices';

    import config from './pluginConfig';

    import type { LatLon } from '@windy/interfaces';

    // `PointProducts` lives in a nested declaration file that is not directly
    // importable; derive the union from the exported const instead.
    type Model = (typeof import('@windy/rootScope'))['pointProducts'][number];

    const { name, title } = config;

    const FALLBACK_MODELS: Model[] = ['ecmwf', 'icon', 'gfs'];

    let model: Model = 'ecmwf';
    let modelOptions: Model[] = [...FALLBACK_MODELS];
    let modelNotice = '';
    let warnedNoModelsApi = false;

    let lat = 50;
    let lon = 14;
    let place = '';

    type Status = 'idle' | 'loading' | 'ready' | 'error';

    interface LoadedSounding {
        lat: number;
        lon: number;
        model: Model;
        elevation: number;
        payload: SoundingPayloadLike;
    }

    let status: Status = 'idle';
    let loaded: LoadedSounding | null = null;

    // Windy owns the timeline: the plugin follows store('timestamp') instead of
    // keeping its own time slider.
    let timelineTs = 0;
    let timelineDiffers = false;

    // How many days to preload. Covers Windy's usual timeline; scrubbing past
    // the last step shows a hint instead of silently lying.
    const FORECAST_DAYS = 10;
    const FALLBACK_DAYS = 5;
    let rawResponse: unknown = null;
    let index = 0;
    let error = '';

    let marker: L.Marker | null = null;

    // Latest click wins: requestSeq invalidates older answers, AbortController
    // stops their network work, debounceTimer collapses rapid clicks.
    let requestSeq = 0;
    let placeRequestId = 0;
    let abortController: AbortController | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    let manualMotion: Wind | null = null;
    let customPick: { p: number; t: number } | null = null;

    // Parcel curves shown by default: MU + ML (SB is opt-in).
    let showSb = false;
    let showMu = true;
    let showMl = true;

    const emptyProfile = (elev: number): Profile => ({
        levels: [],
        elevation: elev,
        surfacePressure: NaN,
        ts: NaN,
    });

    $: payload = loaded?.payload ?? null;
    $: elevation = loaded?.elevation ?? 0;
    $: profile = loaded ? buildProfile(loaded.payload, index, loaded.elevation) : emptyProfile(0);
    $: levels = profile.levels;
    $: bunkers = levels.length > 1 ? bunkersMotion(levels) : null;
    $: motion = manualMotion ?? bunkers?.rm ?? { u: 0, v: 0 };
    $: derived = levels.length > 1 ? deriveMetrics(levels, motion) : null;
    $: parcels = levels.length > 1 ? computeParcels(levels) : [];
    $: customParcel =
        customPick && levels.length > 1
            ? buildCustomParcel(levels, customPick.p, customPick.t)
            : null;
    $: indices = parcels.length === 3 ? computeIndices(levels, parcels) : null;
    $: parcelVisibility = { SB: showSb, MU: showMu, ML: showMl };

    $: timeLabel =
        status === 'ready' && Number.isFinite(profile.ts) ? formatDateTime(profile.ts) : '';
    $: timelineLabel = timelineTs > 0 ? formatDateTime(timelineTs) : '';
    $: stepHours = (() => {
        const grid = loaded?.payload.data.ts ?? loaded?.payload.sounding?.ts ?? [];
        if (grid.length < 2) {
            return 0;
        }
        const diffs: number[] = [];
        for (let i = 0; i < Math.min(grid.length - 1, 8); i++) {
            diffs.push(grid[i + 1] - grid[i]);
        }
        diffs.sort((a, b) => a - b);
        return Math.round(diffs[Math.floor(diffs.length / 2)] / 3_600_000);
    })();
    $: stepLabel =
        stepHours === 1 ? 'hourly' : stepHours > 1 ? `${stepHours}-hourly` : '';
    $: modelGroups = groupModelOptions(modelOptions);
    $: rawKeys =
        rawResponse && typeof rawResponse === 'object'
            ? Object.keys(rawResponse as Record<string, unknown>)
            : [];

    $: motionDir = toSpeedDir(motion.u, motion.v);
    $: motionLabel = `${speed(motionDir.speed)} from ${num(motionDir.dir, 1)}°`;

    const num = (value: number, digits = 0): string =>
        Number.isFinite(value) ? value.toFixed(digits) : '–';

    const formatDateTime = (ts: number): string =>
        new Date(ts).toLocaleString(undefined, {
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });

    const speed = (value: number): string =>
        Number.isFinite(value)
            ? `${metrics.wind.convertNumber(value).toFixed(1)} ${metrics.wind.metric}`
            : '–';

    const ringLabel = (value: number): string => num(metrics.wind.convertNumber(value), 1);

    const fmtIndex = (index: IndexValue, digits = 1, unit = ''): string =>
        index.value === null ? 'n/a' : `${index.value.toFixed(digits)}${unit}`;

    const indexReason = (index: IndexValue): string =>
        index.value === null ? (index.reason ?? 'not available') : '';

    const logDiagnostics = () => {
        console.log('[sounding-lab] raw response keys', rawResponse && Object.keys(rawResponse as object));
        if (!payload) {
            console.log('[sounding-lab] no payload at all', rawResponse);
            return;
        }
        const keys = Object.keys(payload);
        console.log('[sounding-lab] payload keys', keys);
        console.log('[sounding-lab] header', payload.header);
        console.log('[sounding-lab] derived levels', availableLevelsOf(payload));
        console.log('[sounding-lab] sounding keys', soundingKeys(payload));
        console.log('[sounding-lab] data keys', Object.keys(payload.data ?? {}));
        console.log('[sounding-lab] profile levels', levels);
        console.log('[sounding-lab] payload', payload);
        console.log('[sounding-lab] raw response', rawResponse);
    };

    const onMotionChange = (wind: Wind) => {
        manualMotion = wind;
    };

    const describe = async (target: LatLon) => {
        const id = ++placeRequestId;
        place = '';
        try {
            const { name: placeName } = await reverse.get(target);
            if (id === placeRequestId) {
                place = placeName ?? '';
            }
        } catch {
            // Nice to have only.
        }
    };

    /**
     * Models that serve this point. `getPointProducts` already accounts for
     * local-model coverage (e.g. HRRR only over the US); we only drop products
     * that cannot provide a sounding and fall back to globals if the Windy
     * module is not exposed at runtime.
     */
    const getModelOptions = (target: LatLon): Model[] => {
        try {
            const api = modelsModule as unknown as
                | {
                      getPointProducts?: (ll: LatLon) => Model[];
                      sortPointProducts?: (list: Model[]) => Model[];
                  }
                | undefined;

            if (!api || typeof api.getPointProducts !== 'function') {
                if (!warnedNoModelsApi) {
                    warnedNoModelsApi = true;
                    console.warn('[sounding-lab] @windy/models unavailable, using fallback models');
                }
                return [];
            }

            const list = api.getPointProducts(target) ?? [];
            const sorted =
                typeof api.sortPointProducts === 'function'
                    ? api.sortPointProducts(list)
                    : list;

            return sanitizeModelOptions(sorted) as Model[];
        } catch (error) {
            console.warn('[sounding-lab] could not resolve model options', error);
            return [];
        }
    };

    const refreshModelOptions = (target: LatLon) => {
        const discovered = getModelOptions(target);
        modelOptions = discovered.length > 0 ? discovered : [...FALLBACK_MODELS];

        if (!modelOptions.includes(model)) {
            const next = pickDefaultModel(modelOptions) as Model;
            modelNotice = `${modelLabel(model)} is not available here — switched to ${modelLabel(next)}`;
            model = next;
        } else {
            modelNotice = '';
        }
    };

    const drawMarker = (target: LatLon) => {
        marker?.remove();
        marker = new L.Marker(
            { lat: target.lat, lng: target.lon },
            { icon: markers.pulsatingIcon },
        ).addTo(map);
    };

    /**
     * Map Windy's selected timestamp onto this sounding's time grid.
     * Called on every timeline change (including animation steps).
     */
    const syncTimeline = () => {
        const raw = store.get('timestamp');
        const ts = typeof raw === 'number' && raw > 0 ? raw : Date.now();
        timelineTs = ts;

        if (status !== 'ready' || !loaded) {
            timelineDiffers = false;
            return;
        }

        const grid = loaded.payload.data.ts ?? loaded.payload.sounding?.ts ?? [];
        const idx = closestTimestampIndex(grid, ts);
        if (idx < 0) {
            timelineDiffers = false;
            return;
        }

        if (idx !== index) {
            index = idx;
        }

        // Only flag times that fall outside the loaded range (archive mode,
        // premium-only days, ...). Rounding between 1h timeline steps and a
        // 3h data grid is normal and should not warn.
        const first = grid[0];
        const last = grid[grid.length - 1];
        const slack = 30 * 60_000;
        timelineDiffers = ts < first - slack || ts > last + slack;
    };

    const cancelPending = () => {
        requestSeq++;
        if (debounceTimer !== null) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
        }
        abortController?.abort();
        abortController = null;
    };

    /** Start (or restart) loading for `target`. A newer call always wins. */
    const requestSounding = (target: LatLon, debounceMs = 0) => {
        cancelPending();
        const seq = requestSeq;

        status = 'loading';
        error = '';
        manualMotion = null;

        const run = () => void fetchSounding(target, seq);
        if (debounceMs > 0) {
            debounceTimer = setTimeout(() => {
                debounceTimer = null;
                run();
            }, debounceMs);
        } else {
            run();
        }
    };

    const FETCH_TIMEOUT_MS = 20_000;
    const ELEVATION_TIMEOUT_MS = 2_000;

    /** Resolve with `fallback` when `promise` is too slow, so it cannot block the UI. */
    const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
        new Promise(resolve => {
            const timer = setTimeout(() => resolve(fallback), ms);
            promise
                .then(value => {
                    clearTimeout(timer);
                    resolve(value);
                })
                .catch(() => {
                    clearTimeout(timer);
                    resolve(fallback);
                });
        });

    const fetchSounding = async (target: LatLon, seq: number) => {
        const controller = new AbortController();
        abortController = controller;
        const timeoutTimer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

        try {
            // Sounding and elevation are fetched together and committed
            // together, so a slow elevation response can never be paired with
            // a newer profile.
            const elevationPromise = withTimeout(
                getElevation(target.lat, target.lon, { abortSignal: controller.signal }),
                ELEVATION_TIMEOUT_MS,
                null,
            );

            const fetchForecast = (days: number) =>
                getPointForecastData(
                    model,
                    { lat: target.lat, lon: target.lon, step: 1, days, interpolate: true },
                    { header: true, sounding: true },
                    { abortSignal: controller.signal },
                );

            // Some accounts may not be allowed to request the full range; fall
            // back once instead of failing outright.
            const response = await fetchForecast(FORECAST_DAYS).catch(async (error: unknown) => {
                if (controller.signal.aborted) {
                    throw error;
                }
                console.warn(
                    `[sounding-lab] ${FORECAST_DAYS}-day request failed, retrying with ${FALLBACK_DAYS}`,
                    error,
                );
                return await fetchForecast(FALLBACK_DAYS);
            });

            const elevationResponse = await elevationPromise;

            // A newer click or model change happened while we were waiting.
            if (seq !== requestSeq) {
                return;
            }

            rawResponse = response;
            const picked = pickSoundingPayload(response);

            console.log('[sounding-lab] response', {
                seq,
                keys: picked ? Object.keys(picked) : null,
                headerLevels: picked?.header?.availableLevels?.length ?? 0,
                soundingKeys: soundingKeys(picked).length,
                derivedLevels: availableLevelsOf(picked).length,
            });

            if (!picked || !hasSounding(picked)) {
                loaded = null;
                status = 'error';
                error = `The ${modelLabel(model)} response has no sounding section for this point. Try another model.`;
                return;
            }

            const headerElevation = picked.header?.elevation;
            const rawElevation = elevationResponse?.data;
            const elevationValue =
                typeof headerElevation === 'number' &&
                Number.isFinite(headerElevation) &&
                headerElevation > -500
                    ? headerElevation
                    : typeof rawElevation === 'number' &&
                        Number.isFinite(rawElevation) &&
                        rawElevation > -500
                      ? rawElevation
                      : 0;

            customPick = null;

            loaded = {
                lat: Number(target.lat),
                lon: Number(target.lon),
                model,
                elevation: elevationValue,
                payload: picked,
            };
            index = 0;
            status = 'ready';
            syncTimeline();

            console.log('[sounding-lab] loaded', {
                lat: loaded.lat,
                lon: loaded.lon,
                model,
                elevation: elevationValue,
                levels: availableLevelsOf(picked).length,
                timesteps: (picked.data.ts ?? picked.sounding?.ts ?? []).length,
            });
        } catch (err) {
            if (seq !== requestSeq) {
                return;
            }
            const timedOut = err instanceof Error && err.name === 'AbortError';
            loaded = null;
            status = 'error';
            error = timedOut
                ? 'The request timed out. Check the connection and retry.'
                : `Could not load the sounding: ${
                      err instanceof Error ? err.message : String(err)
                  }`;
        } finally {
            clearTimeout(timeoutTimer);
            if (abortController === controller) {
                abortController = null;
            }
        }
    };

    const selectPoint = (target: LatLon, debounceMs = 250) => {
        lat = Number(target.lat);
        lon = Number(target.lon);

        refreshModelOptions({ lat, lon });

        drawMarker({ lat, lon });
        void describe({ lat, lon });

        // Small debounce: clicking around the map fires only one request.
        requestSounding({ lat, lon }, debounceMs);
        setUrl(name, { lat, lon });
    };

    const retry = () => requestSounding({ lat, lon }, 0);

    const onModelChange = () => {
        modelNotice = '';
        requestSounding({ lat, lon }, 0);
    };

    export const onopen = (params?: unknown) => {
        if (isValidLatLonObj(params)) {
            centerMap({ ...params, zoom: Math.max(7, map.getZoom()) });
            selectPoint(params, 0);
            return;
        }

        const position = getMyLatestPos();
        centerMap({ lat: position.lat, lon: position.lon, zoom: 6 });
        selectPoint(position, 0);
    };

    onMount(() => {
        singleclick.on(name, selectPoint);
        store.on('timestamp', syncTimeline);
        syncTimeline();
    });

    onDestroy(() => {
        singleclick.off(name, selectPoint);
        store.off('timestamp', syncTimeline);
        cancelPending();
        placeRequestId++;
        marker?.remove();
        marker = null;
    });
</script>

<style lang="less">
    .controls {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 6px 0 10px;
    }

    select {
        background: #2a2e35;
        color: #e6e9ef;
        border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 4px;
        padding: 3px 6px;
        font-size: 12px;
    }

    .time {
        font-size: 12px;
        opacity: 0.8;

        &.loading {
            opacity: 0.5;
            animation: pulse 1.2s ease-in-out infinite;
        }
    }

    .actions {
        display: flex;
        gap: 8px;
        align-items: center;
        margin: 4px 0 12px;
    }

    /* Loading skeleton keeps the layout stable while a new point is fetched. */
    .skeleton-chart {
        width: 100%;
        border-radius: 6px;
        background: linear-gradient(100deg, #23272e 30%, #2d323b 50%, #23272e 70%);
        background-size: 200% 100%;
        animation: shimmer 1.4s linear infinite;
    }

    .skeleton-chart.skew {
        aspect-ratio: 520 / 470;
        margin-bottom: 8px;
    }

    .skeleton-chart.hodo {
        aspect-ratio: 1;
    }

    @keyframes shimmer {
        from {
            background-position: 200% 0;
        }
        to {
            background-position: -200% 0;
        }
    }

    @keyframes pulse {
        50% {
            opacity: 0.25;
        }
    }

    .note {
        font-size: 12px;
        line-height: 1.6;
        opacity: 0.85;

        &.small {
            font-size: 10px;
            opacity: 0.55;
        }

        &.error {
            color: #f66;
        }

        &.warn {
            color: #f0b35b;
        }
    }

    .custom-parcel {
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 5px;
        padding: 6px 8px;
        margin: 6px 0 8px;
        font-size: 11px;
        background: rgba(255, 255, 255, 0.03);

        .cp-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        .cp-body {
            margin-top: 3px;
            opacity: 0.85;
        }

        .cp-note {
            margin-top: 2px;
            font-size: 9px;
            opacity: 0.5;
        }
    }

    .tw-key {
        color: #9aa0a6;
    }

    .p-sb {
        color: #ffb84d;
    }
    .p-mu {
        color: #d17bff;
    }
    .p-ml {
        color: #7ee787;
    }

    .reset {
        background: transparent;
        color: #8fd8fb;
        border: 1px solid rgba(143, 216, 251, 0.4);
        border-radius: 3px;
        font-size: 10px;
        padding: 2px 6px;
        cursor: pointer;

        &.wide {
            display: block;
            width: 100%;
            margin: 6px 0 10px;
            padding: 6px 8px;
            font-size: 11px;
            text-align: center;
        }
    }

    .valid-line {
        margin: 6px 0 2px;
        opacity: 0.6;
    }

    .parcel-toggles {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 6px 0 8px;

        .toggle-label {
            font-size: 10px;
            letter-spacing: 0.02em;
            text-transform: uppercase;
            opacity: 0.5;
            margin-right: 2px;
        }

        .parcel-toggle {
            font: inherit;
            font-size: 11px;
            font-weight: 600;
            padding: 2px 11px;
            border-radius: 11px;
            cursor: pointer;
            background: transparent;
            border: 1px solid rgba(255, 255, 255, 0.16);
            color: inherit;
            opacity: 0.42;
            transition:
                opacity 0.12s ease,
                border-color 0.12s ease,
                background 0.12s ease;

            &:hover {
                opacity: 0.8;
            }

            &.on {
                opacity: 1;
            }

            &.sb.on {
                border-color: #ffb84d;
                background: rgba(255, 184, 77, 0.14);
                color: #ffd08a;
            }

            &.mu.on {
                border-color: #d17bff;
                background: rgba(209, 123, 255, 0.14);
                color: #e2b3ff;
            }

            &.ml.on {
                border-color: #7ee787;
                background: rgba(126, 231, 135, 0.13);
                color: #b6f2bc;
            }
        }
    }

    .metrics-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 11px;
        opacity: 0.75;
        margin: 10px 0 2px;
    }

    .metrics-hint {
        font-size: 9px;
        opacity: 0.6;
    }

    .metric-group {
        margin-top: 6px;
    }

    .group-title {
        font-size: 10px;
        letter-spacing: 0.02em;
        text-transform: uppercase;
        opacity: 0.45;
        margin-bottom: 1px;
    }

    .metrics {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px 14px;
        font-size: 11px;
        margin: 2px 0 6px;

        div {
            display: flex;
            justify-content: space-between;
            border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            padding: 2px 0;
        }

        span {
            opacity: 0.6;
        }

        b {
            font-weight: 500;
        }
    }

</style>

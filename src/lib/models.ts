/**
 * Helpers for the forecast-model selector.
 *
 * Which models serve a point depends on where it is (e.g. HRRR only over the
 * US). `@windy/models`'s `getPointProducts(latLon)` does the coverage check;
 * these helpers only filter/label/sort what it returns and stay testable.
 */

/** Models that exist for point forecasts but cannot serve a sounding. */
export const NON_SOUNDING_MODELS = new Set([
    'cams',
    'camsEu',
    'ecmwfWaves',
    'gfsWaves',
    'iconEuWaves',
    'jmaCwmWaves',
    'canRdwpsWaves',
]);

/** Local / limited-area point models (shown in their own group). */
export const LOCAL_MODELS = new Set([
    'iconD2',
    'iconEu',
    'arome',
    'aromeAntilles',
    'aromeFrance',
    'aromeReunion',
    'canHrdps',
    'czeAladin',
    'hrrrAlaska',
    'hrrrConus',
    'bomAccess',
    'bomAccessAd',
    'bomAccessBn',
    'bomAccessDn',
    'bomAccessNq',
    'bomAccessPh',
    'bomAccessSy',
    'bomAccessVt',
    'ukv',
    'jmaMsm',
]);

export const MODEL_LABELS: Record<string, string> = {
    mblue: 'Meteoblue',
    ecmwf: 'ECMWF',
    gfs: 'GFS',
    icon: 'ICON',
    iconD2: 'ICON-D2',
    iconEu: 'ICON-EU',
    arome: 'AROME',
    aromeFrance: 'AROME France',
    aromeAntilles: 'AROME Antilles',
    aromeReunion: 'AROME Réunion',
    hrrrConus: 'HRRR (CONUS)',
    hrrrAlaska: 'HRRR Alaska',
    canHrdps: 'HRDPS',
    ukv: 'UKV',
    jmaMsm: 'JMA MSM',
    czeAladin: 'ALADIN',
    bomAccess: 'ACCESS-G',
};

export const modelLabel = (ident: string): string => MODEL_LABELS[ident] ?? ident;

export const sanitizeModelOptions = (options: string[]): string[] =>
    options.filter(ident => !NON_SOUNDING_MODELS.has(ident));

/** Default point model, preferring the globals the sounding handles best. */
export const pickDefaultModel = (
    options: string[],
    preferred: string[] = ['ecmwf', 'gfs', 'icon', 'mblue'],
): string => {
    for (const candidate of preferred) {
        if (options.includes(candidate)) {
            return candidate;
        }
    }
    return options[0] ?? 'ecmwf';
};

export interface ModelGroups {
    global: string[];
    local: string[];
}

export const groupModelOptions = (options: string[]): ModelGroups => ({
    global: options.filter(ident => !LOCAL_MODELS.has(ident)),
    local: options.filter(ident => LOCAL_MODELS.has(ident)),
});

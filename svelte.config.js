// Used by `svelte-check` (the Rollup build passes its own preprocessor).
// Keeping the two in sync makes editor/CLI diagnostics match the real build.
import sveltePreprocess from 'svelte-preprocess';
import { less } from 'svelte-preprocess-less';

const sp = sveltePreprocess({ sourceMap: false });

export default {
    preprocess: {
        style: less({ sourceMap: false, math: 'always' }),
        script: data => sp.script(data),
    },
};

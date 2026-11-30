import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';

import rollupSvelte from 'rollup-plugin-svelte';
import rollupSwc from 'rollup-plugin-swc3';
import rollupCleanup from 'rollup-plugin-cleanup';

import { less } from 'svelte-preprocess-less';
import sveltePreprocess from 'svelte-preprocess';

import { transformCodeToESMPlugin } from '@windycom/plugin-devtools';

const useSourceMaps = true;

// The dev server logs every request and answers CORS preflights; see
// scripts/dev-server.mjs. It listens on https://localhost:9997 and, as a
// certificate-free fallback, on http://localhost:9996.
let devServerStarted = false;

const devServerPlugin = () => ({
    name: 'sounding-lab-dev-server',
    async buildStart() {
        if (devServerStarted || process.env.SERVE === 'false') {
            return;
        }
        devServerStarted = true;
        await import('./scripts/dev-server.mjs');
    },
});

export default {
    input: 'src/plugin.svelte',
    output: [
        {
            file: 'dist/plugin.js',
            format: 'module',
            sourcemap: true,
        },
        {
            file: 'dist/plugin.min.js',
            format: 'module',
            plugins: [rollupCleanup({ comments: 'none', extensions: ['ts'] }), terser()],
        },
    ],

    onwarn: () => {
        /* We disable all warning messages */
    },

    external: id => id.startsWith('@windy/'),

    watch: {
        include: ['src/**'],
        exclude: 'node_modules/**',
        clearScreen: false,
    },

    plugins: [
        rollupSvelte({
            emitCss: false,
            preprocess: {
                style: less({
                    sourceMap: false,
                    math: 'always',
                }),
                script: data => {
                    const preprocessed = sveltePreprocess({ sourceMap: useSourceMaps });
                    return preprocessed.script(data);
                },
            },
        }),
        rollupSwc({
            include: ['**/*.ts', '**/*.svelte'],
            sourceMaps: useSourceMaps,
        }),
        resolve({
            browser: true,
            mainFields: ['module', 'jsnext:main', 'main'],
            preferBuiltins: false,
            dedupe: ['svelte'],
        }),
        commonjs(),
        transformCodeToESMPlugin(),
        devServerPlugin(),
    ],
};

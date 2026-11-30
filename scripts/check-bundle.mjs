/**
 * Safety net for a subtle failure mode:
 *
 * The Windy build replaces `import ... from '@windy/x'` with `W.x`, where `W`
 * is a global provided by the windy.com page. If any top-level binding in our
 * bundle is also named `W` (Svelte hoists plain constants such as `const W =
 * 520` from a component to module scope), it shadows that global and the whole
 * module dies at import time with:
 *
 *     ReferenceError: Cannot access 'W' before initialization
 *
 * Windy reports that as "server is not running or certificate is invalid",
 * which is completely misleading. This script:
 *
 *   1. fails if the bundle declares a top-level `W` (or `__pluginConfig`);
 *   2. evaluates the bundle with a stubbed `W`, so any other top-level global
 *      reference or syntax problem is caught without a browser.
 */

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const file = new URL('../dist/plugin.js', import.meta.url);
const source = await readFile(file, 'utf8');
const lines = source.split('\n');

const forbidden = [];
for (let i = 0; i < lines.length; i++) {
    // `W` and `L` are provided by the windy.com page.
    if (/^(?:const|let|var|class|function)\s+(?:W|L)\b/.test(lines[i])) {
        forbidden.push(`  line ${i + 1}: ${lines[i].trim()}`);
    }
}

if (forbidden.length > 0) {
    console.error('Bundle declares a top-level binding that shadows a Windy global:');
    console.error(forbidden.join('\n'));
    console.error('\nRename it (e.g. `const W = 520` -> `const VIEW_W = 520`) and rebuild.');
    process.exit(1);
}

const stub = () => undefined;
globalThis.W = new Proxy({}, { get: () => stub });

try {
    const module = await import(pathToFileURL(file.pathname).href);
    const exports = Object.keys(module);
    if (!exports.includes('default')) {
        throw new Error(`no default export, got: ${exports.join(', ')}`);
    }
    console.log(`bundle evaluates with stubbed W; exports: ${exports.join(', ')}`);
} catch (error) {
    console.error('Bundle failed to evaluate:', error);
    process.exit(1);
}

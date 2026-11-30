#!/usr/bin/env node
/**
 * Publish this plugin to windy-plugins.com manually.
 *
 * Usage (run it on a machine that can reach node.windy.com):
 *
 *   WINDY_API_KEY=... WINDY_PLUGIN_REPO=owner/repo npm run release
 *
 * Optional: WINDY_PLUGIN_OWNER, GITHUB_SHA, WINDY_PUBLISH_DRY_RUN=1.
 *
 * The API key is created at https://api.windy.com/keys (Windy Plugins API).
 * The upload response contains the plugin URL to share/install.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

const key = process.env.WINDY_API_KEY?.trim();
if (!key) {
    console.error('WINDY_API_KEY is missing. Create a Windy Plugins API key at https://api.windy.com/keys');
    process.exit(1);
}

const repo = process.env.WINDY_PLUGIN_REPO?.trim();
if (!repo || !repo.includes('/')) {
    console.error('WINDY_PLUGIN_REPO is missing. Use owner/repo, e.g. qktx/windy-plugin-sounding-lab');
    process.exit(1);
}
const owner = process.env.WINDY_PLUGIN_OWNER?.trim() || repo.split('/')[0];

let sha = process.env.GITHUB_SHA?.slice(0, 7);
if (!sha) {
    try {
        sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
            cwd: root,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    } catch {
        sha = 'local';
    }
}

console.log('Building…');
execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });

const info = { repositoryName: repo, commitSha: sha, repositoryOwner: owner };
const pluginPath = join(dist, 'plugin.json');
const plugin = JSON.parse(readFileSync(pluginPath, 'utf8'));

writeFileSync(join(dist, 'plugin-info.json'), `${JSON.stringify(info, null, 4)}\n`);
writeFileSync(pluginPath, `${JSON.stringify({ ...plugin, ...info }, null, 4)}\n`);

const archive = join(root, 'plugin.tar');
execFileSync('tar', ['cf', archive, '-C', dist, '.'], { stdio: 'inherit' });
const bytes = readFileSync(archive);
console.log(`Archive: ${archive} (${(bytes.length / 1024).toFixed(0)} KiB)`);

if (process.env.WINDY_PUBLISH_DRY_RUN === '1') {
    console.log('Dry run: skipping the upload.');
    process.exit(0);
}

const form = new FormData();
form.append('plugin_archive', new Blob([bytes], { type: 'application/octet-stream' }), 'plugin.tar');

console.log('Uploading to node.windy.com…');
const response = await fetch('https://node.windy.com/plugins/v1.0/upload', {
    method: 'POST',
    headers: { 'x-windy-api-key': key },
    body: form,
});

const text = await response.text();
rmSync(archive, { force: true });

console.log(`HTTP ${response.status}`);
console.log(text);

if (!response.ok) {
    process.exit(1);
}

console.log('\nDone. The response above contains the plugin URL (windy-plugins.com/.../plugin.min.js).');

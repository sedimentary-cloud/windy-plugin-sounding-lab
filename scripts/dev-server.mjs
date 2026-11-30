/**
 * Dev server for the plugin, used instead of rollup-plugin-serve so that:
 *
 *  1. every request is logged with its Origin/User-Agent — you can see whether
 *     Windy even reached the server, which is the key diagnostic when the
 *     developer-mode loader says "server is not running";
 *  2. preflight requests (OPTIONS) get a proper CORS answer, including
 *     Access-Control-Allow-Private-Network, which recent Chrome versions need
 *     when a public site (windy.com) fetches a localhost URL;
 *  3. the same content is served over plain HTTP on HTTP_PORT, as a fallback
 *     that does not involve the self-signed certificate at all
 *     (http://localhost is a "potentially trustworthy" origin, so it is not
 *     blocked as mixed content from an https page).
 *
 * Started by rollup.config.js in watch mode; not meant to be run by hand.
 */

import { createServer as createHttpsServer } from 'node:https';
import { createServer as createHttpServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { keyPEM, certificatePEM } from '@windycom/plugin-devtools';

const HTTPS_PORT = Number(process.env.PLUGIN_PORT || 9997);
const HTTP_PORT = Number(process.env.PLUGIN_HTTP_PORT || 9996);
const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));

const MIME = {
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
};

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    // Needed by Chrome's Private Network Access checks for public -> localhost.
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '600',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cache-Control': 'no-store',
    'Timing-Allow-Origin': '*',
};

const log = (method, path, status, req) => {
    const time = new Date().toTimeString().slice(0, 8);
    const origin = req.headers.origin || '-';
    const ua = (req.headers['user-agent'] || '-').slice(0, 48);
    console.log(`[dev ${time}] ${method} ${path} -> ${status}  origin=${origin}  ua=${ua}`);
};

const indexHtml = (port) => `<!doctype html>
<meta charset="utf-8"><title>Windy plugin dev server</title>
<body style="font:14px system-ui;background:#1c1f24;color:#e6e9ef;padding:2em">
<h3>Windy plugin dev server</h3>
<ul>
  <li><a style="color:#8fd8fb" href="/plugin.js">/plugin.js</a></li>
  <li><a style="color:#8fd8fb" href="/plugin.json">/plugin.json</a></li>
  <li><a style="color:#8fd8fb" href="/plugin.min.js">/plugin.min.js</a></li>
</ul>
<p style="opacity:.6">Load in Windy developer mode:
<code>https://localhost:${port}/plugin.js</code></p>
</body>`;

const handler = async (req, res) => {
    const rawUrl = req.url || '/';
    const pathname = decodeURIComponent(new URL(rawUrl, 'https://dev.local').pathname);

    if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS);
        res.end();
        log('OPTIONS', pathname, 204, req);
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { ...CORS, 'Content-Type': 'text/plain' });
        res.end('method not allowed');
        log(req.method || '?', pathname, 405, req);
        return;
    }

    if (pathname === '/' || pathname === '/index.html') {
        const body = indexHtml(HTTPS_PORT);
        res.writeHead(200, { ...CORS, 'Content-Type': MIME['.html'], 'Content-Length': Buffer.byteLength(body) });
        res.end(req.method === 'HEAD' ? undefined : body);
        log(req.method, pathname, 200, req);
        return;
    }

    const file = normalize(join(ROOT, pathname));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
        res.writeHead(403, { ...CORS, 'Content-Type': 'text/plain' });
        res.end('forbidden');
        log(req.method, pathname, 403, req);
        return;
    }

    try {
        const info = await stat(file);
        if (!info.isFile()) {
            throw new Error('not a file');
        }
        const body = await readFile(file);
        res.writeHead(200, {
            ...CORS,
            'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': body.length,
        });
        res.end(req.method === 'HEAD' ? undefined : body);
        log(req.method, pathname, 200, req);
    } catch {
        res.writeHead(404, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`not found: ${pathname}\n(did the build finish? dist/ is rebuilt on save)`);
        log(req.method, pathname, 404, req);
    }
};

const listen = (server, port, scheme) =>
    new Promise(resolve => {
        server.on('error', error => {
            console.error(`[dev] ${scheme}:${port} failed: ${error.message}`);
            resolve();
        });
        server.listen(port, '0.0.0.0', () => {
            console.log(`[dev] ${scheme}://localhost:${port}/plugin.js`);
            resolve();
        });
    });

console.log('[dev] serving dist/ with CORS + preflight support, logging every request');

await listen(createHttpsServer({ key: keyPEM, cert: certificatePEM }, handler), HTTPS_PORT, 'https');
await listen(createHttpServer(handler), HTTP_PORT, 'http');

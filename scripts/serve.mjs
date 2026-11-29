#!/usr/bin/env node
/*
 * Dependency-free HTTP launcher for the built Gitadel app in dist/.
 *   node scripts/serve.mjs [--port 5173] [--host 127.0.0.1] [--no-open]
 * Module workers do not run from file://, so the game must be served over http.
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const host = opt('host', process.env.HOST ?? '127.0.0.1');
let port = Number(opt('port', process.env.PORT ?? 5173));
const open = !args.includes('--no-open') && !process.env.NO_OPEN;

if (!existsSync(join(root, 'index.html'))) {
  console.error(`No build found in ${root}. Run "npm install" and "npm run build" first.`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (pathname.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }).end('{"error":"Analysis server unavailable"}');
    return;
  }
  let file = resolve(root, `.${pathname}`);
  // never serve anything outside dist/
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    const index = join(file, 'index.html');
    file = existsSync(index) ? index : extname(pathname) ? '' : join(root, 'index.html');
  }
  if (!file || !existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  const ext = extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': statSync(file).size,
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port < 65535) {
    port++;
    server.listen(port, host);
  } else {
    console.error(err.message);
    process.exit(1);
  }
});

server.listen(port, host, () => {
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host.includes(':') ? `[${host}]` : host;
  const url = `http://${displayHost}:${actualPort}/`;
  console.log('');
  console.log('  Gitadel is running');
  console.log(`  > ${url}`);
  console.log(`  > ${url}?preset=small   (~500 files, fastest)`);
  console.log(`  > ${url}?preset=large   (~60k files)`);
  console.log('');
  console.log('  Close this window or press Ctrl+C to stop.');
  if (open) {
    const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
      spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    } catch {
      /* no browser opener available: the URL is printed above */
    }
  }
});

// Writes dist/public/sw.js: an offline cache for the app shell only.
// No medical input, API response or reference data is ever cached.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function workerSource(shell, version) {
  return `// Generated from the compiled shell. No medical input is cached.
const CACHE_PREFIX = 'app-shell-';
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(version)};
const SHELL = ${JSON.stringify(shell)};
const ALLOWED = new Set(SHELL);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL.map(url => new Request(url, {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  // Strict allowlist: no POST, API, reference data, query strings, reports,
  // external OCR downloads, or arbitrary URLs can enter this cache.
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.search || !ALLOWED.has(url.pathname)) return;
  if (request.mode === 'navigate') {
    if (url.pathname !== '/') return;
    event.respondWith(fetch(request, {cache:'no-store'}).catch(async () => {
      const cached = await (await caches.open(CACHE_NAME)).match('/');
      if (cached) return cached;
      throw new Error('APP_SHELL_UNAVAILABLE');
    }));
  } else {
    event.respondWith((async () =>
      (await (await caches.open(CACHE_NAME)).match(url.pathname)) || fetch(request))());
  }
});
`;
}

async function build() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const output = path.join(root, 'dist/public');
  const assets = (await readdir(path.join(output, 'assets'))).filter(f => /\.(?:js|css)$/.test(f));
  const icons = await readdir(path.join(output, 'icons'));
  const shell = ['/', '/favicon.svg', '/manifest.webmanifest',
    ...icons.map(f => `/icons/${f}`), ...assets.map(f => `/assets/${f}`)].sort();
  const hash = createHash('sha256');
  hash.update(workerSource([], ''));
  for (const url of shell) {
    hash.update(url);
    hash.update(await readFile(path.join(output, url === '/' ? 'index.html' : url.slice(1))));
  }
  // Reference edits also invalidate the shell, but references are NEVER cached.
  for (const file of ['brand_map.json', 'interactions.json'])
    hash.update(await readFile(path.join(root, 'data', file)));
  const version = hash.digest('hex').slice(0, 20);
  await writeFile(path.join(output, 'sw.js'), workerSource(shell, version));
  console.log('Built app-shell service worker:', version);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();

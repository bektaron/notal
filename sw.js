// Service worker (R24, 13.2): caches the app shell listed in shell.json under the name kitap-<version>.
// Cache-first for the shell; no data is cached. skipWaiting + clients.claim; activate deletes other kitap-* caches.
const PREFIX = 'kitap-';

async function shell() {
  const res = await fetch('./shell.json', { cache: 'no-store' });
  return res.json();
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const { version, files } = await shell();
    const cache = await caches.open(PREFIX + version);
    await cache.addAll(files.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const { version } = await shell().catch(() => ({ version: null }));
    if (version !== null) {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== PREFIX + version) await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const hit = await caches.match(event.request);
    return hit || fetch(event.request);
  })());
});

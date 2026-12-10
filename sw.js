// Service worker (R24, 13.2): caches the app shell listed in shell.json under the name kitap-<version>.
// Cache-first for the shell; no data is cached. skipWaiting + clients.claim; activate deletes other kitap-* caches.
const PREFIX = 'kitap-';
// Browsers re-install a service worker only when the bytes of sw.js change, so the shell version is
// written here too; a test fails when it differs from shell.json. Raise both together.
const VERSION = 13;

async function shell() {
  const res = await fetch('./shell.json', { cache: 'no-store' });
  return { ...(await res.json()), version: VERSION };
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
  // R87 (design-drive B10): a request to another origin (Bul, the Drive bridge) is left to the browser.
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const hit = await caches.match(event.request);
    return hit || fetch(event.request);
  })());
});

/**
 * Harvest OMS – Service Worker v2.2.0
 *  • Pre-caches the full app shell so the app opens with no connection.
 *  • Never intercepts POST requests: submissions are queued in IndexedDB by the app,
 *    so there is exactly one queue and no double-sending.
 *  • Background Sync (Chrome/Android) runs the same sync engine as the page (db.js).
 */
importScripts('./db.js');

const CACHE_VERSION = 'v3.5.0';
const STATIC_CACHE = 'harvest-static-' + CACHE_VERSION;
const RUNTIME_CACHE = 'harvest-runtime-' + CACHE_VERSION;
const WEATHER_TTL = 30 * 60 * 1000;

const APP_SHELL = [
  './', './index.html', './styles.css', './db.js', './effects.js', './app.js', './forms.js', './pages.js', './sap.js', './insights.js', './idcard.js', './messages.js', './palms.js', './assets.js', './materials.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon-32.png',
  './backgrounds/bg-sunrise.jpg'   // default photo; the others are saved for offline use the first time someone picks them
];
const OPTIONAL_REMOTE = [
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    // App shell must cache completely, otherwise the install fails and the old version stays active.
    await cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(OPTIONAL_REMOTE.map((u) => cache.add(new Request(u, { mode: 'no-cors' })).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('harvest-') && k !== STATIC_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;                        // POSTs go straight to the network
  const url = new URL(req.url);
  if (!url.protocol.startsWith('http')) return;
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return; // API: network only
  if (url.hostname === 'api.open-meteo.com') { event.respondWith(weather(req)); return; }
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') { event.respondWith(navigate(req)); return; }
    event.respondWith(staleWhileRevalidate(req));
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com|cdn\.sheetjs\.com|drive\.google\.com/.test(url.hostname)) { event.respondWith(cacheFirst(req)); return; }
});

async function navigate(req) {
  try {
    const res = await fetch(req);
    if (res && res.ok) (await caches.open(STATIC_CACHE)).put('./index.html', res.clone());
    return res;
  } catch (e) {
    return (await caches.match('./index.html', { ignoreSearch: true })) || (await caches.match('./')) || new Response('Offline', { status: 503 });
  }
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return cached || (await network) || new Response('', { status: 504 });
}
async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) (await caches.open(RUNTIME_CACHE)).put(req, res.clone());
    return res;
  } catch (e) { return new Response('', { status: 504 }); }
}
/** Weather: network first; cached copy only if < 30 min old. Never invents data. */
async function weather(req) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) {
      const body = await res.clone().blob();
      const headers = new Headers(res.headers); headers.set('sw-fetched-at', String(Date.now()));
      cache.put(req, new Response(body, { status: res.status, headers }));
    }
    return res;
  } catch (e) {
    const c = await cache.match(req);
    if (c && Date.now() - Number(c.headers.get('sw-fetched-at') || 0) < WEATHER_TTL) return c;
    return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
}

// Background Sync – fires when connectivity returns, even if the app tab was closed (Chromium browsers).
self.addEventListener('sync', (event) => {
  if (event.tag === 'harvest-sync') event.waitUntil(HarvestSync.run({ source: 'background' }));
});
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'harvest-sync') event.waitUntil(HarvestSync.run({ source: 'periodic' }));
});

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SKIP_WAITING') self.skipWaiting();
  if (msg.type === 'SYNC_NOW') event.waitUntil(HarvestSync.run({ source: 'sw-message' }));
});


// ---------------------------------------------------------------------------
// Push notifications (Firebase Cloud Messaging sends data-only messages; we show them here,
// so they appear even when the app is closed). If the app is open and in front, it refreshes instead.
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let d = {};
  try { const j = event.data ? event.data.json() : {}; d = j.data || j.notification || j; }
  catch (e) { d = { title: 'Harvest OMS', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach((w) => w.postMessage({ type: 'PUSH', data: d }));
    const front = wins.find((w) => w.focused && w.visibilityState === 'visible');
    if (front && d.tag !== 'test') return;            // the open app already shows it
    await self.registration.showNotification(d.title || 'Harvest OMS', {
      body: d.body || '', icon: './icons/icon-192.png', badge: './icons/favicon-32.png', tag: d.tag || undefined, renotify: !!d.tag,
      vibrate: [200, 100, 200], data: { link: d.link || '#dashboard' }
    });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '#sync-center';   // sync notifications have no link
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if (w.url.indexOf(self.registration.scope) === 0) { await w.focus(); w.postMessage({ type: 'OPEN', link: link }); return; } }
    await self.clients.openWindow(new URL('./index.html' + link, self.registration.scope).href);
  })());
});

// オフラインでも開けるようにアプリ本体をキャッシュする（記録データは端末内に保存）
const CACHE = 'care-record-v4';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './ai.html', './ai.webmanifest', './ai-icon.svg', './sync.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});

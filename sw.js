/* Garde l'application sur le téléphone. Changer VERSION à chaque mise à jour des fichiers. */
const VERSION = 'pds-14';
const FILES = ['./', 'style.css', 'core.js', 'share.js', 'areas.js', 'relief.js', 'wx.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((e.request.mode === 'navigate' ? caches.match('./') : caches.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});

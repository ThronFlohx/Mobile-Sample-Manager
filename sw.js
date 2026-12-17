// Service Worker: macht die App offline-fähig (App-Shell-Cache).
const CACHE = 'msm-v1.11.0';
const ASSETS = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/e2s.js', 'js/dsp.js', 'js/ops.js', 'js/ui.js', 'js/audio.js', 'js/store.js', 'js/state.js', 'js/library.js', 'js/cutter.js', 'js/pitch.js', 'js/glass.js',
  'js/pattern.js', 'js/tools.js', 'js/peek.js', 'js/share.js', 'js/hub.js', 'js/codec.js', 'js/hub-config.js', 'js/handbuch.js', 'js/handbuch-inhalt.js', 'js/handbuch-synth.js', 'js/vendor/qrcode.mjs', 'js/vendor/jsQR.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netzwerk zuerst (damit Updates sofort ankommen), offline aus dem Cache
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});

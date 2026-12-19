// Service Worker: macht die App offline-fähig (App-Shell-Cache).
const CACHE = 'msm-v1.33.0';
const ASSETS = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/e2s.js', 'js/dsp.js', 'js/ops.js', 'js/ui.js', 'js/audio.js', 'js/store.js', 'js/state.js', 'js/library.js', 'js/cutter.js', 'js/pitch.js', 'js/glass.js',
  'js/pattern.js', 'js/tools.js', 'js/peek.js', 'js/share.js', 'js/hub.js', 'js/codec.js', 'js/hub-config.js', 'js/handbuch.js', 'js/handbuch-inhalt.js', 'js/handbuch-synth.js', 'js/vendor/qrcode.mjs', 'js/vendor/jsQR.js',
  'js/fx.js', 'js/fxsynth.js', 'js/fx-worker.js', 'js/fxbuild.js', 'js/fxbau.js', 'js/fxcore.js', 'js/knob.js', 'js/fxvoice.js', 'js/fxui.js', 'js/kick.js', 'js/kicksynth.js', 'js/kick-worker.js', 'js/melo.js', 'js/melotheory.js', 'js/melogen.js', 'js/melosynth.js', 'js/melo-worker.js', 'js/riff.js', 'js/liveset.js', 'js/melorender.js',
  'js/stems.js', 'js/stems-worker.js', 'js/vendor/ort/ort.wasm.min.mjs', 'js/vendor/ort/ort-wasm-simd-threaded.mjs',
  'assets/ClearALL.e2sallpat.gz', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', (e) => {
  // cache: 'reload' umgeht den HTTP-Cache des Browsers (GitHub Pages: 10 min) – sonst landen alte Dateien im neuen Cache
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE && k !== 'msm-models').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// „Teilen → Mobile Sample Manager“ (Android): Dateien annehmen, kurz ablegen, App im Cutter öffnen
const SHARE = 'msm-share';
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'POST' || u.origin !== location.origin || !u.pathname.endsWith('/share-target')) return;
  e.respondWith((async () => {
    let n = 0;
    try {
      const fd = await e.request.formData();
      const files = fd.getAll('media').filter((f) => f && typeof f !== 'string' && f.size);
      await caches.delete(SHARE);
      const c = await caches.open(SHARE);
      for (const f of files) {
        await c.put(new Request(`share/${n++}`), new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || 'Geteilt') } }));
      }
    } catch (err) { /* leer → App zeigt Hinweis */ }
    return Response.redirect(new URL(`./?shared=${n}#loop`, self.registration.scope).href, 303);
  })());
});
// Cross-Origin-Isolation (COOP/COEP) für eigene Seiten und Skripte: erst damit darf der Stem-Splitter mehrere
// Prozessorkerne nutzen (SharedArrayBuffer). Fremde Ressourcen lädt die App nur per CORS (Supabase) – das bleibt erlaubt.
function isolate(res) {
  if (!res || res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0 || (res.status >= 300 && res.status < 400)) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
const needsIso = (req) => req.mode === 'navigate' || req.destination === 'worker' || req.destination === 'script' || req.destination === 'sharedworker';

// Netzwerk zuerst (damit Updates sofort ankommen), offline aus dem Cache
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const iso = needsIso(e.request);
  e.respondWith(
    // no-cache: immer beim Server nachfragen (304 ist billig), nie eine veraltete Kopie aus dem HTTP-Cache nehmen
    fetch(e.request.mode === 'navigate' ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(e.request, { cache: 'no-cache' })).then((res) => {
      if (!res.ok) return iso ? isolate(res) : res;
      // Modell + Rechenkern (zusammen ~45–75 MB) legt der Stem-Splitter selbst dauerhaft ab (Cache „msm-models“)
      if (!/\/models\/|\.wasm$/.test(e.request.url)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      }
      return iso ? isolate(res) : res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')).then((r) => (iso ? isolate(r) : r)))
  );
});

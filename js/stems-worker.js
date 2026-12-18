// stems-worker.js — Stem-Splitter im Hintergrund (Web Worker, ES-Modul).
//
// Modell: SCNet bzw. SCNet-large (Tong et al., „SCNet: Sparse Compression Network for Music Source Separation“,
// ICASSP 2024; Gewichte MIT, starrytong/SCNet) als ONNX mit int8-Gewichten von huggingface.co/audiojs, ausgeführt mit
// onnxruntime-web (MIT). STFT/iSTFT liegen außerhalb des Graphen; Segmentierung, Überblendung und Normalisierung
// folgen demix() aus ZFTurbo/Music-Source-Separation-Training (MIT) in der JS-Fassung von @audio/neural-separate
// (MIT, audiojs) – siehe models/LICENSE-SCNet.txt und README.
//
// Eingabe: Stereo 44,1 kHz. Ausgabe: Vocals und Music (= Mix − Vocals, optional auch − Drums), je Mono 44,1 kHz.
//
// Speicher: Das Original rechnet mit Stücken von 476 STFT-Frames (11 s) und braucht dafür über 1,3 GB – zu viel
// für Handys (Chrome-Absturz „Oh nein!“). Die Modelle hier sind auf kürzere Stücke umgebaut (gleiche Gewichte,
// nur die festen Formen und die vier Fourier-Matrizen über die Zeit neu berechnet): SCNet T = 120 (2,8 s, ~0,4 GB),
// SCNet-large T = 96 (2,2 s, ~0,8 GB). Qualitätsverlust auf MUSDB18-Ausschnitten ≈ 0,3 dB (SDR).
import * as ort from './vendor/ort/ort.wasm.min.mjs';

const BASE = new URL('./vendor/ort/', import.meta.url).href;
ort.env.wasm.wasmPaths = BASE;
// Anzahl Kerne gibt die Seite mit (stems.js – iPads erkennt man nur dort); ohne Cross-Origin-Isolation nur einer
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

const SOURCES = ['drums', 'bass', 'other', 'vocals'];
const N_FFT = 4096, HOP = 1024, F = N_FFT / 2 + 1, PAD = N_FFT / 2;
const SCALE = 1 / Math.sqrt(N_FFT); // torch.stft(normalized=True)
// t: STFT-Frames je Stück (fest im Modell), Stücklänge wie im Original: (t − 1)·hop − 1300 (476 → 485100)
const MODELS = {
  scnet: { url: '../models/scnet-t120.int8.onnx', bytes: 11197164, t: 120 },
  'scnet-large': { url: '../models/scnet-large-t96.int8.onnx', bytes: 43337517, t: 96 },
};
const segLen = (t) => (t - 1) * HOP - 1300;

// ---------------------------------------------------------------- FFT (Radix-2, komplex, In-Place)
const FFT = (() => {
  const n = N_FFT, rev = new Uint16Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0, bits = Math.log2(n); i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  const re = new Float64Array(n), im = new Float64Array(n);
  // sign −1: Vorwärts, +1: invers (ohne 1/n)
  function run(sign) {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0, w = 0; k < half; k++, w += step) {
          const c = cos[w], d = sign * sin[w], a = s + k, b = a + half;
          const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
  }
  return { re, im, run };
})();

const reflect = (i, n) => { if (n === 1) return 0; const p = 2 * (n - 1); i = ((i % p) + p) % p; return i < n ? i : p - i; };

/** STFT eines Kanals (zentriert, Reflect-Pad, Rechteckfenster) direkt in die Eingabe-Ebenen [F, T] schreiben */
function stftInto(x, zr, zi, T) {
  const len = Math.max(x.length, (T - 1) * HOP); // SCNet.forward füllt auf (T − 1)·hop auf
  const at = (i) => (i < x.length ? x[i] : 0);
  for (let t = 0; t < T; t++) {
    const pos = t * HOP - PAD;
    for (let i = 0; i < N_FFT; i++) { const k = pos + i; FFT.re[i] = k < 0 || k >= len ? at(reflect(k, len)) : at(k); FFT.im[i] = 0; }
    FFT.run(-1);
    for (let f = 0; f < F; f++) { zr[f * T + t] = FFT.re[f] * SCALE; zi[f * T + t] = FFT.im[f] * SCALE; }
  }
}

// Puffer werden wiederverwendet: Safari (iPad/iPhone) räumt Speicher in Workern nur zögerlich auf, viele neue
// Arrays pro Stück lassen den Verbrauch dort wachsen, bis iOS die Seite beendet (weißer Bildschirm)
const bufs = {};
const buf = (key, Ctor, n) => { let b = bufs[key]; if (!b || b.length !== n) b = bufs[key] = new Ctor(n); return b; };

/** iSTFT der Ebenen [F, T] (Werte schon durch SCALE geteilt) → L Samples (Puffer wird beim nächsten Aufruf überschrieben) */
function istftFrom(z, offRe, offIm, L, T) {
  const out = buf('ola', Float64Array, (T - 1) * HOP + N_FFT);
  out.fill(0);
  for (let t = 0; t < T; t++) {
    for (let f = 0; f < F; f++) { FFT.re[f] = z[offRe + f * T + t] / SCALE; FFT.im[f] = z[offIm + f * T + t] / SCALE; }
    FFT.im[0] = 0; FFT.im[F - 1] = 0;
    for (let f = F; f < N_FFT; f++) { FFT.re[f] = FFT.re[N_FFT - f]; FFT.im[f] = -FFT.im[N_FFT - f]; }
    FFT.run(1);
    const pos = t * HOP;
    for (let i = 0; i < N_FFT; i++) out[pos + i] += FFT.re[i] / N_FFT;
  }
  // Fensterhüllkurve (Rechteckfenster: Anzahl überlappender Frames), Center-Pad entfernen
  const res = buf('res', Float32Array, L);
  for (let i = 0; i < L; i++) {
    const j = i + PAD;
    let cnt = 0;
    for (let t = Math.max(0, Math.ceil((j - N_FFT + 1) / HOP)); t < T && t * HOP <= j; t++) cnt++;
    res[i] = cnt ? out[j] / cnt : 0;
  }
  return res;
}

// ---------------------------------------------------------------- Modell laden
const sessions = new Map();
let GRAPH_OPT = 'disabled';
let device = null;

// Dateien dauerhaft im Cache „msm-models“ ablegen (übersteht App-Updates); beim ersten Mal mit Fortschritt laden
async function cachedBytes(url, size, onProgress) {
  let cache = null;
  try { cache = await caches.open('msm-models'); } catch (e) { /* kein Cache (privater Modus) */ }
  const hit = cache && (await cache.match(url));
  if (hit) { onProgress(1); return new Uint8Array(await hit.arrayBuffer()); }
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error(`Download des KI-Modells fehlgeschlagen (${res.status}${res.status === 404 ? ': Datei nicht auf dem Server' : ''})`), { download: true });
  const total = +res.headers.get('content-length') || size;
  let buf;
  if (!res.body) buf = new Uint8Array(await res.arrayBuffer());
  else {
    const parts = [];
    const reader = res.body.getReader();
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      onProgress(Math.min(1, got / total));
    }
    buf = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { buf.set(p, o); o += p.length; }
  }
  if (size && buf.length !== size) throw new Error('Download unvollständig – bitte nochmal versuchen');
  if (cache) {
    try {
      const name = url.split('/').pop();
      // alte Fassungen derselben Datei und nicht mehr benutzte Modelle wegräumen
      const keep = new Set([WASM.url, ...Object.values(MODELS).map((m) => new URL(m.url, import.meta.url).href)]);
      for (const k of await cache.keys()) if (k.url !== url && (k.url.split('/').pop() === name || (/\/models\//.test(k.url) && !keep.has(k.url)))) await cache.delete(k);
      await cache.put(url, new Response(buf.slice().buffer, { headers: { 'Content-Type': 'application/octet-stream' } }));
    } catch (e) { /* Speicher voll: nächstes Mal neu laden */ }
  }
  return buf;
}

const WASM = { url: new URL('./vendor/ort/ort-wasm-simd-threaded.wasm', import.meta.url).href, bytes: 14848852 };
/** Rechenkern (wasm) + Modell laden; Fortschritt gewichtet nach Größe */
async function fetchAll(name, onProgress) {
  const m = MODELS[name], murl = new URL(m.url, import.meta.url).href;
  const tot = WASM.bytes + m.bytes;
  let a = 0, b = 0;
  const upd = () => onProgress((a * WASM.bytes + b * m.bytes) / tot);
  const [wasm, model] = await Promise.all([
    ort.env.wasm.wasmBinary ? Promise.resolve(null) : cachedBytes(WASM.url, WASM.bytes, (p) => { a = p; upd(); }),
    cachedBytes(murl, m.bytes, (p) => { b = p; upd(); }),
  ]);
  if (wasm) ort.env.wasm.wasmBinary = wasm.buffer;
  return model;
}

/** Ist schon alles für dieses Modell geladen? (für den Hinweis „einmalig X MB“) */
async function isCached(name) {
  try {
    const c = await caches.open('msm-models');
    return !!(await c.match(WASM.url)) && !!(await c.match(new URL(MODELS[name].url, import.meta.url).href));
  } catch (e) { return false; }
}

async function session(name, onProgress) {
  if (sessions.has(name)) return sessions.get(name);
  const bytes = await fetchAll(name, onProgress);
  // Nur CPU (WebAssembly, mehrere Kerne): auf allen Handys gleich verlässlich
  // Ohne Graph-Optimierung bleiben die int8-Gewichte klein (sonst werden sie beim Laden zu float32 entpackt),
  // ohne Arena/Speicherplan wird Zwischenspeicher nach jedem Stück wieder frei
  const s = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'], graphOptimizationLevel: GRAPH_OPT, enableCpuMemArena: false, enableMemPattern: false,
  });
  device = 'wasm';
  sessions.set(name, s);
  return s;
}

// ---------------------------------------------------------------- Trennen
let cancelled = false;

async function separate({ channels, model = 'scnet', step = 0.5, drums = false, threads = 0 }) {
  cancelled = false;
  const post = (o) => self.postMessage(o);
  if (threads && !sessions.size) ort.env.wasm.numThreads = self.crossOriginIsolated ? threads : 1;
  const sess = await session(model, (p) => post({ type: 'progress', phase: 'load', p }));
  post({ type: 'device', device, threads: ort.env.wasm.numThreads });

  const C = 2, N = channels[0].length;
  const chs = channels.length === 1 ? [channels[0], channels[0]] : channels.slice(0, 2);
  // Normalisieren über den ganzen Song (Mittelwert/Abweichung des Mono-Mix), Stems später zurückskalieren
  let mean = 0;
  for (let i = 0; i < N; i++) mean += (chs[0][i] + chs[1][i]) / 2;
  mean /= N;
  let sq = 0;
  for (let i = 0; i < N; i++) { const v = (chs[0][i] + chs[1][i]) / 2 - mean; sq += v * v; }
  const std = Math.sqrt(sq / Math.max(1, N - 1)) + 1e-8;

  const T = MODELS[model].t, L = segLen(T), stp = Math.max(1, Math.floor(L * step)), border = L - stp, wide = N > 2 * border;
  const M = wide ? N + 2 * border : N;
  // normalisierter, an den Rändern gespiegelter Song (ohne Kopie: Index umrechnen)
  const xAt = (c, i) => (chs[c][wide ? reflect(i - border, N) : i] - mean) / std;
  const fade = Math.floor(L * 0.1);
  const starts = [];
  for (let s = 0; ; s += stp) { starts.push(s); if (s + L >= M) break; }

  const want = drums ? [3, 0] : [3]; // vocals (+ drums)
  // Ausgabe ist Mono: Kanäle gleich beim Aufsummieren mitteln (spart die Hälfte des Speichers)
  const acc = want.map(() => new Float32Array(M));
  const wsum = new Float32Array(M);
  const spec = new Float32Array(2 * C * F * T), seg = new Float32Array(L);
  const inName = sess.inputNames[0], outName = sess.outputNames[0];
  // Eingabe-Tensor einmal anlegen (vorab angelegte Ausgabe-Tensoren füllt der CPU-Rechenkern nicht – geprüft)
  const inT = new ort.Tensor('float32', spec, [1, 2 * C, F, T]);
  const t0 = performance.now();

  for (let k = 0; k < starts.length; k++) {
    if (cancelled) throw new Error('abgebrochen');
    const start = starts[k], len = Math.min(L, M - start), refl = len > L / 2;
    for (let c = 0; c < C; c++) {
      const x = seg; // ein Puffer für beide Kanäle reicht (STFT liest ihn sofort)
      for (let i = 0; i < L; i++) x[i] = i < len ? xAt(c, start + i) : refl ? xAt(c, start + reflect(i, len)) : 0;
      stftInto(x, spec.subarray(2 * c * F * T, (2 * c + 1) * F * T), spec.subarray((2 * c + 1) * F * T, (2 * c + 2) * F * T), T);
    }
    const res = await sess.run({ [inName]: inT });
    const z = res[outName].data;
    for (let j = 0; j < want.length; j++) {
      for (let c = 0; c < C; c++) {
        const b = 2 * (want[j] * C + c) * F * T;
        const y = istftFrom(z, b, b + F * T, L, T);
        const a = acc[j];
        for (let i = 0; i < len; i++) {
          let w = 1;
          if (k > 0 && i < fade) w = i / (fade - 1);
          if (k < starts.length - 1 && i >= L - fade) w = Math.min(w, (L - 1 - i) / (fade - 1));
          a[start + i] += (y[i] * w) / C;
          if (j === 0 && c === 0) wsum[start + i] += w;
        }
      }
    }
    res[outName].dispose?.(); // Verweis sofort lösen, damit der Speicher früh frei wird
    const el = (performance.now() - t0) / 1000;
    post({ type: 'progress', phase: 'run', p: (k + 1) / starts.length, eta: (el / (k + 1)) * (starts.length - k - 1) });
  }

  // Zurück auf Song-Länge, zurückskalieren; Music = Mix − Vocals (− Drums); beides als Mono
  const off = wide ? border : 0;
  const vocals = new Float32Array(N), music = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const ws = wsum[i + off] || 1;
    const v = (acc[0][i + off] / ws) * std;
    let m = (chs[0][i] + chs[1][i]) / C - v;
    if (drums) m -= (acc[1][i + off] / ws) * std;
    vocals[i] = v; music[i] = m;
  }
  return { vocals, music, seconds: (performance.now() - t0) / 1000 };
}

self.onmessage = async (e) => {
  const d = e.data;
  if (d.type === 'cancel') { cancelled = true; return; }
  if (d.type === 'cached') { self.postMessage({ type: 'cached', id: d.id, cached: await isCached(d.model) }); return; }
  if (d.type === 'opts') { if (d.graphOpt) GRAPH_OPT = d.graphOpt; if (d.threads) ort.env.wasm.numThreads = d.threads; return; } // nur für Tests
  if (d.type !== 'run') return;
  try {
    const r = await separate(d);
    self.postMessage({ type: 'done', ...r, device }, [r.vocals.buffer, r.music.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || String(err), download: !!err?.download });
  }
};

// dsp.js — Audio-Verarbeitung ohne DOM (läuft auch in Node):
// WAV lesen/schreiben, Stille-Erkennung, BPM-Erkennung, Time-Stretching (Phase-Vocoder & WSOLA).

// ---------------------------------------------------------------- Konvertierung
export function int16ToFloatChannels(pcm, channels) {
  const frames = Math.floor(pcm.length / channels);
  const out = [];
  for (let c = 0; c < channels; c++) {
    const ch = new Float32Array(frames);
    for (let i = 0; i < frames; i++) ch[i] = pcm[i * channels + c] / 32768;
    out.push(ch);
  }
  return out;
}

export function floatChannelsToInt16(chs) {
  const channels = chs.length;
  const frames = chs[0].length;
  const out = new Int16Array(frames * channels);
  for (let c = 0; c < channels; c++) {
    const ch = chs[c];
    for (let i = 0; i < frames; i++) {
      let v = Math.round(ch[i] * 32767);
      out[i * channels + c] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
  }
  return out;
}

export function mixToMono(chs) {
  if (chs.length === 1) return chs[0];
  const n = chs[0].length;
  const out = new Float32Array(n);
  for (const ch of chs) for (let i = 0; i < n; i++) out[i] += ch[i];
  for (let i = 0; i < n; i++) out[i] /= chs.length;
  return out;
}

export function peakOf(chs) {
  let p = 0;
  for (const ch of chs) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > p) p = a; }
  return p;
}

export function normalize(chs, target = 0.98) {
  const p = peakOf(chs);
  if (p < 1e-6) return chs;
  const g = target / p;
  return chs.map((ch) => ch.map((v) => v * g));
}

/** Ziel-Format des Electribe */
export const TARGET_RATE = 48000;

/**
 * Hochwertiges Resampling (gefensterter Sinc, Blackman, 32 Stützstellen je Seite).
 * Bei Downsampling wird die Grenzfrequenz automatisch abgesenkt (kein Aliasing).
 */
export function resample(chs, fromRate, toRate) {
  if (fromRate === toRate) return chs;
  const ratio = fromRate / toRate;               // Eingabe-Samples pro Ausgabe-Sample
  const cutoff = Math.min(1, toRate / fromRate) * 0.97;
  const half = 32;                                // Halbe Filterlänge (in Eingabe-Samples, skaliert)
  const width = Math.ceil(half / cutoff);
  const outLen = Math.max(1, Math.round(chs[0].length / ratio));
  // Tabelle des Filterkerns (fein abgetastet, linear interpoliert)
  const OVS = 512;
  const tableLen = width * OVS + 2;
  const table = new Float32Array(tableLen);
  for (let i = 0; i < tableLen; i++) {
    const x = i / OVS;                            // Abstand in Eingabe-Samples
    const t = x * cutoff;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const w = x >= width ? 0 : 0.42 + 0.5 * Math.cos((Math.PI * x) / width) + 0.08 * Math.cos((2 * Math.PI * x) / width);
    table[i] = cutoff * sinc * w;
  }
  return chs.map((ch) => {
    const n = ch.length;
    const out = new Float32Array(outLen);
    for (let o = 0; o < outLen; o++) {
      const x = o * ratio;
      const c = Math.floor(x);
      let acc = 0;
      const a = Math.max(0, c - width + 1), b = Math.min(n - 1, c + width);
      for (let i = a; i <= b; i++) {
        const d = Math.abs(x - i) * OVS;
        const k = d | 0;
        if (k >= tableLen - 1) continue;
        const f = d - k;
        acc += ch[i] * (table[k] + (table[k + 1] - table[k]) * f);
      }
      out[o] = acc;
    }
    return out;
  });
}

// ---------------------------------------------------------------- WAV
/** WAV-Datei (PCM 8/16/24/32, Float32) parsen → { rate, channels: Float32Array[] } oder null */
export function parseWav(buffer) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const str = (a, b) => String.fromCharCode(...u8.subarray(a, b));
  if (u8.length < 12 || str(0, 4) !== 'RIFF' || str(8, 12) !== 'WAVE') return null;
  let pos = 12, fmt = null, data = null;
  while (pos + 8 <= u8.length) {
    const id = str(pos, pos + 4); const size = dv.getUint32(pos + 4, true);
    if (id === 'fmt ') fmt = { start: pos + 8, size };
    else if (id === 'data') data = { start: pos + 8, size: Math.min(size, u8.length - pos - 8) };
    pos += 8 + size + (size & 1);
  }
  if (!fmt || !data) return null;
  let tag = dv.getUint16(fmt.start, true);
  const nch = dv.getUint16(fmt.start + 2, true);
  const rate = dv.getUint32(fmt.start + 4, true);
  const bits = dv.getUint16(fmt.start + 14, true);
  if (tag === 0xfffe && fmt.size >= 26) tag = dv.getUint16(fmt.start + 24, true);
  if (tag !== 1 && tag !== 3) return null;
  const bps = bits / 8;
  const frames = Math.floor(data.size / (bps * nch));
  const chs = Array.from({ length: nch }, () => new Float32Array(frames));
  let p = data.start;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let v;
      if (tag === 3) v = bits === 64 ? dv.getFloat64(p, true) : dv.getFloat32(p, true);
      else if (bits === 8) v = (dv.getUint8(p) - 128) / 128;
      else if (bits === 16) v = dv.getInt16(p, true) / 32768;
      else if (bits === 24) v = ((dv.getUint8(p + 2) << 24 | dv.getUint8(p + 1) << 16 | dv.getUint8(p) << 8) >> 8) / 8388608;
      else if (bits === 32) v = dv.getInt32(p, true) / 2147483648;
      else return null;
      chs[c][i] = v;
      p += bps;
    }
  }
  return { rate, channels: chs };
}

/** Float-Kanäle → 16-bit WAV (Uint8Array) */
export function encodeWav(chs, rate) {
  const pcm = floatChannelsToInt16(chs);
  return encodeWavInt16(pcm, rate, chs.length);
}

export function encodeWavInt16(pcm, rate, channels) {
  const dataLen = pcm.length * 2;
  const out = new Uint8Array(44 + dataLen);
  const dv = new DataView(out.buffer);
  const w = (p, s) => { for (let i = 0; i < s.length; i++) out[p + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + dataLen, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, channels, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * channels * 2, true); dv.setUint16(32, channels * 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, dataLen, true);
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, dataLen), 44);
  return out;
}

// ---------------------------------------------------------------- Stille
/**
 * Findet stille Stellen am Ende eines Int16-Samples.
 * Liefert die neue Länge in Frames (inkl. kurzem Ausklang) – oder die alte, wenn nichts zu kürzen ist.
 */
export function trailingSilenceCut(pcm, channels, rate, { thresholdDb = -60, padMs = 10 } = {}) {
  const frames = Math.floor(pcm.length / channels);
  const thr = Math.pow(10, thresholdDb / 20) * 32768;
  let last = -1;
  for (let i = frames - 1; i >= 0; i--) {
    let loud = false;
    for (let c = 0; c < channels; c++) if (Math.abs(pcm[i * channels + c]) > thr) { loud = true; break; }
    if (loud) { last = i; break; }
  }
  if (last < 0) return { newFrames: Math.min(frames, Math.round(rate * 0.01)), frames, silent: true };
  const pad = Math.round((rate * padMs) / 1000);
  const newFrames = Math.min(frames, last + 1 + pad);
  return { newFrames, frames, silent: false };
}

/** Int16-Sample auf Länge kürzen, mit kurzem Fade-out gegen Klicks. */
export function cutInt16(pcm, channels, newFrames, rate, fadeMs = 5) {
  const out = pcm.slice(0, newFrames * channels);
  const fade = Math.min(newFrames, Math.round((rate * fadeMs) / 1000));
  for (let i = 0; i < fade; i++) {
    const g = i / fade; // läuft vom Ende rückwärts: letzter Frame = 0
    const f = newFrames - 1 - i;
    for (let c = 0; c < channels; c++) out[f * channels + c] = Math.round(out[f * channels + c] * g);
  }
  return out;
}

// ---------------------------------------------------------------- FFT
const fftCache = new Map();
function fftTables(n) {
  let t = fftCache.get(n);
  if (t) return t;
  const levels = Math.log2(n);
  if (levels % 1) throw new Error('FFT-Größe muss 2^n sein');
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0, x = i;
    for (let j = 0; j < levels; j++) { r = (r << 1) | (x & 1); x >>= 1; }
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  t = { rev, cos, sin };
  fftCache.set(n, t);
  return t;
}

/** In-place komplexe FFT (inverse = true → ohne 1/n Skalierung) */
export function fft(re, im, inverse = false) {
  const n = re.length;
  const { rev, cos, sin } = fftTables(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = cos[k], wi = inverse ? sin[k] : -sin[k];
        const a = i + j, b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

// ---------------------------------------------------------------- BPM
/**
 * Onset-Stärke (Spectral Flux) – liefert { env, low, hopSec, offsetSec }
 * env = alle Frequenzen, low = nur bis ca. 1,5 kHz (Kick, Snare-Körper, Bass – ohne Hi-Hats)
 */
export function onsetEnvelope(mono, rate) {
  // auf ~12 kHz reduzieren für Geschwindigkeit
  const dec = Math.max(1, Math.floor(rate / 11025));
  const sr = rate / dec;
  const N = 1024, H = 128;
  const len = Math.floor(mono.length / dec);
  const x = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let s = 0; for (let k = 0; k < dec; k++) s += mono[i * dec + k];
    x[i] = s / dec;
  }
  const w = hann(N);
  const frames = Math.max(0, Math.floor((len - N) / H));
  const env = new Float32Array(frames), envLo = new Float32Array(frames);
  const kLo = Math.max(4, Math.round((1500 / sr) * N));
  let prev = new Float32Array(N / 2), cur = new Float32Array(N / 2);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    const off = f * H;
    for (let i = 0; i < N; i++) { re[i] = x[off + i] * w[i]; im[i] = 0; }
    fft(re, im);
    let flux = 0, fluxLo = 0;
    for (let k = 1; k < N / 2; k++) {
      const m = Math.log1p(100 * Math.sqrt(re[k] * re[k] + im[k] * im[k]));
      cur[k] = m;
      const d = m - prev[k];
      if (d > 0) { flux += d; if (k < kLo) fluxLo += d; }
    }
    env[f] = flux; envLo[f] = fluxLo;
    const t = prev; prev = cur; cur = t;
  }
  return { env: highpass(env), low: highpass(envLo), hopSec: H / sr, offsetSec: N / 2 / sr };
}
/** lokalen Mittelwert abziehen und gleichrichten → nur Anstiege bleiben */
function highpass(env, win = 16) {
  const out = new Float32Array(env.length);
  let acc = 0;
  for (let i = 0; i < env.length; i++) {
    acc += env[i]; if (i >= win) acc -= env[i - win];
    out[i] = Math.max(0, env[i] - acc / Math.min(i + 1, win));
  }
  return out;
}
/** leicht glätten (verträgt kleine Timing-Schwankungen) und auf Mittelwert 1 normieren */
function prepEnv(env) {
  const n = env.length, out = new Float32Array(n);
  const k = [1, 4, 6, 4, 1];
  let mean = 0;
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let j = -2; j <= 2; j++) { const v = env[i + j]; if (v !== undefined) { s += v * k[j + 2]; w += k[j + 2]; } }
    out[i] = s / w; mean += out[i];
  }
  mean = mean / Math.max(1, n) || 1;
  for (let i = 0; i < n; i++) out[i] /= mean;
  return out;
}
/**
 * Kamm-Filter: mittlere Onset-Stärke auf einem Beat-Raster mit dem Tempo bpm,
 * Phase optimiert. Über den ganzen Song gemessen → sehr empfindlich für kleinste Tempo-Abweichungen.
 */
function combScore(e, hopSec, bpm) {
  const P = 60 / bpm / hopSec;
  const n = e.length - 1;
  const steps = Math.max(4, Math.ceil(P * 2));
  let best = -1, bestPh = 0;
  for (let j = 0; j < steps; j++) {
    const ph = (j * P) / steps;
    let s = 0, c = 0;
    for (let t = ph; t < n; t += P) { const i = t | 0; s += e[i] + (e[i + 1] - e[i]) * (t - i); c++; }
    s /= c || 1;
    if (s > best) { best = s; bestPh = ph; }
  }
  return { score: best, phase: bestPh };
}
/** Tempo um einen Startwert herum genau bestimmen (grob → fein → parabolisch) */
function refineBpm(e, hopSec, bpm0, spread = 0.03) {
  const scan = (lo, hi, step) => {
    let best = { bpm: bpm0, score: -1 };
    const pts = [];
    for (let b = lo; b <= hi + 1e-9; b += step) { const sc = combScore(e, hopSec, b).score; pts.push([b, sc]); if (sc > best.score) best = { bpm: b, score: sc }; }
    return { best, pts };
  };
  const c = scan(bpm0 * (1 - spread), bpm0 * (1 + spread), bpm0 * 0.0006);
  const f = scan(c.best.bpm - bpm0 * 0.0008, c.best.bpm + bpm0 * 0.0008, bpm0 * 0.00005);
  // parabolische Interpolation auf dem feinen Raster
  const i = f.pts.findIndex((p) => p[0] === f.best.bpm);
  let bpm = f.best.bpm;
  if (i > 0 && i < f.pts.length - 1) {
    const [y0, y1, y2] = [f.pts[i - 1][1], f.pts[i][1], f.pts[i + 1][1]];
    const den = y0 - 2 * y1 + y2;
    if (den < 0) bpm += Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) * bpm0 * 0.00005;
  }
  return { bpm, score: f.best.score };
}

/**
 * Tempo schätzen. Liefert { bpm, confidence, candidates:[{bpm,score}], firstBeat (Sek.) }
 * 1. Autokorrelation der Onset-Hüllkurve → grobes Tempo
 * 2. Oktave wählen (z. B. 87 vs. 174): schnellstes Tempo, dessen Schläge in den tiefen
 *    Frequenzen (Kick/Snare, ohne Hi-Hats) noch durchgehend kräftig sind
 * 3. Kamm-Filter über den ganzen Song → Tempo auf ±0,05 BPM genau
 * 4. Fast ganzzahlig und genauso gut? → ganze Zahl (die meisten Songs haben ganzzahlige BPM)
 */
export function detectBpm(mono, rate, { min = 60, max = 185 } = {}) {
  const maxLen = Math.min(mono.length, rate * 150); // max. 2,5 Minuten analysieren
  const start = Math.max(0, Math.floor((mono.length - maxLen) / 2));
  const seg = mono.subarray(start, start + maxLen);
  const { env: rawFull, low: rawLow, hopSec, offsetSec } = onsetEnvelope(seg, rate);
  const n = rawFull.length;
  if (n < 64) return { bpm: 120, confidence: 0, candidates: [], firstBeat: 0 };
  const full = prepEnv(rawFull), low = prepEnv(rawLow);
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) mix[i] = full[i] + low[i];

  // 1. Autokorrelation (mit Harmonischen und leichter Bevorzugung um 120 BPM)
  const minLag = Math.max(2, Math.floor(60 / (max * 1.05) / hopSec));
  const maxLag = Math.min(n - 2, Math.ceil(60 / (min * 0.95) / hopSec));
  const ac = new Float64Array(2 * maxLag + 2);
  for (let lag = 1; lag <= 2 * maxLag + 1 && lag < n; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += mix[i] * mix[i + lag];
    ac[lag] = s / (n - lag);
  }
  const scores = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = ac[lag] + 0.5 * ac[2 * lag];
    if (lag % 2 === 0) s += 0.25 * ac[lag / 2];
    const bpm = 60 / (lag * hopSec);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 1.2, 2));
    scores.push({ lag, bpm, score: s * prior });
  }
  scores.sort((a, b) => b.score - a.score);
  const coarse = scores[0].bpm;

  // 2. Oktave: Familie (÷4 … ×4) im erlaubten Bereich, aufsteigend
  const base = refineBpm(mix, hopSec, coarse).bpm;
  const fam = [0.25, 0.5, 1, 2, 4].map((f) => base * f).filter((b) => b >= min * 0.97 && b <= max * 1.03);
  // Maß: wie weit ragen die Schläge über den Durchschnitt (=1) hinaus
  const excess = (b) => Math.max(1e-6, combScore(low, hopSec, b).score - 1);
  let pick = fam[0];
  let sLow = excess(pick);
  for (let i = 1; i < fam.length; i++) {
    const s2 = excess(fam[i]);
    if (s2 < OCTAVE_KEEP * sLow) break;
    pick = fam[i]; sLow = s2;
  }
  if (pick < 72 && fam.some((b) => Math.abs(b - pick * 2) < 0.01)) pick *= 2; // so langsam ist selten gemeint

  // 3. Genau bestimmen
  let { bpm, score } = refineBpm(mix, hopSec, pick, 0.004);

  // 4. Ganzzahlig, wenn praktisch gleich gut
  // (bei kurzen Ausschnitten mit wenigen Schlägen ist die Messung unschärfer → großzügiger runden)
  const beats = (n * hopSec * bpm) / 60;
  const r = Math.round(bpm);
  if (Math.abs(bpm - r) < 0.3 && combScore(mix, hopSec, r).score >= score * (beats < 60 ? 0.96 : 0.985)) bpm = r;
  else bpm = Math.round(bpm * 100) / 100;

  // Alternativen (andere Oktave, Dreier-Verhältnis) für die Anzeige
  const candidates = [bpm, bpm / 2, bpm * 2, (bpm * 2) / 3, (bpm * 3) / 2]
    .filter((b) => b >= 50 && b <= 240)
    .map((b) => ({ bpm: Math.round(b * 10) / 10, score: combScore(mix, hopSec, b).score }));
  // Sicherheit: wie deutlich ragen die Beats über den Durchschnitt (=1) hinaus?
  const confidence = Math.max(0, Math.min(1, (score - 1.3) / (score + 1)));
  // Beat-Raster: Phase aus dem Kamm-Filter (Auflösung ~10 ms), dann an den echten
  // Transienten der deutlichsten Schläge ausrichten (Median, ~2 ms genau)
  const P = 60 / bpm;
  let fb = combScore(mix, hopSec, bpm).phase * hopSec + offsetSec;
  const total = Math.floor((seg.length / rate - fb) / P);
  const stepK = Math.max(1, Math.floor(total / 64));
  const deltas = [];
  for (let k = 0; k < total; k += stepK) {
    const t = fb + k * P;
    const fi = Math.round((t - offsetSec) / hopSec);
    let m = 0; for (let j = fi - 2; j <= fi + 2; j++) m = Math.max(m, mix[j] || 0);
    if (m < 3) continue; // nur deutliche Schläge
    deltas.push(nearestOnset(seg, rate, t, 0.06) - t);
  }
  if (deltas.length >= 4) { deltas.sort((x, y) => x - y); fb += deltas[deltas.length >> 1]; }
  const firstBeat = fb + start / rate;
  return { bpm, confidence, candidates, firstBeat };
}
const OCTAVE_KEEP = 0.72;

/** Ersten Beat für ein (manuell eingegebenes) Tempo neu bestimmen */
export function detectBeatPhase(mono, rate, bpm) {
  const maxLen = Math.min(mono.length, rate * 60);
  const { env, low, hopSec, offsetSec } = onsetEnvelope(mono.subarray(0, maxLen), rate);
  const e = prepEnv(env), l = prepEnv(low);
  for (let i = 0; i < e.length; i++) e[i] += l[i];
  return combScore(e, hopSec, bpm).phase * hopSec + offsetSec;
}

/** Nächsten deutlichen Transienten um eine Position finden (Sek.) */
export function nearestOnset(mono, rate, timeSec, rangeSec = 0.12) {
  const a = Math.max(0, Math.floor((timeSec - rangeSec) * rate));
  const b = Math.min(mono.length, Math.ceil((timeSec + rangeSec) * rate));
  const win = Math.max(16, Math.round(rate * 0.002));
  let best = timeSec, bestRise = 0;
  let prevE = 0;
  for (let i = a; i + win < b; i += win) {
    let e = 0; for (let k = 0; k < win; k++) e += mono[i + k] * mono[i + k];
    e = Math.sqrt(e / win);
    const rise = e - prevE;
    if (rise > bestRise) { bestRise = rise; best = i / rate; }
    prevE = e;
  }
  return best;
}

// ---------------------------------------------------------------- Time-Stretch
/**
 * Phase-Vocoder mit Identity-Phase-Locking (gut für Melodien/Harmonien).
 * factor = Ausgabelänge / Eingabelänge. Tonhöhe bleibt gleich.
 */
export function stretchPV(chs, factor, rate) {
  const N = rate > 60000 ? 8192 : 4096;
  const Hs = N / 4;
  const Ha = Hs / factor;
  const inLen = chs[0].length;
  const outLen = Math.round(inLen * factor);
  const w = hann(N);
  const half = N / 2;
  const frames = Math.ceil(outLen / Hs) + 2;
  const norm = 1.5; // Summe hann^2 bei 75% Überlappung
  return chs.map((x) => {
    const y = new Float32Array(outLen + N);
    const re = new Float64Array(N), im = new Float64Array(N);
    const prevPhase = new Float64Array(half + 1);
    const synPhase = new Float64Array(half + 1);
    const mag = new Float64Array(half + 1);
    const phase = new Float64Array(half + 1);
    const peakOf = new Int32Array(half + 1);
    let prevPos = 0;
    for (let m = 0; m < frames; m++) {
      const posF = m * Ha - half; // Frame-Mitte an m*Ha ausrichten
      const pos = Math.round(posF);
      for (let i = 0; i < N; i++) {
        const idx = pos + i;
        re[i] = (idx >= 0 && idx < inLen ? x[idx] : 0) * w[i];
        im[i] = 0;
      }
      fft(re, im);
      for (let k = 0; k <= half; k++) {
        mag[k] = Math.hypot(re[k], im[k]);
        phase[k] = Math.atan2(im[k], re[k]);
      }
      if (m === 0) {
        for (let k = 0; k <= half; k++) synPhase[k] = phase[k];
      } else {
        const ha = pos - prevPos || 1;
        // Peaks finden
        const peaks = [];
        for (let k = 2; k <= half - 2; k++) {
          const v = mag[k];
          if (v > mag[k - 1] && v >= mag[k + 1] && v > mag[k - 2] && v >= mag[k + 2]) peaks.push(k);
        }
        if (peaks.length === 0) peaks.push(1);
        // jedem Bin den Peak seiner Region zuordnen (Grenze = Minimum zwischen Peaks)
        const bounds = [];
        for (let q = 0; q < peaks.length - 1; q++) {
          let minK = peaks[q], minV = Infinity;
          for (let j = peaks[q]; j <= peaks[q + 1]; j++) if (mag[j] < minV) { minV = mag[j]; minK = j; }
          bounds.push(minK);
        }
        let pi = 0;
        for (let k = 0; k <= half; k++) {
          while (pi < bounds.length && k > bounds[pi]) pi++;
          peakOf[k] = peaks[pi];
        }
        const newSyn = new Float64Array(half + 1);
        for (const p of peaks) {
          const omega = (2 * Math.PI * p) / N;
          let d = phase[p] - prevPhase[p] - omega * ha;
          d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
          const trueFreq = omega + d / ha;
          newSyn[p] = synPhase[p] + Hs * trueFreq;
        }
        for (let k = 0; k <= half; k++) {
          const p = peakOf[k];
          if (k !== p) newSyn[k] = newSyn[p] + (phase[k] - phase[p]);
        }
        synPhase.set(newSyn);
      }
      prevPhase.set(phase);
      prevPos = pos;
      for (let k = 0; k <= half; k++) {
        re[k] = mag[k] * Math.cos(synPhase[k]);
        im[k] = mag[k] * Math.sin(synPhase[k]);
      }
      for (let k = 1; k < half; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      im[0] = 0; im[half] = 0;
      fft(re, im, true);
      const outPos = m * Hs - half;
      for (let i = 0; i < N; i++) {
        const o = outPos + i;
        if (o >= 0 && o < y.length) y[o] += (re[i] / N) * w[i] / norm;
      }
    }
    return y.subarray(0, outLen).slice();
  });
}

/**
 * WSOLA (gut für Drums / perkussives Material: Transienten bleiben knackig).
 */
export function stretchWSOLA(chs, factor, rate) {
  const N = Math.round(rate * 0.04) & ~1; // ~40 ms
  const Hs = N / 2;
  const tol = Math.round(rate * 0.012);
  const inLen = chs[0].length;
  const outLen = Math.round(inLen * factor);
  const w = hann(N);
  const mono = mixToMono(chs);
  const outs = chs.map(() => new Float32Array(outLen + N));
  const wsum = new Float32Array(outLen + N);
  let prevSrc = 0;
  const frames = Math.ceil(outLen / Hs) + 1;
  const stride = 2;
  for (let k = 0; k < frames; k++) {
    const outPos = k * Hs - Hs;
    const nominal = Math.round((outPos + Hs) / factor) - Hs; // Fenster-MITTE ausrichten, sonst liegen Schläge versetzt
    let best = nominal;
    if (k > 0) {
      const natural = prevSrc + Hs; // natürliche Fortsetzung
      let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += 1) {
        const cand = nominal + d;
        let c = 0;
        for (let i = 0; i < N; i += stride * 2) {
          const a = natural + i, b = cand + i;
          const va = a >= 0 && a < inLen ? mono[a] : 0;
          const vb = b >= 0 && b < inLen ? mono[b] : 0;
          c += va * vb;
        }
        if (c > bestC) { bestC = c; best = cand; }
      }
    }
    for (let i = 0; i < N; i++) {
      const o = outPos + i; if (o < 0 || o >= wsum.length) continue;
      const s = best + i;
      for (let c = 0; c < chs.length; c++) outs[c][o] += (s >= 0 && s < inLen ? chs[c][s] : 0) * w[i];
      wsum[o] += w[i];
    }
    prevSrc = best;
  }
  return outs.map((y) => {
    const r = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) r[i] = wsum[i] > 1e-3 ? y[i] / wsum[i] : y[i];
    return r;
  });
}

export function timeStretch(chs, factor, rate, mode = 'pv') {
  if (Math.abs(factor - 1) < 1e-4) return chs.map((c) => c.slice());
  return mode === 'wsola' ? stretchWSOLA(chs, factor, rate) : stretchPV(chs, factor, rate);
}

/**
 * Loop rendern: Ausschnitt [startSec, startSec + bars*4 Beats @ srcBpm] auf targetBpm strecken.
 * Mit Vor-/Nachlauf für saubere Ränder und optionalem Loop-Crossfade (Ende → Anfang).
 * pitch = Tonhöhe in Halbtönen, Länge und Tempo bleiben gleich: strecken plus Resampling (mit Tiefpass).
 * Höher: erst strecken, dann resamplen; tiefer: umgekehrt – so liegen Schläge jeweils am genauesten.
 */
export function renderLoop(chs, rate, { startSec, bars, srcBpm, targetBpm, mode = 'pv', crossfadeMs = 10, mono = false, doNormalize = false, pitch = 0 }) {
  const beats = bars * 4;
  const srcLenSec = (beats * 60) / srcBpm;
  const factor = srcBpm / targetBpm;
  const outFrames = Math.round(((beats * 60) / targetBpm) * rate);
  const s0 = Math.round(startSec * rate);
  const s1 = s0 + Math.round(srcLenSec * rate);
  const ctx = Math.round(rate * 0.2); // Kontext für saubere Fensterränder
  const xfSrc = Math.min(s0, Math.round(((crossfadeMs / 1000) * rate) / factor));
  const a = Math.max(0, s0 - xfSrc - ctx);
  const b = Math.min(chs[0].length, s1 + ctx);
  let src = chs.map((c) => {
    const seg = new Float32Array(b - a + (s1 + ctx - b > 0 ? s1 + ctx - b : 0));
    seg.set(c.subarray(a, b));
    return seg;
  });
  if (mono) src = [mixToMono(src)];
  const pf = Math.pow(2, pitch / 12);
  if (pitch < 0) src = resample(src, rate * pf, rate);
  let y = timeStretch(src, factor * pf, rate, mode);
  if (pitch > 0) y = resample(y, rate * pf, rate);
  const offOut = Math.round((s0 - a) * factor);
  const xf = Math.round(xfSrc * factor);
  const out = y.map((ch) => {
    const o = new Float32Array(outFrames);
    for (let i = 0; i < outFrames; i++) o[i] = ch[offOut + i] || 0;
    // Crossfade: Ende des Loops läuft in das Material vor dem Startpunkt über → nahtlos
    for (let i = 0; i < xf; i++) {
      const t = (i + 0.5) / xf;
      const gOut = Math.cos((t * Math.PI) / 2), gIn = Math.sin((t * Math.PI) / 2);
      const idx = outFrames - xf + i;
      if (idx < 0) continue;
      o[idx] = o[idx] * gOut + (ch[offOut - xf + i] || 0) * gIn;
    }
    return o;
  });
  return doNormalize ? normalize(out) : out;
}

// ---------------------------------------------------------------- Waveform
/** Min/Max-Peaks für die Darstellung */
export function computePeaks(chOrPcm, width, channels = 1, startFrame = 0, endFrame = null) {
  const isInt = chOrPcm instanceof Int16Array;
  const scale = isInt ? 1 / 32768 : 1;
  const frames = isInt ? Math.floor(chOrPcm.length / channels) : chOrPcm.length;
  const a = startFrame, b = endFrame == null ? frames : Math.min(frames, endFrame);
  const span = Math.max(1, b - a);
  const mins = new Float32Array(width), maxs = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const i0 = a + Math.floor((x * span) / width);
    const i1 = Math.max(i0 + 1, a + Math.floor(((x + 1) * span) / width));
    let mn = 1, mx = -1;
    const step = Math.max(1, Math.floor((i1 - i0) / 64));
    for (let i = i0; i < i1 && i < b; i += step) {
      const v = isInt ? chOrPcm[i * channels] * scale : chOrPcm[i];
      if (v < mn) mn = v; if (v > mx) mx = v;
    }
    if (mn > mx) { mn = 0; mx = 0; }
    mins[x] = mn; maxs[x] = mx;
  }
  return { mins, maxs };
}

// kicksynth.js — Klang-Engine des Kick-Builders: Top-Kick (Attack) und Kickbass, aufeinander abgestimmt.
//
// Aufbau wie im Studio:
//  · Top-Kick  = Klick + Tok + gestimmter Körper + Rauschen → Transient → EQ (Hochpass an der Übergabe) → Verzerrer
//                → Kompressor → Clipper → Limiter. Kein Sub: der Platz unten gehört dem Kickbass.
//  · Kickbass  = Oszillator mit Pitch-Hüllkurve auf den Grundton (8 Charaktere) → Sättigung → EQ → Kompressor
//                → Verzerrer → Sub-Verstärker (sauberer Sinus unten, Verzerrung nur obenrum) + Transient-Platz
//                → Parallel-Druck → Clipper → Limiter.
//  · Beide beginnen phasengleich bei 0, die Übergabe-Frequenz trennt sie (Linkwitz-Riley), der Körper des Tops ist
//    auf ein Vielfaches des Grundtons gestimmt. Längen richten sich nach dem 16tel-Raster beim eingestellten Tempo.
// Alle Verzerrer und Clipper laufen 4-fach überabgetastet (linearphasig) – kein Aliasing-Gekratze.
// Reines JS ohne DOM: läuft im Worker und in den Tests.

export const RATE = 48000;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const db = (x) => Math.pow(10, x / 20);
const todb = (x) => 20 * Math.log10(Math.max(1e-9, x));
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- Bausteine
/** Biquad nach RBJ: lp, hp, bp, peak, ls, hs */
export class BQ {
  constructor(type, f, q = Math.SQRT1_2, g = 0) { this.set(type, f, q, g); this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  set(type, f, q = Math.SQRT1_2, g = 0) {
    const w = (TAU * clamp(f, 5, RATE * 0.45)) / RATE, cw = Math.cos(w), sw = Math.sin(w), A = Math.pow(10, g / 40), al = sw / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; }
    else {
      const s = 2 * Math.sqrt(A) * al, hs = type === 'hs' ? -1 : 1;
      b0 = A * ((A + 1) - hs * (A - 1) * cw + s); b1 = 2 * hs * A * ((A - 1) - hs * (A + 1) * cw); b2 = A * ((A + 1) - hs * (A - 1) * cw - s);
      a0 = (A + 1) + hs * (A - 1) * cw + s; a1 = -2 * hs * ((A - 1) + hs * (A + 1) * cw); a2 = (A + 1) + hs * (A - 1) * cw - s;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
/** Filterkette in-place */
export function filt(x, ...bqs) { for (let i = 0; i < x.length; i++) { let v = x[i]; for (const b of bqs) v = b.run(v); x[i] = v; } return x; }
/** Linkwitz-Riley 24 dB/Okt. (zwei Butterworth hintereinander) – Tief- und Hochpass ergeben zusammen wieder alles */
export const lr4 = (type, f) => [new BQ(type, f), new BQ(type, f)];

/** 4-fach Überabtastung, linearphasiger FIR (49 Taps, Blackman), Verzögerung ausgeglichen */
const OS = 4;
const H = (() => {
  const L = 49, fc = (0.5 / OS) * 0.9, h = new Float64Array(L), m = (L - 1) / 2;
  let s = 0;
  for (let i = 0; i < L; i++) {
    const t = i - m, sinc = t === 0 ? 2 * fc : Math.sin(TAU * fc * t) / (Math.PI * t);
    h[i] = sinc * (0.42 - 0.5 * Math.cos((TAU * i) / (L - 1)) + 0.08 * Math.cos((2 * TAU * i) / (L - 1)));
    s += h[i];
  }
  for (let i = 0; i < L; i++) h[i] /= s;
  return h;
})();
/** Kennlinie fn auf x anwenden, überabgetastet → neues Array gleicher Länge und Lage */
export function shapeOS(x, fn) {
  const N = x.length, L = H.length, M = N * OS, up = new Float32Array(M);
  for (let j = 0; j < M; j++) {
    let acc = 0;
    for (let i = j % OS; i < L; i += OS) { const n = (j - i) / OS; if (n >= 0 && n < N) acc += H[i] * x[n]; }
    up[j] = fn(acc * OS);
  }
  const out = new Float32Array(N), D = L - 1;
  for (let n = 0; n < N; n++) {
    const c = n * OS + D;
    let acc = 0;
    for (let i = 0; i < L; i++) { const k = c - i; if (k >= 0 && k < M) acc += H[i] * up[k]; }
    out[n] = acc;
  }
  return out;
}

// Kennlinien der Verzerrer
export const SHAPES = ['Weich', 'Röhre', 'Hart', 'Falten', 'Fuzz'];
export const SHAPE_DESC = ['Sanft gerundet, warm', 'Asymmetrisch, satte Obertöne', 'Fast eckig – Kante und Biss', 'Faltet zurück – metallisch, wild', 'Kaputter Fuzz – rotzig'];
const T_B = 0.35, T_OFF = Math.tanh(T_B);
function shaper(kind) {
  switch (kind) {
    case 1: return (x) => (Math.tanh(x + T_B) - T_OFF) / (1 - T_OFF * 0.5);
    case 2: return (x) => { const a = Math.abs(x); return a < 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15)); };
    case 3: return (x) => { const t = (x * 0.8 + 1) / 4; return Math.tanh(1.3 * (4 * Math.abs(t - Math.floor(t + 0.5)) - 1)) / Math.tanh(1.3); };
    case 4: return (x) => (x >= 0 ? 1 - Math.exp(-x * 1.6) : -0.8 * (1 - Math.exp(x * 3)));
    default: return Math.tanh;
  }
}
const peakOf = (x) => { let p = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; } return p; };
export function normalize(x, to = 1) { const p = peakOf(x); if (p > 1e-9) { const k = to / p; for (let i = 0; i < x.length; i++) x[i] *= k; } return x; }

/** Verzerrer: Drive (dB) → Kennlinie (überabgetastet) → Ton-Tiefpass → DC weg → Mix mit trocken */
export function distort(x, { type = 0, drive = 12, tone = 8000, mix = 1 }) {
  normalize(x, 1);
  const g = db(drive), fn = shaper(type);
  const w = shapeOS(x, (v) => fn(v * g));
  filt(w, new BQ('lp', tone, 0.6), new BQ('lp', tone * 1.4, 0.55), new BQ('hp', 10));
  normalize(w, 1);
  for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - mix) + w[i] * mix;
  return x;
}
/** Kompressor (Feed-Forward, Spitzen-Detektor mit Halten, weiches Knie). Gibt die stärkste Absenkung in dB zurück. */
export function compress(x, { thr = -12, ratio = 4, att = 5, rel = 80, knee = 6, makeup = 0 }) {
  const aA = Math.exp(-1 / (att * 1e-3 * RATE)), aR = Math.exp(-1 / (rel * 1e-3 * RATE)), dR = Math.exp(-1 / (0.025 * RATE));
  let det = 0, g = 0, gr = 0;
  for (let i = 0; i < x.length; i++) {
    det = Math.max(Math.abs(x[i]), det * dR); // hält über eine Periode tiefer Töne → kein Flattern
    const over = todb(det) - thr;
    let red = 0;
    if (2 * over >= knee) red = over * (1 - 1 / ratio);
    else if (2 * over > -knee) red = ((1 - 1 / ratio) * (over + knee / 2) ** 2) / (2 * knee);
    g = red > g ? aA * g + (1 - aA) * red : aR * g + (1 - aR) * red;
    if (g > gr) gr = g;
    x[i] *= db(makeup - g);
  }
  return gr;
}
/** Clipper: drive dB in eine weiche Kante bei 1 (überabgetastet) */
export function clipper(x, drive) {
  normalize(x, 1);
  const g = db(drive);
  let n = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] * g) > 0.9) n++;
  const y = shapeOS(x, (v) => { v *= g; const a = Math.abs(v); return a < 0.9 ? v : Math.sign(v) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)); });
  x.set(y);
  return n / Math.max(1, x.length); // Anteil geclippter Samples
}
/** Limiter mit Vorausschau (1,5 ms): Minimum-Filter + Glättung → garantiert unter der Decke. Gibt die Absenkung in dB zurück. */
export function limiter(x, ceil = 0.966, gain = 0, rel = 40) {
  const N = x.length, L = Math.round(RATE * 0.0015), k = db(gain), req = new Float32Array(N);
  for (let i = 0; i < N; i++) { x[i] *= k; const a = Math.abs(x[i]); req[i] = a > ceil ? ceil / a : 1; }
  const mn = new Float32Array(N); // Minimum über ±L
  for (let i = 0; i < N; i++) { let m = 1; for (let j = Math.max(0, i - L); j <= Math.min(N - 1, i + L); j++) if (req[j] < m) m = req[j]; mn[i] = m; }
  const rc = 1 - Math.exp(-1 / (rel * 1e-3 * RATE));
  const pre = new Float64Array(N + 1); // Präfixsummen → Mittelwert über [c−L/2, c+L/2]
  for (let i = 0; i < N; i++) pre[i + 1] = pre[i] + mn[i];
  const half = L >> 1;
  let g = 1, gr = 0;
  for (let c = 0; c < N; c++) {
    const a = Math.max(0, c - half), b = Math.min(N, c + half + 1), sm = (pre[b] - pre[a]) / (b - a);
    g = sm < g ? sm : g + (sm - g) * rc;
    x[c] *= g;
    if (Math.abs(x[c]) > ceil) x[c] = Math.sign(x[c]) * ceil; // letzte Sicherung
    gr = Math.max(gr, -todb(g));
  }
  return gr;
}
/** Transient-Former: Anschlag lauter (amt 0…1), Ausklang bleibt */
export function transient(x, amt) {
  if (amt < 0.01) return;
  const fa = Math.exp(-1 / (0.0004 * RATE)), fr = Math.exp(-1 / (0.02 * RATE)), sa = Math.exp(-1 / (0.012 * RATE));
  let f = 0, s = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    f = a > f ? fa * f + (1 - fa) * a : fr * f + (1 - fr) * a;
    s = a > s ? sa * s + (1 - sa) * a : fr * s + (1 - fr) * a;
    x[i] *= clamp(Math.pow((f + 1e-6) / (s + 1e-6), amt * 1.6), 0.5, 4);
  }
}
/** Kleiner Raum für das Rumpeln (Schroeder: 4 Kämme, 2 Allpässe) */
function room(x, size, damp = 0.5) {
  const C = [1557, 1617, 1491, 1422].map((n) => Math.round(n * (RATE / 44100) * lerp(0.7, 1.4, size)));
  const A = [225, 556].map((n) => Math.round(n * (RATE / 44100)));
  const fb = lerp(0.72, 0.9, size), cb = C.map((n) => ({ b: new Float32Array(n), i: 0, s: 0 })), ab = A.map((n) => ({ b: new Float32Array(n), i: 0 }));
  const out = new Float32Array(x.length);
  for (let n = 0; n < x.length; n++) {
    let y = 0;
    for (const c of cb) { const v = c.b[c.i]; c.s = v * (1 - damp) + c.s * damp; c.b[c.i] = x[n] + c.s * fb; c.i = (c.i + 1) % c.b.length; y += v; }
    for (const a of ab) { const v = a.b[a.i]; const u = -y + v; a.b[a.i] = y + v * 0.5; a.i = (a.i + 1) % a.b.length; y = u; }
    out[n] = y * 0.25;
  }
  return out;
}

// ---------------------------------------------------------------- Ton & Raster
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
/** Grundton (0 = C … 11 = H) → Frequenz im Kick-Bereich 41–82 Hz */
export function f0Of(note, fine = 0) {
  let f = 440 * Math.pow(2, (note - 9) / 12 - 3);
  while (f < 41) f *= 2;
  while (f >= 82) f /= 2;
  return f * Math.pow(2, fine / 1200);
}
/** Frequenz → Notenname mit Oktave und Abweichung in Cent */
export function noteOf(hz) {
  const m = 69 + 12 * Math.log2(hz / 440), r = Math.round(m);
  return { name: NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1), cents: Math.round((m - r) * 100) };
}
export const stepLen = (bpm) => (60 / bpm / 4) * RATE;

// ---------------------------------------------------------------- Parameter
export const CHARS = [
  { id: 'rund', label: 'Rund', desc: 'Sauberer Sinus – klassisch, rund, viel Druck unten', k: ['Obertöne', null] },
  { id: 'roehre', label: 'Röhre', desc: 'Sinus mit warmen geraden Obertönen – satt und dick', k: ['Wärme', null] },
  { id: 'brrr', label: 'Brrr', desc: 'Zerhackt und knurrend – der rollende Brrr-Bass', k: ['Brrr', 'Tempo'] },
  { id: 'wupper', label: 'Wupper', desc: 'Schwanz wummert im Takt – „wupp-wupp“', k: ['Wupp', 'Raster'] },
  { id: 'schwebung', label: 'Schwebung', desc: 'Zwei verstimmte Oszillatoren – breit und lebendig', k: ['Schärfe', 'Breite'] },
  { id: 'hart', label: 'Hart', desc: 'Fast eckig, tonal – harter Tok-Schwanz', k: ['Kante', 'Absacken'] },
  { id: 'fm', label: 'FM-Knurren', desc: 'Frequenzmodulation – kratzig, metallisch-dreckig', k: ['Index', 'Verhältnis'] },
  { id: 'rumpel', label: 'Rumpel', desc: 'Kick durch den Raum, verzerrt – dumpfes Rumpeln', k: ['Rumpeln', 'Raum'] },
];
export const WUPPER_DIVS = [['1/8', 2], ['1/8T', 3], ['1/16', 4], ['1/16T', 6], ['1/32', 8]];
export const FM_RATIOS = [0.5, 1, 1.5, 2];
export const HARMS = [1, 2, 3, 4];
export const PATTERNS = [
  { id: 'kick', label: 'Nur Kick', notes: [], desc: 'Kickbass allein auf jedem Viertel' },
  { id: 'roll', label: 'Rollbass', notes: [1, 2, 3], desc: 'Bumm-brr-brr-brr: drei Bass-16tel nach jeder Kick' },
  { id: 'off', label: 'Offbeat', notes: [2], desc: 'Bumm – BRRR: Bass auf der Achtel dazwischen' },
  { id: 'gal', label: 'Galopp', notes: [2, 3], desc: 'Bumm – brr-brr: zwei Bass-16tel hinten' },
  { id: 'hop', label: 'Hüpfer', notes: [1, 3], desc: 'Bumm-brr – brr: versetzt, treibend' },
];

/**
 * Alle Drehregler: [Pfad, Name, min, max, Standard, Einheit, log]
 * Einheiten: Hz, ms, dB, st (Halbtöne), ct (Cent), % (0…1)
 */
export const SPEC = Object.fromEntries([
  ['bpm', 'Tempo', 120, 220, 170, 'bpm'],
  ['fine', 'Fein', -50, 50, 0, 'ct'],
  ['bal', 'Balance', -12, 12, 0, 'dB'],
  // Top-Kick
  ['top.click', 'Klick', 0, 1, 0.55, '%'],
  ['top.clickTone', 'Klick-Ton', 1500, 10000, 4200, 'Hz', 1],
  ['top.tok', 'Tok', 0, 1, 0.6, '%'],
  ['top.tokHz', 'Tok-Ton', 110, 420, 190, 'Hz', 1],
  ['top.tokLen', 'Tok-Länge', 6, 70, 22, 'ms', 1],
  ['top.body', 'Körper', 0, 1, 0.7, '%'],
  ['top.bodyLen', 'Körper-Länge', 15, 160, 45, 'ms', 1],
  ['top.noise', 'Rauschen', 0, 1, 0.15, '%'],
  ['top.noiseLen', 'Rausch-Länge', 4, 80, 14, 'ms', 1],
  ['top.len', 'Länge', 50, 320, 140, 'ms', 1],
  ['top.trans', 'Transient', 0, 1, 0.4, '%'],
  ['top.xo', 'Übergabe', 60, 260, 110, 'Hz', 1],
  ['top.mid', 'Pappe', -9, 9, 2, 'dB'],
  ['top.pres', 'Präsenz', -6, 10, 3, 'dB'],
  ['top.drive', 'Drive', 0, 30, 12, 'dB'],
  ['top.tone', 'Farbe', 2000, 16000, 9000, 'Hz', 1],
  ['top.comp', 'Kompressor', 0, 1, 0.4, '%'],
  ['top.clip', 'Clipper', 0, 12, 3, 'dB'],
  // Kickbass: Klangerzeuger
  ['bass.pStart', 'Pitch-Start', 0, 48, 34, 'st'],
  ['bass.pTime', 'Pitch-Fall', 4, 80, 22, 'ms', 1],
  ['bass.shape', 'Halten', 0, 1, 0.6, '%'],
  ['bass.depth', 'Menge', 0, 1, 0.5, '%'],
  ['bass.rate', 'Tempo', 0, 1, 0.5, '%'],
  // Kickbass: Druck-Kette
  ['bass.sat', 'Sättigung', 0, 1, 0.4, '%'],
  ['bass.low', 'Low Cut', 18, 45, 28, 'Hz', 1],
  ['bass.subDb', 'Sub-Boost', -6, 9, 2, 'dB'],
  ['bass.mud', 'Matsch', -12, 4, -3, 'dB'],
  ['bass.knurr', 'Knurren', -6, 10, 3, 'dB'],
  ['bass.comp', 'Kompressor', 0, 1, 0.45, '%'],
  ['bass.drive', 'Drive', 0, 36, 18, 'dB'],
  ['bass.tone', 'Farbe', 600, 12000, 4500, 'Hz', 1],
  ['bass.mix', 'Mix', 0, 1, 1, '%'],
  ['bass.subLvl', 'Sub-Pegel', -12, 6, 0, 'dB'],
  ['bass.subX', 'Sub-Grenze', 55, 160, 95, 'Hz', 1],
  ['bass.duck', 'Transient-Platz', 0, 1, 0.4, '%'],
  ['bass.par', 'Parallel-Druck', 0, 1, 0.3, '%'],
  ['bass.clip', 'Clipper', 0, 12, 4, 'dB'],
  ['bass.lim', 'Limiter', 0, 6, 2, 'dB'],
  ['bass.offset', 'Versatz', 0, 10, 0, 'ms'],
  ['bass.noteDb', 'Noten-Pegel', -12, 3, -2, 'dB'],
].map(([path, label, min, max, def, unit, log]) => [path, { path, label, min, max, def, unit, log: !!log }]));

/** Wert ↔ Reglerstellung 0…1 */
export const toNorm = (s, x) => clamp(s.log ? Math.log(x / s.min) / Math.log(s.max / s.min) : (x - s.min) / (s.max - s.min), 0, 1);
export function fromNorm(s, n) {
  const x = s.log ? s.min * Math.pow(s.max / s.min, n) : s.min + (s.max - s.min) * n;
  return s.unit === '%' ? Math.round(x * 100) / 100 : s.unit === 'Hz' || s.unit === 'bpm' || s.unit === 'ct' || s.unit === 'st' ? Math.round(x) : Math.round(x * 10) / 10;
}
/** Anzeige mit Einheit */
export function fmtVal(s, x) {
  const c = (v) => String(v).replace('.', ',');
  switch (s.unit) {
    case 'Hz': return x >= 1000 ? c((x / 1000).toFixed(x >= 10000 ? 0 : 1)) + ' k' : Math.round(x) + ' Hz';
    case 'ms': return c(x < 10 ? x.toFixed(1) : Math.round(x)) + ' ms';
    case 'dB': return (x > 0 ? '+' : x < 0 ? '−' : '') + c(Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0)) + ' dB';
    case 'st': return '+' + Math.round(x) + ' HT';
    case 'ct': return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x)) + ' ct';
    case 'bpm': return Math.round(x) + '';
    default: return Math.round(x * 100) + '';
  }
}
const get = (d, path) => path.split('.').reduce((o, k) => o?.[k], d);
const put = (d, path, v) => { const ks = path.split('.'); let o = d; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; o[ks[ks.length - 1]] = v; };
export { get as getP, put as setP };

/** Standard-Design (Hardtekk-Standard) */
export function defaultDesign() {
  const d = { v: 1, name: 'Meine Kick', style: 'hardtekk', note: 7, pattern: 1, top: { harm: 1, dist: 1 }, bass: { char: 1, dist: 2, len16: 4, noteLen: 1, subOn: true } };
  for (const s of Object.values(SPEC)) put(d, s.path, s.def);
  return d;
}
const OPT = { 'top.harm': HARMS.length, 'top.dist': SHAPES.length, 'bass.char': CHARS.length, 'bass.dist': SHAPES.length, note: 12, pattern: PATTERNS.length };
/** Design prüfen und auffüllen (aus localStorage, Stilen, alten Versionen) */
export function sanitize(src = {}) {
  const d = defaultDesign();
  if (typeof src.name === 'string') d.name = src.name.slice(0, 40);
  if (typeof src.style === 'string') d.style = src.style;
  for (const s of Object.values(SPEC)) { const v = +get(src, s.path); if (Number.isFinite(v)) put(d, s.path, clamp(v, s.min, s.max)); }
  for (const [p, n] of Object.entries(OPT)) { const v = Math.round(+get(src, p)); if (Number.isFinite(v)) put(d, p, clamp(v, 0, n - 1)); }
  const l = Math.round(+src.bass?.len16); if (Number.isFinite(l)) d.bass.len16 = clamp(l, 1, 8);
  const nl = Math.round(+src.bass?.noteLen); if (Number.isFinite(nl)) d.bass.noteLen = clamp(nl, 1, 2);
  if (src.bass && 'subOn' in src.bass) d.bass.subOn = !!src.bass.subOn;
  return d;
}

// ---------------------------------------------------------------- Stile (Ausgangspunkte, frei interpretiert)
const S = (id, label, desc, top, bass, more = {}) => ({ id, label, desc, top, bass, ...more });
export const STYLES = [
  S('hardtekk', 'Hardtekk', 'Der Allrounder: knackiger Top, verzerrter Röhren-Kickbass, rollt mit dem Bass', {}, {}),
  S('wupper', 'Wupper-Kick', 'Der Schwanz wummert im 16tel-Raster – lang, pumpend, hypnotisch',
    { click: 0.45, tok: 0.5, len: 160 }, { char: 3, depth: 0.7, rate: 0.5, len16: 6, shape: 0.8, dist: 1, drive: 15, tone: 3000, knurr: 2, par: 0.35 }, { pattern: 0 }),
  S('acer', 'Acer-Kick', 'Harter, tonaler Tok mit kantigem Schwanz – sehr laut, sehr direkt',
    { click: 0.75, clickTone: 5500, tok: 0.85, tokHz: 240, tokLen: 18, trans: 0.7, pres: 6, drive: 18, dist: 2, clip: 5 },
    { char: 5, depth: 0.6, rate: 0.35, pStart: 40, pTime: 14, len16: 3, shape: 0.85, dist: 2, drive: 26, tone: 6500, knurr: 6, mud: -5, clip: 6, par: 0.4, subLvl: -2 }, { pattern: 0 }),
  S('oldschool', 'Oldschool', 'Runder Kessel durch Röhre und Band – weniger Zerre, mehr Wumms',
    { click: 0.35, clickTone: 3000, tok: 0.5, tokHz: 160, noise: 0.25, drive: 6, dist: 1, pres: 1, clip: 1.5 },
    { char: 0, depth: 0.3, pStart: 24, pTime: 30, len16: 4, noteLen: 2, shape: 0.35, sat: 0.6, dist: 1, drive: 8, tone: 2500, mix: 0.7, comp: 0.3, par: 0.2, clip: 1.5 }, { pattern: 2 }),
  S('brrr', 'Brrr-Bass-Kick', 'Kick mit rauem, zerhacktem Brrr-Schwanz – Druck ohne erkennbaren Ton',
    { click: 0.5, tok: 0.65 }, { char: 2, depth: 0.75, rate: 0.55, len16: 4, shape: 0.9, dist: 1, drive: 20, tone: 2200, mud: -2, knurr: 4 }, { pattern: 1 }),
  S('rumpel', 'Rumpel-Kick', 'Kick durch einen dunklen Raum, verzerrt – rumpelt unter allem',
    { click: 0.4, tok: 0.55 }, { char: 7, depth: 0.65, rate: 0.6, len16: 4, shape: 0.7, dist: 1, drive: 16, tone: 1800, knurr: 1 }, { pattern: 0 }),
  S('pappe', 'Pappe', 'Boxiger Mitten-Kick – „tock“ wie Pappe, kurzer Bass',
    { click: 0.3, tok: 0.7, tokHz: 230, body: 0.9, harm: 2, bodyLen: 60, mid: 7 },
    { char: 1, pStart: 22, pTime: 16, len16: 2, shape: 0.4, dist: 0, drive: 10, tone: 3000, knurr: 0, mud: 0 }, { pattern: 2 }),
  S('schredder', 'Schredder', 'FM-Knurren durch den Falter, gnadenlos geclippt',
    { dist: 4, drive: 20, click: 0.6, tok: 0.7 }, { char: 6, depth: 0.6, rate: 0.3, dist: 3, drive: 22, tone: 7000, clip: 7, par: 0.5 }, { pattern: 1 }),
  S('schwebe', 'Schwebe-Bass', 'Breit schwebender Kickbass, galoppierend',
    {}, { char: 4, rate: 0.5, depth: 0.6, len16: 4, shape: 0.9, dist: 1, drive: 16, tone: 3500 }, { pattern: 3 }),
  S('subdruck', 'Sub-Druck', 'Für große Anlagen: langer, sauberer Sub, Verzerrung nur obenrum',
    { click: 0.5, xo: 120 }, { char: 0, depth: 0.2, pStart: 28, pTime: 26, len16: 6, shape: 0.85, subLvl: 3, subX: 110, subDb: 4, dist: 1, drive: 12, tone: 2500, mud: -4, par: 0.4 }, { pattern: 0 }),
];
/** Stil auf ein Design legen – Tempo, Grundton und Name bleiben */
export function applyStyle(d, id) {
  const st = STYLES.find((s) => s.id === id) || STYLES[0];
  const n = defaultDesign();
  Object.assign(n.top, st.top); Object.assign(n.bass, st.bass);
  if (st.pattern != null) n.pattern = st.pattern;
  n.bpm = d.bpm; n.note = d.note; n.fine = d.fine; n.name = d.name; n.style = st.id;
  return sanitize(n);
}

// ---------------------------------------------------------------- Vorstellung: Fragen → Einstellungen
export const QUESTIONS = [
  { id: 'hard', q: 'Wie hart?', a: ['Weich', 'Druckvoll', 'Hart', 'Brutal'], def: 1 },
  { id: 'len', q: 'Wie lang klingt der Bass?', a: ['Kurz', 'Mittel', 'Voll', 'Lang'], def: 2 },
  { id: 'deep', q: 'Wie soll er unten klingen?', a: ['Tief & rund', 'Ausgewogen', 'Knurrig'], def: 1 },
  { id: 'rough', q: 'Sauber oder dreckig?', a: ['Sauber', 'Etwas Dreck', 'Brrr', 'Kaputt'], def: 1 },
  { id: 'click', q: 'Wie viel Klick vorne?', a: ['Kaum', 'Dezent', 'Knackig', 'Peitschend'], def: 2 },
  { id: 'rig', q: 'Wo läuft das?', a: ['Kopfhörer', 'Club', 'Große Anlage'], def: 2 },
];
export const defaultAnswers = () => Object.fromEntries(QUESTIONS.map((q) => [q.id, q.def]));
/** Antworten auf ein Design anwenden (relativ zum Stil) */
export function applyAnswers(d0, ans) {
  const d = sanitize(JSON.parse(JSON.stringify(d0))), T = d.top, B = d.bass, a = { ...defaultAnswers(), ...ans };
  const add = (o, k, v) => { o[k] += v; };
  // Härte
  const h = a.hard - 1;
  add(B, 'drive', [-8, 0, 6, 12][a.hard]); add(B, 'clip', [-2, 0, 2, 4][a.hard]); add(T, 'drive', [-6, 0, 5, 10][a.hard]);
  add(T, 'clip', [-1.5, 0, 1.5, 3][a.hard]); B.par += h * 0.08; B.comp += h * 0.06;
  // Länge (in 16teln, relativ)
  B.len16 = Math.round(B.len16 + [-2, -1, 0, 2][a.len]); B.shape += [-0.2, -0.1, 0, 0.1][a.len];
  // Tiefe
  add(B, 'subDb', [3, 0, -1][a.deep]); add(B, 'subLvl', [2, 0, -2][a.deep]); add(B, 'knurr', [-3, 0, 4][a.deep]);
  B.tone *= [0.6, 1, 1.6][a.deep]; add(B, 'mud', [-1, 0, 2][a.deep]);
  // Dreck
  if (a.rough === 0) { B.dist = 0; add(B, 'drive', -6); B.mix = Math.min(B.mix, 0.75); B.sat -= 0.15; }
  if (a.rough === 1) { B.sat += 0.1; }
  if (a.rough === 2) { if (B.char !== 2) { B.char = 2; B.depth = 0.7; B.rate = 0.55; } add(B, 'drive', 4); }
  if (a.rough === 3) { B.dist = B.dist === 3 ? 4 : 3; add(B, 'drive', 6); add(B, 'clip', 2); T.dist = 4; }
  // Klick
  T.click = [0.12, 0.35, 0.6, 0.85][a.click]; T.trans = [0.1, 0.3, 0.5, 0.8][a.click]; add(T, 'pres', [-3, 0, 2, 5][a.click]);
  T.clickTone *= [0.7, 0.9, 1, 1.3][a.click];
  // Anlage
  if (a.rig === 0) { add(B, 'knurr', 2); add(B, 'subLvl', -1); B.low = Math.max(B.low, 30); }
  if (a.rig === 2) { add(B, 'subLvl', 1.5); B.low = 26; B.subX = Math.max(B.subX, 100); B.duck += 0.1; }
  return sanitize(d);
}

// ---------------------------------------------------------------- Top-Kick
function topCore(d) {
  const T = d.top, f0 = f0Of(d.note, d.fine), N = Math.round((T.len / 1000) * RATE), out = new Float32Array(N);
  const r = rng(1234 + d.note), bp = new BQ('bp', T.clickTone, 1.1), hpN = new BQ('hp', 2500, 0.7), hpN2 = new BQ('hp', 2500, 0.7);
  const bodyEnd = f0 * HARMS[T.harm], bodyStart = Math.max(bodyEnd * 5, 500);
  const tokLen = T.tokLen / 1000, bodyLen = T.bodyLen / 1000, noiseLen = T.noiseLen / 1000;
  let pt = 0, pb = 0;
  for (let i = 0; i < N; i++) {
    const t = i / RATE;
    // Klick: kurzer Impuls + Rauschstoß durch einen Bandpass
    const c = bp.run((i < 2 ? 6 : 0) + (r() * 2 - 1) * Math.exp(-t / 0.0011)) * T.click * 2.6;
    // Tok: Sinus, rast in 3 ms von oben auf seine Tonhöhe
    pt += (T.tokHz * (1 + 5 * Math.exp(-t / 0.003))) / RATE;
    const tok = Math.sin(TAU * pt) * Math.exp(-t / tokLen) * T.tok;
    // Körper: auf ein Vielfaches des Grundtons gestimmt, startet phasengleich mit dem Kickbass
    pb += (bodyEnd + (bodyStart - bodyEnd) * Math.exp(-t / 0.009)) / RATE;
    const body = Math.sin(TAU * pb) * (t < 0.004 ? 1 : Math.exp(-(t - 0.004) / bodyLen)) * T.body;
    const nz = hpN2.run(hpN.run(r() * 2 - 1)) * Math.exp(-t / noiseLen) * T.noise * 0.9;
    out[i] = c + tok + body + nz;
  }
  return out;
}
const fadeOut = (x, ms) => { const n = Math.min(x.length, Math.round((ms / 1000) * RATE)); for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n; };
const CEIL = 0.966; // −0,3 dBFS

export function renderTop(d) {
  d = sanitize(d);
  const T = d.top, x = topCore(d), st = {};
  normalize(x, 1);
  transient(x, T.trans);
  filt(x, ...lr4('hp', T.xo), new BQ('peak', 450, 1, T.mid), new BQ('peak', 4000, 0.8, T.pres));
  distort(x, { type: T.dist, drive: T.drive, tone: T.tone, mix: 1 });
  filt(x, new BQ('hp', T.xo * 0.85)); // Verzerrung erzeugt Differenztöne → unten nochmal sauber machen
  normalize(x, 1);
  st.comp = T.comp > 0.01 ? compress(x, { thr: -T.comp * 18, ratio: 4, att: 2, rel: 45, makeup: T.comp * 6 }) : 0;
  st.clip = T.clip > 0.05 ? clipper(x, T.clip) : 0;
  normalize(x, 1);
  st.lim = limiter(x, CEIL, 1);
  fadeOut(x, 6);
  normalize(x, CEIL);
  return { pcm: x, st };
}

// ---------------------------------------------------------------- Kickbass
function bassCore(d, note) {
  const B = d.bass, f0 = f0Of(d.note, d.fine), step = stepLen(d.bpm);
  const N = Math.max(256, Math.round((note ? B.noteLen : B.len16) * step - RATE * 0.002));
  const x = new Float32Array(N), sub = new Float32Array(N), r = rng(99 + d.note);
  const pSt = note ? B.pStart * 0.22 : B.pStart, pT = (note ? 0.35 : 1) * (B.pTime / 1000), dur = N / RATE;
  const hold = dur * lerp(0.04, 0.82, B.shape), kexp = lerp(2.6, 1.15, B.shape);
  const ch = B.char, dep = B.depth, rate = B.rate;
  const brrHz = lerp(14, 46, rate), wob = (d.bpm / 60) * WUPPER_DIVS[Math.min(4, Math.floor(rate * 5))][1];
  const det = Math.pow(2, lerp(4, 40, rate) / 1200), ratio = FM_RATIOS[Math.min(3, Math.floor(rate * 4))], drift = rate * 3;
  const nlp = new BQ('lp', 220, 0.8), nlp2 = new BQ('lp', 220, 0.8);
  let ph = 0, ph2 = 0, pm = 0, pl = 0, br = 0;
  for (let i = 0; i < N; i++) {
    const t = i / RATE;
    let semis = pSt * Math.exp(-t / pT);
    if (ch === 5) semis -= drift * (t / dur); // Hart: Ton sackt ab
    let wl = 0;
    if (ch === 3) { pl += wob / RATE; wl = 0.5 - 0.5 * Math.cos(TAU * pl); semis -= dep * wl * 1.5; } // Wupper: kleine Tonhöhen-Delle
    const f = f0 * Math.pow(2, semis / 12);
    ph += f / RATE; if (ph >= 1) ph -= 1;
    const env = (t < hold ? 1 : Math.pow(Math.max(0, 1 - (t - hold) / Math.max(1e-4, dur - hold)), kexp)) * Math.min(1, i / 6);
    const s = Math.sin(TAU * ph);
    let y;
    switch (ch) {
      case 0: y = s + dep * 0.25 * Math.sin(3 * TAU * ph); break;
      case 1: y = s + dep * 0.45 * Math.sin(2 * TAU * ph + 0.3) + dep * 0.12 * Math.sin(3 * TAU * ph); break;
      case 2: { // Brrr: unruhig zerhackt + tiefes Rauschen
        br += (brrHz * (1 + (r() - 0.5) * 0.9)) / RATE;
        const am = 1 - dep * 0.9 * (0.5 - 0.5 * Math.tanh(Math.sin(TAU * br) * 4));
        y = (s + 0.3 * Math.sin(2 * TAU * ph)) * am + nlp2.run(nlp.run(r() * 2 - 1)) * dep * 3.5 * env;
        break;
      }
      case 3: y = (s + dep * wl * 0.8 * Math.sin(3 * TAU * ph) + 0.2 * Math.sin(2 * TAU * ph)) * (1 - dep * 0.75 * wl); break;
      case 4: { // Schwebung: zwei leicht verstimmte Oszillatoren mit Obertönen
        ph2 += (f * det) / RATE; if (ph2 >= 1) ph2 -= 1;
        const saw = (p) => Math.sin(TAU * p) + dep * (0.5 * Math.sin(2 * TAU * p) + 0.33 * Math.sin(3 * TAU * p) + 0.2 * Math.sin(4 * TAU * p));
        y = 0.6 * (saw(ph) + saw(ph2));
        break;
      }
      case 5: { const k = 1 + dep * 9; y = Math.tanh(k * s) / Math.tanh(k); break; }
      case 6: { pm += (f * ratio) / RATE; if (pm >= 1) pm -= 1; y = Math.sin(TAU * ph + dep * 4 * (0.35 + 0.65 * Math.exp(-t / 0.09)) * Math.sin(TAU * pm)); break; }
      default: y = s;
    }
    x[i] = y * env;
    sub[i] = s * env;
  }
  if (ch === 7) { // Rumpel: Kick in einen dunklen Raum, Raum unten und oben beschnitten, unter den Schwanz gemischt
    const dry = x.slice(0, Math.min(N, Math.round(RATE * 0.12)));
    const big = new Float32Array(N); big.set(dry);
    const wet = room(big, rate, 0.55);
    filt(wet, new BQ('lp', 260, 0.7), new BQ('lp', 260, 0.7), new BQ('hp', 45));
    normalize(wet, dep * 1.6);
    for (let i = 0; i < N; i++) { const t = i / RATE, e = Math.min(1, t / 0.03) * Math.min(1, (N - i) / (RATE * 0.004)); x[i] += Math.tanh(wet[i] * 3) * e; }
  }
  return { x, sub, f0, N };
}

/** Kickbass (oder mit note=true die kurze Bass-Note für Rollbass-Muster) durch die Druck-Kette */
export function renderBass(d, { note = false } = {}) {
  d = sanitize(d);
  const B = d.bass, { x, sub, f0, N } = bassCore(d, note), st = {};
  // 1 Sättigung (Röhre, sanft)
  if (B.sat > 0.01) distort(x, { type: 1, drive: B.sat * 16, tone: 14000, mix: 1 });
  // 2 EQ
  normalize(x, 1);
  filt(x, new BQ('hp', B.low), new BQ('hp', B.low), new BQ('peak', f0, 1.2, B.subDb), new BQ('peak', 300, 1, B.mud), new BQ('peak', 900, 0.9, B.knurr));
  // 3 Kompressor (dick machen)
  normalize(x, 1);
  st.comp = B.comp > 0.01 ? compress(x, { thr: -B.comp * 24, ratio: 4, att: 8, rel: 70, makeup: B.comp * 10 }) : 0;
  // 4 Verzerrer
  distort(x, { type: B.dist, drive: B.drive, tone: B.tone, mix: B.mix });
  // 5 Sub-Verstärker + Transient-Platz: unten sauberer Sinus, oben die Verzerrung (zu Beginn weggeduckt für den Top)
  if (B.subOn || B.duck > 0.01) {
    const lo = B.subOn ? sub.slice() : x.slice(), hi = x.slice();
    filt(lo, ...lr4('lp', B.subX), new BQ('hp', B.low));
    filt(hi, ...lr4('hp', B.subX));
    const loK = B.subOn ? db(B.subLvl) * 0.9 : 1;
    const dt = (0.006 + 0.02 * B.duck), dd = note ? 0 : B.duck * 0.9;
    for (let i = 0; i < N; i++) {
      const t = i / RATE, duck = 1 - dd * (t < dt ? 1 : Math.exp(-(t - dt) / (dt * 0.6)));
      x[i] = lo[i] * loK + hi[i] * duck;
    }
  }
  // 6 Parallel-Druck (New-York-Kompression)
  normalize(x, 1);
  if (B.par > 0.01) {
    const c = x.slice();
    st.par = compress(c, { thr: -32, ratio: 12, att: 0.5, rel: 60 });
    normalize(c, 1);
    for (let i = 0; i < N; i++) x[i] += c[i] * B.par * 0.8;
  } else st.par = 0;
  // 7 Clipper, 8 Limiter
  st.clip = B.clip > 0.05 ? clipper(x, B.clip) : 0;
  normalize(x, 1);
  st.lim = limiter(x, CEIL, B.lim);
  fadeOut(x, 3);
  normalize(x, CEIL);
  // Versatz: Bass startet ein paar ms nach dem Top
  const off = note ? 0 : Math.round((B.offset / 1000) * RATE);
  if (off > 0) { const y = new Float32Array(N + off); y.set(x, off); return { pcm: y, st, f0 }; }
  return { pcm: x, st, f0 };
}

// ---------------------------------------------------------------- Zusammen & Loop
function bus(x) { // sanfter Bus-Clipper + Limiter
  normalize(x, 1);
  clipper(x, 1.5);
  normalize(x, 1);
  limiter(x, CEIL, 1);
  return normalize(x, CEIL);
}
/** Balance in dB: + = mehr Top, − = mehr Bass */
const gains = (bal) => [bal < 0 ? db(bal) : 1, bal > 0 ? db(-bal) : 1];
export function mixOne(d, top, bass) {
  const [gt, gb] = gains(d.bal), N = Math.max(top.length, bass.length), x = new Float32Array(N);
  for (let i = 0; i < top.length; i++) x[i] += top[i] * gt * 0.8;
  for (let i = 0; i < bass.length; i++) x[i] += bass[i] * gb;
  return bus(x);
}
/** Ein Takt: Top + Kickbass auf jedem Viertel, Bass-Noten nach Muster, Bass ist einstimmig (neue Note schneidet die alte) */
export function renderLoop(d, top, bass, note) {
  d = sanitize(d);
  const step = stepLen(d.bpm), N = Math.round(step * 16), [gt, gb] = gains(d.bal), gn = db(d.bass.noteDb);
  const x = new Float32Array(N), ev = [];
  const pat = PATTERNS[d.pattern].notes;
  for (let b = 0; b < 4; b++) {
    ev.push([Math.round(b * 4 * step), bass, gb]);
    for (const k of pat) ev.push([Math.round((b * 4 + k) * step), note, gb * gn]);
  }
  ev.sort((a, b) => a[0] - b[0]);
  const fade = Math.round(RATE * 0.002);
  ev.forEach(([t, src, g], j) => {
    const until = j + 1 < ev.length ? ev[j + 1][0] : N, n = Math.min(src.length, until - t);
    for (let i = 0; i < n; i++) x[t + i] += src[i] * g * (until - t - i < fade && until < N ? (until - t - i) / fade : 1);
  });
  for (let b = 0; b < 4; b++) { const t = Math.round(b * 4 * step); for (let i = 0; i < top.length && t + i < N; i++) x[t + i] += top[i] * gt * 0.8; }
  return bus(x);
}

// ---------------------------------------------------------------- Analyse
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -TAU / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
export const BANDS = 56, F_LO = 25, F_HI = 16000;
/** Spektrum in BANDS log-Bändern (dB, max 0) */
export function spectrum(x) {
  const n = 16384, re = new Float64Array(n), im = new Float64Array(n), m = Math.min(n, x.length);
  const fo = Math.max(1, Math.floor(m / 4)); // Anschlag nicht wegfenstern: nur am Ende ausblenden
  for (let i = 0; i < m; i++) re[i] = x[i] * (i < m - fo ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - (m - fo))) / fo));
  fft(re, im);
  const out = new Float32Array(BANDS);
  for (let b = 0; b < BANDS; b++) {
    const fa = F_LO * Math.pow(F_HI / F_LO, b / BANDS), fb = F_LO * Math.pow(F_HI / F_LO, (b + 1) / BANDS);
    const ka = Math.max(1, Math.floor((fa * n) / RATE)), kb = Math.max(ka + 1, Math.ceil((fb * n) / RATE));
    let p = 0;
    for (let k = ka; k < kb; k++) p += re[k] * re[k] + im[k] * im[k];
    out[b] = 10 * Math.log10(p / (kb - ka) + 1e-12) + 3 * Math.log2(Math.sqrt(fa * fb) / 100); // +3 dB/Okt. wie ein Analyzer
  }
  let mx = -Infinity; for (const v of out) mx = Math.max(mx, v);
  for (let b = 0; b < BANDS; b++) out[b] = Math.max(-60, out[b] - mx);
  return out;
}
/** Messwerte: Spitze, RMS (laut), Crest, Sub-Anteil, gemessener Grundton */
export function analyze(x) {
  let pk = 0, e = 0, n = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; }
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > pk * 0.03) { e += x[i] * x[i]; n++; }
  const rms = Math.sqrt(e / Math.max(1, n));
  const lo = x.slice(); filt(lo, ...lr4('lp', 100));
  let el = 0, ea = 0; for (let i = 0; i < x.length; i++) { el += lo[i] * lo[i]; ea += x[i] * x[i]; }
  // Grundton: Nulldurchgänge des Bereichs unter 120 Hz im mittleren Teil
  const lp = x.slice(); filt(lp, ...lr4('lp', 120), new BQ('hp', 25));
  const a = Math.floor(lp.length * 0.3), b = Math.floor(lp.length * 0.85);
  let first = -1, last = -1, cnt = 0;
  for (let i = a + 1; i < b; i++) if (lp[i - 1] < 0 && lp[i] >= 0) { const fr = i - 1 + lp[i - 1] / (lp[i - 1] - lp[i]); if (first < 0) first = fr; else cnt++; last = fr; }
  const hz = cnt > 1 ? (cnt * RATE) / (last - first) : 0;
  return { peak: todb(pk), rms: todb(rms), crest: todb(pk) - todb(rms), sub: ea > 0 ? el / ea : 0, hz, ms: (x.length / RATE) * 1000 };
}

/** Alles auf einmal: Top, Kickbass, Bass-Note, Zusammen, Loop + Analyse */
export function renderKit(src) {
  const d = sanitize(src);
  const top = renderTop(d), bass = renderBass(d), note = renderBass(d, { note: true });
  const mix = mixOne(d, top.pcm, bass.pcm), loop = renderLoop(d, top.pcm, bass.pcm, note.pcm);
  return {
    top: top.pcm, bass: bass.pcm, note: note.pcm, mix, loop, f0: bass.f0,
    st: { top: top.st, bass: bass.st },
    an: { top: analyze(top.pcm), bass: analyze(bass.pcm), mix: analyze(mix) },
    spec: { top: spectrum(top.pcm), bass: spectrum(bass.pcm), mix: spectrum(mix) },
  };
}

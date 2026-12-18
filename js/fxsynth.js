// fxsynth.js — Klang-Engine des FX-Generators: Oldschool-Tekk-Effekte wie auf Free Partys und Teknivals
// (Acid, Hoover, Rave-Stabs, Sirenen, Trillerpfeife, Metall, Funk, Platten-Stopp …) per Synthese.
// Reines DSP ohne DOM: läuft im Browser und in Node (Tests). Ausgabe immer Mono · 48 kHz (Electribe-Format).
//
// Jede Variante ist ein „Rezept“: { type, params, genes }. genes sind 32 Zufallszahlen 0…1, aus denen alle
// Details gezogen werden (Kurven, Muster, Rhythmen …). Gleiches Rezept → exakt gleicher Klang; leicht
// veränderte genes → ähnlicher Klang („Mehr davon“). Danach läuft alles durch den Klangweg (fxvoice.js):
// Filter, Dreck (inkl. Gerät: Akai 12 Bit, Kassette, Platte, Anlage), Amp, Mod, Raum, Ausgang.
import { applyVoice, voiceOf, genParams } from './fxvoice.js';

export const RATE = 48000;
const TAU = Math.PI * 2;
const GENES = 32;

// ---------------------------------------------------------------- Zufall & Gene
/** Mulberry32 – kleiner, schneller Zufallsgenerator mit Startwert */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function randomGenes(seed = (Math.random() * 2 ** 32) >>> 0) {
  const r = rng(seed);
  return Array.from({ length: GENES }, () => Math.round(r() * 1e4) / 1e4);
}
/** Ähnliche Gene: kleine Abweichungen (Gen 0 = Art bleibt gleich) */
export function mutateGenes(genes, amount = 0.12, seed = (Math.random() * 2 ** 32) >>> 0) {
  const r = rng(seed);
  return genes.map((g, i) => {
    if (i === 0) return g;
    const n = (r() + r() + r() - 1.5) * 2 * amount; // ~normalverteilt
    const v = g + n;
    return Math.round((v < 0 ? -v : v > 1 ? 2 - v : v) * 1e4) / 1e4;
  });
}

// ---------------------------------------------------------------- Bausteine
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const lerp = (a, b, t) => a + (b - a) * t;
const expi = (a, b, t) => a * Math.pow(b / a, t); // exponentiell von a nach b
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const pick = (arr, x) => arr[Math.min(arr.length - 1, Math.floor(x * arr.length))];
const MOLL = [0, 2, 3, 5, 7, 8, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10];

/** Zustandsvariablen-Filter (TPT/Zavalishin): lp, bp, hp nach run() */
class SVF {
  constructor() { this.a = 0; this.b = 0; this.lp = 0; this.bp = 0; this.hp = 0; }
  run(x, fc, q = 0.707) {
    const g = Math.tan((Math.PI * clamp(fc, 10, RATE * 0.45)) / RATE), k = 1 / q;
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - this.b, v1 = a1 * this.a + a2 * v3, v2 = this.b + a2 * this.a + a3 * v3;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b;
    this.lp = v2; this.bp = v1; this.hp = x - k * v1 - v2;
    return v2;
  }
}
/** Kaskaden-Tiefpass mit Resonanz und weicher Sättigung pro Stufe – das Quietschen der 303 */
class Ladder {
  constructor() { this.s0 = 0; this.s1 = 0; this.s2 = 0; this.s3 = 0; }
  run(x, fc, res) {
    const g = 1 - Math.exp((-TAU * clamp(fc, 20, RATE * 0.4)) / RATE);
    const t0 = Math.tanh(x - res * 4.1 * this.s3), t1 = Math.tanh(this.s0), t2 = Math.tanh(this.s1), t3 = Math.tanh(this.s2);
    this.s0 += g * (t0 - t1); this.s1 += g * (t1 - t2); this.s2 += g * (t2 - t3); this.s3 += g * (t3 - Math.tanh(this.s3));
    return this.s3 * (1 + res * 1.6);
  }
}

function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
/** Sägezahn mit PolyBLEP (wenig Aliasing) */
class Saw {
  constructor(p = 0) { this.p = p; }
  next(f) {
    const dt = Math.min(0.5, Math.abs(f) / RATE);
    const y = 2 * this.p - 1 - blep(this.p, dt);
    this.p += dt; if (this.p >= 1) this.p -= 1;
    return y;
  }
}
/** Rechteck mit Pulsbreite pw */
class Square {
  constructor(p = 0) { this.p = p; }
  next(f, pw = 0.5) {
    const dt = Math.min(0.5, Math.abs(f) / RATE);
    let y = this.p < pw ? 1 : -1;
    y += blep(this.p, dt);
    y -= blep((this.p - pw + 1) % 1, dt);
    this.p += dt; if (this.p >= 1) this.p -= 1;
    return y;
  }
}
class Sine {
  constructor(p = 0) { this.p = p; }
  next(f) { const y = Math.sin(TAU * this.p); this.p += f / RATE; if (this.p >= 1) this.p -= Math.floor(this.p); return y; }
}
/** Rosa Rauschen (Paul Kellet) */
function pinkNoise(r) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const y = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    return y * 0.11;
  };
}
/** Verzerrung: d 0…1 (weich → brutal), asymmetrisch für mehr Dreck */
function sat(x, d) {
  if (d <= 0) return x;
  const k = 1 + d * d * 30;
  const y = Math.tanh(k * x + d * 0.15) - Math.tanh(d * 0.15);
  return y / Math.tanh(k);
}

/** Mono-Hall nach Freeverb (8 Kamm- + 4 Allpassfilter) */
class Reverb {
  constructor(size = 0.84, damp = 0.3) {
    const sc = RATE / 44100;
    this.c = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((n) => ({ b: new Float32Array(Math.round(n * sc)), i: 0, f: 0 }));
    this.a = [556, 441, 341, 225].map((n) => ({ b: new Float32Array(Math.round(n * sc)), i: 0 }));
    this.fb = size; this.damp = damp;
  }
  run(x) {
    let out = 0;
    const inp = x * 0.03;
    for (const c of this.c) {
      const y = c.b[c.i];
      c.f = y * (1 - this.damp) + c.f * this.damp;
      c.b[c.i] = inp + c.f * this.fb;
      if (++c.i >= c.b.length) c.i = 0;
      out += y;
    }
    for (const a of this.a) {
      const bo = a.b[a.i];
      a.b[a.i] = out + bo * 0.5;
      out = bo - out;
      if (++a.i >= a.b.length) a.i = 0;
    }
    return out;
  }
}
/** Echo mit Rückkopplung und Tiefpass im Rückweg (wie ein Band-Echo) */
class Delay {
  constructor(samples, fb = 0.4, tone = 5000) {
    this.b = new Float32Array(Math.max(1, Math.round(samples))); this.i = 0; this.fb = fb; this.f = new SVF(); this.tone = tone;
  }
  run(x) {
    const y = this.b[this.i];
    this.b[this.i] = x + this.f.run(y, this.tone) * this.fb;
    if (++this.i >= this.b.length) this.i = 0;
    return y;
  }
}
/** Chorus (zwei modulierte Abgriffe) – macht den Hoover breit und schwammig */
class Chorus {
  constructor(r, baseMs = 9, depthMs = 3, rate = 0.6) {
    this.n = Math.round(RATE * 0.04); this.b = new Float32Array(this.n); this.i = 0; this.ph = r();
    this.base = (baseMs * RATE) / 1000; this.depth = (depthMs * RATE) / 1000; this.rate = rate;
  }
  tap(off) {
    let pos = this.i - off; while (pos < 0) pos += this.n;
    const j = Math.floor(pos), f = pos - j;
    return this.b[j % this.n] * (1 - f) + this.b[(j + 1) % this.n] * f;
  }
  run(x) {
    this.b[this.i] = x;
    this.ph += this.rate / RATE;
    const y = this.tap(1 + this.base + this.depth * Math.sin(TAU * this.ph)) + this.tap(1 + this.base * 1.4 + this.depth * Math.sin(TAU * (this.ph + 0.37)));
    this.i = (this.i + 1) % this.n;
    return y * 0.5;
  }
}
/** Echo im Takt + Hall hinten dran (in place). Echo-Menge und -Zeit kommen auch aus den globalen Reglern/Genen */
function tail(out, p, { dly = 0, fb = 0.35, mix = 0.5, tone = 4000, verb = 0.7, size = 0.86, damp = 0.3 } = {}) {
  const em = (p.echo ?? 0.5) * 2;
  mix *= em; fb = Math.min(0.85, fb * (0.6 + 0.4 * em));
  dly *= p.echoMul || 1;
  size = clamp(size + (p.sizeJ || 0), 0.6, 0.96);
  const dl = dly && mix > 0.001 ? new Delay(dly, fb, tone) : null, rv = p.space > 0.005 ? new Reverb(size, damp) : null;
  for (let i = 0; i < out.length; i++) {
    const x = out[i], d = dl ? dl.run(x) : 0;
    out[i] = x + d * mix + (rv ? rv.run(x + d) * p.space * verb : 0);
  }
  return out;
}
/** Hüllkurve gegen Klicks an Anfang und Ende */
const edge = (i, n, a = 0.004, rl = 0.01) => Math.min(1, i / (RATE * a), (n - i) / (RATE * rl));
/** Regler (0…1) mit etwas Streuung durch ein Gen – so bleiben die Varianten verschieden */
const cg = (c, gv, spread = 0.3) => clamp((c ?? 0.5) + (gv - 0.5) * spread, 0, 1);
/** Röhren-Sättigung (wie die Röhrenstufe im ESX-1): weich und asymmetrisch → warme, gerade Obertöne und Druck statt Kratzen */
function tubeSat(x, a) {
  if (a <= 0) return x;
  const d = 1 + a * 8, b = 0.25 * a;
  const f = (y) => (y >= 0 ? Math.tanh(y) : 0.75 * Math.tanh(y * 1.33));
  return (f(x * d + b) - f(b)) / Math.sqrt(d);
}

/** Länge in Samples für Takte bei bpm */
const barsLen = (bars, bpm) => Math.round(((bars * 4 * 60) / bpm) * RATE);
const beatLen = (bpm) => (60 / bpm) * RATE;
/** Tonhöhe der Kick passend zum Grundton (40–75 Hz) */
function kickHz(p) { let f = mtof(p.root - 36); while (f < 42) f *= 2; while (f > 75) f /= 2; return f; }

// ---------------------------------------------------------------- Kick (kurz, verzerrt – das Herz vom Tekk)
// kind: 0 Tok · 1 Bumm · 2 Schredder · 3 Pappe · 4 Druck · 5 Rumpel (mit Brumm-Schwanz)
// o.click / o.len überschreiben die Regler „Knack“ und „Länge“. Röhre statt Kratz-Verzerrung, obenrum zu → Druck.
function kickHit(out, at, n, kind, p, g, r, vel = 1, pitch = 0, o = {}) {
  at = Math.round(at); n = Math.min(Math.round(n), out.length - at);
  if (n <= 0) return;
  const K = [
    { f0: lerp(300, 450, g(23)), tp: lerp(0.009, 0.016, g(24)), hold: 0.03, dec: lerp(0.045, 0.08, g(25)), tube: 0.75, mid: 0.35, lp: 6000 },
    { f0: lerp(200, 300, g(23)), tp: lerp(0.025, 0.04, g(24)), hold: 0.06, dec: lerp(0.12, 0.22, g(25)), tube: 0.45, mid: 0.1, lp: 4000 },
    { f0: lerp(350, 600, g(23)), tp: lerp(0.011, 0.02, g(24)), hold: 0.06, dec: lerp(0.07, 0.14, g(25)), tube: 1, mid: 0.25, lp: 7000 },
    { f0: lerp(160, 240, g(23)), tp: lerp(0.015, 0.03, g(24)), hold: 0.03, dec: lerp(0.06, 0.1, g(25)), tube: 0.65, mid: 0.6, lp: 1800 },
    { f0: lerp(180, 260, g(23)), tp: lerp(0.03, 0.05, g(24)), hold: 0.09, dec: lerp(0.18, 0.32, g(25)), tube: 0.8, mid: 0, lp: 1200 },
    { f0: lerp(260, 380, g(23)), tp: lerp(0.012, 0.02, g(24)), hold: 0.03, dec: lerp(0.05, 0.08, g(25)), tube: 0.7, mid: 0.2, lp: 3000 },
  ][kind] || null;
  if (!K) return;
  const click = o.click ?? p.c?.click ?? 0.35, lenK = expi(0.5, 2, o.len ?? p.c?.decay ?? 0.5);
  const pf = Math.pow(2, pitch / 12), fe = kickHz(p) * pf, f0 = K.f0 * pf;
  const bp = new SVF(), lp = new SVF(), lp2 = new SVF(), ck = new SVF(), lp3 = new SVF();
  const tb = clamp(K.tube * (0.5 + p.drive * 0.8), 0, 1.2), midF = lerp(140, 240, g(26)), dec = K.dec * lenK, hold = K.hold * lenK;
  const lpF = K.lp * lerp(0.6, 1.6, p.bright);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    ph += (fe + (f0 - fe) * Math.exp(-s0 / K.tp)) / RATE; if (ph >= 1) ph -= 1;
    const amp = s0 < hold ? 1 : Math.exp(-(s0 - hold) / dec);
    ck.run(r() * 2 - 1, 2500, 0.7);
    const x = Math.sin(TAU * ph) * amp + ck.hp * Math.exp(-s0 / 0.0015) * click * 0.9;
    let y = tubeSat(x * (1.5 + tb * 3), tb);
    if (kind === 2) y = tubeSat(lp3.run(y, 4000) * 4, 1); // zweite Röhre: Schredder
    bp.run(y, midF, 1.2);
    y += bp.bp * K.mid;
    y = lp2.run(lp.run(y, lpF, 0.7), lpF * 1.5, 0.6); // obenrum zu: Druck statt Kratzen
    out[at + i] += y * Math.sqrt(amp) * vel * Math.min(1, (n - i) / 96) * 1.6;
  }
}

/**
 * Brrr-Bass: tiefer Ton (Kick-Grundton), 14–42 mal pro Sekunde zerhackt, dazu tiefes Rauschen, durch die Röhre und
 * obenrum zugemacht → Druck und Knurren ohne erkennbaren Ton, keine hohen Spitzen.
 */
function brrNote(out, at, n, p, g, r, { dec = Infinity, att = 0.003, vel = 1, rough = 0.6, body = 0.4, duck = null } = {}) {
  at = Math.round(at); n = Math.min(Math.round(n), out.length - at);
  if (n <= 0) return;
  const f = kickHz(p);
  const lp = new SVF(), lp2 = new SVF(), nz = new SVF();
  const rate = lerp(14, 42, rough) * lerp(0.85, 1.15, g(3)), depth = lerp(0.1, 0.85, rough);
  const cut = expi(140, 1600, body), tb = lerp(0.5, 1.1, p.drive);
  let ph = 0, fl = g(4);
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    const env = Math.min(1, s0 / att) * (dec === Infinity ? 1 : Math.exp(-s0 / dec)) * Math.min(1, (n - i) / 120);
    ph += (f * (1 + 0.4 * Math.exp(-s0 / 0.012))) / RATE; if (ph >= 1) ph -= 1;
    fl += (rate * (1 + (r() - 0.5) * 0.8 * rough)) / RATE;
    const sw = Math.sin(TAU * fl), flut = 1 - depth * Math.pow(0.5 + 0.5 * sw, 2);
    const chop = 1 - depth * 0.85 * (0.5 - 0.5 * Math.tanh(sw * 5)); // nach der Röhre: fast an/aus → „brrr“
    nz.run(r() * 2 - 1, lerp(70, 260, rough), 0.8);
    let x = (Math.sin(TAU * ph) + 0.25 * Math.sin(2 * TAU * ph)) * flut + nz.lp * 5 * rough;
    x *= env * (duck ? duck(at + i) : 1);
    const y = tubeSat(x * lerp(1.5, 4, p.drive), tb);
    out[at + i] += lp2.run(lp.run(y, cut, 0.75), cut, 0.6) * chop * vel;
  }
}

function bass(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), step = beat / 4;
  const c = p.c, rough = cg(c.rough, g(1)), body = cg(c.body, g(2)), kAmt = c.kick ?? 0.5, decC = cg(c.decay, g(10));
  const duckLen = lerp(0.2, 0.45, g(6));
  const duck = (i) => Math.min(1, Math.pow(((i % beat) / beat) / duckLen, 1.5)); // auf der Eins weg, dann zurück
  const kicks = () => {
    if (kAmt < 0.02) return;
    const kind = pick([0, 3, 5], g(7));
    for (let b = 0; b < p.len * 4; b++) kickHit(out, b * beat, beat * 0.95, kind, p, g, r, kAmt * 1.4, 0, { click: lerp(0.1, 0.45, g(8)), len: 0.4 });
  };
  const st = p.style;
  if (st === 0) { // Brrr: durchgehendes Brummen, auf der Eins weggeduckt (Platz für die Kick)
    brrNote(out, 0, N, p, g, r, { rough, body, duck, att: 0.005 });
    kicks();
  } else if (st === 1) { // Rollbass: Kick + 16tel Bass – bumm-brrr-brrr-brrr
    const pat = pick([[1, 2, 3], [1, 2, 3], [2, 3], [1, 3]], g(9));
    for (let b = 0; b < p.len * 4; b++) for (const k of pat) {
      brrNote(out, b * beat + k * step, step * 1.05, p, g, r, { rough, body, dec: (step / RATE) * lerp(0.4, 1.6, decC), att: 0.002, vel: k === pat[0] ? 1 : lerp(0.7, 1, g(11)) });
    }
    kicks();
  } else if (st === 2) { // Offbeat: bumm – BRRR
    for (let b = 0; b < p.len * 4; b++) brrNote(out, b * beat + beat / 2, beat / 2, p, g, r, { rough, body, dec: (beat / 2 / RATE) * lerp(0.35, 1.6, decC), att: 0.004 });
    kicks();
  } else if (st === 3) { // Rumble: Kick durch einen riesigen Raum, unten abgeschnitten, durch die Röhre, weggeduckt
    const dry = new Float32Array(N);
    for (let b = 0; b < p.len * 4; b++) kickHit(dry, b * beat, beat * 0.95, 0, p, g, r, 1, 0, { click: 0.15, len: 0.4 });
    const rv = new Reverb(lerp(0.9, 0.95, g(12)), 0.6), lp = new SVF(), lp2 = new SVF(), hp = new SVF();
    for (let i = 0; i < N; i++) rv.run(dry[i]); // Raum vorfüllen → der Loop ist von Anfang an voll
    const cut = expi(90, 500, body), tb = lerp(0.6, 1.1, p.drive);
    for (let i = 0; i < N; i++) {
      const w = tubeSat(lp.run(rv.run(dry[i]) * 6, cut, 0.8) * lerp(2, 6, rough), tb);
      hp.run(lp2.run(w, cut * 1.6, 0.7), 30);
      out[i] = hp.hp * duck(i) + dry[i] * kAmt * 1.2;
    }
  } else { // Druck-Drone: lange, dreckige Fläche ganz unten (für Breaks)
    brrNote(out, 0, N, p, g, r, { rough, body, att: 0.05 });
  }
  return out;
}

function kick(p, g, r) {
  const N = Math.round(p.len * RATE), out = new Float32Array(N);
  kickHit(out, 0, N, p.style, p, g, r);
  if (p.style === 5) { // Rumpel: Kick mit brummendem Schwanz
    const at = RATE * 0.05;
    brrNote(out, at, N - at, p, g, r, { dec: lerp(0.12, 0.6, p.c.decay ?? 0.5), att: 0.02, vel: 0.9, rough: cg(p.c.rough, g(1)), body: 0.3 });
  }
  if (p.space > 0.05) tail(out, p, { verb: 0.35, size: lerp(0.7, 0.85, g(27)), damp: 0.5 });
  return out;
}

// ---------------------------------------------------------------- Acid (TB-303 durch den Verzerrer)
/** Ein Takt Acid-Muster aus 16tel-Schritten */
function acidSteps(g, r, root, p, { restP, slideP, accP, octP } = {}) {
  const sc = g(6) > 0.5 ? PHRYG : MOLL, mel = p.mel;
  restP ??= lerp(0.1, 0.35, g(7)); accP ??= lerp(0.15, 0.45, g(8)); slideP ??= lerp(0, 0.65, cg(p.c.slide, g(9))); octP ??= lerp(0, 0.45, mel);
  const spread = 1 + Math.round(mel * 6 * lerp(0.6, 1, g(11))); // Melodie-Regler: monoton → viele Töne
  const steps = [];
  for (let k = 0; k < 16; k++) {
    const deg = r() < lerp(0.8, 0.35, mel) ? 0 : Math.floor(r() * spread);
    const n = root + sc[deg % 7] + 12 * Math.floor(deg / 7) + (r() < octP ? 12 : 0) - (r() < 0.07 ? 12 : 0);
    steps.push({ n, acc: r() < accP, slide: r() < slideP, rest: k > 0 && r() < restP });
  }
  steps[0] = { n: root, acc: true, slide: false, rest: false };
  return steps;
}
/** 303-Stimme: Schritte (je stepLen Samples, wiederholt) → Rohsignal; ctl(t) → { cut 0…1, res 0…1, tr Halbtöne } */
function acidCore(p, g, N, steps, stepLen, ctl) {
  const out = new Float32Array(N), lad = new Ladder(), saw = new Saw(), sq = new Square();
  const useSq = g(3) > 0.72, decay = lerp(0.12, 0.45, g(4)), envAmt = lerp(0.5, 4.5, cg(p.c.env, g(5)));
  const slideK = Math.exp(-1 / (RATE * 0.03));
  let freq = mtof(steps[0].n), target = freq, envT = 0, accent = false, amp = 0, lastK = -1;
  const L = steps.length;
  for (let i = 0; i < N; i++) {
    const k = Math.floor(i / stepLen), si = k % L, st = steps[si], pos = i - k * stepLen;
    if (k !== lastK) {
      lastK = k;
      if (!st.rest) {
        const prev = steps[(si - 1 + L) % L];
        target = mtof(st.n);
        if (k === 0 || !(prev.slide && !prev.rest)) { freq = target; envT = 0; }
        accent = st.acc;
      }
    }
    freq = target + (freq - target) * slideK;
    const s0 = envT++ / RATE, env = Math.exp(-s0 / (accent ? decay * 0.55 : decay));
    const held = st.slide && !steps[(si + 1) % L].rest;
    const gate = st.rest ? 0 : held || pos < stepLen * 0.62 ? (accent ? 1.35 : 1) : 0;
    amp += (gate - amp) * (gate > amp ? 0.03 : 0.006);
    const c = ctl(i / N);
    const f = freq * Math.pow(2, (c.tr || 0) / 12);
    const fc = expi(60, 9000, c.cut) * Math.pow(2, env * envAmt * (accent ? 1.5 : 1));
    const x = useSq ? sq.next(f, 0.5) * 0.8 : saw.next(f);
    out[i] = lad.run(x * 0.8, fc, c.res) * amp;
  }
  return out;
}
function acid(p, g, r) {
  const N = barsLen(p.len, p.bpm), step = beatLen(p.bpm) / 4, st = p.style;
  const br = p.bright, resC = (lo, hi, gi) => lerp(lo, hi, cg(p.c.res, g(gi), 0.15));
  let out;
  if (st === 0) { // Acid-Linie: ein Takt Muster, Filter wandert langsam
    const steps = acidSteps(g, r, p.root - 12, p);
    const cyc = Math.max(1, p.len / 2) * lerp(0.5, 1.5, g(12)), res = resC(0.5, 0.98, 13);
    out = acidCore(p, g, N, steps, step, (t) => ({ cut: clamp(lerp(0.2, 0.55, br) + 0.2 * Math.sin(TAU * t * cyc - 1.5), 0, 1), res }));
  } else if (st === 1) { // Squelch: lange Töne, Filter wie ein Wah auf und zu
    const root = p.root - 12 + (g(14) > 0.5 ? 12 : 0);
    const steps = [0, 0, p.mel < 0.3 ? 0 : g(15) > 0.5 ? 12 : 7, 0].map((d, k) => ({ n: root + d, acc: k % 2 === 0, slide: true, rest: false }));
    const wah = Math.max(1, Math.round(p.len * lerp(1, 4, g(16))));
    out = acidCore(p, g, N, steps, step * 4, (t) => ({ cut: lerp(0.12, lerp(0.6, 0.85, br), 0.5 - 0.5 * Math.cos(TAU * t * wah)), res: resC(0.75, 0.985, 17) }));
  } else if (st === 2) { // Acid-Riser: Filter und Resonanz gehen hoch, am Ende eine Oktave rauf
    const steps = acidSteps(g, r, p.root - 12, p, { restP: 0.12 });
    const jump = lerp(0.6, 0.85, g(18));
    out = acidCore(p, g, N, steps, step, (t) => ({ cut: lerp(0.08, lerp(0.75, 0.95, br), Math.pow(t, 1.4)), res: lerp(0.5, resC(0.8, 0.99, 13), t), tr: t > jump ? 12 : 0 }));
    for (let i = 0; i < N; i++) out[i] *= 0.25 + 0.75 * (i / N);
  } else { // Acid-Schrei: hoch, viel Slide, kreischt
    const steps = acidSteps(g, r, p.root, p, { slideP: lerp(0.25, 0.7, cg(p.c.slide, g(19))), restP: 0.08, octP: lerp(0.1, 0.45, p.mel) });
    const res = resC(0.88, 0.995, 13);
    out = acidCore(p, g, N, steps, step, (t) => ({ cut: clamp(lerp(0.4, 0.68, br) + 0.1 * Math.sin(TAU * t * p.len), 0, 1), res }));
  }
  // durch den Verzerrer, dann Band-Echo im Takt (3/16)
  const hp = new SVF(), dist = 0.5 + p.drive * 0.5;
  for (let i = 0; i < N; i++) { hp.run(sat(out[i] * (2 + p.drive * 7), dist) * 0.8, 35); out[i] = hp.hp * edge(i, N, 0.002, 0.004); }
  return tail(out, p, { dly: step * 3, fb: lerp(0.25, 0.5, g(20)), mix: g(21) > 0.5 ? 0.45 : 0, tone: 3000, verb: 0.6 });
}

// ---------------------------------------------------------------- Hoover (der „Mentasm“-Sound aus 1991/92)
const STAB_RHYTHMS = [ // [Start, Länge] in 16teln innerhalb eines Takts
  [[0, 2], [3, 2], [6, 2], [10, 2], [12, 2]],
  [[0, 1], [2, 1], [4, 2], [8, 1], [10, 1], [12, 2]],
  [[0, 2], [6, 2], [12, 2]],
  [[0, 1], [3, 1], [6, 1], [9, 1], [12, 1], [14, 1]],
  [[0, 3], [4, 3], [8, 3], [12, 3]],
  [[2, 2], [6, 2], [10, 2], [14, 2]],
];
/** Rhythmus ausdünnen oder auffüllen (dens 0…1, 0,5 = wie er ist) */
function densify(rh, dens, r) {
  const on = new Map(rh.map(([s, l]) => [s, l]));
  for (let k = 0; k < 16; k++) {
    if (on.has(k)) { if (k > 0 && dens < 0.5 && r() < (0.5 - dens) * 1.4) on.delete(k); }
    else if (dens > 0.5 && r() < (dens - 0.5) * 0.9) on.set(k, 1);
  }
  return [...on.entries()].sort((a, b) => a[0] - b[0]);
}
/** Hoover-Stimme läuft durch: Tonhöhe m[i] (MIDI) und Lautstärke a[i] werden vorher berechnet */
function hooverRun(p, g, r, m, a) {
  const N = m.length, out = new Float32Array(N);
  const det = lerp(3, 45, cg(p.c.det, g(1)));
  const saws = [-1, 0, 1].map((k) => ({ o: new Saw(r()), d: Math.pow(2, (k * det) / 1200) }));
  const pulse = new Square(r()), lp = new SVF(), ch = new Chorus(r, 8, lerp(2, 4.5, g(2)), lerp(0.4, 1.1, g(3)));
  const pwR = lerp(0.4, 1.4, g(4)), cut = lerp(1500, 8000, p.bright);
  for (let i = 0; i < N; i++) {
    if (a[i] <= 0.0005 && i % 64 !== 0) { out[i] = ch.run(0) * 1.1; continue; }
    const f = mtof(m[i]), s0 = i / RATE;
    let s = 0;
    for (const v of saws) s += v.o.next(f * v.d);
    s = s * 0.33 + pulse.next(f * 0.5, 0.5 + 0.4 * Math.sin(TAU * s0 * pwR)) * 0.55; // PWM eine Oktave tiefer
    s = lp.run(s, cut, 1) * a[i];
    out[i] = s * 0.6 + ch.run(s) * 1.1;
  }
  const hp = new SVF();
  for (let i = 0; i < N; i++) { hp.run(sat(out[i] * (1.3 + p.drive * 3), 0.25 + p.drive * 0.6), 40); out[i] = hp.hp; }
  return out;
}
function hoover(p, g, r) {
  const N = barsLen(p.len, p.bpm), step = beatLen(p.bpm) / 4, m = new Float32Array(N), a = new Float32Array(N);
  const root = p.root;
  if (p.style === 0 || p.style === 2) {
    // Stab: Töne rutschen von unten rein und fallen am Ende ab · Riff: Tonfolge mit Portamento
    const rh = p.style === 0 ? pick(STAB_RHYTHMS, g(5)) : [[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]];
    const seq = p.style === 0 || p.mel < 0.25 ? [0, 0, 0, 0, 0, 0, 0, p.mel < 0.25 ? 0 : 12] : pick(p.mel < 0.6 ? [[0, 0, 12, 0, 0, 0, 12, 0], [0, 0, 0, -12, 0, 0, 12, 0]] : [[0, 0, 3, 0, -2, 0, 3, 5], [0, 7, 0, 3, 0, 7, 10, 7], [0, 0, -5, -2, 0, 0, 3, 2], [0, 12, 0, 10, 0, 7, 3, 0]], g(6));
    const bend = expi(0.15, 2.5, cg(p.c.bend, g(7)));
    const scoop = lerp(3, 12, g(7)) * bend, fall = lerp(5, 14, g(8)) * bend, relT = step * lerp(1, 2.5, g(9));
    let cur = root, k = 0;
    const events = [];
    for (let bar = 0; bar < p.len; bar++) for (const [s, l] of rh) events.push([(bar * 16 + s) * step, l * step, seq[k++ % seq.length]]);
    for (let e = 0; e < events.length; e++) {
      const [at, len, d] = events[e], next = events[e + 1] ? events[e + 1][0] : N, a0 = Math.round(at);
      const note = root + d;
      for (let i = a0; i < Math.min(N, Math.round(next)); i++) {
        const t = (i - a0) / RATE, u = i - a0;
        if (p.style === 0) {
          m[i] = note - scoop * Math.exp(-t / 0.04) - (u > len ? fall * Math.min(1, (u - len) / relT) : 0);
          a[i] = Math.min(1, t / 0.004) * (u > len ? Math.max(0, 1 - (u - len) / relT) : 1);
        } else {
          cur = note + (cur - note) * Math.exp(-1 / (RATE * 0.035)); m[i] = cur;
          a[i] = Math.min(1, t / 0.004) * (u < len * 0.85 ? 1 : 0.6);
        }
      }
    }
  } else if (p.style === 1) { // Sturzflug: ein langer Ton fällt 1–3 Oktaven
    const top = root + 12, drop = lerp(6, 40, cg(p.c.bend, g(10))), k = lerp(1.2, 3, g(11));
    for (let i = 0; i < N; i++) { const t = i / N; m[i] = top - drop * Math.pow(t, k); a[i] = Math.min(1, i / (RATE * 0.02)) * (1 - Math.pow(t, 3)); }
  } else { // Halten: langer Ton, schwillt an, Vibrato wird stärker
    const sc = lerp(1, 14, cg(p.c.bend, g(12)));
    for (let i = 0; i < N; i++) { const t = i / N, s0 = i / RATE; m[i] = root - sc * Math.exp(-s0 / 0.12) + Math.sin(TAU * s0 * lerp(4, 6.5, g(13))) * 0.35 * t; a[i] = Math.min(1, 0.3 + t * 1.2); }
  }
  return tail(hooverRun(p, g, r, m, a), p, { dly: step * pick([2, 3, 4], g(15)), fb: 0.3, mix: g(14) > 0.6 ? 0.35 : 0, verb: 0.75 });
}

// ---------------------------------------------------------------- Rave-Stab (Moll-Akkord, Orgel, Orchester-Hit)
function stabHit(out, at, n, timbre, chord, p, g, r, vel = 1) {
  at = Math.round(at); n = Math.min(Math.round(n), out.length - at);
  const vs = chord.map((d, k) => ({ f: mtof(p.root + d), s1: new Saw(r()), s2: new Saw(r()), sq: new Square(r()), h: [1, 2, 3, 4, 6, 8].map(() => new Sine(r())), k }));
  const lp = new SVF(), nz = new SVF(), ck = new SVF(), thump = new Sine();
  const dk = expi(0.35, 2.8, cg(p.c.decay, g(4))), fEnv = lerp(0.12, 0.4, g(3)) * dk, aDec = lerp(0.18, 0.45, g(4)) * dk, top = lerp(2500, 9000, p.bright);
  const draw = [1, lerp(0.4, 1, g(15)), lerp(0.2, 0.7, g(16)), 0.4, lerp(0.1, 0.4, g(17)), 0.2];
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    let s = 0;
    if (timbre === 1) { // Orgel (M1-Style)
      for (const v of vs) for (let h = 0; h < 6; h++) s += v.h[h].next(v.f * [1, 2, 3, 4, 6, 8][h]) * draw[h];
      s *= 0.18;
      ck.run(r() * 2 - 1, 2500, 0.7);
      s += ck.hp * Math.exp(-s0 / 0.003) * 0.3;
      s = sat(s, 0.08) * Math.exp(-s0 / (aDec * 1.3));
    } else {
      const bend = timbre === 2 ? Math.pow(2, (-0.8 * s0) / 12) : 1;
      for (const v of vs) s += (v.s1.next(v.f * bend * 1.004) + v.s2.next(v.f * bend * 0.996) + v.sq.next(v.f * bend * 0.5, 0.45) * 0.5) * 0.4;
      const fc = timbre === 2 ? (s0 < 0.03 ? expi(500, top, s0 / 0.03) : expi(top, 600, Math.min(1, (s0 - 0.03) / 0.5))) : expi(top, 300, Math.min(1, s0 / fEnv));
      s = lp.run(s, fc, timbre === 2 ? 0.9 : 1.4) * Math.exp(-s0 / (timbre === 2 ? aDec * 1.4 : aDec));
      if (timbre === 2) { // Orchester: Paukenschlag + Rauschstoß
        nz.run(r() * 2 - 1, 1600, 0.8);
        s += nz.bp * Math.exp(-s0 / 0.05) * 0.8 + thump.next(lerp(60, 90, g(18)) * (1 + Math.exp(-s0 * 40))) * Math.exp(-s0 / 0.18) * 0.7;
      }
    }
    out[at + i] += s * vel * Math.min(1, i / 48, (n - i) / 96);
  }
}
function stab(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), step = beatLen(p.bpm) / 4;
  const chord = p.mel < 0.25 ? (p.style === 2 ? [-12, 0, 12] : [0, 12]) : p.mel < 0.55 ? (p.style === 2 ? [-12, 0, 7, 12] : [0, 7, 12])
    : p.style === 2 ? [-12, 0, 7, 12, 15] : pick([[0, 3, 7, 12], [0, 7, 12, 15], [0, 3, 7, 10, 12], [0, 3, 7, 15]], g(2));
  if (p.style === 3) { // Salve: Moll-Stabs im Rhythmus
    const rh = densify(pick(STAB_RHYTHMS, g(5)), cg(p.c.dens, g(8)), r);
    for (let bar = 0; bar < p.len; bar++) for (const [s, l] of rh) stabHit(out, (bar * 16 + s) * step, l * step + RATE * 0.12, 0, chord, p, g, r, 1);
    return finishStab(out, p, g, step, 0.25);
  }
  stabHit(out, 0, Math.min(N, RATE * 1.6), p.style, chord, p, g, r);
  return finishStab(out, p, g, step, 0.45);
}
function finishStab(out, p, g, step, mix) {
  const hp = new SVF();
  for (let i = 0; i < out.length; i++) { hp.run(sat(out[i] * (1 + p.drive * 1.5), p.drive * 0.4), 45); out[i] = hp.hp; } // Akkorde nur leicht zerren, sonst Matsch
  return tail(out, p, { dly: step * pick([3, 2, 6], g(6)), fb: lerp(0.25, 0.5, g(7)), mix, tone: 3500, verb: 0.9, size: 0.88 });
}

// ---------------------------------------------------------------- Sirenen & Alarm
/** Sirenen-Ton: Grundton mit wenig Obertönen (Säge/Rechteck), durch Formantfilter */
function sirenTone(o, f, kind) {
  return kind ? o.sq.next(f, 0.42) : o.saw.next(f);
}
function siren(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm);
  const o = { sq: new Square(), saw: new Saw(), sq2: new Square(0.3), saw2: new Saw(0.6) }, f = new SVF(), f2 = new SVF();
  const base = mtof(p.root + 12), wave = g(1) > 0.5 ? 1 : 0;
  const tone = lerp(1500, 7000, p.bright), spd = expi(0.5, 2, cg(p.c.speed, g(18), 0.2)), rng_ = lerp(0.3, 1.6, cg(p.c.range, g(19), 0.2));
  let dly = 0, fb = 0.4, mix = 0.5, play = 1;
  for (let i = 0; i < N; i++) {
    const t = i / N, b = i / beat;
    let semi = 0, s;
    if (p.style === 0) { // Dub-Sirene: LFO an der Tonhöhe, im Takt, mit langem Echo
      const rate = pick([0.5, 1, 2, 4], g(3)) * spd, range = lerp(5, 19, g(4)) * rng_, shape = Math.floor(g(5) * 3);
      const ph = (b * rate) % 1;
      semi = range * (shape === 0 ? ph : shape === 1 ? (ph < 0.5 ? 1 : 0) : 1 - Math.abs(2 * ph - 1)) + (g(6) > 0.5 ? range * 0.5 * t : 0);
      play = lerp(0.45, 0.8, g(7));
      s = sirenTone(o, base * Math.pow(2, semi / 12), wave);
      dly = beat * pick([0.75, 0.5, 1.5], g(8)); fb = lerp(0.5, 0.7, g(9)); mix = 0.7;
      s = f.run(s, tone, 1.2) * (t < play ? edge(i, Math.round(play * N), 0.005, 0.01) : 0);
    } else if (p.style === 1) { // Martinshorn: zwei Töne im Quartabstand, hin und her
      const len = pick([1, 1.5, 2], g(10)) / spd;
      const hi = Math.floor(b / len) % 2 === 1;
      const target = hi ? Math.round(5 * rng_) : 0;
      semi = target - (g(11) > 0.55 ? 1.5 * t * t : 0); // vorbeifahrend: wird tiefer
      const fr = mtof(p.root + 12 + semi);
      s = (o.saw.next(fr) * 0.6 + o.sq.next(fr, 0.3) * 0.4);
      f.run(s, lerp(900, 1600, g(12)), 1.6);
      s = f.bp * 1.6 + f2.run(s, 4000) * 0.3;
      s *= 0.6 + 0.4 * Math.min(1, t * 6) * (g(11) > 0.55 ? 1 - 0.5 * t : 1);
      dly = beat * 0.75; fb = 0.25; mix = 0.2;
    } else if (p.style === 2) { // Luftalarm: zwei Sirenen, langsam hoch und runter
      const cycles = Math.max(1, Math.round(p.len * lerp(0.5, 1.5, g(13)) * spd));
      const u = 0.5 - 0.5 * Math.cos(TAU * t * cycles);
      const range = lerp(9, 19, g(14)) * rng_;
      const f1 = mtof(p.root + range * u), fr2 = f1 * lerp(1.01, 1.04, g(15));
      s = o.saw.next(f1) * 0.5 + o.saw2.next(fr2) * 0.5 + o.sq2.next(f1 * 2, 0.5) * 0.15;
      s = f.run(s, lerp(1200, 4500, p.bright) * (0.5 + 0.5 * u), 1.1) * (0.4 + 0.6 * u);
    } else { // Alarm (Yelp): schnelle Sweeps nach oben
      const rate = pick([2, 4, 3], g(16)) * spd, ph = (b * rate) % 1, range = lerp(7, 16, g(17)) * rng_;
      semi = range * Math.pow(ph, 0.6);
      s = f.run(o.sq.next(base * 2 * Math.pow(2, semi / 12), 0.5), tone, 1);
    }
    s = sat(s * (1 + p.drive * 2), p.drive * 0.7) * 0.7;
    out[i] = s * edge(i, N, 0.01, 0.02);
  }
  return tail(out, p, { dly: dly || beat * 0.75, fb, mix, tone: 2800, verb: 0.8 });
}

// ---------------------------------------------------------------- Trillerpfeife (Teknival!)
const WHISTLE_RHYTHMS = [
  [[0, 12], [12, 4]], // Trillern
  [[0, 2], [4, 2], [8, 6]], // Im Takt: tüt – tüt – tüüüt
  null, // Wild
  [[0, 3], [4, 3], [8, 3], [12, 3]], // Signal
];
function whistle(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), step = beatLen(p.bpm) / 4;
  let f0 = mtof(p.root + 48); while (f0 < 2300) f0 *= 2; while (f0 > 3800) f0 /= 2;
  const tc = cg(p.c.trill, g(1)), trR = lerp(10, 50, tc), depth = p.style === 0 ? lerp(0.6, 0.97, tc) : lerp(0.25, 0.85, tc);
  const two = g(5) > 0.55, det = lerp(1.03, 1.08, g(6));
  const notes = [];
  for (let bar = 0; bar < p.len; bar++) {
    if (p.style === 2) { // Wild: zufällige Stöße
      const dn = cg(p.c.dens, g(8));
      for (let k = 0; k < 16;) { const l = 1 + Math.floor(r() * 4); if (r() < lerp(0.3, 0.95, dn)) notes.push([bar * 16 + k, l]); k += l + Math.floor(r() * lerp(3, 1, dn)); }
    } else for (const [s, l] of WHISTLE_RHYTHMS[p.style]) notes.push([bar * 16 + s, l]);
  }
  const bp1 = new SVF(), bp2 = new SVF();
  for (const [s, l] of notes) {
    const a0 = Math.round(s * step), n = Math.min(N - a0, Math.round(l * step * 0.92));
    for (const [w, ff, lv] of two ? [[0, f0, 1], [1, f0 * det, 0.6]] : [[0, f0, 1]]) {
      const o = new Sine(r()), off = w ? Math.round(RATE * 0.006) : 0;
      let ph = r(), fph = 0;
      for (let i = 0; i < n - off; i++) {
        const s0 = i / RATE;
        ph += (trR * (1 + 0.25 * (r() - 0.5))) / RATE; // die Erbse rattert nie ganz gleichmäßig
        const tr = 0.5 + 0.5 * Math.sin(TAU * ph);
        const fr = ff * (1 + 0.035 * Math.exp(-s0 / 0.025)) * (1 + 0.02 * tr) * (1 - 0.02 * Math.max(0, (i - (n - off) + RATE * 0.03) / (RATE * 0.03)));
        fph += fr / RATE; if (fph >= 1) fph -= 1;
        const am = 1 - depth * tr;
        const bp = w ? bp2 : bp1;
        bp.run(r() * 2 - 1, fr, 6);
        const x = (o.next(fr) * 0.75 + Math.sin(TAU * 2 * fph) * 0.1 + bp.bp * 0.35) * am;
        out[a0 + off + i] += x * lv * Math.min(1, s0 / 0.008, (n - off - i) / (RATE * 0.012));
      }
    }
  }
  for (let i = 0; i < N; i++) out[i] = sat(out[i] * (1 + p.drive), p.drive * 0.4);
  return tail(out, p, { dly: step * 3, fb: 0.3, mix: g(7) > 0.6 ? 0.35 : 0, verb: 0.8, size: 0.9 });
}

// ---------------------------------------------------------------- Air Horn
const HORN_RHYTHMS = [ // [Start, Länge] in 16teln innerhalb eines Takts
  [[0, 2], [2, 2], [4, 10]],
  [[0, 1], [2, 1], [3, 1], [4, 12]],
  [[0, 3], [4, 3], [8, 8]],
  [[0, 2], [3, 2], [6, 2], [8, 8]],
  [[0, 1], [1, 1], [2, 1], [3, 1], [4, 2], [6, 10]],
  [[0, 16]],
];
function horn(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const step = beatLen(p.bpm) / 4;
  const rh = HORN_RHYTHMS[p.style >= 0 && p.style < HORN_RHYTHMS.length ? p.style : 0];
  const notes = [];
  for (let bar = 0; bar < p.len; bar++) for (const [a, l] of rh) notes.push([(bar * 16 + a) * step, l * step]);
  const root = p.root + 12 * (g(1) > 0.5 ? 1 : 0);
  const voices = Array.from({ length: 4 }, (_, k) => ({ o: new Saw(r()), d: Math.pow(2, ((k - 1.5) * lerp(6, 18, g(2))) / 1200) }));
  const sq = new Square(r()), bp = new SVF(), lp = new SVF(), dl = new Delay(step * 3, lerp(0.15, 0.45, g(3)), 3000);
  const rv = new Reverb(0.84, 0.35);
  const bendFrom = -lerp(1, 3.5, g(4)), bendT = lerp(0.02, 0.07, g(5));
  const formant = lerp(1200, 2600, g(6)) * (0.75 + p.bright * 0.5);
  for (const [at, len] of notes) {
    const a0 = Math.round(at), n = Math.round(len * 0.92);
    for (let i = 0; i < n && a0 + i < N; i++) {
      const s0 = i / RATE;
      const m = root + bendFrom * Math.exp(-s0 / bendT) + Math.sin(s0 * TAU * 6) * 0.08;
      const fr = mtof(m);
      let s = 0;
      for (const v of voices) s += v.o.next(fr * v.d);
      s = s * 0.3 + sq.next(fr * 0.5, 0.4) * 0.3;
      bp.run(s, formant, 1.3);
      s = bp.bp * 1.4 + lp.run(s, 5000) * 0.4;
      const env = Math.min(1, i / (RATE * 0.006)) * (i > n - RATE * 0.02 ? Math.max(0, (n - i) / (RATE * 0.02)) : 1);
      out[a0 + i] += sat(s * (1.5 + p.drive * 3), 0.45 + p.drive * 0.55) * env;
    }
  }
  for (let i = 0; i < N; i++) { const d = dl.run(out[i]); out[i] = out[i] + d * 0.5 + rv.run(out[i] + d) * p.space * 0.7; }
  return out;
}

// ---------------------------------------------------------------- Rolls
/** Schlag-Synthese für Rolls */
function hit(kind, out, at, len, pitch, vel, p, g, r) {
  if (kind === 'kick') return kickHit(out, at, len, 0, p, g, r, vel * 1.2, pitch);
  const n = Math.min(len, out.length - at);
  if (n <= 0) return;
  const f = new SVF(), sn = new Sine(r()), sn2 = new Sine(r());
  const pf = Math.pow(2, pitch / 12);
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    let s;
    if (kind === 'clap') {
      const burst = s0 < 0.03 ? (Math.floor(s0 / 0.0095) % 2 === 0 ? 1 : 0.5) * Math.exp(-((s0 % 0.0095) / 0.004)) : Math.exp(-(s0 - 0.03) / 0.07);
      f.run(r() * 2 - 1, 1200 * pf * lerp(0.8, 1.4, p.bright), 1.6);
      s = f.bp * burst * 2.2;
    } else {
      const tone = (sn.next(lerp(170, 240, g(20)) * pf * (1 + Math.exp(-s0 * 60) * 0.5)) * 0.6 + sn2.next(lerp(300, 380, g(21)) * pf) * 0.25) * Math.exp(-s0 / 0.06);
      f.run(r() * 2 - 1, lerp(3000, 7000, p.bright) * Math.min(2, pf), 0.9);
      s = tone + (f.bp * 1.3 + f.hp * 0.4) * Math.exp(-s0 / lerp(0.08, 0.16, g(22)));
    }
    const rel = i > n - 48 ? (n - i) / 48 : 1;
    out[at + i] += s * vel * rel;
  }
}
function roll(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const kind = ['snare', 'clap', 'kick'][p.style];
  const beat = beatLen(p.bpm);
  // Raster: 1/4 → 1/8 → 1/16 → 1/32 (bei kurzen Rolls ohne Viertel)
  const plan = p.len >= 4 ? [[0.5, 1], [0.25, 2], [0.125, 4], [0.125, 8]] : p.len >= 2 ? [[0.5, 2], [0.25, 4], [0.25, 8]] : [[0.5, 4], [0.5, 8]];
  if (g(1) > 0.6 && kind !== 'kick') plan[plan.length - 1][1] = 16; // Buzz am Ende
  const times = [];
  let pos = 0;
  for (const [frac, div] of plan) {
    const end = pos + frac * N, step = beat / div;
    for (let t = pos; t < end - 1; t += step) times.push([Math.round(t), Math.round(step)]);
    pos = end;
  }
  const rise = lerp(0, 24, cg(p.c.rise, g(2))) * (kind === 'kick' ? 0.6 : 1);
  times.forEach(([at, step]) => {
    const t = at / N;
    const vel = lerp(0.25, 1, Math.pow(t, lerp(0.6, 1.4, g(3))));
    const len = kind === 'kick' ? Math.min(step, Math.round(RATE * 0.35)) : Math.min(Math.round(RATE * 0.35), step * 3);
    hit(kind, out, at, len, rise * Math.pow(t, 1.5), vel, p, g, r);
  });
  // Filter öffnet nach oben, Hall wächst
  const hp = new SVF(), rv = new Reverb(0.86, 0.3);
  const hpTo = kind === 'kick' ? 80 : lerp(150, 900, g(4));
  for (let i = 0; i < N; i++) {
    const t = i / N;
    hp.run(out[i], expi(20, hpTo, t), 0.7);
    const s = sat(hp.hp * (1 + p.drive), p.drive * 0.6);
    out[i] = s + rv.run(s) * p.space * 0.7 * t;
  }
  return out;
}

// ---------------------------------------------------------------- Metall (Fabrikhalle)
const METAL = [
  [1, 1.59, 2.14, 2.3, 2.65, 2.92, 3.16, 3.5, 4.15], // Platte
  [1, 2.76, 5.4, 8.93, 13.34], // Rohr/Stange
  [1, 2.32, 4.25, 6.63, 9.38, 1.51], // Amboss
];
function metalHit(out, at, n, set, f0, dec, p, r, vel = 1) {
  at = Math.round(at); n = Math.min(Math.round(n), out.length - at);
  const parts = METAL[set].map((k, j) => ({ o: new Sine(r()), f: f0 * k * (1 + (r() - 0.5) * 0.02), a: (1 / Math.pow(j + 1, 0.6)) * (0.5 + r() * 0.5), d: dec / (1 + j * 0.35) }));
  const ck = new SVF();
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    let s = 0;
    for (const q of parts) if (q.f < RATE * 0.45) s += q.o.next(q.f) * q.a * Math.exp(-s0 / q.d);
    ck.run(r() * 2 - 1, 4000, 0.7);
    s = s * 0.35 + ck.hp * Math.exp(-s0 / 0.002) * 0.7;
    out[at + i] += s * vel * Math.min(1, (n - i) / 96);
  }
}
function metal(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), step = beatLen(p.bpm) / 4;
  const f0 = mtof(p.root + 12) * lerp(0.75, 1.5, g(1));
  const ring = expi(0.25, 3, cg(p.c.ring, g(3)));
  if (p.style === 0) metalHit(out, 0, N, g(2) > 0.5 ? 2 : 0, f0, 1.4 * ring, p, r);
  else if (p.style === 1) { // Rohr: ein paar Schläge auf Stangen
    const rh = pick([[[0, 1], [6, 0.7], [12, 0.8]], [[0, 1], [3, 0.6], [8, 0.9]], [[0, 1], [10, 0.8]]], g(4));
    for (let bar = 0; bar < p.len; bar++) for (const [s, v] of rh) metalHit(out, (bar * 16 + s) * step, RATE * 1.5, 1, f0 * (s ? lerp(0.8, 1.25, r()) : 1), 0.8 * ring, p, r, v);
  } else { // Fabrik: Maschinentakt aus mehreren Gegenständen + Dampf
    const objs = [0, 1, 2].map((k) => ({ set: k, f: f0 * [0.5, 1, 1.7][k] * lerp(0.9, 1.1, r()), d: [0.25, 0.15, 0.35][k] * ring }));
    const pat = Array.from({ length: 16 }, (_, k) => (k % 4 === 0 ? 0 : r() < lerp(0.1, 0.8, cg(p.c.dens, g(5))) ? 1 + Math.floor(r() * 2) : -1));
    const steam = Array.from({ length: 16 }, (_, k) => k % 4 === 2 && r() < 0.7);
    const hs = new SVF();
    for (let bar = 0; bar < p.len; bar++) for (let k = 0; k < 16; k++) {
      const at = Math.round((bar * 16 + k) * step);
      if (pat[k] >= 0) { const o = objs[pat[k]]; metalHit(out, at, step * 4, o.set, o.f, o.d, p, r, pat[k] === 0 ? 1 : 0.6); }
      if (steam[k]) for (let i = 0; i < step * 1.6 && at + i < N; i++) { hs.run(r() * 2 - 1, 6000, 0.8); out[at + i] += hs.hp * 0.25 * Math.exp(-i / (step * 0.6)); }
    }
  }
  for (let i = 0; i < N; i++) out[i] = sat(out[i] * (1.2 + p.drive * 3), 0.2 + p.drive * 0.6) * edge(i, N, 0.0005, 0.01);
  return tail(out, p, { verb: 1.1, size: lerp(0.88, 0.95, g(6)), damp: 0.2 });
}

// ---------------------------------------------------------------- Funk & Radio
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', K: '-.-', N: '-.', O: '---', P: '.--.', R: '.-.', S: '...', T: '-', V: '...-', Y: '-.--', 2: '..---', 3: '...--' };
const MORSE_WORDS = ['SOS', 'TEKKNO', 'RAVE', '23', 'FREE PARTY', 'TEKK'];
function radio(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), step = beatLen(p.bpm) / 4;
  const bp = new SVF(), bp2 = new SVF(), hp = new SVF(), lp = new SVF();
  if (p.style === 0) { // Kurzwelle: Durchstimmen, Pfeiftöne, Fading, ferne Stimmen
    const o = new Sine(), w1 = lerp(0.2, 0.8, g(1)), w2 = lerp(1, 3, g(2));
    let syl = 0, sylT = 0;
    for (let i = 0; i < N; i++) {
      const t = i / N, s0 = i / RATE;
      const tune = Math.sin(TAU * t * w1 * p.len + g(3) * 6) * 0.7 + Math.sin(TAU * t * w2 * p.len) * 0.3;
      const het = Math.abs(tune) * lerp(1500, 4000, g(4)) + 40;
      if (--sylT <= 0) { sylT = RATE * lerp(0.06, 0.2, r()); syl = r() < 0.7 ? r() : 0; }
      bp.run(r() * 2 - 1, 700 + 900 * syl, 3);
      const fade = 0.55 + 0.45 * Math.sin(TAU * s0 * lerp(0.3, 1.2, g(5)));
      const crack = r() < 0.002 ? (r() - 0.5) * 3 : 0;
      bp2.run(r() * 2 - 1, 1800, 0.6);
      out[i] = (o.next(het) * 0.3 * (1 - Math.abs(tune) * 0.4) + bp.bp * syl * 1.2 * fade + bp2.bp * 0.5 * (1.2 - fade) + crack);
    }
  } else if (p.style === 1) { // Funkgerät: Piep, Funkspruch-Gebrabbel, Roger-Piep, Rauschen
    for (let bar = 0; bar < p.len; bar++) {
      const a0 = Math.round(bar * 16 * step), talk = Math.round(step * lerp(6, 10, g(6)));
      const o = new Sine();
      for (let i = 0; i < step * 0.5; i++) out[a0 + i] += o.next(lerp(900, 1400, g(7))) * 0.5 * edge(i, step * 0.5, 0.002, 0.002);
      let syl = 0, sylT = 0;
      for (let i = 0; i < talk && a0 + step + i < N; i++) {
        if (--sylT <= 0) { sylT = RATE * lerp(0.05, 0.16, r()); syl = r() < 0.8 ? 0.3 + r() * 0.7 : 0; }
        bp.run(r() * 2 - 1, 500 + 1400 * syl, 4);
        bp2.run(r() * 2 - 1, 2400, 5);
        out[a0 + step + i] += (bp.bp * 1.4 + bp2.bp * 0.4) * syl;
      }
      const rg = a0 + step + talk;
      for (let i = 0; i < RATE * 0.12 && rg + i < N; i++) out[rg + i] += Math.sin((TAU * i * (i < RATE * 0.06 ? 1250 : 950)) / RATE) * 0.5;
      const sq = rg + Math.round(RATE * 0.14);
      for (let i = 0; i < RATE * lerp(0.15, 0.35, g(8)) && sq + i < N; i++) out[sq + i] += (r() * 2 - 1) * 0.7;
    }
  } else if (p.style === 2) { // Daten: Modem-Töne im Takt
    const [f1, f2] = pick([[1070, 1270], [2025, 2225], [1200, 2200], [980, 1180]], g(9));
    const baud = step / pick([2, 4, 8], g(10));
    const o = new Sine();
    let bit = 0;
    const gates = Array.from({ length: 16 }, () => r() < lerp(0.5, 0.9, g(11)));
    for (let i = 0; i < N; i++) {
      const k = Math.floor(i / step) % 16;
      if (i % Math.round(baud) === 0) bit = r() < 0.5 ? 1 : 0;
      const chirp = (i % Math.round(step * 16)) < step * 2 && g(12) > 0.4 ? expi(400, 3000, ((i % Math.round(step * 16)) / (step * 2))) : 0;
      out[i] = gates[k] ? o.next(chirp || (bit ? f2 : f1)) * 0.6 : 0;
    }
  } else { // Morse im Takt (1 Punkt = 1/16)
    const word = pick(MORSE_WORDS, g(13));
    const seq = [];
    for (const ch of word) {
      if (ch === ' ') { seq.push(0, 0, 0, 0); continue; }
      for (const s of MORSE[ch] || '') { seq.push(...(s === '.' ? [1] : [1, 1, 1]), 0); }
      seq.push(0, 0);
    }
    const o = new Sine(), fr = mtof(p.root + 24 + (g(14) > 0.5 ? 12 : 0));
    const div = p.len * 16 >= seq.length ? 1 : 2; // sonst 1/32
    const st = step / div;
    for (let i = 0; i < N; i++) {
      const k = Math.floor(i / st), on = seq[k % seq.length], pos = i - k * st;
      const nb = seq[(k + 1) % seq.length];
      const y = o.next(fr);
      out[i] = on ? y * 0.6 * Math.min(1, pos / 60, nb ? 1 : (st - pos) / 60) : 0;
      bp2.run(r() * 2 - 1, 2000, 0.5); out[i] += bp2.bp * 0.08;
    }
  }
  const nzA = lerp(0, 0.7, cg(p.c.noise, g(16))), nb = new SVF();
  for (let i = 0; i < N; i++) { // Funk-Klang: Rauschen drunter, Bandpass 300–3000 Hz, Zerre
    nb.run(r() * 2 - 1, 1500, 0.5);
    hp.run(sat((out[i] + nb.bp * nzA) * (1.5 + p.drive * 3), 0.4 + p.drive * 0.5), 300, 0.7);
    out[i] = lp.run(hp.hp, 3200, 0.8) * edge(i, N);
  }
  return tail(out, p, { dly: step * 3, fb: 0.3, mix: p.style === 3 && g(15) > 0.4 ? 0.4 : 0, verb: 0.5 });
}

// ---------------------------------------------------------------- Schredder (Rückkopplung, Stotter, Bit-Krach)
function shred(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), step = beat / 4;
  if (p.style === 0) { // Rückkopplung: Anlage fängt an zu pfeifen
    const ch = cg(p.c.chaos, g(9)), f1 = lerp(700, 3200, g(1)), f2 = f1 * pick([1.5, 1.33, 0.75, 2.02], g(2)), o1 = new Sine(), o2 = new Sine();
    const join = lerp(0.3, 0.7, g(3)), bp = new SVF();
    for (let i = 0; i < N; i++) {
      const t = i / N, s0 = i / RATE;
      const wob = 1 + lerp(0.001, 0.03, ch) * Math.sin(TAU * s0 * lerp(3, 7, g(4))) + (r() - 0.5) * 0.01 * ch;
      let s = o1.next(f1 * wob) * Math.pow(t, 1.3) + (t > join ? o2.next(f2 * wob) * Math.pow((t - join) / (1 - join), 1.5) * 0.8 : 0);
      bp.run(r() * 2 - 1, f1, 2); s += bp.bp * 0.15 * (1 - t);
      out[i] = sat(s * (1 + 6 * t * (0.5 + p.drive)), 0.5 + 0.5 * t);
    }
  } else if (p.style === 1) { // Stotter: ein Schnipsel wird immer schneller wiederholt
    const srcN = Math.round(beat), src = new Float32Array(srcN);
    stabHit(src, 0, srcN, 0, [0, 3, 7, 12], p, g, r);
    const nz = new SVF();
    for (let i = 0; i < srcN; i++) { nz.run(r() * 2 - 1, 3000, 0.7); src[i] = sat(src[i] * 2 + nz.bp * 0.3 * Math.exp(-i / (RATE * 0.05)), 0.7); }
    const plan = [[0.25, 4], [0.25, 8], [0.25, 16], [0.25, 32]]; // 1/4 → 1/8 → 1/16 → 1/32
    let pos = 0;
    for (const [frac, div] of plan) {
      const end = Math.round(pos + frac * N), L = Math.round((beat * 4) / div);
      for (let i = Math.round(pos); i < end; i++) {
        const u = (i - pos) % L;
        const sp = 1 + ((i / N) * lerp(0, 1.5, cg(p.c.chaos, g(5)))); // Tonhöhe steigt
        out[i] = src[Math.min(srcN - 1, Math.floor(u * sp))] * Math.min(1, u / 30, (L - u) / 30);
      }
      pos = end;
    }
    const bits = lerp(10, 4, p.drive);
    for (let i = 0; i < N; i++) { const q = Math.pow(2, bits - (i / N) * 3); out[i] = Math.round(out[i] * q) / q; }
  } else { // Bit-Krach: zerhackte, heruntergerechnete Rausch- und Tonstöße
    const pat = Array.from({ length: 16 }, (_, k) => (k === 0 || r() < lerp(0.15, 0.9, cg(p.c.chaos, g(6))) ? 1 + Math.floor(r() * 3) : 0));
    for (let bar = 0; bar < p.len; bar++) for (let k = 0; k < 16; k++) {
      if (!pat[k]) continue;
      const a0 = Math.round((bar * 16 + k) * step), n = Math.round(step * pat[k] * 0.9);
      const sr = expi(400, 6000, r()), bits = 2 + Math.floor(r() * 5), tonal = r() < 0.4, fr = expi(80, 1200, r()), sq = new Square();
      let h = 0, ph = 0;
      for (let i = 0; i < n && a0 + i < N; i++) {
        ph += sr / RATE;
        if (ph >= 1) { ph -= 1; const v = tonal ? sq.next((fr * RATE) / sr, 0.3) : r() * 2 - 1; h = Math.round(v * (1 << bits)) / (1 << bits); }
        out[a0 + i] = h * 0.8 * Math.min(1, i / 20, (n - i) / 40);
      }
    }
  }
  const hp = new SVF();
  for (let i = 0; i < N; i++) { hp.run(out[i], 40); out[i] = hp.hp * edge(i, N, 0.001, 0.006); }
  return tail(out, p, { verb: 0.6, dly: step * 3, fb: 0.3, mix: p.style === 2 && g(7) > 0.5 ? 0.4 : 0 });
}

// ---------------------------------------------------------------- Laser & Computer
function laser(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const step = beatLen(p.bpm) / 4;
  if (p.style === 3) { // Computer: 8-Bit-Blips mit schnellem Arpeggio (Heimcomputer-Sound)
    const chord = p.mel < 0.3 ? [0, 0, 12] : pick([[0, 3, 7], [0, 7, 12], [0, 3, 10], [0, 5, 7]], g(12));
    const div = g(13) > 0.5 ? 2 : 1, st = step / div, sq = new Square();
    for (let k = 0; k < p.len * 16 * div; k++) {
      if (k > 0 && r() > lerp(0.2, 0.95, cg(p.c.dens, g(14)))) continue;
      const a0 = Math.round(k * st), n = Math.min(N - a0, Math.round(st * lerp(0.4, 0.9, g(15))));
      const base = p.root + 12 + 12 * Math.floor(r() * 3) + chord[Math.floor(r() * 3)];
      const arp = r() < lerp(0.2, 0.7, g(16));
      for (let i = 0; i < n; i++) {
        const m = arp ? base + chord[Math.floor(i / (RATE / 50)) % 3] : base;
        out[a0 + i] += sq.next(mtof(m), lerp(0.125, 0.5, g(17))) * 0.4 * Math.min(1, i / 20, (n - i) / 40);
      }
    }
    for (let i = 0; i < N; i++) out[i] = Math.round(out[i] * 16) / 16; // 4-Bit-Lautstärke
    return tail(out, p, { dly: step * 3, fb: 0.35, mix: 0.4, verb: 0.4 });
  }
  const shots = [];
  if (p.style === 2) for (let b = 0; b < p.len; b++) shots.push([b * 16 * step, 16 * step]); // Dive
  else {
    const every = p.style === 1 ? 1 : 2; // Salve 1/16, Pew 1/8
    for (let k = 0; k < p.len * 16; k += every) if (k === 0 || r() < lerp(0.25, 1, cg(p.c.dens, g(1)))) shots.push([k * step, every * step]);
  }
  const hi = lerp(1800, 7000, p.bright * 0.6 + g(2) * 0.4), lo = lerp(60, 300, g(3));
  const wave = g(4), fmRatio = lerp(0.5, 3, g(5)), fmIdx = g(6) > 0.5 ? lerp(0.5, 4, g(7)) : 0;
  const dl = new Delay(step * (g(8) > 0.5 ? 3 : 2), lerp(0.25, 0.55, g(9)), 4000), rv = new Reverb(0.83, 0.3);
  for (const [at, len] of shots) {
    const a0 = Math.round(at), dur = p.style === 2 ? len : Math.min(len * 1.6, RATE * lerp(0.08, 0.3, g(10)) * expi(2.5, 0.4, cg(p.c.speed, g(13))));
    const o = new Sine(), sq = new Square(), mod = new Sine();
    for (let i = 0; i < dur && a0 + i < N; i++) {
      const u = i / dur;
      const fr = expi(hi, lo, Math.pow(u, lerp(0.4, 1.2, g(11))));
      const fm = fmIdx ? mod.next(fr * fmRatio) * fmIdx * fr : 0;
      let s = wave < 0.5 ? o.next(fr + fm) : sq.next(fr + fm, 0.35) * 0.6;
      s *= Math.pow(1 - u, 1.3) * Math.min(1, i / 40);
      out[a0 + i] += sat(s * (1 + p.drive * 2), p.drive * 0.6) * 0.8;
    }
  }
  for (let i = 0; i < N; i++) { const d = dl.run(out[i]); out[i] = out[i] + d * 0.55 + rv.run(out[i] + d) * p.space * 0.6; }
  return out;
}

// ---------------------------------------------------------------- Screech (Höllen-Quietschen, Reese)
function screech(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const rv = new Reverb(0.85, 0.3), f1 = new SVF(), f2 = new SVF(), hp = new SVF();
  if (p.style === 0) { // Höllisch: hohe FM mit Sprüngen
    const car = new Sine(), mod = new Sine(), mod2 = new Sine();
    const ratio = [1.41, 2.01, 3.5, 0.5, 2.76][Math.floor(g(1) * 5)];
    let target = p.root + 24 + g(2) * 12, cur = target;
    const jumpEvery = Math.round(beatLen(p.bpm) / [1, 2, 4][Math.floor(g(3) * 3)]);
    for (let i = 0; i < N; i++) {
      if (i % jumpEvery === 0) target = p.root + 24 + Math.floor(r() * lerp(1, 24, cg(p.c.jump, g(4)))) * (r() > 0.5 ? 1 : -0.5);
      cur += (target - cur) * lerp(0.0008, 0.006, g(5));
      const fr = mtof(cur + Math.sin((TAU * i * lerp(5, 13, g(6))) / RATE) * lerp(0.2, 1.2, g(7)));
      const idx = lerp(1, 6, g(8)) * (0.6 + 0.4 * Math.sin((TAU * i * 0.7) / RATE));
      let s = car.next(fr + mod.next(fr * ratio) * fr * idx + mod2.next(fr * 7.1) * fr * 0.3);
      f1.run(s, lerp(1500, 6000, p.bright), 2.5);
      s = f1.bp * 1.5 + s * 0.4;
      s = sat(s * (2 + p.drive * 4), 0.6 + p.drive * 0.4);
      out[i] = (s + rv.run(s) * p.space) * edge(i, N, 0.01, 0.03) * 0.7;
    }
    return out;
  }
  // Reese: drei verstimmte Sägezähne, Filter wandert
  const n = 3;
  const saws = Array.from({ length: n }, (_, k) => ({ o: new Saw(r()), d: Math.pow(2, ((k / (n - 1)) * 2 - 1) * lerp(10, 35, g(1)) / 1200) }));
  const sq = new Square(r());
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE;
    const fr = mtof(p.root - 12 + Math.sin(TAU * s0 * lerp(4, 7, g(5))) * 0.05);
    let s = 0;
    for (const v of saws) s += v.o.next(fr * v.d);
    s = s / Math.sqrt(n) + sq.next(fr * 0.5, 0.25 + 0.2 * Math.sin(TAU * s0 * 0.8)) * 0.5;
    s = f2.run(s, lerp(300, 2500, 0.5 + 0.5 * Math.sin(TAU * s0 * lerp(0.3, 1.5, g(6)))) * (0.5 + p.bright), 1.2);
    s = sat(s * (1.5 + p.drive * 3), 0.3 + p.drive * 0.7);
    hp.run(s, 35); s = hp.hp;
    out[i] = (s + rv.run(s) * p.space * 0.8) * edge(i, N, 0.008, 0.03);
  }
  return out;
}

// ---------------------------------------------------------------- Übergänge
function riser(p, g, r) {
  const N = barsLen(p.len, p.bpm);
  if (p.style === 2) return acid({ ...p, style: 2 }, g, r);
  if (p.style === 1) { // Sirenen-Riser: Dub-Sirene wird schneller und höher
    const out = new Float32Array(N), o = new Square(), f = new SVF(), beat = beatLen(p.bpm);
    const range = lerp(5, 12, g(3)), climb = lerp(12, 24, g(4));
    let ph = 0;
    for (let i = 0; i < N; i++) {
      const t = i / N;
      ph += (expi(0.5, 8, Math.pow(t, 1.3)) / beat); // Zyklen pro Schlag: 1/2 → 8
      const semi = range * (ph % 1) + climb * Math.pow(t, 1.5);
      const s = f.run(o.next(mtof(p.root + 12 + semi), 0.42), expi(900, lerp(4000, 9000, p.bright), t), 1.2);
      out[i] = sat(s * (1 + p.drive * 2), p.drive * 0.6) * (0.25 + 0.75 * t) * edge(i, N, 0.01, 0.003);
    }
    return tail(out, p, { verb: 0.8 });
  }
  const out = new Float32Array(N);
  const curve = lerp(1, 4.5, cg(p.c.curve, g(1)));
  const fN = new SVF(), hp = new SVF();
  const rv = new Reverb(lerp(0.8, 0.93, g(7)), 0.25);
  const q = lerp(0.9, 5, g(10)) * (0.6 + p.bright * 0.8);
  const gate = g(11) > 0.45, gateFrom = lerp(0.45, 0.75, g(12));
  const beat = beatLen(p.bpm);
  if (p.style === 3) roll({ ...p, style: 0 }, g, r).forEach((v, i) => { out[i] = v * 0.8; }); // Snare-Roll drunter
  for (let i = 0; i < N; i++) {
    const t = i / N, e = Math.pow(t, curve);
    fN.run(r() * 2 - 1, expi(lerp(250, 500, p.bright), lerp(5000, 15000, p.bright), e), q);
    let s = fN.bp * 1.4 + fN.lp * 0.7; // Tiefpass öffnet sich, Bandpass gibt den Pfiff
    s *= 0.08 + 0.92 * Math.pow(t, lerp(0.9, 1.8, g(15)));
    if (gate && t > gateFrom && p.style !== 3) {
      const u = (t - gateFrom) / (1 - gateFrom);
      const div = u < 0.4 ? 2 : u < 0.75 ? 4 : 8; // 1/8 → 1/16 → 1/32
      const ph = ((i / beat) * div) % 1;
      s *= ph < 0.55 ? 1 : ph < 0.6 ? 1 - (ph - 0.55) / 0.05 : 0;
    }
    s = sat(s * (1 + p.drive * 2), p.drive * 0.8);
    hp.run(s, 40); s = hp.hp;
    out[i] += s + rv.run(s) * p.space * 0.9 * (0.3 + 0.7 * e);
  }
  return out;
}

function downlifter(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  if (p.style === 2) { // Hoover-Absturz
    const m = new Float32Array(N), a = new Float32Array(N), drop = lerp(18, 36, g(10));
    for (let i = 0; i < N; i++) { const t = i / N; m[i] = p.root + 12 - drop * Math.pow(t, 0.6); a[i] = Math.min(1, i / (RATE * 0.01)) * Math.pow(1 - t, 1.5); }
    return tail(hooverRun(p, g, r, m, a), p, { verb: 0.9 });
  }
  const curve = lerp(0.25, 1.3, cg(p.c.curve, g(1)));
  const fN = new SVF(), fS = new SVF(), o = new Square();
  const rv = new Reverb(lerp(0.82, 0.94, g(3)), 0.3);
  const top = p.root + lerp(12, 24, g(5)), drop = lerp(24, 40, g(6));
  for (let i = 0; i < N; i++) {
    const t = i / N, e = Math.pow(t, curve);
    let s;
    if (p.style === 1) { // Sirene runter: wird tiefer und langsamer
      const wob = lerp(3, 7, g(2)) * Math.sin(TAU * (i / beatLen(p.bpm)) * expi(4, 0.5, t) * 0.25);
      s = fS.run(o.next(mtof(top - drop * e + wob), 0.42), expi(6000, 400, e), 1.1) * 0.8;
    } else {
      fN.run(r() * 2 - 1, expi(lerp(9000, 16000, p.bright), 150, e), lerp(1, 4, g(7)));
      s = fN.bp * 1.4 + fN.lp * 0.3;
    }
    s *= Math.pow(1 - t, lerp(1, 2.2, g(8))) * Math.min(1, i / (RATE * 0.004));
    s = sat(s * (1 + p.drive * 2), p.drive * 0.7);
    out[i] = s + rv.run(s) * p.space;
  }
  return out;
}

/** Ein Takt Tekk-Loop als Futter für Platten-Stopp: Kick auf jedem Schlag, Bass auf der Offbeat, Hi-Hats */
function tekkLoop(p, g, r) {
  const N = barsLen(1, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), step = beat / 4;
  for (let b = 0; b < 4; b++) kickHit(out, b * beat, beat * 0.9, g(22) > 0.5 ? 0 : 3, p, g, r, 1.1);
  for (let b = 0; b < 4; b++) brrNote(out, b * beat + beat / 2, beat * 0.45, p, g, r, { dec: 0.12, rough: 0.6, body: 0.3, vel: 0.9 });
  const hh = new SVF();
  for (let k = 0; k < 16; k++) {
    const a0 = Math.round(k * step), n = Math.round(step * 0.8), v = k % 2 ? 0.25 : 0.12;
    for (let i = 0; i < n; i++) { hh.run(r() * 2 - 1, 8000, 0.7); out[a0 + i] += hh.hp * v * Math.exp(-i / (RATE * 0.02)); }
  }
  for (let i = 0; i < N; i++) out[i] = sat(out[i], 0.4);
  return out;
}
/** „Aaah“-Vokal als Futter für Scratches */
function vowel(p, g, r) {
  const N = Math.round(RATE * 0.7), out = new Float32Array(N), saw = new Saw();
  const F = pick([[730, 1090, 2440], [570, 840, 2410], [300, 870, 2240], [660, 1700, 2400]], g(24));
  const fs = F.map(() => new SVF()), nz = new SVF();
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE, x = saw.next(mtof(p.root - 3 + Math.sin(TAU * s0 * 5) * 0.2));
    let s = 0;
    fs.forEach((f, k) => { f.run(x, F[k], 8); s += f.bp * [1, 0.7, 0.35][k]; });
    nz.run(r() * 2 - 1, 2500, 1); s += nz.bp * 0.6 * Math.exp(-s0 / 0.04);
    out[i] = s * Math.min(1, s0 / 0.01) * Math.min(1, (N - i) / (RATE * 0.1));
  }
  return out;
}
function tape(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), step = beat / 4;
  const read = (src, pos) => { const L = src.length; pos = ((pos % L) + L) % L; const j = Math.floor(pos), f = pos - j; return src[j] * (1 - f) + src[(j + 1) % L] * f; };
  if (p.style === 3) { // Scratch: Baby-Scratches auf ein „Aaah“
    const src = vowel(p, g, r), L = src.length;
    const div = g(25) > 0.5 ? 2 : 1, st = step * 2 / div;
    const lp = new SVF();
    for (let k = 0; k * st < N; k++) {
      if (k > 0 && r() < lerp(0.05, 0.3, g(26))) continue;
      const a0 = Math.round(k * st), n = Math.min(N - a0, Math.round(st)), fwd = k % 2 === 0;
      const reach = L * lerp(0.3, 0.6, g(27));
      const transform = r() < lerp(0, 0.5, g(28));
      for (let i = 0; i < n; i++) {
        const u = i / n, pos = (fwd ? (1 - Math.cos(Math.PI * u)) / 2 : (1 + Math.cos(Math.PI * u)) / 2) * reach;
        const gate = transform ? ((i / (step / 4)) % 1 < 0.55 ? 1 : 0) : 1;
        const speed = Math.abs(Math.sin(Math.PI * u)) + 0.05;
        out[a0 + i] = lp.run(read(src, pos), 600 + 9000 * speed, 0.8) * gate * Math.min(1, i / 30, (n - i) / 30);
      }
    }
    for (let i = 0; i < N; i++) out[i] = sat(out[i] * (1.5 + p.drive * 2), 0.3 + p.drive * 0.5);
    return tail(out, p, { verb: 0.4 });
  }
  const src = tekkLoop(p, g, r);
  const from = Math.round(N * pick([0.5, 0.75, 0.25, 0], g(2)) / beat) * beat;
  const lp = new SVF(), o = new Sine();
  let pos = 0;
  for (let i = 0; i < N; i++) {
    let sp = 1, s;
    const u = i < from ? 0 : (i - from) / Math.max(1, N - from);
    if (p.style === 1) { // Spinback: Platte wird zurückgerissen
      sp = i < from ? 1 : -lerp(1.5, 5, cg(p.c.speed, g(3))) * Math.pow(1 - u, 1.6);
      pos += sp;
      s = read(src, pos) * (i < from ? 1 : Math.pow(1 - u, 0.8));
      s = lp.run(s, i < from ? 16000 : 3000 + 10000 * (1 - u), 0.7);
    } else { // Tape-Stopp / Strom weg
      sp = i < from ? 1 : Math.pow(1 - u, lerp(0.5, 3.5, cg(p.c.speed, g(4))));
      pos += sp;
      s = read(src, pos) * Math.min(1, sp * 4);
      if (p.style === 2) { // Strom weg: Generator stirbt – Brummen, Filter zu, Zerre
        s = sat(lp.run(s, 200 + 12000 * sp * sp, 1.2) * (1 + (1 - sp) * 4), 0.6) + o.next(50 * Math.max(0.3, sp)) * 0.15 * (i < from ? 0 : sp);
      } else s = lp.run(s, 300 + 15000 * sp, 0.8);
    }
    out[i] = s * edge(i, N, 0.002, 0.005);
  }
  return out;
}

function impact(p, g, r) {
  const N = Math.round(p.len * RATE), out = new Float32Array(N);
  const style = p.style; // 0 Boom, 1 Explosion, 2 Metall
  const f0 = lerp(90, 180, g(1)), fEnd = lerp(28, 45, g(2)), drop = lerp(5, 14, g(3));
  const subDec = lerp(0.6, 2.2, g(4)) * (p.len / 3), subA = lerp(0.2, 1.8, cg(p.c.sub, g(10))), olp = new SVF();
  const body = new SVF(), click = new SVF(), sub = new Sine();
  const mt = [1, 1.47, 2.09, 2.56, 3.31, 4.12].map((k) => ({ o: new Sine(r()), f: k * lerp(180, 420, g(5)), d: lerp(0.4, 1.6, r()) }));
  const lvMetal = style === 2 ? 0.5 : g(6) > 0.8 ? 0.15 : 0;
  const noiseDec = (style === 1 ? lerp(0.6, 1.6, g(7)) : lerp(0.12, 0.5, g(7)));
  const rv = new Reverb(lerp(0.86, 0.95, g(8)), lerp(0.2, 0.5, g(9)));
  const pink = pinkNoise(r);
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE;
    const f = fEnd + (f0 - fEnd) * Math.exp(-s0 * drop);
    let s = sub.next(f) * Math.exp(-s0 / subDec) * 0.9 * subA;
    const nz = style === 1 ? pink() * 3 : r() * 2 - 1;
    body.run(nz, expi(lerp(3000, 12000, p.bright), 120, clamp(s0 / (noiseDec * 1.5), 0, 1)), 0.8);
    s += body.lp * Math.exp(-s0 / noiseDec) * (style === 1 ? 1.1 : 0.6);
    click.run(r() * 2 - 1, 2500, 0.7);
    s += click.hp * Math.exp(-s0 / 0.006) * 0.8;
    if (lvMetal) { let m = 0; for (const x of mt) m += x.o.next(x.f) * Math.exp(-s0 / x.d); s += m * lvMetal * 0.25; }
    s = olp.run(tubeSat(s * (1 + p.drive * 3), 0.3 + p.drive * 0.7), lerp(2500, 14000, p.bright), 0.6);
    const fade = i > N - RATE * 0.05 ? (N - i) / (RATE * 0.05) : 1;
    out[i] = (s + rv.run(s) * p.space * 1.4) * fade;
  }
  return out;
}

function sweep(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const f = new SVF(), pink = pinkNoise(r), rv = new Reverb(0.86, 0.3);
  const fl = new Float32Array(Math.round(RATE * 0.012)); let fi = 0;
  const flAmt = g(1) > 0.4 ? lerp(0.3, 0.7, g(2)) : 0, q = expi(0.6, 8, cg(p.c.q, g(3)));
  const lo = 100, hi = lerp(8000, 16000, p.bright);
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const u = p.style === 0 ? t : p.style === 1 ? 1 - t : 1 - Math.abs(2 * t - 1);
    const fc = expi(lo, hi, Math.pow(u, lerp(1, 2.5, g(4))));
    const x = g(5) > 0.5 ? pink() * 2.5 : r() * 2 - 1;
    f.run(x, fc, q);
    let s = f.bp * 1.2 + f.hp * 0.3;
    if (flAmt) { // Flanger (Jet)
      const d = (0.5 + 0.5 * Math.sin(TAU * t * lerp(1, 4, g(6)) * p.len)) * (fl.length - 2) + 1;
      const j = (fi - Math.floor(d) + fl.length) % fl.length;
      const y = fl[j]; fl[fi] = s; fi = (fi + 1) % fl.length; s = s + y * flAmt;
    }
    const amp = p.style === 0 ? 0.1 + 0.9 * Math.pow(t, 1.4) : p.style === 1 ? Math.pow(1 - t, 1.2) : Math.sin(Math.PI * t);
    s = sat(s * amp * (1 + p.drive * 2), p.drive * 0.6);
    out[i] = s + rv.run(s) * p.space;
  }
  return out;
}

function revcrash(p, g, r) {
  const N = barsLen(p.len, p.bpm), buf = new Float32Array(N);
  const freqs = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * lerp(0.85, 1.25, g(1)));
  const osc = freqs.map(() => new Square(r()));
  const b1 = new SVF(), h1 = new SVF(), nz = new SVF();
  const dec = (N / RATE) * lerp(0.16, 0.28, g(2)); // kurz genug, dass es aus der Stille anschwillt
  const rv = new Reverb(lerp(0.85, 0.95, g(3)), 0.25);
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE;
    let m = 0;
    for (let k = 0; k < osc.length; k++) m += osc[k].next(freqs[k]);
    b1.run(m, lerp(6000, 9500, p.bright), 1.2);
    h1.run(b1.bp, 4500, 0.7);
    nz.run(r() * 2 - 1, lerp(5000, 9000, p.bright), 0.7);
    let s = (h1.hp * 0.5 + nz.hp * lerp(0.4, 1, g(4))) * Math.exp(-s0 / dec) * Math.min(1, i / 30);
    s = sat(s * (1 + p.drive * 2), p.drive * 0.5);
    buf[i] = s + rv.run(s) * p.space * 1.5;
  }
  // umdrehen: schwillt bis zum Taktende an
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = buf[N - 1 - i];
  return out;
}

function subdrop(p, g, r) {
  const N = Math.round(p.len * RATE), out = new Float32Array(N);
  const o = new Sine(), f0 = lerp(110, 220, g(1)), f1 = lerp(26, 42, g(2)) * expi(1.6, 0.8, cg(p.c.drop, g(5))), k = lerp(1.5, 4, g(3));
  const lp = new SVF();
  void r;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const fr = expi(f0, f1, 1 - Math.pow(1 - t, k));
    let s = o.next(fr) * Math.min(1, i / (RATE * 0.003)) * Math.pow(1 - t, lerp(0.3, 1, g(4)));
    s = tubeSat(s * (1 + p.drive * 3), 0.2 + p.drive * 0.8);
    out[i] = lp.run(s, lerp(250, 1500, p.bright), 0.7);
  }
  return out;
}

// ---------------------------------------------------------------- Rave-Ruf (Stimmen aus Formanten: „Hey!“, „Oi!“, Chor, Roboter)
const VOX = { a: [800, 1150, 2900], e: [550, 1770, 2490], i: [300, 2250, 3000], o: [450, 800, 2830], u: [325, 700, 2530] };
const VOX_AMP = [1, 0.55, 0.3];
/** Ein Ruf: vw = [[Vokal, Zeit 0…1], …] (gleitet dazwischen), f0 = Tonhöhe, o: asp (Hauch am Anfang, s), fall, vib, rasp, voices, shift */
function voxShout(out, at, n, vw, f0, r, o = {}) {
  at = Math.round(at); n = Math.min(Math.round(n), out.length - at);
  if (n <= 0) return;
  const voices = o.voices || 1, shift = o.shift || 1, rasp = o.rasp ?? 0.3, asp = (o.asp || 0) * RATE, q = o.q || 9;
  for (let v = 0; v < voices; v++) {
    const saw = new Saw(r()), sq = o.robot ? new Square(r()) : null, f = [new SVF(), new SVF(), new SVF()];
    const det = voices > 1 ? 1 + (r() - 0.5) * 0.035 : 1, off = voices > 1 ? Math.round(r() * RATE * 0.03) : 0, vibR = lerp(4.5, 6.5, r());
    const m = n - off, gain = (o.vel ?? 1) / Math.sqrt(voices);
    for (let i = 0; i < m; i++) {
      const t = i / m, s0 = i / RATE;
      const scoop = o.robot ? 1 : Math.min(1, i / (RATE * 0.07));
      const semi = -2 * (1 - scoop) - Math.pow(t, 3) * (o.fall || 0) * 7 + (o.robot ? 0 : Math.sin(TAU * vibR * s0) * (o.vib ?? 0.15) * Math.min(1, s0 * 3));
      const fr = f0 * det * Math.pow(2, semi / 12);
      const voiced = i < asp ? 0 : Math.min(1, (i - asp) / (RATE * 0.02));
      const nz = r() * 2 - 1;
      const src = (sq ? sq.next(fr, 0.3) * 0.7 : saw.next(fr)) * voiced * (1 - rasp * 0.4) + nz * (rasp * 0.45 * voiced + (1 - voiced) * 0.9);
      let k = 0; while (k < vw.length - 2 && t > vw[k + 1][1]) k++;
      const A = VOX[vw[k][0]], B = VOX[vw[Math.min(vw.length - 1, k + 1)][0]];
      const span = vw.length > 1 ? Math.max(1e-3, vw[k + 1][1] - vw[k][1]) : 1, u = vw.length > 1 ? clamp((t - vw[k][1]) / span, 0, 1) : 0;
      let y = 0;
      for (let j = 0; j < 3; j++) { f[j].run(src, lerp(A[j], B[j], u) * shift, q); y += (f[j].bp / q) * VOX_AMP[j]; }
      const env = Math.min(1, i / (RATE * 0.012)) * Math.min(1, (m - i) / (RATE * (o.robot ? 0.008 : 0.06)));
      out[at + off + i] += y * env * gain * 3;
    }
  }
}
const SHOUT_RHYTHMS = [[0], [0, 8], [0, 6, 12], [4, 12], [0, 4, 8, 12], [0, 3, 6, 10]];
function vox(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), st = beat / 4;
  const shift = expi(0.8, 1.35, cg(p.c.form, g(1))), rasp = cg(p.c.rasp, g(2)) * 0.9;
  const f0 = mtof(p.root + pick([0, 0, 2, 3, 5], g(3)));
  const scale = (k) => mtof(p.root + MOLL[Math.floor(k) % 7] + 12 * Math.floor(k / 7));
  if (p.style === 2) { // Aaah-Chor: gehaltener Akkord
    const chord = p.mel > 0.5 ? [0, 3, 7, 12] : [0, 7, 12];
    const to = pick(['a', 'o', 'u', 'e'], g(4));
    for (const iv of chord) voxShout(out, 0, N, [['a', 0], ['a', 0.3], [to, 1]], mtof(p.root + iv), r, { voices: 3, shift, rasp: rasp * 0.5, vib: 0.25, q: 7, vel: 0.7 });
    for (let i = 0; i < N; i++) out[i] *= Math.min(1, i / (RATE * 0.25));
    return tail(out, p, { dly: beat * 0.75, fb: 0.3, mix: 0.25, verb: 1.2, size: 0.9 });
  }
  if (p.style === 3) { // Roboter: Vokale im 16tel-Takt, Tonhöhe springt in der Tonleiter
    const keys = Object.keys(VOX);
    for (let k = 0; k < p.len * 16; k++) {
      if (k % 4 !== 0 && r() > lerp(0.3, 0.85, g(5))) continue;
      const v1 = keys[Math.floor(r() * 5)], v2 = keys[Math.floor(r() * 5)];
      const fr = p.mel < 0.2 ? f0 : scale(Math.floor(r() * 5 * (0.3 + p.mel)));
      voxShout(out, k * st, st * lerp(0.6, 0.95, g(6)), [[v1, 0], [v2, 1]], fr, r, { robot: true, shift, rasp: rasp * 0.3, q: 12 });
    }
    for (let i = 0; i < N; i++) out[i] = Math.round(out[i] * 24) / 24;
    return tail(out, p, { dly: st * 3, fb: 0.3, mix: 0.3, verb: 0.4 });
  }
  const rh = pick(SHOUT_RHYTHMS, g(7)), oi = p.style === 1;
  const voices = 1 + Math.floor(g(8) * 3);
  for (let b = 0; b < p.len; b++) {
    const hits = oi ? [0, 4, 8].concat(g(9) > 0.5 ? [12] : []) : rh;
    hits.forEach((s, j) => {
      const fr = p.mel > 0.3 && j === hits.length - 1 ? f0 * Math.pow(2, 3 / 12) : f0;
      if (oi) voxShout(out, (b * 16 + s) * st, beat * 0.62, [['o', 0], ['o', 0.4], ['i', 0.85]], fr, r, { voices, shift, rasp, fall: 0.3, asp: 0.005 });
      else voxShout(out, (b * 16 + s) * st, Math.min(beat * 0.9, RATE * 0.4), [['e', 0], ['e', 0.55], ['i', 1]], fr * 1.12, r, { voices, shift, rasp, fall: 0.5, asp: 0.045 });
    });
  }
  return tail(out, p, { dly: beat * 0.75, fb: 0.35, mix: 0.4, verb: 0.8 });
}

// ---------------------------------------------------------------- Hubschrauber
function heli(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const rpm = cg(p.c.rpm, g(1)), near = cg(p.c.dist, g(2));
  const bladeHz = p.style === 2 ? (p.bpm / 60) * [4, 6, 8][Math.min(2, Math.floor(rpm * 3))] : lerp(9, 22, rpm);
  const whineF = lerp(1700, 3400, g(3)), bp = new SVF(), lp = new SVF(), rum = new SVF(), pink = pinkNoise(r);
  const wh = new Sine(), wh2 = new Sine(), th = new Sine();
  let ph = 0, tHit = 1e9;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    let close = near, dop = 1;
    if (p.style === 0) { // Anflug und Vorbeiflug
      const tp = lerp(0.55, 0.75, g(4)), d = Math.sqrt(0.04 + Math.pow((t - tp) * 2.2, 2));
      close = clamp(0.2 / d, 0, 1) * lerp(0.6, 1, near);
      dop = 1 - 0.05 * Math.tanh((t - tp) * 12);
    } else if (p.style === 1) close = near * (0.85 + 0.15 * Math.sin(TAU * t * Math.max(1, Math.round(p.len))));
    ph += (bladeHz * dop) / RATE;
    if (ph >= 1) { ph -= 1; tHit = 0; }
    const e1 = Math.exp(-tHit / (RATE * 0.014)), e2 = Math.exp(-tHit / (RATE * 0.035));
    tHit++;
    bp.run(r() * 2 - 1, lerp(350, 900, g(5)) * dop, 1.4);
    const whop = bp.bp * e1 * 2.2 + th.next(lerp(55, 85, g(6))) * e2 * 0.9;
    const whine = (wh.next(whineF * dop) + wh2.next(whineF * 1.51 * dop) * 0.5) * 0.06 * (0.6 + 0.4 * Math.sin(TAU * 0.7 * i / RATE));
    const rumble = rum.run(pink(), 260, 0.7) * 2.2;
    let s = (whop + whine + rumble) * (0.15 + 0.85 * close);
    s = lp.run(s, expi(700, 14000, close * (0.5 + p.bright * 0.5)), 0.6);
    out[i] = sat(s * (1 + p.drive), p.drive * 0.5);
  }
  return tail(out, p, { verb: 0.4, size: 0.8 });
}

// ---------------------------------------------------------------- Vorbeiflug (Düsenjet, Rakete, Rennwagen) mit Doppler
function jet(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const speed = cg(p.c.speed, g(1)), tp = lerp(0.3, 0.75, cg(p.c.pass, g(2))), h = lerp(0.12, 0.05, speed);
  const pink = pinkNoise(r), bp = new SVF(), lp = new SVF(), hp = new SVF(), saw = new Saw(), saw2 = new Saw(), w1 = new Sine(), w2 = new Sine();
  const vD = lerp(0.04, 0.12, speed);
  for (let i = 0; i < N; i++) {
    const t = i / N, x = (t - tp) * lerp(1.5, 3, speed), d = Math.sqrt(h * h + x * x);
    const close = h / d, dop = 1 - vD * (x / d);
    let s;
    if (p.style === 1) { // Rakete: Zündung, dann fliegt sie davon
      const t0 = Math.max(0, t - 0.03), away = Math.min(1, t0 * 2.5), boom = Math.exp(-t0 * 30) * (t > 0.03 ? 1 : 0);
      const crack = (r() < 0.02 ? (r() - 0.5) * 4 : 0) + pink() * 3;
      bp.run(crack, lerp(1800, 500, away), 0.8);
      const whine = w1.next(expi(400, 2600, Math.min(1, t * 1.8)) * (1 - 0.15 * away)) * 0.25;
      s = (bp.bp * 2 + whine + w2.next(55) * boom * 2) * (1 - away * 0.85) * Math.min(1, t * 60);
      s = lp.run(s, expi(12000, 1200, away), 0.6);
    } else if (p.style === 2) { // Rennwagen: Motor mit Gangwechseln
      const gears = 3, gt = (t * gears) % 1, rev = expi(70, 210, Math.pow(gt, 0.7)) * lerp(0.9, 1.3, g(3));
      const f = rev * dop;
      const eng = saw.next(f) * 0.6 + saw2.next(f * 0.5) * 0.5 + (r() - 0.5) * 0.3;
      s = sat(lp.run(eng, expi(500, 4000, close), 1.2) * 2, 0.6) * (0.1 + 0.9 * close);
    } else { // Düsenjet
      const roar = pink() * 3;
      bp.run(roar, lerp(700, 1300, g(4)) * dop, 0.6);
      const whine = (w1.next(lerp(2200, 3600, g(5)) * dop) + w2.next(lerp(4500, 6000, g(6)) * dop) * 0.5) * 0.12 * close;
      s = (bp.bp * 1.4 + roar * 0.3 + whine) * (0.08 + 0.92 * close);
      s = lp.run(s, expi(900, 16000, close * (0.4 + 0.6 * p.bright)), 0.6);
    }
    hp.run(s, 30);
    out[i] = sat(hp.hp * (1 + p.drive * 1.5), p.drive * 0.4);
  }
  return tail(out, p, { verb: 0.5, size: 0.85 });
}

// ---------------------------------------------------------------- Glitch (Datenfehler, Buffer-Stotter, Bleeps)
function glitch(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), st = beat / 4;
  const dens = cg(p.c.dens, g(1)), chaos = cg(p.c.chaos, g(2));
  if (p.style === 1) { // Buffer: kurze Phrase, dann zerstückelt wiederholt
    const src = new Float32Array(Math.round(beat)), o = new Sine(), m = new Sine();
    let f = mtof(p.root + 24), idx = 2;
    for (let i = 0; i < src.length; i++) {
      if (i % Math.round(st / 2) === 0) { f = mtof(p.root + 12 + MOLL[Math.floor(r() * 7)] + 12 * Math.floor(r() * 2)); idx = lerp(0.5, 6, r()); }
      src[i] = Math.sin(TAU * o.p) * 0.6 + sat(Math.sin(TAU * o.p + m.next(f * 2.01) * idx), 0.5) * 0.4;
      o.next(f);
    }
    for (let k = 0; k < p.len * 16; k++) {
      const a0 = Math.round(k * st), n = Math.round(st);
      const kind = r() < lerp(0.2, 0.85, chaos) ? Math.floor(r() * 4) : 0;
      const from = Math.floor(r() * 4) * Math.round(st);
      const rep = [n, n / 2, n / 4, n / 8][kind === 1 ? 1 + Math.floor(r() * 3) : 0];
      for (let j = 0; j < n && a0 + j < N; j++) {
        let q = j % Math.max(32, Math.round(rep));
        if (kind === 2) q = n - 1 - q;
        const pos = kind === 3 ? Math.floor(q * 2) % n : q;
        const env = Math.min(1, q / 48, (Math.round(rep) - q) / 48);
        out[a0 + j] = (src[(from + pos) % src.length] || 0) * env;
      }
      if (r() > lerp(0.5, 1, dens)) out.fill(0, a0, Math.min(N, a0 + n));
    }
    return tail(out, p, { dly: st * 3, fb: 0.25, mix: 0.25, verb: 0.3 });
  }
  const sub = chaos > 0.6 ? 2 : 1, s2 = st / sub;
  for (let k = 0; k < p.len * 16 * sub; k++) {
    if (r() > lerp(0.15, 0.9, dens)) continue;
    const a0 = Math.round(k * s2);
    if (p.style === 2) { // Bleeps: Datenstrom in der Tonleiter
      const fr = mtof(p.root + 24 + MOLL[Math.floor(r() * 7 * (0.3 + p.mel * 0.7))] + (r() < chaos * 0.4 ? 12 : 0));
      const n = Math.round(s2 * (r() < 0.3 ? 0.45 : 0.85)), o = new Sine(), roll = r() < chaos * 0.3;
      for (let j = 0; j < n && a0 + j < N; j++) out[a0 + j] += (roll && Math.floor(j / (s2 / 4)) % 2 ? 0 : o.next(fr)) * 0.5 * edge(j, n, 0.001, 0.002);
      continue;
    }
    const kind = Math.floor(r() * 5), n = Math.round(Math.min(s2, RATE * lerp(0.01, 0.07, r())) * (kind === 4 ? 4 : 1));
    const f0 = expi(120, 7000, r()), o = new Sine(), sq = new Square(), vel = lerp(0.3, 1, r());
    for (let j = 0; j < n && a0 + j < N; j++) {
      const u = j / n;
      let s;
      if (kind === 0) s = o.next(f0);
      else if (kind === 1) s = Math.round(sq.next(f0 * 0.3) * 3) / 3;
      else if (kind === 2) s = j < 150 ? r() * 2 - 1 : 0;
      else if (kind === 3) s = o.next(expi(f0, 80, u));
      else s = sq.next(lerp(50, 160, g(3)), 0.1) * 0.6;
      out[a0 + j] += s * vel * 0.6 * edge(j, n, 0.0005, 0.002);
    }
  }
  return tail(out, p, { dly: st * 3, fb: 0.3, mix: 0.3, verb: 0.35 });
}

// ---------------------------------------------------------------- Hochspannung (Tesla-Spule, Kurzschluss, Brummen)
function strom(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), st = beat / 4;
  const arc = cg(p.c.arc, g(1)), hp = new SVF(), lp = new SVF();
  if (p.style === 0) { // Singende Tesla-Spule: schmale Entladungen im Takt einer Melodie
    const notes = Array.from({ length: p.len * 8 }, (_, k) => (k % 2 && r() < 0.35 ? -1 : MOLL[Math.floor(r() * 7 * (0.2 + p.mel * 0.8))] + (r() < 0.2 ? 12 : 0)));
    let ph = 0;
    for (let i = 0; i < N; i++) {
      const k = Math.floor(i / (st * 2)), nt = notes[k % notes.length], inN = (i % (st * 2)) / (st * 2);
      if (nt < 0 || inN > 0.85) { out[i] = 0; continue; }
      ph += (mtof(p.root + 12 + nt) * (1 + (r() - 0.5) * arc * 0.08)) / RATE;
      let s = 0;
      if (ph >= 1) { ph -= 1; s = lerp(0.5, 1, r()) * (r() < 0.97 ? 1 : 0); }
      s += (r() < arc * 0.004 ? (r() - 0.5) * 2 : 0);
      hp.run(s, 200);
      out[i] = hp.hp * 5;
    }
    let y = 0;
    for (let i = 0; i < N; i++) { y += (out[i] - y) * 0.5; out[i] = sat(y * 2, 0.7); }
    return tail(out, p, { dly: st * 3, fb: 0.25, mix: 0.25, verb: 0.5 });
  }
  if (p.style === 1) { // Kurzschluss: Lichtbögen, Knallen, Brummen dazwischen
    let left = 0, amp = 0, hold = 0, hc = 0, hum = 0;
    const humF = g(2) > 0.5 ? 50 : 60;
    for (let i = 0; i < N; i++) {
      if (left <= 0 && r() < lerp(1.5, 8, arc) / RATE) { left = RATE * lerp(0.02, 0.35, r()); amp = lerp(0.4, 1, r()); }
      let s = 0;
      if (left > 0) {
        left--;
        if (--hc <= 0) { hc = Math.round(RATE / expi(150, 3000, r())); hold = r() < 0.8 ? lerp(0.2, 1, r()) : 0; }
        hp.run(r() * 2 - 1, 1800, 0.7);
        hum = Math.sin((TAU * humF * i) / RATE);
        s = (hp.hp * hold * 1.4 + sat(hum * 3, 0.8) * 0.4) * amp;
      }
      out[i] = s;
    }
    for (let b = 0; b < p.len; b++) if (g(3 + b) < 0.6) kickHit(out, b * 4 * beat + Math.floor(g(10 + b) * 4) * beat, RATE * 0.15, 2, p, g, r, 0.6);
    return tail(out, p, { verb: 0.55, size: 0.85 });
  }
  // Brummen: Netzbrumm mit Obertönen, Relais schaltet im Takt
  const f = g(2) > 0.5 ? 50 : 60, pat = Array.from({ length: 16 }, (_, k) => (k % 4 === 0 ? 1 : r() < lerp(0.2, 0.7, arc) ? 1 : 0));
  let gg = 0;
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE;
    let s = 0;
    for (let h = 1; h <= 9; h += 1) s += Math.sin(TAU * f * h * s0) * (h % 2 ? 1 : 0.4) / h;
    s = sat(s * (1 + p.drive * 4), 0.6 + p.drive * 0.4) + (r() - 0.5) * 0.05;
    const on = pat[Math.floor(i / st) % 16];
    const k = i % Math.round(st);
    gg += ((on ? 1 : 0) - gg) * 0.004;
    const click = on && k < 120 ? (r() - 0.5) * (1 - k / 120) * 1.5 : 0;
    out[i] = lp.run(s * gg, expi(800, 9000, p.bright), 0.7) + click;
  }
  return tail(out, p, { verb: 0.4 });
}

// ---------------------------------------------------------------- Glocke (Kirchenglocke, FM-Glocke, Gong, Glockenspiel)
const BELL = [[0.5, 0.6, 1.4], [1, 1, 1], [1.19, 0.7, 0.8], [1.5, 0.4, 0.7], [2, 0.8, 0.6], [2.51, 0.3, 0.45], [2.66, 0.25, 0.4], [3.01, 0.2, 0.35], [4.1, 0.15, 0.25], [5.4, 0.1, 0.18]];
function bellHit(out, at, f0, dec, metal, vel, r) {
  at = Math.round(at);
  const n = Math.min(out.length - at, Math.round(dec * RATE * 1.4));
  const parts = BELL.map(([ra, a, d]) => [f0 * Math.pow(ra, 1 + metal * 0.08) * (1 + (r() - 0.5) * 0.004), a * (ra > 2 ? 0.6 + metal : 1), d * dec * RATE, r()]);
  for (let j = 0; j < n; j++) {
    let s = 0;
    for (const [f, a, d, ph] of parts) s += Math.sin(TAU * (f * (j / RATE) + ph)) * a * Math.exp(-j / d);
    out[at + j] += (s * 0.3 + (j < 200 ? (r() - 0.5) * (1 - j / 200) * 0.6 : 0)) * vel;
  }
}
function fmBell(out, at, f, dec, metal, ratio, vel) {
  at = Math.round(at);
  const n = Math.min(out.length - at, Math.round(dec * RATE));
  let pc = 0, pm = 0;
  for (let j = 0; j < n; j++) {
    const e = Math.exp(-j / (dec * RATE * 0.25)), ie = Math.exp(-j / (RATE * lerp(0.05, 0.4, metal)));
    pm += (f * ratio) / RATE; pc += f / RATE;
    out[at + j] += Math.sin(TAU * pc + Math.sin(TAU * pm) * lerp(1, 7, metal) * ie) * e * vel * Math.min(1, j / 30);
  }
}
function bell(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm), st = beat / 4;
  const ring = cg(p.c.ring, g(1)), metal = cg(p.c.metal, g(2));
  if (p.style === 0) { // Kirchenglocke: Schläge auf ganze oder halbe Takte
    const every = g(3) > 0.5 ? 4 : 2, f0 = mtof(p.root);
    for (let b = 0; b * every * beat < N; b++) bellHit(out, b * every * beat, f0 * (p.mel > 0.5 && b % 2 ? Math.pow(2, -5 / 12) : 1), expi(1, 5, ring), metal, 1, r);
    return tail(out, p, { verb: 0.8, size: 0.9 });
  }
  if (p.style === 2) { // Gong: tiefe, langsam aufblühende Teiltöne, leichtes Absinken
    const f0 = mtof(p.root - 12), parts = Array.from({ length: 14 }, (_, k) => [f0 * (k + 1) * (1 + (r() - 0.5) * 0.12 * (1 + metal)), r(), lerp(0.08, 0.6, r()) * (k ? 1 : 2)]);
    for (let i = 0; i < N; i++) {
      const s0 = i / RATE, drop = 1 - 0.015 * Math.min(1, s0 / 2);
      let s = 0;
      parts.forEach(([f, ph, a], k) => { s += Math.sin(TAU * (f * drop * s0 + ph)) * a * Math.min(1, s0 / (0.02 + k * 0.04)) * Math.exp(-s0 / (expi(1.5, 8, ring) / (1 + k * 0.15))); });
      out[i] = s * 0.25;
    }
    return tail(out, p, { verb: 0.7, size: 0.92 });
  }
  // FM-Glocke (Achtel) / Glockenspiel-Arp (16tel, hoch)
  const arp = p.style === 3, ratio = pick([1.4, 3.5, 2.76, 1.73], g(4)), chord = pick([[0, 3, 7, 10], [0, 7, 12, 15], [0, 3, 7, 12]], g(5));
  const div = arp ? 1 : 2;
  for (let k = 0; k < p.len * 16; k += div) {
    if (!arp && k % 4 && r() > lerp(0.3, 0.9, g(6))) continue;
    const iv = p.mel < 0.15 ? 0 : arp ? chord[(k / div) % chord.length] + (Math.floor(k / 8) % 2) * 12 : chord[Math.floor(r() * chord.length)];
    fmBell(out, k * st, mtof(p.root + (arp ? 24 : 12) + iv), expi(0.3, 3, ring), metal, ratio, arp ? 0.5 : 0.7);
  }
  return tail(out, p, { dly: st * 3, fb: 0.35, mix: 0.35, verb: 0.6 });
}

// ---------------------------------------------------------------- Ufo & Weltraum
function ufo(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N), beat = beatLen(p.bpm);
  const wob = cg(p.c.wob, g(1)), depth = cg(p.c.depth, g(2));
  const o = new Sine(), o2 = new Sine(), lp = new SVF();
  if (p.style === 0) { // Landung: eiernder Ton sinkt, Vibrato wird immer schneller, Ringmodulation
    let lph = 0;
    for (let i = 0; i < N; i++) {
      const t = i / N;
      lph += expi(1.5, lerp(6, 18, wob), t) / RATE;
      const base = expi(lerp(900, 1600, g(3)), lerp(180, 320, g(4)), Math.pow(t, 0.8));
      const f = base * Math.pow(2, Math.sin(TAU * lph) * lerp(0.1, 1, depth));
      const s = o.next(f) * (0.6 + 0.4 * o2.next(f * lerp(1.25, 1.6, g(5))));
      out[i] = s * Math.min(1, t * 20) * 0.7 + lp.run(r() * 2 - 1, 400, 2) * 0.05;
    }
    return tail(out, p, { verb: 0.9, size: 0.9 });
  }
  if (p.style === 1) { // Theremin: gleitet zwischen Tönen, breites Vibrato
    const notes = Array.from({ length: p.len * 4 + 1 }, () => p.root + 12 + MOLL[Math.floor(r() * 7 * (0.3 + p.mel * 0.7))] + (r() < 0.3 ? 12 : 0));
    let m = notes[0];
    for (let i = 0; i < N; i++) {
      const k = Math.floor(i / beat), target = notes[k];
      m += (target - m) * lerp(0.00008, 0.0006, 1 - depth);
      const vib = Math.sin((TAU * lerp(4, 7, g(6)) * i) / RATE) * lerp(0.1, 0.8, wob);
      const f = mtof(m + vib), s = o.next(f) + o2.next(f * 2) * 0.12;
      const sw = 0.6 + 0.4 * Math.sin((TAU * i) / (beat * 2));
      out[i] = sat(s * 0.6 * sw, 0.15);
    }
    return tail(out, p, { dly: beat * 0.75, fb: 0.3, mix: 0.3, verb: 0.7 });
  }
  if (p.style === 2) { // Sternentor: endlos steigende Oktaven (Shepard) mit Funkeln
    const K = 7, rate = lerp(0.05, 0.6, wob) / (N / RATE) * Math.max(1, p.len / 2), ph = Array(K).fill(0);
    let pos = 0;
    for (let i = 0; i < N; i++) {
      pos += rate / RATE * 1;
      let s = 0;
      for (let k = 0; k < K; k++) {
        const oc = (k + pos * K) % K, f = 40 * Math.pow(2, oc), a = Math.exp(-Math.pow((oc - K / 2) / (K / 4), 2));
        ph[k] += f / RATE; s += Math.sin(TAU * ph[k]) * a;
      }
      out[i] = s * 0.25 + (r() < 0.0004 * (1 + depth * 4) ? (r() - 0.5) : 0);
    }
    return tail(out, p, { dly: beat * 0.5, fb: 0.5, mix: 0.4, verb: 1, size: 0.93 });
  }
  // Sonar: Ping alle 2 Schläge, tiefes Brummen darunter
  for (let b = 0; b * 2 * beat < N; b++) {
    const a0 = Math.round(b * 2 * beat), f = lerp(900, 1800, g(7)) * (p.mel > 0.4 && b % 2 ? 0.75 : 1), so = new Sine();
    for (let j = 0; j < RATE * 1.2 && a0 + j < N; j++) out[a0 + j] += so.next(f) * Math.exp(-j / (RATE * lerp(0.15, 0.5, depth))) * Math.min(1, j / 60) * 0.7;
  }
  for (let i = 0; i < N; i++) out[i] += o.next(lerp(45, 70, g(8))) * 0.1 * (1 + 0.3 * Math.sin((TAU * wob * 2 * i) / RATE));
  return tail(out, p, { dly: beat * 0.75, fb: 0.55, mix: 0.45, verb: 1, size: 0.92 });
}

// ---------------------------------------------------------------- Sturm (Wind, Gewitter, Regen, Orkan) – Wind und Regen laufen nahtlos als Loop
function storm(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const gust = cg(p.c.gust, g(1)), pink = pinkNoise(r);
  const wind = (amt, howl) => {
    const bands = [[lerp(250, 500, g(2)), 3], [lerp(700, 1300, g(3)), 6], [lerp(1600, 3000, g(4)), lerp(8, 22, howl)]].map(([f, q], k) => ({ f, q, sv: new SVF(), n: 1 + ((k + Math.floor(g(5) * 3)) % 3), ph: g(6 + k) }));
    for (let i = 0; i < N; i++) {
      const t = i / N, w = r() * 2 - 1;
      let s = 0;
      for (const b of bands) {
        const m = Math.sin(TAU * (b.n * t + b.ph));
        b.sv.run(w, b.f * Math.pow(2, gust * 1.4 * m), b.q);
        s += (b.sv.bp / b.q) * (0.6 + 0.4 * m) * (b.q > 6 ? 1.6 : 1);
      }
      const swell = 0.55 + 0.45 * Math.sin(TAU * (Math.max(1, Math.round(p.len)) * t + g(9)));
      out[i] += s * amt * lerp(1, swell, gust);
    }
  };
  if (p.style === 0 || p.style === 3) {
    wind(1, p.style === 3 ? 0.9 : 0.4);
    if (p.style === 3) { // Orkan: Rumpeln und herumfliegender Kram
      const lp = new SVF();
      for (let i = 0; i < N; i++) out[i] += lp.run(pink(), 120, 0.8) * 3;
      for (let k = 0; k < p.len * 6; k++) if (r() < gust) metalHit(out, r() * N * 0.95, RATE * 0.25, Math.floor(r() * METAL.length), lerp(200, 900, r()), 0.08, p, r, 0.3);
    }
    return tail(out, p, { verb: 0.5, size: 0.85 });
  }
  if (p.style === 2) { // Regen: viele kleine Tropfen + Rauschteppich
    const hp = new SVF(), rate = lerp(300, 2500, gust) / RATE;
    for (let i = 0; i < N; i++) {
      hp.run(pink(), 3000, 0.7); out[i] += hp.hp * 0.5;
      if (r() < rate) {
        const f = expi(1500, 6000, r()), n = Math.round(RATE * 0.006), a = lerp(0.05, 0.4, r() * r());
        for (let j = 0; j < n; j++) out[(i + j) % N] += Math.sin((TAU * f * (1 + j / n) * j) / RATE) * a * Math.exp(-j / (n * 0.3));
      }
    }
    return tail(out, p, { verb: 0.4 });
  }
  // Gewitter: Krachen, dann langes Rollen, darunter Regen
  const at = Math.round(N * lerp(0.02, 0.3, g(10))), lp = new SVF(), lp2 = new SVF(), hp = new SVF();
  const rolls = Array.from({ length: 3 + Math.floor(gust * 5) }, () => [at + r() * (N - at) * 0.7, lerp(0.3, 1, r())]);
  for (let i = 0; i < N; i++) {
    hp.run(pink(), 4000, 0.7);
    let s = hp.hp * 0.15;
    if (i >= at) {
      const t = (i - at) / RATE;
      const crack = Math.exp(-t / 0.04) * (r() * 2 - 1) * 1.5;
      let rum = 0;
      for (const [ra, a] of rolls) if (i >= ra) rum += a * Math.exp(-(i - ra) / (RATE * lerp(0.5, 1.5, g(11))));
      rum = Math.min(1.5, rum) * Math.exp(-t / (N / RATE));
      s += lp2.run(crack, 6000, 0.6) + lp.run(r() * 2 - 1, lerp(90, 220, p.bright), 0.8) * rum * 6;
    }
    out[i] = sat(s, 0.3);
  }
  return tail(out, p, { verb: 0.6, size: 0.9 });
}

// ---------------------------------------------------------------- Dröhnen (Abgrund, Schwebung, Kathedrale) – laufen nahtlos als Loop
function drone(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const move = cg(p.c.move, g(1)), det = cg(p.c.det, g(2));
  const cyc = Math.max(1, Math.round(p.len * lerp(0.5, 2, move)));
  if (p.style === 0) { // Abgrund: tiefe, verstimmte Sägezähne durch einen langsam atmenden Ladder-Filter
    const vs = [[-24, -1], [-24, 1], [-12, -1], [-12, 1]].map(([o, s]) => ({ o: new Saw(r()), f: mtof(p.root + o) * Math.pow(2, (s * det * 25) / 1200) }));
    const sub = new Sine(), lad = new Ladder(), fs = mtof(p.root - 36);
    for (let i = 0; i < N; i++) {
      const t = i / N, m = 0.5 - 0.5 * Math.cos(TAU * cyc * t);
      let s = 0; for (const v of vs) s += v.o.next(v.f) * 0.3;
      const fc = expi(90, lerp(300, 1500, p.bright), m * move + (1 - move) * 0.4);
      out[i] = lad.run(s, fc, 0.45) * 1.4 + sub.next(fs) * 0.5;
    }
    return tail(out, p, { verb: 0.6, size: 0.88 });
  }
  if (p.style === 1) { // Schwebung: Sinus-Paare, die im Tempo gegeneinander schweben
    const bh = p.bpm / 60, pairs = [[-12, 0.5], [-5, 1], [0, 2], [7, 0.25], [12, 4]];
    const osc = pairs.map(([iv, b]) => ({ a: new Sine(r()), b: new Sine(r()), f: mtof(p.root + iv), d: bh * b * lerp(0.5, 1.5, det) }));
    for (let i = 0; i < N; i++) {
      const t = i / N;
      let s = 0;
      osc.forEach((o, k) => { s += (o.a.next(o.f) + o.b.next(o.f + o.d)) * (k === 2 ? 0.35 : 0.22) * (1 - move * 0.5 * (0.5 + 0.5 * Math.sin(TAU * (cyc * t + k / 5)))); });
      out[i] = s;
    }
    return tail(out, p, { verb: 0.7, size: 0.9 });
  }
  // Kathedrale: Orgel-Akkord mit Zugriegeln, Akkord wechselt pro Takt
  const draw = [[1, 1], [2, 0.6], [3, 0.4], [4, 0.35], [6, 0.2], [8, 0.25]], prog = [0, 5, 3, 4].map((d) => MOLL[d]);
  const voices = [0, 3, 7, 12].map(() => draw.map(() => new Sine(r())));
  for (let i = 0; i < N; i++) {
    const bar = Math.floor(i / barsLen(1, p.bpm)), root = p.root + (p.mel > 0.3 ? prog[bar % 4] : 0) - 12;
    let s = 0;
    [0, 3, 7, 12].forEach((iv, v) => draw.forEach(([h, a], k) => { s += voices[v][k].next(mtof(root + iv) * h * (1 + (v - 1.5) * det * 0.002)) * a; }));
    out[i] = s * 0.07 * Math.min(1, i / (RATE * 0.3));
  }
  return tail(out, p, { verb: 1.2, size: 0.94, damp: 0.4 });
}

// ---------------------------------------------------------------- Gerät: der Dreck von damals
export const ERAS = [
  { id: 'clean', label: 'Sauber', desc: 'Ohne Bearbeitung' },
  { id: 'akai', label: 'Akai 12-Bit', desc: 'Wie aus dem alten Sampler: weniger Abtastrate, 12 Bit, rau' },
  { id: 'tape', label: 'Kassette', desc: 'Leiern, Rauschen, warm gesättigt' },
  { id: 'vinyl', label: 'Platte', desc: 'Knistern, Knacken, leichtes Leiern' },
  { id: 'pa', label: 'Anlage am Limit', desc: 'Übersteuerte Soundsystem-Wand' },
];
function applyEra(x, era, g, r) {
  if (!era) return;
  const N = x.length;
  let pk = 0;
  for (let i = 0; i < N; i++) { const v = Math.abs(x[i]); if (v > pk) pk = v; }
  if (!(pk > 1e-6)) return;
  const k = 1 / pk;
  if (era === 1) { // Akai: Abtastrate runter (mit Aliasing), 12 Bit, Ausgangsfilter
    const sr = lerp(20000, 31250, g(30)), inc = sr / RATE, lp = new SVF();
    let ph = 1, hold = 0;
    for (let i = 0; i < N; i++) {
      ph += inc;
      if (ph >= 1) { ph -= 1; hold = Math.round(x[i] * k * 2047) / 2047; }
      x[i] = lp.run(hold, Math.min(16000, sr * 0.48), 0.6);
    }
  } else if (era === 2 || era === 3) { // Kassette / Platte: Leiern über variable Verzögerung
    const src = Float32Array.from(x), lp = new SVF(), pink = pinkNoise(r), rb = new SVF(), ck = new SVF();
    const wowR = era === 2 ? lerp(0.4, 0.9, g(30)) : 0.55, wowD = era === 2 ? 0.0016 : 0.0007, flR = lerp(5, 9, g(31));
    let crack = 0;
    for (let i = 0; i < N; i++) {
      const s0 = i / RATE;
      const fl = era === 2 ? 0.00022 : 0.00008;
      const pos = i - RATE * (wowD * (1 + Math.sin(TAU * wowR * s0)) + fl * (1 + Math.sin(TAU * flR * s0)));
      const j = Math.floor(pos), f = pos - j;
      let v = j >= 0 && j + 1 < N ? src[j] * (1 - f) + src[j + 1] * f : j >= 0 && j < N ? src[j] : 0;
      v *= k;
      if (era === 2) {
        v = sat(v * 1.5, 0.35) * 0.9;
        v = lp.run(v, lerp(7500, 11000, g(29)), 0.6) + pink() * 0.045;
      } else {
        if (r() < lerp(8, 22, g(29)) / RATE) crack += (r() - 0.5) * r() * r() * 0.8;
        if (r() < 0.4 / RATE) crack += (r() - 0.5) * 1.2;
        ck.run(crack, 3500, 0.8); crack *= 0.6;
        v = lp.run(v, 14000, 0.6) + ck.bp * 0.6 + rb.run(r() * 2 - 1, 25) * 0.05;
      }
      x[i] = v;
    }
  } else if (era === 4) { // Anlage am Limit: hart geclippt, Bandbreite einer alten PA
    const drv = lerp(2.5, 4.5, g(30)), lp = new SVF(), hp = new SVF();
    for (let i = 0; i < N; i++) {
      const v = clamp(sat(x[i] * k * drv, 0.75) * 1.25, -0.92, 0.92);
      hp.run(lp.run(v, 11000, 0.7), 45);
      x[i] = hp.hp;
    }
  }
}

// ---------------------------------------------------------------- Katalog
export const FX_CATS = [
  { id: 'rave', label: 'Rave-Klassiker', short: 'Rave' },
  { id: 'krach', label: 'Krach & Maschinen', short: 'Krach' },
  { id: 'trans', label: 'Übergänge', short: 'Übergänge' },
  { id: 'atmo', label: 'Weltraum & Atmo', short: 'Atmo' },
  { id: 'drums', label: 'Kick, Bass & Rolls', short: 'Kick & Bass' },
];
// ctl: eigene Regler pro Typ [Schlüssel, links, rechts, Standard]
const C = {
  dens: ['dens', 'Spärlich', 'Dicht', 0.5], speed: ['speed', 'Langsam', 'Schnell', 0.5], decay: ['decay', 'Kurz', 'Lang', 0.5],
  curve: ['curve', 'Früh', 'Spät', 0.5],
};
export const FX_TYPES = [
  { id: 'acid', cat: 'rave', label: 'Acid', short: 'Acid', desc: 'TB-303 durch den Verzerrer – das Herz der Free-Party-Szene', mode: 'bars', lens: [1, 2, 4, 8], len: 1, styles: ['Acid-Linie', 'Squelch', 'Acid-Riser', 'Acid-Schrei'], loop: [0, 3], tonal: true, hardEnd: [2], fn: acid,
    ctl: [['res', 'Weich', 'Quietschig', 0.6], ['slide', 'Gehackt', 'Gleitend', 0.4], ['env', 'Zu', 'Zwitschernd', 0.5]] },
  { id: 'hoover', cat: 'rave', label: 'Hoover', short: 'Hoover', desc: 'Der schwammige „Mentasm“-Sound aus den frühen Rave-Jahren', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Stab', 'Sturzflug', 'Riff', 'Halten'], loop: [2], tonal: true, fn: hoover,
    ctl: [['det', 'Schmal', 'Breit', 0.5], ['bend', 'Gerade', 'Jault', 0.5]] },
  { id: 'stab', cat: 'rave', label: 'Rave-Stab', short: 'Stab', desc: 'Moll-Akkord, Orgel oder Orchester-Hit mit Echo im Takt', mode: 'bars', lens: [1, 2], len: 1, styles: ['Moll-Stab', 'Orgel', 'Orchester-Hit', 'Salve'], tonal: true, fn: stab,
    ctl: [C.decay, C.dens] },
  { id: 'siren', cat: 'rave', label: 'Sirene', short: 'Sirene', desc: 'Dub-Sirene vom Soundsystem, Martinshorn, Luftalarm, Alarm', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Dub-Sirene', 'Martinshorn', 'Luftalarm', 'Alarm'], tonal: true, fn: siren,
    ctl: [C.speed, ['range', 'Eng', 'Weit', 0.5]] },
  { id: 'whistle', cat: 'rave', label: 'Triller­pfeife', short: 'Pfeife', desc: 'Wie auf jedem Teknival – mit rasselnder Kugel', mode: 'bars', lens: [1, 2], len: 1, styles: ['Trillern', 'Im Takt', 'Wild', 'Signal'], tonal: true, fn: whistle,
    ctl: [['trill', 'Ruhig', 'Rasselt', 0.5], C.dens] },
  { id: 'horn', cat: 'rave', label: 'Air Horn', short: 'Horn', desc: 'Tröte im Takt', mode: 'bars', lens: [1, 2], len: 1, styles: ['Da-da-daaa', 'Da-dadada', 'Daa-daa-daaa', 'Stakkato', 'Maschinengewehr', 'Lang'], tonal: true, fn: horn },
  { id: 'vox', cat: 'rave', label: 'Rave-Ruf', short: 'Ruf', desc: '„Hey!“, „Oi! Oi! Oi!“, Chor oder Roboter – Stimmen aus Formanten, ganz ohne Aufnahme', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Hey!', 'Oi Oi', 'Aaah-Chor', 'Roboter'], loop: [3], tonal: true, fn: vox,
    ctl: [['form', 'Tief', 'Hell', 0.5], ['rasp', 'Sauber', 'Heiser', 0.4]] },
  { id: 'bass', cat: 'drums', label: 'Tekk-Bass', short: 'Bass', desc: 'Brrr statt Ton: tief, zerhackt, durch die Röhre – Druck ohne hohe Spitzen', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Brrr', 'Rollbass', 'Offbeat', 'Rumble', 'Drone'], loop: [0, 1, 2, 3, 4], tonal: true, fn: bass,
    ctl: [['rough', 'Glatt', 'Brrr', 0.65], ['body', 'Tief', 'Knurrig', 0.45], ['kick', 'Ohne Kick', 'Kick laut', 0.5], C.decay] },
  { id: 'kick', cat: 'drums', label: 'Tekk-Kick', short: 'Kick', desc: 'Kurze Bassdrum durch die Röhre – gestimmt auf den Grundton', mode: 'sec', lens: [0.2, 0.3, 0.5, 0.8], len: 0.3, styles: ['Tok', 'Bumm', 'Schredder', 'Pappe', 'Druck', 'Rumpel'], tonal: true, fn: kick,
    ctl: [['click', 'Weich', 'Knack', 0.35], ['decay', 'Kurz', 'Lang', 0.5], ['rough', 'Glatt', 'Brrr', 0.6]] },
  { id: 'roll', cat: 'drums', label: 'Roll', short: 'Roll', desc: 'Snare-, Clap- oder Kick-Roll, wird immer schneller', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Snare', 'Clap', 'Kick'], hardEnd: [0, 1, 2], fn: roll,
    ctl: [['rise', 'Gleich', 'Steigt', 0.5]] },
  { id: 'metal', cat: 'krach', label: 'Metall', short: 'Metall', desc: 'Schläge in der Fabrikhalle – Platte, Rohr, Maschinentakt', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Schlag', 'Rohr', 'Fabrik'], loop: [2], tonal: true, fn: metal,
    ctl: [['ring', 'Dumpf', 'Klingt lang', 0.5], C.dens] },
  { id: 'radio', cat: 'krach', label: 'Funk & Radio', short: 'Funk', desc: 'Kurzwelle, Funkgerät, Modem-Daten, Morse im Takt', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Kurzwelle', 'Funkgerät', 'Daten', 'Morse'], fn: radio,
    ctl: [['noise', 'Klar', 'Verrauscht', 0.3]] },
  { id: 'shred', cat: 'krach', label: 'Schredder', short: 'Schred', desc: 'Rückkopplung, Stotter-Build-up, Bit-Krach', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Rückkopplung', 'Stotter', 'Bit-Krach'], hardEnd: [0, 1], fn: shred,
    ctl: [['chaos', 'Ordentlich', 'Chaos', 0.5]] },
  { id: 'laser', cat: 'krach', label: 'Laser & Computer', short: 'Laser', desc: 'Pew-Pew, Salven, Sturzflug, 8-Bit-Blips', mode: 'bars', lens: [1, 2], len: 1, styles: ['Pew', 'Salve', 'Sturzflug', 'Computer'], tonal: true, fn: laser,
    ctl: [C.speed, C.dens] },
  { id: 'screech', cat: 'krach', label: 'Screech', short: 'Screech', desc: 'Höllisches Quietschen oder dreckiger Reese', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Höllisch', 'Reese'], tonal: true, fn: screech,
    ctl: [['jump', 'Ruhig', 'Springt', 0.5]] },
  { id: 'heli', cat: 'krach', label: 'Hubschrauber', short: 'Heli', desc: 'Rotor, Turbine, Anflug – oder Rotorblätter genau im Takt', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Anflug', 'Schwebt', 'Rotor im Takt'], loop: [1, 2], fn: heli,
    ctl: [['rpm', 'Langsam', 'Schnell', 0.5], ['dist', 'Fern', 'Nah', 0.6]] },
  { id: 'glitch', cat: 'krach', label: 'Glitch', short: 'Glitch', desc: 'Datenfehler, zerstückelter Puffer, Computer-Bleeps', mode: 'bars', lens: [1, 2], len: 1, styles: ['Fehler', 'Buffer', 'Bleeps'], loop: [0, 1, 2], tonal: true, fn: glitch,
    ctl: [C.dens, ['chaos', 'Ordentlich', 'Chaos', 0.5]] },
  { id: 'strom', cat: 'krach', label: 'Hochspannung', short: 'Strom', desc: 'Singende Tesla-Spule, Kurzschluss, Netzbrummen mit Relais', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Tesla-Spule', 'Kurzschluss', 'Brummen'], loop: [0, 2], tonal: true, fn: strom,
    ctl: [['arc', 'Ruhig', 'Funkt', 0.5]] },
  { id: 'riser', cat: 'trans', label: 'Riser', short: 'Riser', desc: 'Baut Spannung auf bis zum Drop', mode: 'bars', lens: [1, 2, 4, 8], len: 4, styles: ['Rauschen', 'Sirene', 'Acid', 'Snare + Rauschen'], tonal: true, hardEnd: [0, 1, 2, 3], fn: riser,
    ctl: [C.curve] },
  { id: 'down', cat: 'trans', label: 'Downlifter', short: 'Down', desc: 'Fällt nach dem Drop runter', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Rauschen', 'Sirene runter', 'Hoover-Absturz'], tonal: true, fn: downlifter,
    ctl: [C.curve] },
  { id: 'tape', cat: 'trans', label: 'Platten-Stopp', short: 'Stopp', desc: 'Tape-Stopp, Spinback, Strom weg, Scratch', mode: 'bars', lens: [1, 2], len: 1, styles: ['Tape-Stopp', 'Spinback', 'Strom weg', 'Scratch'], tonal: true, fn: tape,
    ctl: [C.speed] },
  { id: 'impact', cat: 'trans', label: 'Impact', short: 'Impact', desc: 'Einschlag mit Sub-Boom für den Drop', mode: 'sec', lens: [1.5, 3, 5], len: 3, styles: ['Boom', 'Explosion', 'Metall'], fn: impact,
    ctl: [['sub', 'Wenig Sub', 'Viel Sub', 0.5]] },
  { id: 'revcrash', cat: 'trans', label: 'Reverse-Crash', short: 'RevCrash', desc: 'Rückwärts-Becken, endet genau auf der Eins', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Crash'], hardEnd: [0], fn: revcrash },
  { id: 'subdrop', cat: 'trans', label: 'Sub-Drop', short: 'SubDrop', desc: 'Tiefer Bass, der nach unten fällt', mode: 'sec', lens: [1, 2, 3], len: 2, styles: ['Sub'], fn: subdrop,
    ctl: [['drop', 'Flach', 'Tief', 0.5]] },
  { id: 'sweep', cat: 'trans', label: 'Noise-Sweep', short: 'Sweep', desc: 'Whoosh hoch, runter oder hin und zurück', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Hoch', 'Runter', 'Hin & zurück'], fn: sweep,
    ctl: [['q', 'Breit', 'Pfeift', 0.4]] },
  { id: 'jet', cat: 'trans', label: 'Vorbeiflug', short: 'Flyby', desc: 'Düsenjet, Rakete oder Rennwagen rauscht vorbei – mit Doppler', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Düsenjet', 'Rakete', 'Rennwagen'], fn: jet,
    ctl: [C.speed, ['pass', 'Früh', 'Spät', 0.5]] },
  { id: 'ufo', cat: 'atmo', label: 'Ufo & Weltraum', short: 'Ufo', desc: 'Landendes Ufo, Theremin, endlos steigendes Sternentor, Sonar', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Landung', 'Theremin', 'Sternentor', 'Sonar'], loop: [1, 2, 3], tonal: true, fn: ufo,
    ctl: [['wob', 'Ruhig', 'Eiert', 0.5], ['depth', 'Eng', 'Weit', 0.5]] },
  { id: 'bell', cat: 'atmo', label: 'Glocke', short: 'Glocke', desc: 'Kirchenglocke, FM-Glocke, Gong, Glockenspiel-Arpeggio', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Kirchenglocke', 'FM-Glocke', 'Gong', 'Glockenspiel'], loop: [1, 3], tonal: true, fn: bell,
    ctl: [['ring', 'Kurz', 'Lang', 0.5], ['metal', 'Rund', 'Metallisch', 0.5]] },
  { id: 'storm', cat: 'atmo', label: 'Sturm', short: 'Sturm', desc: 'Heulender Wind, Gewitter, Regen, Orkan', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Wind', 'Gewitter', 'Regen', 'Orkan'], loop: [0, 2, 3], fn: storm,
    ctl: [['gust', 'Ruhig', 'Böig', 0.5]] },
  { id: 'drone', cat: 'atmo', label: 'Dröhnen', short: 'Drone', desc: 'Abgrund, Schwebung im Tempo, Kathedralen-Orgel – Teppich unter allem', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Abgrund', 'Schwebung', 'Kathedrale'], loop: [0, 1, 2], tonal: true, fn: drone,
    ctl: [['move', 'Still', 'Bewegt', 0.5], ['det', 'Rein', 'Schief', 0.4]] },
];
export const fxType = (id) => FX_TYPES.find((t) => t.id === id) || FX_TYPES[0];

/** Szene-Kit: von jedem wichtigen FX-Typ eine Variante (ohne Kick und Bass) ([Typ, Art]; −1 = Zufall) */
export const KIT = [['siren', 0], ['siren', 1], ['horn', -1], ['whistle', 1], ['vox', 0], ['vox', 1], ['acid', 0], ['acid', 3], ['hoover', 0], ['stab', 0], ['laser', 1],
  ['screech', 0], ['metal', 2], ['radio', 3], ['shred', 0], ['heli', 2], ['glitch', 0], ['strom', 0], ['ufo', 0], ['bell', 0], ['riser', -1], ['down', 0], ['jet', 0],
  ['tape', 2], ['revcrash', 0], ['impact', 0]];

/** Grundton (MIDI) aus Notenname der Oktave 3 – Effekte legen ihre Lage selbst fest */
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];

/** Eigene Regler eines Typs mit Standardwerten auffüllen */
export const ctlDefaults = (T) => Object.fromEntries((T.ctl || []).map(([k, , , d]) => [k, d]));

/**
 * Rezept rendern → Float32Array (Mono, 48 kHz, Spitze −1 dB).
 * recipe = { type, genes, params: { bpm, len, key (0–11), style (−1 = Zufall), c: { eigene Regler des Typs }, v: Klangweg (fxvoice.js) } }
 * Ältere Rezepte mit flachen Reglern (bright, drive, tube, gate …) werden automatisch übernommen.
 */
export function render(recipe) {
  const T = fxType(recipe.type);
  const genes = recipe.genes;
  const g = (i) => genes[i % genes.length];
  const pr = recipe.params || {};
  const style = styleOf(recipe);
  const num = (v, d, a = 0, b = 1) => clamp(Number.isFinite(+v) && v !== null && v !== '' ? +v : d, a, b);
  const c = ctlDefaults(T);
  for (const k of Object.keys(c)) c[k] = num(pr.c?.[k], c[k]);
  const v = voiceOf(pr), gp = genParams(v);
  const p = {
    bpm: clamp(pr.bpm || 150, 60, 250),
    len: T.lens.includes(pr.len) ? pr.len : T.len,
    root: 48 + (((pr.key ?? 9) % 12) + 12) % 12 + gp.pitch, // C3…H3, ± Tonhöhe
    bright: gp.bright, drive: gp.drive, space: gp.space, mel: gp.mel, echo: gp.echo,
    echoMul: pick([1, 1, 2 / 3, 4 / 3, 2], g(28)), // Echo-Zeit variiert pro Variante
    sizeJ: lerp(-0.06, 0.05, g(29)) + gp.sizeShift,
    style, c,
  };
  const seed = Math.floor(genes.reduce((a, x, i) => a + x * (i + 1) * 7919, 0) * 1000) >>> 0;
  const r = rng(seed);
  const out = T.fn(p, g, r);
  applyVoice(out, v, p.bpm, g, r);
  finish(out, v.amp.dir === 1 || (T.hardEnd || []).includes(style));
  return out;
}
/** Welche Art kam bei „Zufall“ heraus? (für den Namen) */
export function styleOf(recipe) {
  const T = fxType(recipe.type), s = recipe.params?.style;
  return s >= 0 && s < T.styles.length ? s : Math.floor(recipe.genes[0] * T.styles.length) % T.styles.length;
}
/** Soll die Variante auf dem Electribe als Loop laufen? */
export const loopsByDefault = (recipe) => voiceOf(recipe.params || {}).amp.dir === 0 && (fxType(recipe.type).loop || []).includes(styleOf(recipe));

/** Gleichanteil raus, Klicks an den Enden vermeiden, auf −1 dB normalisieren */
export function finish(x, hardEnd, fades = true) {
  let prev = 0, y = 0;
  const a = Math.exp((-TAU * 20) / RATE);
  const fi = Math.min(x.length, Math.round(RATE * 0.002)), fo = Math.min(x.length, Math.round(RATE * (hardEnd ? 0.003 : 0.01)));
  for (let i = 0; i < x.length; i++) {
    const v = x[i]; y = a * (y + v - prev); prev = v;
    let w = Number.isFinite(y) ? y : 0;
    if (fades && i < fi) w *= i / fi;
    if (fades && i >= x.length - fo) w *= (x.length - 1 - i) / fo;
    x[i] = w;
  }
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  const k = peak > 1e-6 ? 0.891 / peak : 0;
  for (let i = 0; i < x.length; i++) x[i] *= k;
}

// Bausteine für den Baukasten (fxbuild.js)
export { SVF, Reverb, Delay, tubeSat, sat, applyEra, pinkNoise };

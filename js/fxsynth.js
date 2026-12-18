// fxsynth.js — Klang-Engine des FX-Generators: Hardtekk-Effekte (Riser, Impact, Sirene, Air Horn …) per Synthese.
// Reines DSP ohne DOM: läuft im Browser und in Node (Tests). Ausgabe immer Mono · 48 kHz (Electribe-Format).
//
// Jede Variante ist ein „Rezept“: { type, params, genes }. genes sind 32 Zufallszahlen 0…1, aus denen alle
// Details gezogen werden (Kurven, Schichten, Rhythmen …). Gleiches Rezept → exakt gleicher Klang; leicht
// veränderte genes → ähnlicher Klang („Mehr davon“).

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
/** Supersaw: n verstimmte Sägezähne */
class SuperSaw {
  constructor(n, spreadCents, r) {
    this.v = Array.from({ length: n }, (_, i) => ({ o: new Saw(r()), d: Math.pow(2, (((i / Math.max(1, n - 1)) * 2 - 1) * spreadCents) / 1200) }));
  }
  next(f) { let s = 0; for (const x of this.v) s += x.o.next(f * x.d); return s / Math.sqrt(this.v.length); }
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
/** Echo mit Rückkopplung und Tiefpass im Rückweg */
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

/** Länge in Samples für Takte bei bpm */
const barsLen = (bars, bpm) => Math.round(((bars * 4 * 60) / bpm) * RATE);
const beatLen = (bpm) => (60 / bpm) * RATE;

// ---------------------------------------------------------------- Effekte
// Jede Funktion: (p, g, r) → Float32Array. p = { bpm, len, root, bright, drive, space, style },
// g(i) = Gen i (0…1), r() = Zufall (aus den Genen gesät, für Rauschen).

function riser(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const curve = lerp(1.4, 3.2, g(1));
  const style = p.style; // 0 Rauschen, 1 Synth, 2 Schrei
  const lvN = style === 0 ? 1 : style === 1 ? lerp(0.25, 0.5, g(2)) : 0.35;
  const lvS = style === 1 ? 1 : style === 0 ? lerp(0, 0.35, g(3)) : 0.45;
  const lvC = style === 2 ? 1 : g(4) > 0.7 ? 0.3 : 0;
  const ss = new SuperSaw(5 + Math.floor(g(5) * 3), lerp(12, 45, g(6)), r);
  const scream = new Sine(), scream2 = new Saw(r());
  const fN = new SVF(), fS = new SVF(), hp = new SVF();
  const rv = new Reverb(lerp(0.8, 0.93, g(7)), 0.25);
  const up = lerp(12, 31, g(8)), start = p.root - lerp(12, 24, g(9));
  const q = lerp(0.9, 5, g(10)) * (0.6 + p.bright * 0.8);
  const gate = g(11) > 0.45, gateFrom = lerp(0.45, 0.75, g(12));
  const beat = beatLen(p.bpm), vibR = lerp(4, 9, g(13));
  for (let i = 0; i < N; i++) {
    const t = i / N, e = Math.pow(t, curve);
    const nz = r() * 2 - 1;
    const cut = expi(lerp(250, 500, p.bright), lerp(5000, 15000, p.bright), e);
    fN.run(nz, cut, q);
    let s = lvN * (fN.bp * 1.4 + fN.lp * 0.7); // Tiefpass öffnet sich, Bandpass gibt den Pfiff
    const sv = ss.next(mtof(start + up * e));
    s += lvS * fS.run(sv, expi(300, lerp(4000, 14000, p.bright), e), 1.2) * 0.8;
    if (lvC) {
      const sm = p.root + 12 + lerp(12, 30, g(14)) * e + Math.sin((TAU * i * vibR) / RATE) * 0.3;
      s += lvC * (scream.next(mtof(sm)) * 0.6 + scream2.next(mtof(sm + 12)) * 0.2) * (0.2 + 0.8 * e);
    }
    s *= 0.08 + 0.92 * Math.pow(t, lerp(0.9, 1.8, g(15)));
    if (gate && t > gateFrom) {
      const u = (t - gateFrom) / (1 - gateFrom);
      const div = u < 0.4 ? 2 : u < 0.75 ? 4 : 8; // 1/8 → 1/16 → 1/32
      const ph = ((i / beat) * div) % 1;
      s *= ph < 0.55 ? 1 : ph < 0.6 ? 1 - (ph - 0.55) / 0.05 : 0;
    }
    s = sat(s * (1 + p.drive * 2), p.drive * 0.8);
    hp.run(s, 40); s = hp.hp;
    out[i] = s + rv.run(s) * p.space * 0.9 * (0.3 + 0.7 * e);
  }
  return out;
}

function downlifter(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const curve = lerp(0.35, 0.8, g(1));
  const fN = new SVF(), fS = new SVF(), ss = new SuperSaw(5, lerp(15, 40, g(2)), r);
  const rv = new Reverb(lerp(0.82, 0.94, g(3)), 0.3);
  const lvS = p.style === 1 ? 1 : lerp(0, 0.5, g(4)), lvN = p.style === 1 ? 0.4 : 1;
  const top = p.root + lerp(12, 24, g(5)), drop = lerp(24, 40, g(6));
  for (let i = 0; i < N; i++) {
    const t = i / N, e = Math.pow(t, curve);
    fN.run(r() * 2 - 1, expi(lerp(9000, 16000, p.bright), 150, e), lerp(1, 4, g(7)));
    let s = lvN * (fN.bp * 1.4 + fN.lp * 0.3);
    s += lvS * fS.run(ss.next(mtof(top - drop * e)), expi(12000, 300, e), 1.1) * 0.8;
    s *= Math.pow(1 - t, lerp(1, 2.2, g(8))) * Math.min(1, i / (RATE * 0.004));
    s = sat(s * (1 + p.drive * 2), p.drive * 0.7);
    out[i] = s + rv.run(s) * p.space;
  }
  return out;
}

function impact(p, g, r) {
  const N = Math.round(p.len * RATE), out = new Float32Array(N);
  const style = p.style; // 0 Boom, 1 Explosion, 2 Metall
  const f0 = lerp(90, 180, g(1)), fEnd = lerp(28, 45, g(2)), drop = lerp(5, 14, g(3));
  const subDec = lerp(0.6, 2.2, g(4)) * (p.len / 3);
  const body = new SVF(), click = new SVF(), sub = new Sine();
  const metal = [1, 1.47, 2.09, 2.56, 3.31, 4.12].map((k) => ({ o: new Sine(r()), f: k * lerp(180, 420, g(5)), d: lerp(0.4, 1.6, r()) }));
  const lvMetal = style === 2 ? 0.5 : g(6) > 0.8 ? 0.15 : 0;
  const noiseDec = (style === 1 ? lerp(0.6, 1.6, g(7)) : lerp(0.12, 0.5, g(7)));
  const rv = new Reverb(lerp(0.86, 0.95, g(8)), lerp(0.2, 0.5, g(9)));
  const pink = pinkNoise(r);
  for (let i = 0; i < N; i++) {
    const s0 = i / RATE;
    const f = fEnd + (f0 - fEnd) * Math.exp(-s0 * drop);
    let s = sub.next(f) * Math.exp(-s0 / subDec) * 0.9;
    const nz = style === 1 ? pink() * 3 : r() * 2 - 1;
    body.run(nz, expi(lerp(3000, 12000, p.bright), 120, clamp(s0 / (noiseDec * 1.5), 0, 1)), 0.8);
    s += body.lp * Math.exp(-s0 / noiseDec) * (style === 1 ? 1.1 : 0.6);
    click.run(r() * 2 - 1, 2500, 0.7);
    s += click.hp * Math.exp(-s0 / 0.006) * 0.8;
    if (lvMetal) { let m = 0; for (const x of metal) m += x.o.next(x.f) * Math.exp(-s0 / x.d); s += m * lvMetal * 0.25; }
    s = sat(s * (1 + p.drive * 3), 0.2 + p.drive * 0.8);
    const fade = i > N - RATE * 0.05 ? (N - i) / (RATE * 0.05) : 1;
    out[i] = (s + rv.run(s) * p.space * 1.4) * fade;
  }
  return out;
}

/** Schlag-Synthese für Rolls */
function hit(kind, out, at, len, pitch, vel, p, g, r) {
  const n = Math.min(len, out.length - at);
  if (n <= 0) return;
  const f = new SVF(), sn = new Sine(r()), sn2 = new Sine(r());
  const pf = Math.pow(2, pitch / 12);
  for (let i = 0; i < n; i++) {
    const s0 = i / RATE;
    let s = 0;
    if (kind === 'kick') {
      const fr = (lerp(45, 62, g(20)) + lerp(250, 450, g(21)) * Math.exp(-s0 * 38)) * pf;
      s = sat(sn.next(fr) * Math.exp(-s0 / lerp(0.08, 0.2, g(22))), 0.55 + p.drive * 0.45) * 0.9;
    } else if (kind === 'clap') {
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
  const rise = lerp(3, 19, g(2)) * (kind === 'kick' ? 0.6 : 1);
  times.forEach(([at, step], k) => {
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
    let s = sat(hp.hp * (1 + p.drive), p.drive * 0.6);
    out[i] = s + rv.run(s) * p.space * 0.7 * t;
  }
  return out;
}

function siren(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const beat = beatLen(p.bpm);
  const sq = new Square(), sw = new Saw(), f = new SVF();
  const wave = g(1);
  const base = mtof(p.root + 12 * (1 + Math.floor(g(2) * 2)));
  const rateDiv = [0.5, 1, 2][Math.floor(g(3) * 3)]; // Zyklen pro Schlag
  const range = lerp(7, 19, g(4));
  const dl = new Delay(beat * 0.75, lerp(0.3, 0.6, g(5)), 3500);
  const rv = new Reverb(0.85, 0.35);
  for (let i = 0; i < N; i++) {
    const t = i / N, b = i / beat;
    let semi;
    if (p.style === 0) { // Dub-Sirene: Sägezahn-LFO nach oben
      const ph = (b * rateDiv) % 1;
      semi = range * ph + (g(6) > 0.5 ? range * t * 0.5 : 0);
    } else if (p.style === 1) { // Zwei-Ton (Polizei)
      semi = ((b * rateDiv) % 1) < 0.5 ? 0 : lerp(4, 7, g(7)) > 5.5 ? 7 : 5;
    } else { // Luftalarm: langsam hoch und runter
      semi = range * (0.5 - 0.5 * Math.cos(TAU * t * Math.max(1, Math.round(p.len * lerp(0.5, 1.5, g(8))))));
    }
    const fr = base * Math.pow(2, semi / 12);
    let s = wave < 0.5 ? sq.next(fr, lerp(0.3, 0.5, g(9))) : sw.next(fr);
    s = f.run(s, lerp(1500, 7000, p.bright), 1.4);
    s = sat(s * (1 + p.drive * 2), p.drive * 0.7) * 0.7;
    const env = Math.min(1, i / (RATE * 0.01)) * (i > N - RATE * 0.02 ? (N - i) / (RATE * 0.02) : 1);
    s *= env;
    const d = dl.run(s);
    out[i] = s + d * 0.6 + rv.run(s + d) * p.space * 0.8;
  }
  return out;
}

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

function laser(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const step = beatLen(p.bpm) / 4;
  const shots = [];
  if (p.style === 2) for (let b = 0; b < p.len; b++) shots.push([b * 16 * step, 16 * step]); // Dive
  else {
    const every = p.style === 1 ? 1 : 2; // Salve 1/16, Pew 1/8
    for (let k = 0; k < p.len * 16; k += every) if (k === 0 || r() > lerp(0, 0.35, g(1))) shots.push([k * step, every * step]);
  }
  const hi = lerp(1800, 7000, p.bright * 0.6 + g(2) * 0.4), lo = lerp(60, 300, g(3));
  const wave = g(4), fmRatio = lerp(0.5, 3, g(5)), fmIdx = g(6) > 0.5 ? lerp(0.5, 4, g(7)) : 0;
  const dl = new Delay(step * (g(8) > 0.5 ? 3 : 2), lerp(0.25, 0.55, g(9)), 4000), rv = new Reverb(0.83, 0.3);
  for (const [at, len] of shots) {
    const a0 = Math.round(at), dur = p.style === 2 ? len : Math.min(len * 1.6, RATE * lerp(0.08, 0.3, g(10)));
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

function screech(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const rv = new Reverb(0.85, 0.3), f1 = new SVF(), f2 = new SVF(), hp = new SVF();
  if (p.style === 1) { // Höllen-Quietschen: hohe FM mit Sprüngen
    const car = new Sine(), mod = new Sine(), mod2 = new Sine();
    const ratio = [1.41, 2.01, 3.5, 0.5, 2.76][Math.floor(g(1) * 5)];
    let target = p.root + 24 + g(2) * 12, cur = target;
    const jumpEvery = Math.round(beatLen(p.bpm) / [1, 2, 4][Math.floor(g(3) * 3)]);
    for (let i = 0; i < N; i++) {
      if (i % jumpEvery === 0) target = p.root + 24 + Math.floor(r() * lerp(7, 24, g(4))) * (r() > 0.5 ? 1 : -0.5);
      cur += (target - cur) * lerp(0.0008, 0.006, g(5));
      const fr = mtof(cur + Math.sin((TAU * i * lerp(5, 13, g(6))) / RATE) * lerp(0.2, 1.2, g(7)));
      const idx = lerp(1, 6, g(8)) * (0.6 + 0.4 * Math.sin((TAU * i * 0.7) / RATE));
      let s = car.next(fr + mod.next(fr * ratio) * fr * idx + mod2.next(fr * 7.1) * fr * 0.3);
      f1.run(s, lerp(1500, 6000, p.bright), 2.5);
      s = f1.bp * 1.5 + s * 0.4;
      s = sat(s * (2 + p.drive * 4), 0.6 + p.drive * 0.4);
      const env = Math.min(1, i / (RATE * 0.01)) * (i > N - RATE * 0.03 ? (N - i) / (RATE * 0.03) : 1);
      out[i] = (s + rv.run(s) * p.space) * env * 0.7;
    }
    return out;
  }
  // Hoover (0) / Reese (2): verstimmte Sägezähne, Gleiten, Pulsbreiten-Modulation
  const n = p.style === 2 ? 3 : 6;
  const saws = Array.from({ length: n }, (_, k) => ({ o: new Saw(r()), d: Math.pow(2, ((k / (n - 1)) * 2 - 1) * lerp(10, 35, g(1)) / 1200) }));
  const sq = new Square(r());
  const base = p.style === 2 ? p.root - 12 : p.root;
  const glide = p.style === 2 ? 0 : (g(2) > 0.5 ? 1 : -1) * lerp(5, 12, g(3));
  const glideT = lerp(0.1, 0.35, g(4));
  for (let i = 0; i < N; i++) {
    const t = i / N, s0 = i / RATE;
    const m = base + glide * Math.exp(-t / glideT) + Math.sin(TAU * s0 * lerp(4, 7, g(5))) * (p.style === 2 ? 0.05 : 0.25 * t);
    const fr = mtof(m);
    let s = 0;
    for (const v of saws) s += v.o.next(fr * v.d);
    s = s / Math.sqrt(n) + sq.next(fr * 0.5, 0.25 + 0.2 * Math.sin(TAU * s0 * 0.8)) * 0.5;
    const cut = p.style === 2 ? lerp(300, 2500, 0.5 + 0.5 * Math.sin(TAU * s0 * lerp(0.3, 1.5, g(6)))) * (0.5 + p.bright)
      : lerp(900, 5000, p.bright) * (1 + 0.5 * Math.sin(TAU * s0 * lerp(0.5, 3, g(6))));
    s = f2.run(s, cut, p.style === 2 ? 1.2 : lerp(1.5, 5, g(7)));
    s = sat(s * (1.5 + p.drive * 3), 0.3 + p.drive * 0.7);
    hp.run(s, 35); s = hp.hp;
    const env = Math.min(1, i / (RATE * 0.008)) * (i > N - RATE * 0.03 ? (N - i) / (RATE * 0.03) : 1);
    out[i] = (s + rv.run(s) * p.space * 0.8) * env;
  }
  return out;
}

function sweep(p, g, r) {
  const N = barsLen(p.len, p.bpm), out = new Float32Array(N);
  const f = new SVF(), pink = pinkNoise(r), rv = new Reverb(0.86, 0.3);
  const fl = new Float32Array(Math.round(RATE * 0.012)); let fi = 0;
  const flAmt = g(1) > 0.4 ? lerp(0.3, 0.7, g(2)) : 0, q = lerp(0.8, 4, g(3));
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
  const o = new Sine(), f0 = lerp(110, 220, g(1)), f1 = lerp(26, 42, g(2)), k = lerp(1.5, 4, g(3));
  const lp = new SVF();
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const fr = expi(f0, f1, 1 - Math.pow(1 - t, k));
    let s = o.next(fr) * Math.min(1, i / (RATE * 0.003)) * Math.pow(1 - t, lerp(0.3, 1, g(4)));
    s = sat(s * (1 + p.drive * 3), p.drive * 0.8);
    out[i] = lp.run(s, lerp(400, 3000, p.bright), 0.7);
  }
  return out;
}

// ---------------------------------------------------------------- Katalog
export const FX_TYPES = [
  { id: 'riser', label: 'Riser', short: 'Riser', desc: 'Baut Spannung auf bis zum Drop', mode: 'bars', lens: [1, 2, 4, 8], len: 4, styles: ['Rauschen', 'Synth', 'Schrei'], fn: riser },
  { id: 'roll', label: 'Build-up Roll', short: 'Roll', desc: 'Snare-, Clap- oder Kick-Roll, wird immer schneller', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Snare', 'Clap', 'Kick'], fn: roll },
  { id: 'impact', label: 'Impact', short: 'Impact', desc: 'Einschlag mit Sub-Boom für den Drop', mode: 'sec', lens: [1.5, 3, 5], len: 3, styles: ['Boom', 'Explosion', 'Metall'], fn: impact },
  { id: 'horn', label: 'Air Horn', short: 'Horn', desc: 'Rave-Tröte im Takt', mode: 'bars', lens: [1, 2], len: 1, styles: ['Da-da-daaa', 'Da-dadada', 'Daa-daa-daaa', 'Stakkato', 'Maschinengewehr', 'Lang'], fn: horn },
  { id: 'siren', label: 'Sirene', short: 'Sirene', desc: 'Dub-Sirene, Polizei oder Luftalarm', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Dub', 'Polizei', 'Luftalarm'], fn: siren },
  { id: 'screech', label: 'Screech', short: 'Screech', desc: 'Hoover, Höllen-Quietschen, Reese', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Hoover', 'Höllisch', 'Reese'], fn: screech },
  { id: 'laser', label: 'Laser', short: 'Laser', desc: 'Pew-Pew, Salven, Sturzflug', mode: 'bars', lens: [1, 2], len: 1, styles: ['Pew', 'Salve', 'Sturzflug'], fn: laser },
  { id: 'down', label: 'Downlifter', short: 'Down', desc: 'Fällt nach dem Drop runter', mode: 'bars', lens: [1, 2, 4], len: 2, styles: ['Rauschen', 'Synth'], fn: downlifter },
  { id: 'sweep', label: 'Noise-Sweep', short: 'Sweep', desc: 'Whoosh hoch, runter oder hin und zurück', mode: 'bars', lens: [1, 2, 4, 8], len: 2, styles: ['Hoch', 'Runter', 'Hin & zurück'], fn: sweep },
  { id: 'revcrash', label: 'Reverse-Crash', short: 'RevCrash', desc: 'Rückwärts-Becken, endet genau auf der Eins', mode: 'bars', lens: [1, 2, 4], len: 1, styles: ['Crash'], fn: revcrash },
  { id: 'subdrop', label: 'Sub-Drop', short: 'SubDrop', desc: 'Tiefer Bass, der nach unten fällt', mode: 'sec', lens: [1, 2, 3], len: 2, styles: ['Sub'], fn: subdrop },
];
export const fxType = (id) => FX_TYPES.find((t) => t.id === id) || FX_TYPES[0];

/** Grundton (MIDI) aus Notenname der Oktave 3 – Effekte legen ihre Lage selbst fest */
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];

/**
 * Rezept rendern → Float32Array (Mono, 48 kHz, Spitze −1 dB).
 * recipe = { type, genes, params: { bpm, len, key (0–11), bright, drive, space, style (−1 = Zufall) } }
 */
export function render(recipe) {
  const T = fxType(recipe.type);
  const genes = recipe.genes;
  const g = (i) => genes[i % genes.length];
  const pr = recipe.params || {};
  const style = pr.style >= 0 && pr.style < T.styles.length ? pr.style : Math.floor(g(0) * T.styles.length) % T.styles.length;
  const p = {
    bpm: clamp(pr.bpm || 150, 60, 250),
    len: T.lens.includes(pr.len) ? pr.len : T.len,
    root: 48 + (((pr.key ?? 9) % 12) + 12) % 12, // C3…H3
    bright: clamp(pr.bright ?? 0.5, 0, 1),
    drive: clamp(pr.drive ?? 0.4, 0, 1),
    space: clamp(pr.space ?? 0.3, 0, 1),
    style,
  };
  const seed = Math.floor(genes.reduce((a, x, i) => a + x * (i + 1) * 7919, 0) * 1000) >>> 0;
  const out = T.fn(p, g, rng(seed));
  finish(out, T.id === 'revcrash' || T.id === 'riser');
  return out;
}
/** Welche Art kam bei „Zufall“ heraus? (für den Namen) */
export function styleOf(recipe) {
  const T = fxType(recipe.type), s = recipe.params?.style;
  return s >= 0 && s < T.styles.length ? s : Math.floor(recipe.genes[0] * T.styles.length) % T.styles.length;
}

/** Gleichanteil raus, auf −1 dB normalisieren, Klicks an den Enden vermeiden */
function finish(x, hardEnd) {
  let prev = 0, y = 0;
  const a = Math.exp((-TAU * 20) / RATE);
  for (let i = 0; i < x.length; i++) { const v = x[i]; y = a * (y + v - prev); prev = v; x[i] = Number.isFinite(y) ? y : 0; }
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  const k = peak > 1e-6 ? 0.891 / peak : 0;
  const fi = Math.min(x.length, Math.round(RATE * 0.002)), fo = Math.min(x.length, Math.round(RATE * (hardEnd ? 0.003 : 0.01)));
  for (let i = 0; i < x.length; i++) {
    let v = x[i] * k;
    if (i < fi) v *= i / fi;
    if (i >= x.length - fo) v *= (x.length - 1 - i) / fo;
    x[i] = v;
  }
}

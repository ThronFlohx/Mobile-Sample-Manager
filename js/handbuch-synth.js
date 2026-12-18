// handbuch-synth.js — kleiner Offline-Synth für die Hörbeispiele im Handbuch.
// Erzeugt Kick, Snare, Clap, Hi-Hats, Bass und Lead als Float32Array, rendert Patterns
// (16tel-Raster) nahtlos loopbar und spielt Einzelsounds ab.
import { audioCtx } from './audio.js';

export const RATE = 44100;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- Hilfen
const NOTE_IDX = { C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, H: 11, B: 11 };
/** "A1", "C#2", "Eb3" → MIDI-Nummer (C4 = 60) */
export function noteToMidi(n) {
  const m = /^([A-Ha-h])([#b]?)(-?\d)$/.exec(String(n).trim());
  if (!m) return null;
  const idx = NOTE_IDX[(m[1] + m[2]).toUpperCase()];
  return idx == null ? null : (parseInt(m[3], 10) + 1) * 12 + idx;
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
export const midiToName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

let seed = 22222;
const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };

/** einfacher Biquad (RBJ) */
function biquad(type, f, q = 0.707) {
  const w = (TAU * Math.min(f, RATE * 0.45)) / RATE, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
  else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
  else { b0 = al; b1 = 0; b2 = -al; } // bp
  const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
  const c = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = c[0] * x + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
const shape = (x, drive) => (drive > 0 ? Math.tanh(x * (1 + drive * 14)) / Math.tanh(1 + drive * 14) : x);

// ---------------------------------------------------------------- Klänge
/**
 * Parameter (alle optional):
 *  kick:  start (Hz, Anfangston), ende (Hz, Grundton), pitch (s, Pitch-Abfall), decay (s), drive (0–1), klick (0–1)
 *  snare: ton (Hz), decay (s), rauschen (0–1)
 *  clap:  decay (s)
 *  hat:   decay (s), offen (true/false)
 *  bass:  note, laenge (s), cutoff (Hz), reso, drive (0–1), decay (s), welle ('saw' | 'sinus'), fall (Halbtöne Pitch-Abfall)
 *  lead:  note, laenge (s), cutoff (Hz), detune (Cent), decay (s)
 */
export const SOUNDS = {
  kick(p = {}) {
    const start = p.start ?? 220, end = p.ende ?? 50, pd = p.pitch ?? 0.045, dec = p.decay ?? 0.32, drive = p.drive ?? 0, klick = p.klick ?? 0.4;
    const n = Math.round(RATE * Math.min(1.5, dec * 3 + 0.05));
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const f = end + (start - end) * Math.exp(-t / pd);
      ph += (TAU * f) / RATE;
      let x = Math.sin(ph) * Math.exp(-t / dec);
      if (t < 0.004) x += noise() * klick * (1 - t / 0.004) * 0.6;
      out[i] = shape(x, drive) * Math.min(1, t / 0.0015 + 0.2);
    }
    return out;
  },
  snare(p = {}) {
    const tone = p.ton ?? 190, dec = p.decay ?? 0.16, nz = p.rauschen ?? 0.7;
    const n = Math.round(RATE * (dec * 3 + 0.03));
    const out = new Float32Array(n), bp = biquad('hp', 1200), lp = biquad('lp', 9000);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      ph += (TAU * tone * (1 + 0.5 * Math.exp(-t / 0.01))) / RATE;
      const body = Math.sin(ph) * Math.exp(-t / 0.05) * (1 - nz * 0.5);
      const sn = lp(bp(noise())) * Math.exp(-t / dec) * nz;
      out[i] = Math.tanh((body + sn) * 1.4);
    }
    return out;
  },
  clap(p = {}) {
    const dec = p.decay ?? 0.18;
    const n = Math.round(RATE * (dec * 3 + 0.05));
    const out = new Float32Array(n), bp = biquad('bp', 1500, 1.2);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      let env = Math.exp(-Math.max(0, t - 0.03) / dec);
      for (const o of [0, 0.011, 0.022]) if (t >= o && t < o + 0.01) env = Math.max(env, Math.exp(-(t - o) / 0.004));
      out[i] = bp(noise()) * env * 2.2;
    }
    return out;
  },
  hat(p = {}) {
    const dec = p.decay ?? (p.offen ? 0.28 : 0.045);
    const n = Math.round(RATE * (dec * 4 + 0.01));
    const out = new Float32Array(n), h1 = biquad('hp', 7000), h2 = biquad('hp', 7000);
    for (let i = 0; i < n; i++) { const t = i / RATE; out[i] = h2(h1(noise())) * Math.exp(-t / dec) * 1.2; }
    return out;
  },
  bass(p = {}) {
    const f = mtof(noteToMidi(p.note ?? 'A1') ?? 33), len = p.laenge ?? 0.2, dec = p.decay ?? 0.25;
    const cut = p.cutoff ?? 900, reso = p.reso ?? 2, drive = p.drive ?? 0.2;
    const n = Math.round(RATE * (len + 0.03));
    const out = new Float32Array(n);
    const sinus = p.welle === 'sinus', drop = p.fall ?? 0; // fall: Pitch-Abfall am Anfang (Halbtöne)
    let ph = 0, lp = biquad('lp', cut, reso), lp2 = biquad('lp', cut), lastCut = cut;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      ph = (ph + (f * Math.pow(2, (drop * Math.exp(-t / 0.03)) / 12)) / RATE) % 1;
      const c = cut * (0.35 + 0.65 * Math.exp(-t / dec));
      if (i % 64 === 0 && Math.abs(c - lastCut) > 1) { lp = biquad('lp', c, reso); lp2 = biquad('lp', c); lastCut = c; }
      const env = Math.min(1, t / 0.004) * (t > len ? Math.max(0, 1 - (t - len) / 0.04) : 1);
      // Sinus: erst verzerren, dann filtern – warm und tief statt kratzig
      out[i] = sinus ? lp2(lp(shape(Math.sin(TAU * ph) * 0.9, drive))) * env : shape(lp(2 * ph - 1) * 0.8, drive) * env;
    }
    return out;
  },
  lead(p = {}) {
    const f = mtof(noteToMidi(p.note ?? 'A4') ?? 69), len = p.laenge ?? 0.2, dec = p.decay ?? 0.4;
    const det = (p.detune ?? 14) / 1200, cut = p.cutoff ?? 4200;
    const n = Math.round(RATE * (len + 0.06));
    const out = new Float32Array(n), lp = biquad('lp', cut, 1);
    const ph = [0, 0.33, 0.66];
    const fr = [f, f * Math.pow(2, det), f * Math.pow(2, -det)];
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      let x = 0;
      for (let k = 0; k < 3; k++) { ph[k] = (ph[k] + fr[k] / RATE) % 1; x += 2 * ph[k] - 1; }
      const env = Math.min(1, t / 0.005) * (0.55 + 0.45 * Math.exp(-t / dec)) * (t > len ? Math.max(0, 1 - (t - len) / 0.06) : 1);
      out[i] = lp(x / 3) * env;
    }
    return out;
  },
};
SOUNDS.offenehat = (p = {}) => SOUNDS.hat({ ...p, offen: true });
SOUNDS.melo = SOUNDS.lead;

export const soundNames = Object.keys(SOUNDS);

function normalize(buf, peak = 0.85) {
  let m = 0;
  for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]));
  if (m > 0) { const g = peak / m; for (let i = 0; i < buf.length; i++) buf[i] *= g; }
  return buf;
}

/** Einzelklang erzeugen */
export function renderSound(sound, params = {}) {
  const fn = SOUNDS[sound] || SOUNDS.kick;
  return normalize(fn(params));
}

/** Schritte-Text → Array: 'X'/'■' = Schlag mit Akzent (1), 'x'/'o'/'1' = Schlag (0.7), '.'/'□' = Pause */
export function parseSteps(str) {
  return String(str).replace(/[\s|]/g, '').split('').map((c) => (c === 'X' || c === '■' ? 1 : /[xo1]/.test(c) ? 0.7 : 0));
}

/** Noten-Text → Array je Step: { midi, len } am Notenanfang, 'tie' bei "-", null bei Pause */
export function parseNotes(str) {
  const tok = String(str).trim().split(/\s+/).filter((t) => t !== '|');
  const out = [];
  let last = null;
  for (const t of tok) {
    if (t === '-' || t === '_') { if (last) { last.len++; out.push('tie'); } else out.push(null); continue; }
    const m = noteToMidi(t);
    if (m == null) { out.push(null); last = null; continue; }
    last = { midi: m, len: 1 };
    out.push(last);
  }
  return out;
}

/** Spuren rendern. rows: [{ sound, steps|noten, params, vol }] → { pcm, stepDur, steps } */
export function renderPattern(rows, bpm = 160, { mute = [] } = {}) {
  const stepDur = 60 / bpm / 4;
  const parsed = rows.map((r) => (r.noten != null ? { notes: parseNotes(r.noten) } : { hits: parseSteps(r.steps || '') }));
  const steps = Math.max(16, ...parsed.map((p) => (p.notes || p.hits).length));
  const total = Math.round(steps * stepDur * RATE);
  const pcm = new Float32Array(total);
  // max: Mono – der Ton endet, sobald derselbe Part wieder ausgelöst wird (kurzes Ausblenden gegen Knackser)
  const add = (buf, at, g, max = Infinity) => {
    const n = Math.min(buf.length, max), fade = Math.min(n, 220);
    for (let i = 0; i < n; i++) pcm[(at + i) % total] += buf[i] * g * (n < buf.length && i > n - fade ? (n - i) / fade : 1);
  };
  rows.forEach((r, ri) => {
    if (mute.includes(ri)) return;
    const p = parsed[ri];
    const vol = r.vol ?? 1;
    const cache = new Map();
    const get = (key, mk) => { if (!cache.has(key)) cache.set(key, mk()); return cache.get(key); };
    if (p.hits) {
      const on = p.hits.map((v, s) => (v ? s : -1)).filter((s) => s >= 0);
      on.forEach((s, k) => {
        const at = Math.round(s * stepDur * RATE);
        const next = k < on.length - 1 ? Math.round(on[k + 1] * stepDur * RATE) : total + Math.round(on[0] * stepDur * RATE);
        add(get('h', () => normalize((SOUNDS[r.sound] || SOUNDS.kick)(r.params || {}))), at, p.hits[s] * vol, r.mono ? next - at : Infinity);
      });
    } else {
      p.notes.forEach((n, s) => {
        if (!n || n === 'tie') return;
        const buf = get(n.midi + ':' + n.len, () => normalize((SOUNDS[r.sound] || SOUNDS.bass)({ ...(r.params || {}), note: midiToName(n.midi), laenge: n.len * stepDur * 0.92 })));
        add(buf, Math.round(s * stepDur * RATE), 0.8 * vol);
      });
    }
  });
  normalize(pcm, 0.9);
  return { pcm, stepDur, steps };
}

/** Float32 → AudioBuffer */
export function toBuffer(pcm) {
  const c = audioCtx();
  const b = c.createBuffer(1, pcm.length, RATE);
  b.copyToChannel(pcm, 0);
  return b;
}

// ---------------------------------------------------------------- Wiedergabe (ein Player für das ganze Handbuch)
let cur = null; // { src, owner, raf, onStop }
export function stopAll() {
  if (!cur) return;
  const c = cur; cur = null;
  try { c.src.stop(); } catch (e) { /* schon gestoppt */ }
  cancelAnimationFrame(c.raf);
  c.onStop?.();
}
export const playingOwner = () => cur?.owner ?? null;

/** Puffer abspielen. loop: Endlosschleife; onFrame(sek) für Laufbalken; onStop beim Ende/Stopp */
export function play(pcm, { owner, loop = false, onFrame, onStop } = {}) {
  stopAll();
  const c = audioCtx();
  if (c.state === 'suspended') c.resume();
  const src = c.createBufferSource();
  src.buffer = toBuffer(pcm);
  src.loop = loop;
  src.connect(c.destination);
  const t0 = c.currentTime + 0.04;
  src.start(t0);
  const me = { src, owner, onStop, raf: 0 };
  cur = me;
  src.onended = () => { if (cur === me) stopAll(); };
  const frame = () => {
    if (cur !== me) return;
    const el = c.currentTime - t0;
    if (onFrame && el >= 0) onFrame(el);
    me.raf = requestAnimationFrame(frame);
  };
  me.raf = requestAnimationFrame(frame);
  return me;
}

/**
 * Einzelne Ereignisse auf einem 16tel-Raster rendern (für Timing-Beispiele).
 * events: [{ sound, step, params }], steps: Länge in 16teln → { pcm, stepDur, steps }
 */
export function renderEvents(events, steps = 16, bpm = 170) {
  const stepDur = 60 / bpm / 4;
  const total = Math.round(steps * stepDur * RATE);
  const pcm = new Float32Array(total);
  for (const e of events) {
    const buf = normalize((SOUNDS[e.sound] || SOUNDS.kick)(e.params || {}));
    const at = Math.round(e.step * stepDur * RATE);
    for (let i = 0; i < buf.length; i++) pcm[(at + i) % total] += buf[i] * (e.vol ?? 1);
  }
  normalize(pcm, 0.9);
  return { pcm, stepDur, steps };
}

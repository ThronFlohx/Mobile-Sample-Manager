// humcore.js — Melodie summen: Tonhöhe erkennen (YIN), in Noten zerlegen, korrigieren (Stimmung, Tonart, Raster)
// und zuschneiden. Reine Logik ohne DOM – läuft im Browser und in Node (Tests).

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
export const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const F_MIN = 60, F_MAX = 1200; // Stimmumfang, den der Tracker sucht

// ---------------------------------------------------------------- Tonhöhe (YIN, schritthaltend)
/**
 * Nimmt Audio in beliebig großen Stücken an (push) und liefert alle 10 ms einen Messpunkt:
 * { t (s, Mitte des Fensters), hz, c (Klarheit 0…1), rms }.
 * Intern auf ~16 kHz heruntergerechnet – reicht für Stimmen und spart Rechenzeit.
 */
export class PitchTracker {
  constructor(rate) {
    this.dec = Math.max(1, Math.round(rate / 16000));
    this.sr = rate / this.dec;
    this.hop = Math.round(this.sr * 0.01);
    this.W = Math.round(this.sr * 0.03);
    this.tauMin = Math.floor(this.sr / F_MAX);
    this.tauMax = Math.ceil(this.sr / F_MIN);
    this.x = new Float32Array(1 << 16); this.n = 0;
    this.phase = 0; this.pos = 0; // nächstes Analysefenster (Index in x)
    this.frames = [];
    this.d = new Float32Array(this.tauMax + 2);
    // Tiefpass gegen Aliasing (2× Biquad) + Hochpass gegen Rumpeln
    const fc = Math.min(0.42 * this.sr, 7000) / rate;
    this.lp = [lpCoef(fc, 0.54), lpCoef(fc, 1.31)].map((c) => ({ c, z1: 0, z2: 0 }));
    this.hpA = Math.exp(-2 * Math.PI * 55 / this.sr); this.hpX = 0; this.hpY = 0;
  }
  push(chunk) {
    const dec = this.dec, [a, b] = this.lp;
    for (let i = 0; i < chunk.length; i++) {
      let v = chunk[i];
      v = bq(a, v); v = bq(b, v);
      if (++this.phase < dec) continue;
      this.phase = 0;
      const y = this.hpA * (this.hpY + v - this.hpX); this.hpX = v; this.hpY = y;
      if (this.n >= this.x.length) { const g = new Float32Array(this.x.length * 2); g.set(this.x); this.x = g; }
      this.x[this.n++] = y;
    }
    const need = this.W + this.tauMax + 1, before = this.frames.length;
    while (this.pos + need <= this.n) { this.frames.push(this.analyze(this.pos)); this.pos += this.hop; }
    return this.frames.length - before;
  }
  analyze(o) {
    const x = this.x, W = this.W, tMax = this.tauMax, d = this.d;
    let e = 0;
    for (let j = 0; j < W; j++) e += x[o + j] * x[o + j];
    const rms = Math.sqrt(e / W), t = (o + (W + tMax) / 2) / this.sr;
    // kurze Lautheit (10 ms um die Fenstermitte) – trennt schnelle Töne gleicher Höhe
    const c0 = Math.round(o + (W + tMax) / 2 - this.hop / 2);
    let e2 = 0;
    for (let j = 0; j < this.hop; j++) e2 += x[c0 + j] * x[c0 + j];
    const r2 = Math.sqrt(e2 / this.hop);
    if (rms < 1e-4) return { t, hz: 0, c: 0, rms, r2 };
    for (let tau = 1; tau <= tMax; tau++) {
      let s = 0;
      for (let j = 0; j < W; j++) { const df = x[o + j] - x[o + j + tau]; s += df * df; }
      d[tau] = s;
    }
    // kumulativ normierte Differenz
    let run = 0;
    d[0] = 1;
    for (let tau = 1; tau <= tMax; tau++) { run += d[tau]; d[tau] = run > 0 ? (d[tau] * tau) / run : 1; }
    let best = -1;
    for (let tau = this.tauMin; tau <= tMax; tau++) {
      if (d[tau] < 0.15) { while (tau + 1 <= tMax && d[tau + 1] < d[tau]) tau++; best = tau; break; }
    }
    if (best < 0) { let mn = Infinity; for (let tau = this.tauMin; tau <= tMax; tau++) if (d[tau] < mn) { mn = d[tau]; best = tau; } }
    let tb = best;
    if (best > 1 && best < tMax) {
      const s0 = d[best - 1], s1 = d[best], s2 = d[best + 1], den = s0 + s2 - 2 * s1;
      if (Math.abs(den) > 1e-12) tb = best + (0.5 * (s0 - s2)) / den;
    }
    return { t, hz: this.sr / tb, c: Math.max(0, 1 - d[best]), rms, r2 };
  }
}
function lpCoef(f, q) {
  const w = 2 * Math.PI * f, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return { b0: (1 - cs) / 2 / a0, b1: (1 - cs) / a0, b2: (1 - cs) / 2 / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0 };
}
function bq(s, v) {
  const c = s.c, y = c.b0 * v + s.z1;
  s.z1 = c.b1 * v - c.a1 * y + s.z2; s.z2 = c.b2 * v - c.a2 * y;
  return y;
}
/** Ganzes Signal auf einmal analysieren */
export function trackPitch(pcm, rate) { const t = new PitchTracker(rate); t.push(pcm); return t.frames; }

// ---------------------------------------------------------------- Noten finden
const median = (a) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/**
 * Messpunkte → Noten { t0, t1 (s), pf (MIDI, ungerundet) }.
 * Trennt bei Pausen, bei Sprüngen der Tonhöhe und bei neuem Anschlag auf gleicher Höhe („da-da-da“).
 */
export function segment(frames, { minDur = 0.07 } = {}) {
  const n = frames.length;
  if (n < 3) return [];
  const hop = n > 1 ? frames[1].t - frames[0].t : 0.01;
  const rs = frames.map((f) => f.rms).sort((a, b) => a - b), p95 = rs[Math.floor((n - 1) * 0.95)];
  const gate = Math.max(0.0025, p95 * 0.1);
  const v = new Uint8Array(n), m = new Float32Array(n), rms = frames.map((f) => f.r2 ?? f.rms);
  for (let i = 0; i < n; i++) {
    const f = frames[i];
    if (f.c > 0.75 && f.rms > gate && f.hz >= F_MIN && f.hz <= F_MAX) { v[i] = 1; m[i] = hzToMidi(f.hz); }
  }
  // Oktavsprünge des Trackers glätten (Vergleich mit den Nachbarn)
  for (let i = 0; i < n; i++) {
    if (!v[i]) continue;
    const nb = [];
    for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) if (j !== i && v[j]) nb.push(m[j]);
    if (nb.length < 4) continue;
    const md = median(nb), df = m[i] - md;
    if (Math.abs(df - 12) < 1.5) m[i] -= 12; else if (Math.abs(df + 12) < 1.5) m[i] += 12;
  }
  // Median über 5 stimmhafte Punkte
  const sm = Float32Array.from(m);
  for (let i = 0; i < n; i++) {
    if (!v[i]) continue;
    const w = [];
    for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < n && v[j]) w.push(m[j]);
    sm[i] = median(w);
  }
  // Einzelne Ausreißer (< 3 Punkte) verwerfen
  for (let i = 0; i < n;) {
    if (!v[i]) { i++; continue; }
    let j = i; while (j < n && v[j]) j++;
    if (j - i < 3) for (let k = i; k < j; k++) v[k] = 0;
    i = j;
  }
  const notes = [];
  let cur = null, gap = 0, dev = 0, devStart = -1, low = false, dipIdx = -1, dipMin = Infinity, peak = 0, hiIdx = -1;
  const open = (i) => { cur = { i0: i, vals: [] }; dev = 0; low = false; peak = 0; dipMin = Infinity; hiIdx = i; };
  const close = (end) => {
    if (!cur) return;
    const vals = [];
    for (let k = cur.i0; k < end; k++) if (v[k]) vals.push(sm[k]);
    const skip = Math.min(4, Math.floor(vals.length * 0.25)); // Anschleifen am Anfang ignorieren
    const t0 = frames[cur.i0].t - hop, t1 = frames[Math.max(cur.i0, end - 1)].t + hop * 0.5;
    if (vals.length >= 3 && t1 - t0 >= minDur) notes.push({ t0, t1, pf: median(vals.slice(skip)) });
    cur = null;
  };
  for (let i = 0; i < n; i++) {
    if (cur) {
      // Lautstärke: Einbruch und neuer Anschlag → neue Note
      // schneller Einbruch (< 60 ms nach „laut“) unter 55 % und schneller Wiederanstieg über 80 %
      if (rms[i] > peak && !low) peak = rms[i];
      if (rms[i] > peak * 0.8) hiIdx = i;
      if (rms[i] < peak * 0.55 && (low || i - hiIdx <= 6)) { if (rms[i] < dipMin) { dipMin = rms[i]; dipIdx = i; } low = true; }
      if (low && v[i] && rms[i] > peak * 0.8 && dipIdx > cur.i0 + 3) { if (i - dipIdx <= 6 || dipMin < peak * 0.3) { close(dipIdx); open(dipIdx); } else low = false; peak = rms[i]; hiIdx = i; }
    }
    if (!v[i]) { if (cur && ++gap >= 3) { close(i - gap + 1); gap = 0; } continue; }
    gap = 0;
    if (!cur) { open(i); peak = rms[i]; }
    const vals = cur.vals;
    if (vals.length >= 4) {
      const ref = median(vals.slice(-10));
      if (Math.abs(sm[i] - ref) > 0.7) {
        if (dev++ === 0) devStart = i;
        if (dev >= 4) { close(devStart); open(devStart); peak = rms[i]; for (let k = devStart; k <= i; k++) if (v[k]) cur.vals.push(sm[k]); continue; }
      } else dev = 0;
    }
    vals.push(sm[i]);
  }
  close(n);
  return notes;
}

// ---------------------------------------------------------------- Stimmung & Tonart
/** Wie weit die Stimme im Schnitt neben der Stimmung liegt (−0,5…0,5 Halbtöne) */
export function tuningOffset(raw) {
  let x = 0, y = 0;
  for (const r of raw) { const w = r.t1 - r.t0, a = 2 * Math.PI * (r.pf - Math.round(r.pf)); x += w * Math.cos(a); y += w * Math.sin(a); }
  return x || y ? Math.atan2(y, x) / (2 * Math.PI) : 0;
}
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export const SCALES = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]];
/** Tonart 0…23: 0–11 = Dur auf C…H, 12–23 = Moll */
export const keyName = (k) => (k < 12 ? `${NOTE_NAMES[k]}-Dur` : `${NOTE_NAMES[k - 12].toLowerCase()}-Moll`);
export const inKey = (m, k) => SCALES[k < 12 ? 0 : 1].includes((((m - (k % 12)) % 12) + 12) % 12);
/** Tonart schätzen (Krumhansl-Profile, nach Notenlänge gewichtet) – null bei zu wenig Noten */
export function detectKey(raw, tun = 0) {
  if (raw.length < 4) return null;
  const h = new Array(12).fill(0);
  for (const r of raw) h[((Math.round(r.pf - tun) % 12) + 12) % 12] += Math.min(1.5, r.t1 - r.t0) + 0.1;
  let best = null, bs = -Infinity;
  for (let k = 0; k < 24; k++) {
    const p = k < 12 ? MAJ : MIN, t = k % 12;
    const xs = h, ys = h.map((_, i) => p[(i - t + 12) % 12]);
    const mx = xs.reduce((a, b) => a + b) / 12, my = ys.reduce((a, b) => a + b) / 12;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < 12; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    const r = sxy / Math.sqrt(sxx * syy || 1);
    if (r > bs) { bs = r; best = k; }
  }
  return best;
}
/** Nächster Ton der Tonart (bei Gleichstand in Richtung der gesungenen Abweichung) */
export function snapToKey(pf, k) {
  let best = Math.round(pf), bd = Infinity;
  for (let m = Math.floor(pf) - 2; m <= Math.ceil(pf) + 2; m++) {
    if (!inKey(m, k)) continue;
    const d = Math.abs(m - pf);
    if (d < bd - 1e-9) { bd = d; best = m; }
  }
  return best;
}

// ---------------------------------------------------------------- Raster
export const GRIDS = [[2, '1/8'], [4, '1/16'], [3, '1/8 T'], [6, '1/16 T']];
/**
 * Rohe Noten → Noten im Raster { s (Startschritt), l (Länge in Schritten), m (MIDI) }.
 * key: 'auto' | 'chrom' | 0…23 · offset: Verzögerung (s), die abgezogen wird (Latenz)
 */
export function quantize(raw, { bpm = 140, grid = 4, offset = 0, key = 'auto' } = {}) {
  const dt = 60 / bpm / grid, tun = tuningOffset(raw);
  const k = key === 'auto' ? detectKey(raw, tun) : key === 'chrom' ? null : +key;
  const out = [];
  for (const r of raw) {
    const pf = r.pf - tun, m = k == null ? Math.round(pf) : snapToKey(pf, k);
    let s = Math.round((r.t0 - offset) / dt);
    const e = Math.max(s + 1, Math.round((r.t1 - offset) / dt + 0.25)); // Sänger lassen Töne meist etwas früh los
    if (e <= 0) continue;
    if (s < 0) s = 0;
    out.push({ s, e, m });
  }
  out.sort((a, b) => a.s - b.s);
  const notes = [];
  for (const nt of out) {
    const prev = notes[notes.length - 1];
    if (prev && nt.s <= prev.s) { nt.s = prev.s + 1; if (nt.s >= nt.e) continue; }
    if (prev && prev.s + prev.l > nt.s) prev.l = nt.s - prev.s;
    notes.push({ s: nt.s, l: nt.e - nt.s, m: nt.m });
  }
  return { notes, key: k, tun };
}

// ---------------------------------------------------------------- Zuschneiden
export const lastStep = (notes) => notes.reduce((a, n) => Math.max(a, n.s + n.l), 0);
/** Noten im Fenster [start, start+len) – nach vorne verschoben, am Ende gekürzt */
export function crop(notes, start, len) {
  return notes.filter((n) => n.s >= start && n.s < start + len).map((n) => ({ ...n, s: n.s - start, l: Math.min(n.l, start + len - n.s) }));
}
/** Takt, ab dem das Fenster am meisten Melodie enthält (bei Gleichstand der früheste) */
export function bestStart(notes, barSteps, bars) {
  const total = Math.ceil(lastStep(notes) / barSteps);
  let best = 0, bv = -1;
  for (let b = 0; b <= Math.max(0, total - bars); b++) {
    const v = crop(notes, b * barSteps, bars * barSteps).reduce((a, n) => a + n.l, 0);
    if (v > bv) { bv = v; best = b; }
  }
  return best;
}

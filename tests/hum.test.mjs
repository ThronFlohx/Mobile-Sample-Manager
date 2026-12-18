// Tests für den Tab „Summen“: Tonhöhe, Noten, Korrektur, Zuschnitt, Klänge
import assert from 'node:assert/strict';
import * as H from '../js/humcore.js';
import * as Y from '../js/humsynth.js';

const RATE = 48000;
const seqTxt = (ns) => ns.map((n) => `${n.s}:${n.l}:${H.noteName(n.m)}`).join(' ');

/** Künstliche Stimme: Obertöne, Vibrato, Anschleifen, Verstimmung, ungenaues Timing, Rauschen */
function voice(seq, { bpm = 140, detune = 0.3, jitter = 0.025, noise = 0.01, seed = 3, gate = 0.85 } = {}) {
  let sd = seed; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const step = 60 / bpm / 4, total = seq.reduce((a, n) => Math.max(a, n.s + n.l), 0) * step + 0.5;
  const x = new Float32Array(Math.ceil(total * RATE));
  for (const n of seq) {
    const t0 = n.s * step + (R() - 0.3) * jitter * 2, dur = n.l * step * gate;
    const i0 = Math.max(0, Math.round(t0 * RATE)), len = Math.round(dur * RATE);
    let ph = 0;
    for (let i = 0; i < len && i0 + i < x.length; i++) {
      const t = i / RATE, scoop = -0.8 * Math.exp(-t / 0.03), vib = 0.25 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.2);
      ph += H.midiToHz(n.m + detune + scoop + vib) / RATE;
      const env = Math.min(1, t / 0.015) * Math.min(1, (len - i) / RATE / 0.02) * 0.4;
      let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * h * ph) / (h * h * 0.7 + 0.3);
      x[i0 + i] += s * env;
    }
  }
  for (let i = 0; i < x.length; i++) x[i] += (R() - 0.5) * noise;
  return x;
}

// Noten, Notennamen
assert.equal(H.noteName(60), 'C4'); assert.equal(H.noteName(59), 'H3'); assert.equal(H.noteName(70), 'A#4');
assert.ok(Math.abs(H.hzToMidi(440) - 69) < 1e-9 && Math.abs(H.midiToHz(57) - 220) < 1e-9);

// Tonhöhe: reine Töne über den ganzen Stimmumfang
for (const hz of [70, 110, 196, 330, 523, 880]) {
  const x = new Float32Array(RATE * 0.5).map((_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / RATE) + 0.1 * Math.sin((4 * Math.PI * hz * i) / RATE));
  const fr = H.trackPitch(x, RATE).filter((f) => f.c > 0.9);
  const med = fr.map((f) => f.hz).sort((a, b) => a - b)[fr.length >> 1];
  assert.ok(Math.abs(1200 * Math.log2(med / hz)) < 10, `Tonhöhe ${hz} Hz → ${med?.toFixed(1)}`);
}
// 44,1 kHz geht genauso, in Stücken = am Stück
{
  const x = new Float32Array(44100).map((_, i) => 0.3 * Math.sin((2 * Math.PI * 247 * i) / 44100));
  const a = H.trackPitch(x, 44100), t = new H.PitchTracker(44100);
  for (let i = 0; i < x.length; i += 1000) t.push(x.subarray(i, i + 1000));
  assert.equal(t.frames.length, a.length);
  assert.ok(a.every((f, i) => Math.abs(f.hz - t.frames[i].hz) < 1e-6));
  assert.ok(Math.abs(a[50].hz - 247) < 1.5);
}
// Stille → keine Noten
assert.deepEqual(H.segment(H.trackPitch(new Float32Array(RATE), RATE)), []);
assert.deepEqual(H.quantize([]).notes, []);

// Gesummte Melodie → exakt die gesungenen Noten (Rhythmus, Tonhöhe, Tonart, Verstimmung)
const MEL = [
  { s: 0, l: 2, m: 57 }, { s: 2, l: 2, m: 57 }, { s: 4, l: 4, m: 60 }, { s: 8, l: 2, m: 62 }, { s: 10, l: 2, m: 64 }, { s: 12, l: 4, m: 64 },
  { s: 16, l: 3, m: 67 }, { s: 19, l: 1, m: 65 }, { s: 20, l: 4, m: 64 }, { s: 24, l: 2, m: 62 }, { s: 26, l: 2, m: 60 }, { s: 28, l: 4, m: 57 },
];
{
  const q = H.quantize(H.segment(H.trackPitch(voice(MEL), RATE)), { bpm: 140, grid: 4 });
  assert.equal(seqTxt(q.notes), seqTxt(MEL));
  assert.equal(H.keyName(q.key), 'a-Moll');
  assert.ok(Math.abs(q.tun - 0.3) < 0.12, `Verstimmung erkannt (${q.tun})`);
}
// Stark verstimmt (fast Viertelton), Metronom-Klicks im Mikro, schnelle Tonwiederholungen, live in Stücken
const MEL2 = [{ s: 0, l: 4, m: 50 }, { s: 4, l: 2, m: 53 }, { s: 6, l: 2, m: 55 }, { s: 8, l: 1, m: 57 }, { s: 9, l: 1, m: 57 }, { s: 10, l: 1, m: 57 }, { s: 11, l: 1, m: 57 }, { s: 12, l: 4, m: 55 }, { s: 16, l: 8, m: 53 }];
for (const [bpm, det] of [[150, -0.42], [128, 0.45]]) {
  const x = voice(MEL2, { bpm, detune: det, noise: 0.03, seed: 11 });
  const beat = 60 / bpm;
  for (let b = 0; b * beat < x.length / RATE; b++) { const i0 = Math.round(b * beat * RATE); for (let i = 0; i < 576 && i0 + i < x.length; i++) x[i0 + i] += 0.3 * Math.sin((2 * Math.PI * (b % 4 ? 1500 : 2000) * i) / RATE) * Math.exp(-i / 150); }
  const t = new H.PitchTracker(RATE);
  for (let i = 0; i < x.length; i += 2048) t.push(x.subarray(i, i + 2048));
  const q = H.quantize(H.segment(t.frames), { bpm, grid: 4 });
  assert.equal(seqTxt(q.notes.slice(0, -1)), seqTxt(MEL2.slice(0, -1)), `${bpm} BPM, ${det} HT verstimmt`);
  const [a, b] = [q.notes.at(-1), MEL2.at(-1)];
  assert.ok(a.s === b.s && a.m === b.m && Math.abs(a.l - b.l) <= 1, 'letzte Note');
}
// Gehaltener Ton mit Lautstärke-Schwankung bleibt eine Note
{
  const x = new Float32Array(RATE * 2); let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / RATE; ph += H.midiToHz(60 + 0.3 * Math.sin(2 * Math.PI * 5 * t)) / RATE; x[i] = Math.min(1, t / 0.02) * Math.min(1, (x.length - i) / RATE / 0.02) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 4 * t)) * (1 - t / 4) * 0.4 * Math.sin(2 * Math.PI * ph); }
  const raw = H.segment(H.trackPitch(x, RATE));
  assert.equal(raw.length, 1); assert.ok(Math.abs(raw[0].pf - 60) < 0.1);
}
// Oktavfehler des Trackers werden geglättet
{
  const fr = Array.from({ length: 60 }, (_, i) => ({ t: i * 0.01, hz: i === 30 || i === 31 ? 440 : 220, c: 0.95, rms: 0.2 }));
  const raw = H.segment(fr);
  assert.equal(raw.length, 1); assert.ok(Math.abs(raw[0].pf - 57) < 0.05);
}

// Tonart & Einrasten
assert.equal(H.keyName(0), 'C-Dur'); assert.equal(H.keyName(21), 'a-Moll');
assert.ok(H.inKey(64, 0) && !H.inKey(63, 0) && H.inKey(63, 12));
assert.equal(H.snapToKey(63.2, 0), 64); assert.equal(H.snapToKey(62.8, 0), 62); assert.equal(H.snapToKey(65.8, 0), 65); assert.equal(H.snapToKey(66.2, 0), 67);
{
  const raw = [[0, 60], [1, 62], [2, 64], [3, 65], [4, 67], [5, 69], [6, 71], [7, 72]].map(([i, m]) => ({ t0: i * 0.4, t1: i * 0.4 + 0.35, pf: m }));
  assert.equal(H.detectKey(raw), 0, 'C-Dur-Tonleiter');
  raw.push({ t0: 3.3, t1: 3.42, pf: 65.8 }); // kurzer Ausrutscher
  assert.equal(H.detectKey(raw), 0, 'Ausrutscher ändert die Tonart nicht');
  assert.equal(H.quantize(raw, { key: 'auto' }).notes.at(-1).m, 65);
  assert.equal(H.quantize(raw, { key: 'chrom' }).notes.at(-1).m, 66);
  assert.equal(H.quantize(raw, { key: 7 }).notes.at(-1).m, 66, 'G-Dur hat F#');
}
assert.equal(H.detectKey([{ t0: 0, t1: 1, pf: 60 }]), null, 'zu wenig Noten');

// Raster: Latenz, Kollisionen, Triolen, Vorzählen
{
  const dt = 60 / 120 / 4;
  const raw = [{ t0: 0.06 + dt * 4, t1: 0.06 + dt * 8, pf: 60 }, { t0: 0.06 + dt * 4.2, t1: 0.06 + dt * 6, pf: 62 }, { t0: -0.5, t1: -0.1, pf: 64 }];
  const q = H.quantize(raw, { bpm: 120, grid: 4, offset: 0.06, key: 'chrom' });
  assert.equal(q.notes.length, 2, 'Vorzähl-Note fällt weg');
  assert.equal(q.notes[0].s, 4); assert.equal(q.notes[1].s, 5, 'gleicher Start → nächster Schritt');
  assert.equal(q.notes[0].l, 1, 'überlappende Note gekürzt');
  const t = H.quantize([{ t0: (60 / 120 / 3) * 2, t1: (60 / 120 / 3) * 3, pf: 60 }], { bpm: 120, grid: 3, key: 'chrom' });
  assert.equal(t.notes[0].s, 2);
  for (const n of H.quantize(H.segment(H.trackPitch(voice(MEL), RATE)), { bpm: 140, grid: 2 }).notes) assert.ok(n.l >= 1 && Number.isInteger(n.s));
}

// Zuschneiden
{
  const ns = [{ s: 0, l: 4, m: 60 }, { s: 14, l: 6, m: 62 }, { s: 20, l: 2, m: 64 }, { s: 40, l: 4, m: 65 }];
  assert.equal(H.lastStep(ns), 44);
  assert.deepEqual(H.crop(ns, 16, 16), [{ s: 4, l: 2, m: 64 }], 'Note vor dem Fenster fällt weg');
  assert.deepEqual(H.crop(ns, 0, 16), [{ s: 0, l: 4, m: 60 }, { s: 14, l: 2, m: 62 }], 'am Ende gekürzt');
  assert.equal(H.bestStart(ns, 16, 1), 0);
  assert.equal(H.bestStart([{ s: 20, l: 8, m: 60 }, { s: 30, l: 2, m: 60 }], 16, 1), 1);
  assert.equal(H.bestStart([], 16, 4), 0);
}

// ---------------------------------------------------------------- Klänge
assert.equal(Y.PRESETS.length, 50, '50 Presets');
assert.equal(new Set(Y.PRESETS.map((p) => p.id)).size, 50);
for (const [c] of Y.CATS) assert.ok(Y.PRESETS.filter((p) => p.cat === c).length >= 4, `Kategorie ${c}`);
assert.ok(Y.PRESETS.every((p) => Y.CATS.some(([c]) => c === p.cat) && p.name && p.desc));
const LOOP = [{ s: 0, l: 4, m: 57 }, { s: 4, l: 2, m: 60 }, { s: 6, l: 2, m: 62 }, { s: 8, l: 6, m: 64 }, { s: 14, l: 2, m: 62 }, { s: 16, l: 4, m: 60 }, { s: 20, l: 2, m: 59 }, { s: 22, l: 2, m: 60 }, { s: 24, l: 8, m: 57 }];
let slow = 0;
for (const p of Y.PRESETS) {
  const t = performance.now();
  const x = Y.render(LOOP, p.id, { bpm: 140, grid: 4, steps: 32 });
  slow = Math.max(slow, performance.now() - t);
  assert.equal(x.length, Math.round(32 * (60 / 140 / 4) * RATE), `${p.id}: Länge = 2 Takte`);
  let pk = 0, e = 0;
  for (const v of x) { assert.ok(Number.isFinite(v), `${p.id}: endlich`); pk = Math.max(pk, Math.abs(v)); e += v * v; }
  assert.ok(pk <= 0.892 && pk > 0.85, `${p.id}: Spitze ${pk}`);
  assert.ok(Math.sqrt(e / x.length) > 0.01, `${p.id}: hörbar`);
  // nahtloser Loop: Ende und Anfang springen nicht
  assert.ok(Math.abs(x[x.length - 1] - x[0]) < 0.35, `${p.id}: Loop-Naht`);
}
// Gestimmt: lange Note trifft den Ton (Oktave je Preset)
for (const id of ['sinus', 'square', 'sub', 'klavier', 'gitarre', 'floete', 'orgel', 'marimba', 'epiano', 'chorooh']) {
  const P = Y.presetById(id);
  const m = 57 + 12 * Math.max(0, -(P.oct || 0)); // Bass höher spielen, damit der Tracker ihn messen kann
  const x = Y.render([{ s: 0, l: 16, m }], id, { bpm: 120, steps: 16, tweaks: { rev: 0, echo: 0 }, wrap: false });
  const fr = H.trackPitch(x.subarray(Math.round(RATE * 0.15), Math.round(RATE * 0.6)), RATE).filter((f) => f.c > 0.6);
  const hz = fr.map((f) => f.hz).sort((a, b) => a - b)[fr.length >> 1];
  const d = 12 * Math.log2(hz / H.midiToHz(m + 12 * (P.oct || 0)));
  assert.ok(Math.abs(d - 12 * Math.round(d / 12)) < 0.25, `${id} gestimmt (${d.toFixed(2)} HT)`);
}
// Feinschliff: Oktave, Hall aus, kurz/lang
{
  const a = Y.render([{ s: 0, l: 8, m: 57 }], 'sinus', { bpm: 120, steps: 16, tweaks: { oct: 1, rev: 0, echo: 0 }, wrap: false });
  const fr = H.trackPitch(a.subarray(RATE * 0.2, RATE * 0.6), RATE).filter((f) => f.c > 0.8);
  assert.ok(Math.abs(fr[5].hz - 880) < 8, 'Oktave +1');
  const tail = (tw) => { const x = Y.render([{ s: 0, l: 2, m: 57 }], 'klavier', { bpm: 120, steps: 16, tweaks: tw, wrap: false }); let e = 0; for (let i = RATE; i < RATE * 1.5; i++) e += x[i] * x[i]; return e; };
  assert.ok(tail({ rev: 1, echo: 1 }) > tail({ rev: 0, echo: 0 }) * 2, 'Hall/Echo hörbar');
}
// Gleiten: gebundene Töne laufen in einer Stimme durch
{
  const x = Y.render([{ s: 0, l: 4, m: 57 }, { s: 4, l: 4, m: 64 }], 'gleit', { bpm: 120, steps: 8, tweaks: { rev: 0, echo: 0 }, wrap: false });
  const fr = H.trackPitch(x, RATE).filter((f) => f.c > 0.6 && f.t > 0.4 && f.t < 0.62);
  const mid = fr.filter((f) => f.t > 0.5 && f.t < 0.53).map((f) => H.hzToMidi(f.hz));
  assert.ok(mid.some((m) => m > 57.5 && m < 63.5), 'gleitet zwischen den Tönen');
}
// Leere Melodie: Stille, kein Absturz
assert.ok(Y.render([], 'acid', { steps: 16 }).every((v) => v === 0));
assert.ok(slow < 1500, `zu langsam: ${slow} ms`);
console.log(`hum tests ok · 50 Klänge · langsamster ${slow.toFixed(0)} ms für 2 Takte`);

// Tests für den FX-Generator: jede Art rendert, richtige Länge (taktgenau), keine NaN, Pegel −1 dB,
// gleiche Gene → gleicher Klang, Klang-Charakter stimmt grob (Riser wird heller, Sub-Drop fällt …).
import assert from 'node:assert/strict';
import { FX_TYPES, FX_CATS, ERAS, KIT, GLOBALS, GATES, render, randomGenes, mutateGenes, loopsByDefault, fxType, ctlDefaults, RATE } from '../js/fxsynth.js';

const centroid = (x, a, b) => { // grobe Helligkeit: Nulldurchgänge pro Sekunde
  a = Math.floor(a); b = Math.floor(b);
  let z = 0; for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) z++;
  return (z / (b - a)) * RATE / 2;
};
const rms = (x, a, b) => { a = Math.floor(a); b = Math.floor(b); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };

let n = 0, ms = 0;
for (const T of FX_TYPES) {
  for (let st = 0; st < T.styles.length; st++) {
    for (const len of T.lens) {
      const rec = { type: T.id, genes: randomGenes(1234 + st * 7 + len), params: { bpm: 150, len, key: 9, bright: 0.5, drive: 0.5, space: 0.3, style: st, era: (st + n) % ERAS.length,
        ...(n % 3 === 1 ? { gate: n % GATES.length, rev: n % 2 === 0, noise: 0.4, tube: 0.9, press: 0.9, decay: 0.4, mel: 1, pitch: -7, c: Object.fromEntries(Object.keys(ctlDefaults(T)).map((k) => [k, (n % 5) / 4])) } : {}) } };
      const t0 = performance.now();
      const x = render(rec);
      ms += performance.now() - t0; n++;
      const want = T.mode === 'bars' ? Math.round(((len * 4 * 60) / 150) * RATE) : Math.round(len * RATE);
      assert.equal(x.length, want, `${T.id}/${T.styles[st]}/${len}: Länge`);
      let peak = 0, bad = 0;
      for (const v of x) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)); }
      assert.equal(bad, 0, `${T.id}: NaN`);
      assert.ok(Math.abs(peak - 0.891) < 0.01, `${T.id}/${T.styles[st]}: Spitze ${peak}`);
      assert.ok(rms(x, 0, x.length) > 0.01, `${T.id}/${T.styles[st]}: zu leise / leer`);
    }
  }
}
// Determinismus + Mutation
const g = randomGenes(42), base = { type: 'riser', genes: g, params: { bpm: 155, len: 2 } };
assert.deepEqual(render(base), render({ ...base }));
const m = mutateGenes(g, 0.1, 7);
assert.equal(m[0], g[0]);
assert.notDeepEqual(render({ ...base, genes: m }), render(base));
// Charakter: Riser (Rauschen) wird heller und lauter, Sub-Drop fällt, Downlifter wird leiser, RevCrash schwillt an
{
  const x = render({ type: 'riser', genes: g, params: { bpm: 150, len: 4, style: 0 } }), N = x.length;
  assert.ok(centroid(x, N * 0.8, N) > centroid(x, 0, N * 0.2) * 1.5, 'Riser wird heller');
  assert.ok(rms(x, N * 0.8, N) > rms(x, 0, N * 0.2) * 2, 'Riser wird lauter');
}
{
  const x = render({ type: 'subdrop', genes: g, params: { len: 2, drive: 0 } }), N = x.length;
  assert.ok(centroid(x, 0, N * 0.15) > centroid(x, N * 0.7, N * 0.9) * 2, 'Sub-Drop fällt');
}
{
  const x = render({ type: 'down', genes: g, params: { bpm: 150, len: 2 } }), N = x.length;
  assert.ok(rms(x, 0, N * 0.2) > rms(x, N * 0.8, N) * 3, 'Downlifter wird leiser');
}
{
  const x = render({ type: 'revcrash', genes: g, params: { bpm: 150, len: 1 } }), N = x.length;
  assert.ok(rms(x, N * 0.85, N) > rms(x, 0, N * 0.3) * 3, 'Reverse-Crash schwillt an');
}
// Katalog: jeder Typ in einer Kategorie, Kit nur mit gültigen Typen/Arten
for (const T of FX_TYPES) assert.ok(FX_CATS.some((c) => c.id === T.cat), `${T.id}: Kategorie`);
for (const [t, st] of KIT) { assert.equal(fxType(t).id, t, `Kit: ${t}`); assert.ok(st < fxType(t).styles.length, `Kit: ${t}/${st}`); }
assert.equal(loopsByDefault({ type: 'acid', genes: g, params: { style: 0 } }), true, 'Acid-Linie läuft als Loop');
assert.equal(loopsByDefault({ type: 'riser', genes: g, params: { style: 0 } }), false);
// Gerät: jede Stufe verändert den Klang, Länge bleibt
{
  const clean = render({ type: 'acid', genes: g, params: { len: 1, era: 0 } });
  for (let e = 1; e < ERAS.length; e++) {
    const x = render({ type: 'acid', genes: g, params: { len: 1, era: e } });
    assert.equal(x.length, clean.length);
    let d = 0; for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - clean[i]);
    assert.ok(d / x.length > 0.005, `Gerät ${ERAS[e].label} ändert etwas`);
  }
}
// Kick klingt kurz ab, Acid-Riser wird heller, Tape-Stopp wird langsamer (dunkler) und endet leise
{
  const x = render({ type: 'kick', genes: g, params: { len: 0.5, style: 0, drive: 1, space: 0 } }), N = x.length;
  assert.ok(rms(x, 0, N * 0.2) > rms(x, N * 0.7, N) * 4, 'Kick klingt ab');
}
{
  const x = render({ type: 'acid', genes: g, params: { len: 4, style: 2, era: 0 } }), N = x.length;
  assert.ok(centroid(x, N * 0.8, N) > centroid(x, 0, N * 0.2) * 1.3, 'Acid-Riser wird heller');
}
{
  const x = render({ type: 'tape', genes: g, params: { len: 2, style: 0, era: 0 } }), N = x.length;
  assert.ok(rms(x, N * 0.95, N) < rms(x, 0, N * 0.25) * 0.5, 'Tape-Stopp endet leise');
}
// Bass: Druck unten, keine hohen Spitzen (Energie über 1,5 kHz klein), dafür „brrr“
{
  const hiShare = (x) => { // grob: Anteil der Energie nach Hochpass ~1,5 kHz (Differenz zweiter Ordnung)
    let a = 0, b = 0;
    for (let i = 2; i < x.length; i++) { const d = x[i] - 2 * x[i - 1] + x[i - 2]; a += d * d; b += x[i] * x[i]; }
    return 10 * Math.log10(a / b);
  };
  for (let st = 0; st < 5; st++) {
    const x = render({ type: 'bass', genes: randomGenes(7 + st), params: { len: 1, style: st, c: { kick: 0 } } });
    assert.ok(hiShare(x) < -40, `Bass/${st}: zu viele Höhen (${hiShare(x).toFixed(1)} dB)`);
  }
  const acidHi = hiShare(render({ type: 'acid', genes: g, params: { len: 1 } }));
  assert.ok(acidHi > -40, 'Vergleich: Acid hat Höhen');
}
// Eigene Regler wirken: Bass-„Brrr“ 0 vs 1 unterscheidet sich, Melodie 0 → Acid-Linie fast nur ein Ton
{
  const a = render({ type: 'bass', genes: g, params: { len: 1, style: 4, c: { rough: 0 } } });
  const b = render({ type: 'bass', genes: g, params: { len: 1, style: 4, c: { rough: 1 } } });
  let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  assert.ok(d / a.length > 0.05, 'Rauheit ändert den Bass');
  const rv = render({ type: 'riser', genes: g, params: { len: 2, style: 0, rev: true } }), N = rv.length;
  assert.ok(rms(rv, 0, N * 0.2) > rms(rv, N * 0.8, N), 'Rückwärts dreht den Riser um');
}
assert.deepEqual(Object.keys(GLOBALS).sort(), ['decay', 'echo', 'gate', 'mel', 'noise', 'pitch', 'press', 'rev', 'tube']);
console.log(`fx tests ok · ${n} Varianten · Ø ${(ms / n).toFixed(0)} ms pro Render`);

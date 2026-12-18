// Tests für den Kick-Builder (kicksynth.js)
import assert from 'node:assert/strict';
import * as K from '../js/kicksynth.js';

const { RATE } = K;
const rms = (x, a = 0, b = x.length) => { a = Math.floor(a); b = Math.floor(b); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const finite = (x, what) => { for (const v of x) assert.ok(Number.isFinite(v), `${what}: NaN`); };
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const band = (x, lo, hi) => { const y = x.slice(); K.filt(y, ...K.lr4('hp', lo), ...K.lr4('lp', hi)); return y; };

// Grundton: alle Noten im Kick-Bereich, A = 55 Hz, Notennamen
for (let n = 0; n < 12; n++) { const f = K.f0Of(n); assert.ok(f >= 41 && f < 82, `Note ${n}: ${f}`); }
assert.ok(Math.abs(K.f0Of(9) - 55) < 1e-9);
assert.ok(Math.abs(K.f0Of(9, 100) - 55 * Math.pow(2, 1 / 12)) < 1e-6);
assert.equal(K.noteOf(55).name, 'A1'); assert.equal(K.noteOf(49).name, 'G1');

// Überabtastung: Kennlinie „nichts tun“ gibt das Signal unverzögert zurück
{
  const x = new Float32Array(4800).map((_, i) => Math.sin((2 * Math.PI * 1000 * i) / RATE));
  const y = K.shapeOS(x, (v) => v);
  let d = 0; for (let i = 100; i < 4700; i++) d = Math.max(d, Math.abs(x[i] - y[i]));
  assert.ok(d < 0.01, `Überabtastung lagegleich (${d})`);
}
// Linkwitz-Riley: Tief- + Hochpass ergeben dieselbe Energie (Allpass)
{
  const imp = new Float32Array(48000); imp[0] = 1;
  const lo = K.filt(imp.slice(), ...K.lr4('lp', 100)), hi = K.filt(imp.slice(), ...K.lr4('hp', 100));
  const sum = lo.map((v, i) => v + hi[i]);
  assert.ok(Math.abs(rms(sum) - rms(imp)) / rms(imp) < 0.01, 'Weiche summiert flach');
}
// Limiter hält die Decke
{
  const x = new Float32Array(9600).map((_, i) => Math.sin(i * 0.02) * (i % 1000 < 30 ? 3 : 0.5));
  const gr = K.limiter(x, 0.9, 6);
  assert.ok(peak(x) <= 0.9 + 1e-6 && gr > 6, 'Limiter');
}
// Kompressor senkt ab
{
  const x = new Float32Array(9600).map((_, i) => Math.sin(i * 0.01));
  assert.ok(K.compress(x, { thr: -20, ratio: 4 }) > 10);
}

// Jeder Stil: sauber, unter der Decke, gestimmt, Top ohne Sub, Bass mit Sub, klickfrei
for (const st of K.STYLES) {
  const d = K.applyStyle(K.defaultDesign(), st.id);
  const r = K.renderKit(d);
  for (const k of ['top', 'bass', 'note', 'mix', 'loop']) { finite(r[k], `${st.id}/${k}`); assert.ok(peak(r[k]) <= 0.967 && peak(r[k]) > 0.9, `${st.id}/${k}: Pegel ${peak(r[k])}`); }
  const step = K.stepLen(d.bpm);
  assert.equal(r.bass.length, Math.max(256, Math.round(d.bass.len16 * step - RATE * 0.002)), `${st.id}: Bass-Länge im Raster`);
  assert.equal(r.loop.length, Math.round(step * 16), `${st.id}: 1 Takt`);
  assert.ok(r.an.top.sub < 0.08, `${st.id}: Top ohne Sub (${r.an.top.sub.toFixed(2)})`);
  assert.ok(r.an.bass.sub > 0.4, `${st.id}: Bass trägt den Sub (${r.an.bass.sub.toFixed(2)})`);
  if (!['hart', 'wupper', 'rumpel'].includes(K.CHARS[d.bass.char].id)) {
    assert.ok(Math.abs(r.an.bass.hz / r.f0 - 1) < 0.04, `${st.id}: gestimmt (${r.an.bass.hz.toFixed(1)} statt ${r.f0.toFixed(1)} Hz)`);
  }
  assert.ok(Math.abs(r.bass[0]) < 0.05 && Math.abs(r.bass[r.bass.length - 1]) < 0.01, `${st.id}: klickfreie Enden`);
  assert.ok(Math.abs(r.top[r.top.length - 1]) < 0.01, `${st.id}: Top klingt aus`);
}
// Jede Grundton-Wahl landet beim gemessenen Ton
for (const note of [4, 7, 9, 0, 3]) {
  const d = K.sanitize({ ...K.defaultDesign(), note, bass: { ...K.defaultDesign().bass, char: 0, len16: 6, shape: 0.9 } });
  const b = K.renderBass(d), an = K.analyze(b.pcm);
  assert.ok(Math.abs(an.hz / b.f0 - 1) < 0.03, `Note ${note}: ${an.hz.toFixed(1)} / ${b.f0.toFixed(1)}`);
}
// v1.25: Kreischer sitzt harmonisch auf H × Grundton
{
  const goertzel = (x, f, a, b) => { let re = 0, im = 0; for (let i = a; i < b; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / RATE); im += x[i] * Math.sin(2 * Math.PI * f * i / RATE); } return Math.hypot(re, im); };
  const d = K.applyStyle(K.defaultDesign(), 'kreisch');
  d.top.screamBend = 0; d.top.screamVib = 0; d.top.screamGrit = 0; d.top.screamH = 3;
  const r = K.renderKit(d), h = K.SCREAM_H[3] * r.f0, x = r.top, a = Math.round(RATE * 0.03), b = Math.round(RATE * 0.09);
  const on = goertzel(x, h, a, b), off = Math.max(goertzel(x, h * 1.06, a, b), goertzel(x, h * 0.94, a, b));
  assert.ok(on > off * 2, `Kreischer auf ${h.toFixed(0)} Hz (${on.toFixed(1)} vs ${off.toFixed(1)})`);
  // Vorlagen lassen den Kickbass in Ruhe
  for (const t of K.TOPS) {
    const n = K.applyTop(d, t.id);
    assert.deepEqual(n.bass, d.bass, `${t.id}: Bass unverändert`);
    assert.equal(n.top.xo, d.top.xo, `${t.id}: Übergabe bleibt`);
  }
  // Würfeln: immer gültig und sauber
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 12; i++) {
    const n = K.randomTop(d, R);
    assert.deepEqual(K.sanitize(n), n, 'gewürfelt = gültig');
    const t = K.renderTop(n).pcm; let pk = 0; for (const v of t) { assert.ok(Number.isFinite(v)); pk = Math.max(pk, Math.abs(v)); }
    assert.ok(pk <= 0.967, 'Würfel-Top unter der Decke');
  }
  // „Höllisch“ macht schrill, Sub bleibt
  const q = K.QUESTIONS.find((x) => x.id === 'shrill');
  const ans = K.defaultAnswers(); ans.shrill = 3;
  const hd = K.applyAnswers(K.applyStyle(K.defaultDesign(), 'brrr'), ans);
  assert.ok(q && hd.top.scream > 0.3 && K.CHARS[hd.bass.char].schrill, 'Höllisch → Kreischer + schriller Charakter');
  assert.ok(K.renderKit(hd).an.bass.sub > 0.4, 'Höllisch: Sub bleibt');
}

// Tempo: höheres Tempo → kürzerer Kickbass; Länge in 16teln
{
  const d = K.defaultDesign();
  const a = K.renderBass({ ...d, bpm: 150 }).pcm.length, b = K.renderBass({ ...d, bpm: 200 }).pcm.length;
  assert.ok(Math.abs(a / b - 200 / 150) < 0.02, 'Länge folgt dem Tempo');
  assert.ok(K.renderBass({ ...d, bass: { ...d.bass, len16: 2 } }).pcm.length < a * 0.55);
}
// Versatz verschiebt den Bass
{
  const d = K.defaultDesign(); d.bass.offset = 5;
  const b = K.renderBass(d).pcm, n = Math.round(RATE * 0.005);
  assert.ok(rms(b, 0, n) < 1e-6 && rms(b, n, n * 3) > 0.1, 'Versatz');
}
// Transient-Platz: Mitten des Basses am Anfang leiser
{
  const d = K.defaultDesign(); d.bass.clip = 0; d.bass.lim = 0; d.bass.par = 0;
  d.bass.duck = 0; const a = band(K.renderBass(d).pcm, 300, 4000);
  d.bass.duck = 1; const b = band(K.renderBass(d).pcm, 300, 4000);
  const n = Math.round(RATE * 0.012);
  assert.ok(rms(b, 0, n) < rms(a, 0, n) * 0.6, 'Transient-Platz duckt die Mitten');
}
// Sub-Verstärker: sauberer Sub unter der Verzerrung – mehr Sub-Anteil, Pegel regelt ihn
{
  const d = K.defaultDesign(); d.bass.drive = 30;
  d.bass.subOn = false; const a = K.analyze(K.renderBass(d).pcm).sub;
  d.bass.subOn = true; d.bass.subLvl = 6; const b = K.analyze(K.renderBass(d).pcm).sub;
  d.bass.subLvl = -12; const c = K.analyze(K.renderBass(d).pcm).sub;
  assert.ok(b > a && b > c, `Sub-Verstärker (${c.toFixed(2)} < ${a.toFixed(2)} < ${b.toFixed(2)})`);
}
// Top-Übergabe: höher → weniger Energie unter 120 Hz
{
  const d = K.defaultDesign(); d.top.xo = 70; const a = K.renderTop(d).pcm;
  d.top.xo = 240; const b = K.renderTop(d).pcm;
  assert.ok(rms(band(b, 30, 120)) < rms(band(a, 30, 120)));
}
// Härte-Antworten wirken, Länge folgt, Junk wird repariert
{
  const d = K.defaultDesign();
  const soft = K.applyAnswers(d, { hard: 0, len: 0 }), brutal = K.applyAnswers(d, { hard: 3, len: 3 });
  assert.ok(brutal.bass.drive > soft.bass.drive && brutal.bass.len16 > soft.bass.len16 && brutal.top.drive > soft.top.drive);
  const dirty = K.applyAnswers(d, { rough: 2 }); assert.equal(K.CHARS[dirty.bass.char].id, 'brrr');
  const j = K.sanitize({ bpm: 'x', note: 99, bass: { len16: 40, char: -3, drive: 1e9 }, top: { xo: 'a' }, pattern: 7 });
  assert.equal(j.bpm, 170); assert.equal(j.note, 11); assert.equal(j.bass.len16, 8); assert.equal(j.bass.char, 0); assert.equal(j.bass.drive, 36); assert.equal(j.top.xo, 110); assert.equal(j.pattern, 4);
  finite(K.renderKit(j).loop, 'junk');
}
// Muster: Rollbass hat zwischen den Vierteln Energie, „Nur Kick“ mit kurzem Bass Pausen
{
  const d = K.defaultDesign(); d.bass.len16 = 1;
  d.pattern = 0; const a = K.renderKit(d).loop;
  d.pattern = 1; const b = K.renderKit(d).loop;
  const s = K.stepLen(d.bpm);
  assert.ok(rms(b, s * 2, s * 3) > rms(a, s * 2, s * 3) * 5, 'Rollbass füllt die 16tel');
}
// Regler-Abbildung hin und zurück
for (const s of Object.values(K.SPEC)) {
  const x = K.fromNorm(s, K.toNorm(s, s.def));
  assert.ok(Math.abs(x - s.def) <= (s.max - s.min) * 0.01 + 0.5 * (s.unit === 'Hz' || s.unit === 'bpm' ? 1 : 0.1), `${s.path}: ${x} ≠ ${s.def}`);
  assert.ok(K.fmtVal(s, s.def).length > 0);
}
// Geschwindigkeit
{
  const t = performance.now(); K.renderKit(K.applyStyle(K.defaultDesign(), 'subdruck'));
  const ms = performance.now() - t;
  assert.ok(ms < 1500, `zu langsam: ${ms} ms`);
  console.log(`kick tests ok · ${K.STYLES.length} Stile · ${ms.toFixed(0)} ms pro Kit`);
}

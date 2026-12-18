// Tests für den FX-Baukasten (Spuren, Muster, Effektkette)
import assert from 'node:assert/strict';
import * as B from '../js/fxbuild.js';
import { RATE, render, FX_TYPES } from '../js/fxsynth.js';
import { voiceOf } from '../js/fxvoice.js';

const rms = (x, a = 0, b = x.length) => { a = Math.floor(a); b = Math.floor(b); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const ok = (x, what) => {
  let pk = 0;
  for (const v of x) { assert.ok(Number.isFinite(v), `${what}: NaN`); pk = Math.max(pk, Math.abs(v)); }
  return pk;
};
const cache = new Map();
const tpl = (id) => B.TEMPLATES.find((t) => t.id === id);
// Kurzer Schlag (Impact mit kurzem Ausklang, ohne Hall) für Muster-Tests – Kick & Bass gibt es im FX-Tab nicht mehr
const hitV = () => { const v = voiceOf({}); v.amp.dec = 0; v.raum.verb = 0; v.raum.echo = 0; return v; };
const hit = (p, over = {}) => B.newLayer('impact', p, { style: 0, len: 1.5, mode: 'pat', v: hitV(), ...over });
/** 1 Takt: Acid + Schläge im 4/4 (Ersatz für die alte Vorlage „Mit Kick & Bass“) */
const base1 = () => { const p = B.newProject({ bpm: 150, key: 9, bars: 1 }); p.layers = [B.newLayer('acid', p, { style: 0, len: 1, vol: 0.7 }), hit(p, { steps: B.PATTERNS[0].steps, vol: 0.85 })]; return p; };
const seq = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Alle Vorlagen: richtige Länge, sauber, Spitze −1 dB, Lanes je Spur
for (const T of B.TEMPLATES) {
  const p = T.make({ bpm: 150, key: 9 });
  const { pcm, lanes } = B.renderProject(p, cache);
  assert.equal(pcm.length, B.projectSamples(p), `${T.id}: Länge`);
  assert.ok(Math.abs(ok(pcm, T.id) - 0.891) < 0.01, `${T.id}: Spitze`);
  assert.equal(lanes.length, p.layers.length, `${T.id}: Lanes`);
  assert.ok(rms(pcm) > 0.02, `${T.id}: hörbar`);
}
// Jedes Modul in jeder Ende-Art, mit Extremwerten
for (const d of B.MODS) for (const end of [0, 1, 2]) for (const ext of [0, 1]) {
  const p = base1();
  p.end = end;
  const m = B.newMod(d.id);
  if (ext) { for (const [k] of d.p || []) m.v[k] = ext; for (const [k, o] of d.o || []) m.o[k] = o.length - 1; }
  p.chain = [m];
  const { pcm } = B.renderProject(p, cache);
  assert.equal(pcm.length, B.projectSamples(p));
  ok(pcm, `${d.id}/${end}/${ext}`);
}
// Zufalls-Projekte und kaputte Eingaben
for (let i = 0; i < 6; i++) {
  const p = B.randomProject({}, seq(11 + i));
  assert.ok(p.layers.length >= 2 && p.layers.length <= B.MAX_LAYERS);
  ok(B.renderProject(p, cache).pcm, 'Zufall');
}
const junk = B.sanitizeProject({ bpm: 'x', bars: 3, end: 9, layers: [{ type: 'gibtsnicht', genes: [] }, { type: 'kick', genes: Array(32).fill(0.5) }, { type: 'metal', genes: Array(32).fill(0.5), steps: [1, 2], mode: 'quatsch' }], chain: [{ fx: 'nix' }, { fx: 'echo', v: { mix: 'a' } }] });
assert.equal(junk.bpm, 150); assert.equal(junk.bars, 1); assert.equal(junk.end, 2);
assert.equal(junk.layers.length, 1); assert.equal(junk.layers[0].steps.length, 16); assert.equal(junk.layers[0].type, 'metal'); assert.equal(junk.layers[0].mode, 'loop');
assert.deepEqual(junk.chain.map((m) => m.fx), ['echo']);
ok(B.renderProject(junk, cache).pcm, 'repariert');

// Muster: Schläge sitzen genau auf den gesetzten 16teln
{
  const p = B.newProject({ bpm: 150, bars: 1, end: 1, chain: [] });
  p.layers = [hit(p, { steps: [2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0] })];
  const { pcm } = B.renderProject(p, cache), step = pcm.length / 16, w = Math.round(RATE * 0.02);
  assert.ok(rms(pcm, 0, w) > 0.1 && rms(pcm, 8 * step, 8 * step + w) > 0.1, 'Schläge auf 1 und 3');
  assert.ok(rms(pcm, 4 * step - w, 4 * step + w) < rms(pcm, 0, w) * 0.2, 'nichts auf 2');
  // Akzent lauter als normal
  p.layers[0].steps = [2, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0];
  const y = B.renderProject(p, cache).pcm;
  assert.ok(rms(y, 0, w) > rms(y, 8 * step, 8 * step + w) * 1.3, 'Akzent lauter');
}
// Startposition: „Einmal“ ab Takt 2 → erster Takt still
{
  const p = B.newProject({ bpm: 150, bars: 2, end: 1, chain: [] });
  p.layers = [B.newLayer('acid', p, { style: 0, len: 1, mode: 'once', start: 16 })];
  const { pcm } = B.renderProject(p, cache), N = pcm.length;
  assert.ok(rms(pcm, 0, N / 2 - 200) < 1e-4 && rms(pcm, N / 2, N) > 0.05, 'Start in Takt 2');
  p.layers[0].mode = 'loop'; p.layers[0].start = 0;
  const l = B.renderProject(p, cache).pcm;
  assert.ok(rms(l, 0, N / 2) > 0.05 && rms(l, N / 2, N) > 0.05, 'Schleife füllt beide Takte');
}
// Stumm/Solo
{
  const p = base1();
  p.layers.forEach((l) => { l.mute = true; });
  assert.ok(rms(B.renderProject(p, cache).pcm) < 1e-6, 'alles stumm = still');
  p.layers[0].solo = true;
  assert.ok(rms(B.renderProject(p, cache).pcm) > 0.02, 'Solo schlägt Stumm');
}
// Zerhacker: geschlossene Schritte sind leise
{
  const p = B.newProject({ bpm: 150, bars: 1, end: 1, chain: [B.newMod('gate', { steps: [1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0], v: { depth: 1, len: 1, smooth: 0 } })] });
  p.layers = [B.newLayer('drone', p, { style: 0, len: 1 })];
  const { pcm } = B.renderProject(p, cache), q = pcm.length / 4;
  assert.ok(rms(pcm, q * 1.2, q * 1.9) < rms(pcm, q * 0.2, q * 0.9) * 0.1, 'Zerhacker schließt');
}
// Tape-Stopp und Hüllkurve: Ende leise · Rückwärts dreht · Loop ohne Fades nahtlos
{
  const base = () => { const p = B.newProject({ bpm: 150, bars: 2, end: 1, chain: [] }); p.layers = [B.newLayer('drone', p, { style: 0, len: 2 })]; return p; };
  const p = base(); p.chain = [B.newMod('stop', { o: { area: 2 } })];
  const x = B.renderProject(p, cache).pcm, N = x.length;
  assert.ok(rms(x, N * 0.97, N) < rms(x, 0, N * 0.3) * 0.3, 'Tape-Stopp endet leise');
  const e = base(); e.chain = [B.newMod('env', { v: { in: 0.5, out: 0 } })];
  const y = B.renderProject(e, cache).pcm;
  assert.ok(rms(y, 0, N * 0.05) < rms(y, N * 0.7, N * 0.9) * 0.3, 'Einblenden');
  const r = tpl('build').make({}); r.chain = [B.newMod('rev')];
  const z = B.renderProject(r, cache).pcm, M = z.length;
  assert.ok(rms(z, 0, M * 0.1) > rms(z, M * 0.6, M * 0.75), 'Build-up rückwärts: laut zuerst');
  const lp = tpl('alarm').make({}); lp.chain.push(B.newMod('verb', { v: { mix: 0.8 } }));
  const w = B.renderProject(lp, cache).pcm;
  assert.ok(Math.abs(w[0]) > 1e-4 || Math.abs(w[1]) > 1e-4, 'Loop: Hall läuft über die Naht (kein Fade-in auf 0)');
}
// Spur aus gewürfelter Variante übernimmt Gene, Art, Regler
{
  const p = B.newProject({});
  const recipe = { type: 'acid', genes: Array.from({ length: 32 }, (_, i) => (i * 0.037) % 1), params: { len: 2, style: 3, c: { res: 0.9 }, mel: 0.1, pitch: -2 } };
  const L = B.layerFromRecipe(recipe, p);
  assert.equal(L.style, 3); assert.equal(L.len, 2); assert.equal(L.c.res, 0.9); assert.equal(Math.round((L.v.src.pitch - 0.5) * 24), -2); assert.equal(L.v.src.mel, 0.1); assert.equal(L.mode, 'loop');
  const a = render(B.layerRecipe(L, { ...p, bpm: 150 })), b = render({ ...recipe, params: { ...recipe.params, bpm: 150, key: 9, era: 0 } });
  assert.equal(a.length, b.length);
}
// Jeder Typ lässt sich als Spur bauen
for (const T of FX_TYPES) {
  const p = B.newProject({ bars: 2, chain: [] });
  p.layers = [B.newLayer(T.id, p)];
  ok(B.renderProject(p, cache).pcm, T.id);
}
// Cache: zweiter Durchlauf deutlich schneller
{
  const p = tpl('alarm').make({}), c = new Map();
  let t = performance.now(); B.renderProject(p, c); const t1 = performance.now() - t;
  t = performance.now(); B.renderProject(p, c); const t2 = performance.now() - t;
  assert.ok(t2 < t1, 'Cache hilft');
}

// Ratsche, Chance, Swing
{
  const p = B.newProject({ bpm: 150, bars: 1, end: 1, chain: [] });
  p.layers = [hit(p, { genes: Array.from({ length: 32 }, (_, i) => (i * 0.137) % 1), steps: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })];
  const x = B.renderProject(p, cache).pcm, step = x.length / 16, w = Math.round(RATE * 0.012);
  p.layers[0].steps = [2, ...Array(15).fill(0)];
  const one = B.renderProject(p, cache).pcm;
  const corr = (y) => { // Ähnlichkeit des Stücks ab dem halben 16tel mit dem Anfang
    const a = Math.round(step / 2), n = Math.round(step / 2) - 50;
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < n; i++) { xy += y[i] * y[a + i]; xx += y[i] * y[i]; yy += y[a + i] * y[a + i]; }
    return xy / Math.sqrt(xx * yy + 1e-12);
  };
  assert.ok(corr(x) > 0.9 && corr(x) > corr(one) + 0.1, `Ratsche: Neueinsatz in der Mitte des 16tels (${corr(x).toFixed(2)} / ${corr(one).toFixed(2)})`);
  p.layers[0].steps = Array(16).fill(1); p.layers[0].chance = 0;
  assert.ok(rms(B.renderProject(p, cache).pcm) < 1e-6, 'Chance 0 = still');
  p.layers[0].chance = 0.5;
  const half = B.renderProject(p, cache).pcm;
  p.layers[0].chance = 1;
  const full = B.renderProject(p, cache).pcm;
  let df = 0; for (let i = 0; i < half.length; i++) df += Math.abs(half[i] - full[i]);
  assert.ok(rms(half) > 0.02 && df / half.length > 0.01, 'Chance 0,5: einige Schläge fallen aus');
  p.layers[0].chance = 0.5;
  assert.deepEqual(B.renderProject(p, new Map()).pcm, half, 'Chance: gleiches Ergebnis bei jedem Rendern');
  p.layers[0].chance = 1; p.layers[0].steps = [0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; p.layers[0].swing = 1;
  const sw = B.renderProject(p, cache).pcm;
  assert.ok(rms(sw, step, step + w) < rms(sw, step * 1.45, step * 1.45 + w), 'Swing schiebt den 2. Schritt nach hinten');
}
// Alte Projekte (tone statt Klangweg) werden übernommen
{
  const q = B.sanitizeProject({ v: 1, bars: 1, layers: [{ type: 'acid', genes: Array(32).fill(0.3), tone: { pitch: 3, bright: 0.9, mel: 0.1 }, steps: [3, 1, 2, 9, ...Array(12).fill(0)] }] });
  const L = q.layers[0];
  assert.equal(Math.round((L.v.src.pitch - 0.5) * 24), 3); assert.equal(L.v.src.bright, 0.9); assert.equal(L.v.dreck.kind, 1);
  assert.deepEqual(L.steps.slice(0, 4), [3, 1, 2, 3]); assert.equal(L.chance, 1);
}
// Jedes Modul verändert den Klang (gegenüber ohne Kette), Gruppen vollständig
{
  const base = () => { const p = B.newProject({ bpm: 150, bars: 2, end: 1, chain: [] }); p.layers = [B.newLayer('acid', p, { style: 0, len: 2 }), hit(p, { steps: B.PATTERNS[0].steps })]; return p; };
  const dry = B.renderProject(base(), cache).pcm;
  for (const d of B.MODS) {
    assert.ok(B.MOD_GROUPS.some(([g]) => g === d.g), `${d.id}: Gruppe`);
    const p = base(); p.chain = [d.id === 'rev' ? B.newMod('rev') : B.randomizeMod(B.newMod(d.id), seq(5))];
    const x = B.renderProject(p, cache).pcm;
    let df = 0; for (let i = 0; i < x.length; i++) df += Math.abs(x[i] - dry[i]);
    assert.ok(df / x.length > 0.003, `${d.id} ändert etwas (${(df / x.length).toFixed(4)})`);
  }
  assert.ok(B.MODS.length >= 35);
  const p = base(); p.chain = Array.from({ length: 20 }, () => B.newMod('echo'));
  assert.equal(B.sanitizeProject(p).chain.length, B.MAX_MODS);
}
// Spur mit eigenem Klangweg klingt anders
{
  const p = B.newProject({ bars: 1, chain: [] });
  p.layers = [B.newLayer('siren', p, { style: 0 })];
  const a = B.renderProject(p, cache).pcm;
  p.layers[0].v.filter = { ...p.layers[0].v.filter, type: 6, freq: 0.2, res: 0.8 };
  const b = B.renderProject(p, cache).pcm;
  let df = 0; for (let i = 0; i < a.length; i++) df += Math.abs(a[i] - b[i]);
  assert.ok(df / a.length > 0.02, 'Klangweg der Spur wirkt');
}
console.log('fxbuild tests ok');

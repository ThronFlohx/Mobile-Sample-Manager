// Tests für den Tekk-Komponisten (melotheory.js, komponist.js, produzent.js, melosynth.js, melorender.js)
import assert from 'node:assert/strict';
import * as T from '../js/melotheory.js';
import * as K from '../js/komponist.js';
import * as P from '../js/produzent.js';
import * as M from '../js/melosynth.js';
import * as MR from '../js/melorender.js';

const finite = (x, what) => { for (const v of x) assert.ok(Number.isFinite(v), `${what}: NaN`); };
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const pc = (m) => ((m % 12) + 12) % 12;
const RATE = M.RATE;
const clone = (o) => JSON.parse(JSON.stringify(o));
const stable = (d, what) => assert.deepEqual(T.sanitize(clone(d), M.PRESET_IDS), T.sanitize(T.sanitize(clone(d), M.PRESET_IDS), M.PRESET_IDS), what);
const validNotes = (d, what) => {
  const N = d.bars * T.SPB;
  for (const r of T.ROLE_IDS) for (const n of d.tracks[r].notes) {
    assert.ok(n.s >= 0 && n.s < N && n.l >= 1 && n.s + n.l <= N, `${what} ${r}: Länge ${JSON.stringify(n)}`);
    assert.ok(n.m >= 24 && n.m <= 108 && n.v > 0 && n.v <= 1 && n.fx >= 0 && n.fx <= 9, `${what} ${r}: Ton ${JSON.stringify(n)}`);
  }
};

// ---------------------------------------------------------------- Grundlagen
assert.equal(T.noteName(60), 'C4'); assert.equal(T.noteName(71), 'H4');
for (let r = 0; r < 12; r++) { const t = T.tonicOf(r); assert.ok(t >= 55 && t <= 66); assert.equal(pc(t), r); }
for (const s of T.SCALES) { assert.ok(s.iv.includes(0)); assert.ok(T.inScale(T.tonicOf(3), 3, s.id)); }
assert.equal(T.SCALES[0].id, 'phryg', 'dunkle Skalen zuerst');
assert.ok(!T.SCALES.some((s) => ['dur', 'pdur'].includes(s.id)), 'keine Dur-Kinderlied-Skalen');
for (const k of T.KICK_PATS) for (let b = 0; b < 8; b++) for (const x of k.f(b)) assert.ok(x >= 0 && x < 16, k.id);
{
  const d = T.defaultDesign();
  assert.deepEqual(T.ROLE_IDS, ['lead', 'konter', 'stab', 'bass', 'fx', 'perc']);
  T.setKickPat(d, 'halb'); assert.deepEqual(d.kick.steps[3], [0, 4]);
  const z = T.kickZone(d); assert.ok(z.has(0) && z.has(7) && !z.has(8));
  // Pitch-Kurve pro Spur
  T.pbPreset(d, 'lead', [1], 'sturz');
  assert.equal(d.tracks.lead.pb.length, 8 * 16 * T.PBR);
  assert.equal(T.pbAt(d.tracks.lead, 5), 0); assert.ok(T.pbAt(d.tracks.lead, 31.75) < -20);
  T.drawPb(d, 'konter', 0, 4, 12, 4); assert.ok(Math.abs(T.pbAt(d.tracks.konter, 6) - 4) < 0.2);
  T.pbClear(d, 'lead', [1]); assert.deepEqual(d.tracks.lead.pb, []);
  // sanitize: Grenzen und Unsinn
  const s = T.sanitize({ bars: 3, bpm: 999, tracks: { lead: { src: { inst: 'gibtsnicht', type: 'quatsch' }, notes: [{ s: 0, l: 2, m: 60, fx: 42 }, { s: 999, l: 1, m: 60 }] } } }, M.PRESET_IDS);
  assert.equal(s.bars, 8); assert.equal(s.bpm, 230); assert.equal(s.tracks.lead.src.inst, 'screech'); assert.equal(s.tracks.lead.src.type, 'synth');
  assert.equal(s.tracks.lead.notes.length, 1); assert.equal(s.tracks.lead.notes[0].fx, 9);
  // einstimmig: keine Überlappungen, mehrstimmig: Akkorde erlaubt
  assert.deepEqual(T.fixOverlaps([{ s: 0, l: 8, m: 60 }, { s: 4, l: 2, m: 62 }]).map((n) => n.l), [4, 2]);
  assert.equal(T.fixOverlaps([{ s: 0, l: 4, m: 60 }, { s: 0, l: 4, m: 63 }, { s: 0, l: 4, m: 63 }], true).length, 2);
}

// ---------------------------------------------------------------- Komponist: Vision, Plan, Musik
assert.ok(K.THEMES.length >= 12);
const ids = new Set(M.PRESET_IDS);
for (const th of K.THEMES) {
  for (const [r, list] of Object.entries(th.sounds)) for (const i of list) assert.ok(ids.has(i), `${th.id}/${r}: Klang ${i} fehlt`);
  for (const [s] of th.scales) assert.ok(T.SCALES.some((x) => x.id === s), th.id + ': ' + s);
  for (const [a] of th.arcs) assert.ok(K.ARCS[a], th.id + ': Bogen ' + a);
  for (const [k] of th.inter) assert.ok(T.KICK_PATS.some((x) => x.id === k), th.id + ': Kick ' + k);
  for (const id of th.pbs) assert.ok(T.PB_PRESETS.some((p) => p.id === id), th.id + ': ' + id);
  for (const c of Object.keys(th.cells)) assert.ok(K.CELLS[c], th.id + ': Zelle ' + c);
}
const runs = (ns, root, scale) => { let mx = 0, run = 0, dir = 0; for (let i = 1; i < ns.length; i++) { const iv = ns[i].m - ns[i - 1].m, a = Math.abs(iv); if ((a === 1 || a === 2) && T.inScale(ns[i].m, root, scale) && Math.sign(iv) === dir) run++; else { run = a === 1 || a === 2 ? 1 : 0; dir = Math.sign(iv); } mx = Math.max(mx, run); } return mx + 1; };
const motifs = new Set();
let outOfScale = 0, total = 0, pitched = 0, longRuns = 0, bars = 0;
for (const th of K.THEMES) {
  for (const seed of [1, 7, 23]) {
    const r = K.compose(T.defaultDesign(), { theme: th.id, seed, bars: 8 });
    const d = r.d, what = `${th.id}/${seed}`;
    assert.equal(d.vision.theme, th.id); assert.equal(d.plan.length, 8); assert.ok(d.motif.A.length, what + ': Motiv');
    assert.ok(d.tracks.lead.notes.length >= 8, what + ': Lead hat Töne');
    assert.ok(r.critique.score > 0.4 && r.critique.score <= 1, what + ': Kritik ' + r.critique.score);
    validNotes(d, what); stable(d, what);
    const D = K.describe(d, r.critique); assert.ok(D.title && D.text.length > 60, what + ': Konzept erklärt');
    motifs.add(JSON.stringify(d.motif.A.map((n) => [n.o, n.iv])));
    for (const n of d.tracks.lead.notes) { total++; if (!T.inScale(n.m, d.root, d.scale)) outOfScale++; if (n.fx || n.sl) pitched++; }
    if (T.hasPb(d.tracks.lead)) pitched += 4;
    for (let b = 0; b < 8; b++) { bars++; if (runs(T.barNotes(d.tracks.lead, b), d.root, d.scale) >= 5) longRuns++; }
    // reproduzierbar
    if (seed === 1) assert.deepEqual(K.compose(T.defaultDesign(), { theme: th.id, seed, bars: 8 }).d, d, what + ': gleicher Seed, gleiches Ergebnis');
  }
}
assert.ok(motifs.size === K.THEMES.length * 3, 'jedes Konzept hat ein eigenes Motiv');
assert.ok(outOfScale / total > 0.08, `tonartfremde Töne: ${outOfScale}/${total}`);
assert.ok(pitched / total > 0.12, `Pitch-Bewegung: ${pitched}/${total}`);
assert.ok(longRuns / bars < 0.06, `brave Tonleiterläufe: ${longRuns}/${bars}`);
// Kick-Melo-Wechselspiel: im Wahnsinn weicht die Melo der Kick aus
{
  let on = 0, all = 0;
  for (const seed of [2, 3, 4, 5]) {
    const d = K.compose(T.defaultDesign(), { theme: 'wahnsinn', seed }).d;
    const hits = new Set(T.kickHits(d));
    for (const n of d.tracks.lead.notes) { all++; if (hits.has(n.s)) on++; }
  }
  assert.ok(on / all < 0.2, `Wahnsinn: Töne auf der Kick ${on}/${all}`);
}
// Bögen: Treppe und späte Explosion werden zum Ende intensiver
{
  let up = 0, n = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const d = K.compose(T.defaultDesign(), { theme: 'exzess', seed }).d;
    if (d.vision.arc !== 'treppe' && d.vision.arc !== 'spaet') continue;
    n++;
    const A = K.analyze(d).bars, a = (A[0].intensity + A[1].intensity) / 2, b = (A[6].intensity + A[7].intensity) / 2;
    if (b > a) up++;
  }
  assert.ok(n >= 2 && up / n >= 0.7, `Steigerung: ${up}/${n}`);
}
// Gezielt neu: nur die gewählten Takte ändern sich
{
  const d = K.compose(T.defaultDesign(), { theme: 'wut', seed: 9 }).d;
  const r = K.recompose(d, { bars: [5], roles: ['lead'], seed: 4, reroll: true });
  for (const b of [0, 1, 2, 3, 4, 6, 7]) assert.deepEqual(T.barNotes(r.d.tracks.lead, b), T.barNotes(d.tracks.lead, b), `Takt ${b + 1} bleibt`);
  assert.deepEqual(r.d.tracks.stab.notes, d.tracks.stab.notes, 'andere Spuren bleiben');
  const one = K.regenNote(d, 'lead', d.tracks.lead.notes[3].s, 2);
  const diff = one.tracks.lead.notes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(d.tracks.lead.notes[i]));
  assert.ok(diff.length <= 1, 'ein Ton neu');
  // Grundidee behalten, andere Melodie: Rhythmus des Motivs bleibt
  const m = K.recompose(d, { newMotif: 'pitch', seed: 3 });
  assert.deepEqual(m.d.motif.A.map((n) => n.o), d.motif.A.map((n) => n.o));
  assert.notDeepEqual(m.d.motif.A.map((n) => n.iv), d.motif.A.map((n) => n.iv));
  // Pattern ohne Konzept (von Hand gebaut): Konzept wird abgeleitet
  const h = T.defaultDesign(); h.tracks.lead.notes = [{ s: 0, l: 2, m: 60, v: 0.9, sl: false, fx: 0 }, { s: 6, l: 1, m: 61, v: 0.8, sl: false, fx: 0 }, { s: 10, l: 2, m: 66, v: 0.8, sl: false, fx: 4 }];
  const hh = K.recompose(h, { bars: [1, 2, 3], seed: 1 }).d;
  assert.ok(hh.vision && hh.plan && hh.motif); assert.deepEqual(T.barNotes(hh.tracks.lead, 0), h.tracks.lead.notes);
  assert.ok(T.barNotes(hh.tracks.lead, 2).length, 'abgeleitetes Motiv wird weiterentwickelt');
}
// Lernen
{
  let p = K.newPrefs();
  assert.equal(K.tasteLines(p).length, 1);
  const d = K.compose(T.defaultDesign(), { theme: 'horror', seed: 2 }).d;
  for (let i = 0; i < 3; i++) p = K.learn(p, d, 2);
  p = K.learn(p, K.compose(T.defaultDesign(), { theme: 'euphorie', seed: 2 }).d, -1);
  assert.ok(p.themes.horror > 5 && p.themes.euphorie < 0);
  assert.ok(K.tasteLines(p).some((l) => l.includes('Horror')));
  let horror = 0;
  for (let s = 1; s <= 40; s++) if (K.makeVision({ seed: s, prefs: p, risk: 0.2 }).theme === 'horror') horror++;
  assert.ok(horror >= 8, `Vorliebe wirkt: ${horror}/40`);
  assert.ok(K.prefTerm(p, K.analyze(d).total) > -0.05);
}

// ---------------------------------------------------------------- Produzent: Ansagen
{
  const pb = (s, n = 8) => P.parseBars(P.norm(s), n);
  assert.deepEqual(pb('Ab Takt 5 soll es eskalieren'), [4, 5, 6, 7]);
  assert.deepEqual(pb('takt 3 bis 6'), [2, 3, 4, 5]);
  assert.deepEqual(pb('die letzten zwei Takte'), [6, 7]);
  assert.deepEqual(pb('im dritten Takt'), [2]);
  assert.deepEqual(pb('zweite Hälfte'), [4, 5, 6, 7]);
  assert.deepEqual(pb('am Ende'), [6, 7]);
  assert.equal(pb('mach es böser'), null);
  const d0 = K.compose(T.defaultDesign(), { theme: 'euphorie', seed: 5 }).d;
  const c = (t, d = d0) => P.command(d, t, { seed: 3 });
  let r = c('Mach das deutlich boshafter');
  assert.deepEqual(r.matched, ['boese']); assert.ok(r.d.vision.tgt.diss > d0.vision.tgt.diss); assert.notEqual(r.d.scale, d0.scale);
  r = c('Ab Takt 5 soll es komplett eskalieren');
  assert.ok(r.d.plan.slice(4).every((p) => p.role === 'eskalation'));
  for (const b of [0, 1, 2]) assert.deepEqual(T.barNotes(r.d.tracks.lead, b), T.barNotes(d0.tracks.lead, b), 'vorne bleibt');
  r = c('Mehr quietschende Töne und weniger klassische Harmonie');
  assert.deepEqual(r.matched.sort(), ['harmonie', 'quietsch']);
  assert.ok(r.d.vision.tgt.squeak > d0.vision.tgt.squeak && r.d.vision.tgt.diss > d0.vision.tgt.diss);
  r = c('Behalte die Grundidee, entwickle aber eine völlig andere Melodie');
  assert.deepEqual(r.d.motif.A.map((n) => n.o), d0.motif.A.map((n) => n.o));
  r = c('Überrasch mich mit etwas, worauf ich selbst nicht gekommen wäre');
  assert.equal(r.action, 'compose'); assert.notEqual(r.d.vision.theme, d0.vision.theme);
  assert.equal(c('rückgängig').action, 'undo');
  assert.equal(c('blabla').action, 'none');
  assert.equal(c('was hast du dir dabei gedacht?').action, 'explain');
  r = c('ohne bass, konter aus'); assert.ok(!r.d.tracks.bass.on && !r.d.tracks.konter.on);
  r = c('tempo 200'); assert.equal(r.d.bpm, 200);
  r = c('in fis phrygisch'); assert.equal(r.d.root, 6); assert.equal(r.d.scale, 'phryg');
  r = c('mach es 16 takte lang'); assert.equal(r.d.bars, 16); assert.equal(r.d.plan.length, 16);
  r = c('halbes pattern'); assert.ok(r.d.kick.steps.every((s) => JSON.stringify(s) === '[0,4]'));
  r = c('Break vor dem Ende'); assert.equal(r.d.plan[6].role, 'break');
  r = c('das ist langweilig'); assert.equal(r.reward, -1);
  for (const s of P.SUGGESTIONS) { const x = c(s); assert.notEqual(x.action, 'none', s); if (x.action !== 'undo') { validNotes(x.d, s); stable(x.d, s); } }
}

// ---------------------------------------------------------------- MIDI
{
  const d = K.compose(T.defaultDesign(), { theme: 'absturz', seed: 3 }).d;
  for (const r of T.ROLE_IDS) d.tracks[r].on = true;
  const mid = T.projectMidi(d);
  assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
  assert.equal(mid[9], 1, 'Typ 1');
  let tracks = 0, bends = 0;
  for (let i = 0; i < mid.length - 4; i++) { if (mid[i] === 0x4d && mid[i + 1] === 0x54 && mid[i + 2] === 0x72 && mid[i + 3] === 0x6b) tracks++; if ((mid[i] & 0xf0) === 0xe0 && mid[i + 1] < 128 && mid[i + 2] < 128) bends++; }
  assert.ok(tracks >= 8, `Spuren: ${tracks}`); assert.ok(bends > 20, 'Pitchbend für Effekte und Kurven');
}

// ---------------------------------------------------------------- Klang
assert.ok(M.PRESETS.length >= 85, 'genug Klänge');
assert.equal(new Set(M.PRESET_IDS).size, M.PRESETS.length);
for (const p of M.PRESETS) assert.ok(M.CATS.some((c) => c[0] === p.cat), p.id);
for (const id of ['mickey', 'schlumpf', 'quietscheente', 'luftballon', 'kazoo', 'troete', 'jodler', 'glockenspiel', 'spieluhr', 'akkordeon', 'tuba', 'blockfloete']) assert.ok(!ids.has(id), 'raus: ' + id);
assert.ok(M.PRESETS.filter((p) => p.cat === 'perc').length >= 6);
/** Grundfrequenz per normierter Autokorrelation */
function f0(x, from, len) {
  const s = x.subarray(from, from + len), rs = [];
  for (let lag = 20; lag < 1200; lag++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let i = 0; i + lag < s.length; i++) { c += s[i] * s[i + lag]; e1 += s[i] * s[i]; e2 += s[i + lag] * s[i + lag]; }
    rs[lag] = c / Math.sqrt(e1 * e2 + 1e-12);
  }
  const mx = Math.max(...rs.filter(Number.isFinite));
  for (let lag = 21; lag < 1199; lag++) {
    if (rs[lag] >= 0.92 * mx && rs[lag] >= rs[lag - 1] && rs[lag] >= rs[lag + 1]) {
      const a = rs[lag - 1], b = rs[lag], c = rs[lag + 1], dl = (a - c) / (2 * (a - 2 * b + c) || 1);
      return RATE / (lag + dl);
    }
  }
  return 0;
}
const notes = [];
for (let b = 0; b < 2; b++) for (let k = 0; k < 4; k++) notes.push({ s: b * 16 + k * 4, l: 3, m: 62 + (k % 2) * 5, v: 0.8, sl: k === 1, fx: k === 2 ? 3 : k === 3 ? 6 : 0 });
const neutral = { oct: 0, bright: 0.5, len: 1, drive: 0.5, echo: 0, rev: 0 };
for (const p of M.PRESETS) {
  const x = M.render(notes, p.id, { bpm: 175, steps: 32 });
  finite(x, p.id);
  assert.ok(Math.abs(peak(x) - 0.891) < 0.01, `${p.id}: Pegel ${peak(x)}`);
  assert.equal(x.length, Math.round(32 * (60 / 175 / 4) * RATE));
}
const plain = M.PRESETS.filter((p) => p.cat !== 'perc' && !p.siren && !p.trill && !p.flick && !p.chaos && !(p.ring && p.ring[0] < 1) && !(p.pitch && Math.abs(p.pitch[0]) > 2) && !p.osc?.some((o) => o.st) && p.eng !== 'ks');
assert.ok(plain.length > 40);
for (const p of plain) {
  const y = M.render([{ s: 0, l: 16, m: 69, v: 0.9 }], p.id, { bpm: 120, steps: 16, wrap: false, tweaks: neutral });
  const want = 440 * Math.pow(2, p.oct || 0), got = f0(y, Math.round(RATE * 0.2), 6000);
  const cents = 1200 * Math.log2(got / want), err = cents - 1200 * Math.round(cents / 1200);
  assert.ok(Math.abs(err) < 35, `${p.id}: ${got.toFixed(1)} Hz statt ${want} (${err.toFixed(0)} ct)`);
}
{
  // Pitch-Kurve im Klang: eine Oktave hoch gebogen → doppelte Frequenz
  const pb = new Array(16 * T.PBR).fill(12);
  const y = M.render([{ s: 0, l: 16, m: 69, v: 0.9 }], 'sinus', { bpm: 120, steps: 16, wrap: false, tweaks: neutral, pb });
  const got = f0(y, Math.round(RATE * 0.2), 6000), want = 880 * Math.pow(2, M.presetById('sinus').oct || 0);
  assert.ok(Math.abs(1200 * Math.log2(got / want)) < 35, `Pitch-Kurve: ${got.toFixed(1)} Hz`);
}
{
  // Sampler: eine Quelle auf A4 spielt eine Oktave höher, wenn die Note eine Oktave höher liegt
  const src = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE));
  const y = M.renderSampler([{ s: 0, l: 16, m: 81, v: 0.9 }], src, { bpm: 120, steps: 16, base: 69, wrap: false, tweaks: neutral });
  finite(y, 'Sampler'); assert.ok(Math.abs(peak(y) - 0.891) < 0.01);
  const got = f0(y, Math.round(RATE * 0.1), 6000);
  assert.ok(Math.abs(1200 * Math.log2(got / 880)) < 25, `Sampler: ${got.toFixed(1)} Hz statt 880`);
  const y2 = M.renderSampler([{ s: 0, l: 16, m: 69, v: 0.9 }], src, { bpm: 120, steps: 16, base: 69, wrap: false, tweaks: neutral, pb: new Array(64).fill(-12) });
  assert.ok(Math.abs(1200 * Math.log2(f0(y2, Math.round(RATE * 0.1), 6000) / 220)) < 25, 'Sampler folgt der Pitch-Kurve');
}
{
  // Alle Spuren rendern: Synth, FX-Ton, Kick-Top, Bibliotheks-Sample
  const d = K.compose(T.defaultDesign(), { theme: 'wahnsinn', seed: 4, bars: 2 }).d;
  for (const r of T.ROLE_IDS) d.tracks[r].on = true;
  d.tracks.lead.src = { ...d.tracks.lead.src, type: 'fx', fx: { type: 'acid', style: 0, seed: 3 }, base: 48 };
  d.tracks.konter.src = { ...d.tracks.konter.src, type: 'kicktop', base: 36 };
  d.tracks.fx.src = { ...d.tracks.fx.src, type: 'lib', lib: { uid: 'x', name: 'x' }, base: 60 };
  MR.setLib('x', Float32Array.from({ length: RATE / 2 }, (_, i) => Math.sin((i * 2 * Math.PI * 261.6) / RATE)));
  const o = MR.renderAll(d, null), L = Math.round(2 * 16 * (60 / d.bpm / 4) * RATE);
  for (const k of [...T.ROLE_IDS, 'kick', 'melo', 'mix']) { assert.ok(o[k], k); assert.equal(o[k].length, L, k); finite(o[k], k); }
  assert.ok(peak(o.mix) <= 0.892 && peak(o.lead) > 0.5);
  finite(MR.previewNote(60, d.tracks.lead, 190, null), 'Vorhören FX-Ton');
}
{
  const g = M.renderGuide(null, { bpm: 175, bars: 2, root: 7 });
  assert.equal(g.length, Math.round((60 / 175 / 4) * RATE * 16 * 2)); finite(g, 'Kick');
  const beat = Math.round((60 / 175) * RATE);
  const e = (a) => { let s = 0; for (let i = a; i < a + 400; i++) s += g[i] * g[i]; return s; };
  assert.ok(e(beat) > 50 * e(Math.round(beat * 0.97)), 'Kick auf dem Schlag');
}
console.log('melo: ok');

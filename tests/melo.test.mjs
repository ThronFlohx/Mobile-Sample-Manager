// Tests für den Melo-Builder (melotheory.js, melosynth.js)
import assert from 'node:assert/strict';
import * as T from '../js/melotheory.js';
import * as M from '../js/melosynth.js';

const finite = (x, what) => { for (const v of x) assert.ok(Number.isFinite(v), `${what}: NaN`); };
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const pc = (m) => ((m % 12) + 12) % 12;

// ---------------------------------------------------------------- Tonleitern & Stufen
for (const s of T.SCALES) {
  for (let root = 0; root < 12; root++) {
    for (let k = -10; k <= 20; k++) {
      const m = T.degToMidi(k, root, s.id), r = T.midiToDeg(m, root, s.id);
      assert.equal(r.k, k, `${s.id} ${root} Stufe ${k}`); assert.equal(r.off, 0);
      assert.ok(T.inScale(m, root, s.id));
    }
  }
}
assert.equal(T.noteName(60), 'C4'); assert.equal(T.noteName(71), 'H4');
for (let r = 0; r < 12; r++) { const b = T.baseOf(r); assert.ok(b >= 57 && b <= 68); assert.equal(pc(b), r); }

// ---------------------------------------------------------------- Akkorde
assert.deepEqual(T.chordMidi(0, 0, 'dur').map(pc), [0, 4, 7]);
assert.equal(T.chordName(0, 0, 'dur'), 'C'); assert.equal(T.chordName(5, 0, 'dur'), 'Am'); assert.equal(T.chordName(6, 0, 'dur'), 'H°');
assert.equal(T.chordName(0, 9, 'moll'), 'Am'); assert.equal(T.chordName(4, 9, 'harm'), 'E');
assert.equal(T.chordName(3, 0, 'pdur'), 'F'); // Pentatonik nimmt die Akkorde der Dur-Tonleiter
assert.deepEqual(T.spreadProg([0, 5, 2, 6], 8), [0, 0, 5, 5, 2, 2, 6, 6]);
assert.deepEqual(T.spreadProg([0, 5, 2, 6], 2), [0, 5]);
for (const s of T.SCALES) assert.ok(T.progsFor(s.id).length >= 5, s.id);

// ---------------------------------------------------------------- Richtungen
const ids = new Set(M.PRESET_IDS);
assert.ok(T.STYLES.length >= 18);
assert.ok(T.STYLES.filter((s) => s.grp === 'fasching').length >= 8);
for (const s of T.STYLES) {
  for (const i of [s.lead, s.stab.inst, s.bass.inst, s.arp.inst]) assert.ok(ids.has(i), `${s.id}: Instrument ${i} fehlt`);
  for (const r of s.rhythms) assert.ok(T.RHYTHMS.some((x) => x.id === r), `${s.id}: Rhythmus ${r}`);
  assert.ok(T.progsFor(s.scale).some((p) => p.id === s.prog), `${s.id}: Akkordfolge passt nicht zur Tonleiter`);
  const d = T.applyStyle(T.defaultDesign(), s.id);
  assert.equal(d.bpm, s.bpm); assert.equal(d.scale, s.scale); assert.equal(d.chords.length, d.bars);
}
for (const r of T.RHYTHMS) for (const [s, l] of r.p) assert.ok(s >= 0 && s + l <= 16, r.id);

// ---------------------------------------------------------------- Entwurf, Werkzeuge, Ideen
let d = T.applyStyle(T.defaultDesign(), 'polka');
d = T.startIdea(d, 5);
assert.ok(d.lead.notes.length >= 8, 'Startidee hat Töne');
for (let b = 0; b < d.bars; b++) assert.ok(T.barNotes(d, b).length, `Takt ${b + 1} leer`);
const noOverlap = (dd) => { const ns = dd.lead.notes; for (let i = 1; i < ns.length; i++) assert.ok(ns[i - 1].s + ns[i - 1].l <= ns[i].s, 'Überlappung'); };
noOverlap(d);
assert.ok(d.lead.notes.every((n) => T.inScale(n.m, d.root, d.scale)), 'Startidee bleibt in der Tonleiter');
// Schluss auf dem Akkord-Grundton
{ const last = d.lead.notes[d.lead.notes.length - 1]; assert.equal(pc(last.m), pc(T.chordMidi(d.chords[d.bars - 1], d.root, d.scale)[0])); }
// Sanitize hält, was es bekommt
assert.deepEqual(T.sanitize(JSON.parse(JSON.stringify(d)), M.PRESET_IDS), d);
assert.equal(T.sanitize({ bars: 3, bpm: 999, lead: { inst: 'gibtsnicht' } }, M.PRESET_IDS).bars, 4);
assert.equal(T.sanitize({ bpm: 999 }).bpm, 220);
assert.equal(T.sanitize({ lead: { inst: 'gibtsnicht' } }, M.PRESET_IDS).lead.inst, 'quietsch');
for (const t of ['up', 'down', 'octup', 'octdown', 'mirror', 'reverse', 'double', 'half', 'chords', 'end', 'trill', 'accent', 'clear']) {
  const a = T.tool(d, t, 1), b = T.tool(d, t, -1);
  noOverlap(a); noOverlap(b);
  assert.deepEqual(T.barNotes(a, 0), T.barNotes(d, 0), `${t}: anderer Takt unverändert`);
}
{ // hoch + runter = unverändert
  const a = T.tool(T.tool(d, 'up', -1), 'down', -1);
  assert.deepEqual(a.lead.notes.map((n) => n.m), d.lead.notes.map((n) => n.m));
}
{ // Auf Akkorde: Töne auf den Schlägen sind Akkordtöne
  const a = T.tool(d, 'chords', -1);
  for (const n of a.lead.notes) if (n.s % 4 === 0) assert.ok(T.chordPcs(a.chords[Math.floor(n.s / 16)], a.root, a.scale).has(pc(n.m)));
}
{ // Kopieren folgt den Akkorden
  const a = T.copyBar(d, 0, 1, false);
  assert.deepEqual(T.barNotes(a, 1).map((n) => [n.s - 16, n.m]), T.barNotes(d, 0).map((n) => [n.s, n.m]));
}
{ // Rhythmus auf einen leeren Takt
  const e = T.tool(d, 'clear', 2), a = T.tool(e, 'rhythm', 2, 'huepfer');
  assert.deepEqual(T.barNotes(a, 2).map((n) => n.s - 32), [0, 3, 6, 8, 11, 14]);
}
{ const ii = T.ideas(d, 2, 3); assert.equal(ii.length, 3); for (const it of ii) { noOverlap(it.d); assert.deepEqual(T.barNotes(it.d, 0), T.barNotes(d, 0)); } }
{ // Kontur von tief nach hoch: steigende Töne in der Tonleiter
  const e = T.tool(d, 'clear', -1);
  const a = T.contourToNotes(e, [{ x: 0, y: 57 }, { x: 16, y: 77 }], 'achtel');
  const ms = T.barNotes(a, 0).map((n) => n.m);
  assert.equal(ms.length, 8);
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i] >= ms[i - 1], 'Kontur steigt');
  assert.ok(ms.every((m) => T.inScale(m, a.root, a.scale)));
}
{ // Tonart wechseln nimmt die Melodie mit (Stufen bleiben)
  const r = T.remapScale(d.lead.notes, d.root, d.scale, 9, 'moll');
  r.forEach((n, i) => assert.equal(T.midiToDeg(n.m, 9, 'moll').k, T.midiToDeg(d.lead.notes[i].m, d.root, d.scale).k));
}
{ // Länge ändern: wiederholen und kürzen
  const a = T.setBars(JSON.parse(JSON.stringify(d)), 8);
  assert.equal(a.chords.length, 8); assert.deepEqual(T.barNotes(a, 4).map((n) => [n.s - 64, n.m]), T.barNotes(d, 0).map((n) => [n.s, n.m]));
  const b = T.setBars(JSON.parse(JSON.stringify(d)), 1);
  assert.ok(b.lead.notes.every((n) => n.s + n.l <= 16));
}

// ---------------------------------------------------------------- Begleitung
{
  const st = T.stabNotes(d), ba = T.bassNotes(d), ar = T.arpNotes({ ...d, arp: { ...d.arp, on: true } });
  for (const n of st) assert.ok(T.chordPcs(d.chords[Math.floor(n.s / 16)], d.root, d.scale).has(pc(n.m)), 'Stab-Ton im Akkord');
  for (const n of ba) { assert.ok(n.m >= 36 && n.m < 60); assert.ok(T.chordPcs(d.chords[Math.floor(n.s / 16)], d.root, d.scale).has(pc(n.m))); }
  for (const n of ar) assert.ok(T.chordPcs(d.chords[Math.floor(n.s / 16)], d.root, d.scale).has(pc(n.m)));
  assert.ok(st.length && ba.length && ar.length);
}
assert.ok(T.checks(d).length >= 2);
assert.equal(T.checks(T.tool(d, 'clear', -1))[0][0], 'info');

// ---------------------------------------------------------------- MIDI
{
  const mid = T.toMidi([{ name: 'Lead', notes: d.lead.notes, ch: 0 }, { name: 'Bass', notes: T.bassNotes(d), ch: 2 }], 175);
  assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
  assert.equal(mid[11], 3); // Tempo-Spur + 2 Spuren
  let i = 14, tracks = 0;
  while (i < mid.length) { assert.equal(String.fromCharCode(...mid.slice(i, i + 4)), 'MTrk'); const len = (mid[i + 4] << 24) | (mid[i + 5] << 16) | (mid[i + 6] << 8) | mid[i + 7]; i += 8 + len; tracks++; }
  assert.equal(i, mid.length); assert.equal(tracks, 3);
}

// ---------------------------------------------------------------- Klang
assert.ok(M.PRESETS.length >= 100, 'mindestens 100 Instrumente');
assert.equal(new Set(M.PRESET_IDS).size, M.PRESETS.length);
assert.ok(M.PRESETS.filter((p) => p.cat === 'fasching').length >= 20);
for (const p of M.PRESETS) assert.ok(M.CATS.some((c) => c[0] === p.cat), p.id);
const RATE = M.RATE;
/** Grundfrequenz per normierter Autokorrelation */
function f0(x, from, len) {
  const s = x.subarray(from, from + len), rs = [];
  for (let lag = 20; lag < 1200; lag++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let i = 0; i + lag < s.length; i++) { c += s[i] * s[i + lag]; e1 += s[i] * s[i]; e2 += s[i + lag] * s[i + lag]; }
    rs[lag] = c / Math.sqrt(e1 * e2 + 1e-12);
  }
  const mx = Math.max(...rs.filter(Number.isFinite));
  // erstes lokales Maximum nahe am Bestwert, parabolisch verfeinert
  for (let lag = 21; lag < 1199; lag++) {
    if (rs[lag] >= 0.92 * mx && rs[lag] >= rs[lag - 1] && rs[lag] >= rs[lag + 1]) {
      const a = rs[lag - 1], b = rs[lag], c = rs[lag + 1], dl = (a - c) / (2 * (a - 2 * b + c) || 1);
      return RATE / (lag + dl);
    }
  }
  return 0;
}
const notes = [];
for (let b = 0; b < 2; b++) for (let k = 0; k < 4; k++) notes.push({ s: b * 16 + k * 4, l: 3, m: 62 + (k % 2) * 5, v: 0.8, sl: k === 1, fx: k === 2 ? 3 : 0 });
const neutral = { oct: 0, bright: 0.5, len: 1, drive: 0.5, echo: 0, rev: 0 };
// Instrumente ohne Tonhöhen-Spielereien müssen sauber gestimmt sein
const plain = M.PRESETS.filter((p) => !p.siren && !p.trill && !p.flick && !p.chaos && !(p.ring && p.ring[0] < 1) && !(p.pitch && Math.abs(p.pitch[0]) > 2) && !p.osc?.some((o) => o.st) && p.eng !== 'ks');
assert.ok(plain.length > 70);
for (const p of M.PRESETS) {
  const x = M.render(notes, p.id, { bpm: 175, steps: 32 });
  finite(x, p.id);
  assert.ok(Math.abs(peak(x) - 0.891) < 0.01, `${p.id}: Pegel ${peak(x)}`);
  assert.equal(x.length, Math.round(32 * (60 / 175 / 4) * RATE));
}
for (const p of plain) {
  const y = M.render([{ s: 0, l: 16, m: 69, v: 0.9 }], p.id, { bpm: 120, steps: 16, wrap: false, tweaks: neutral });
  const want = 440 * Math.pow(2, p.oct || 0), got = f0(y, Math.round(RATE * 0.2), 6000);
  const cents = 1200 * Math.log2(got / want), err = cents - 1200 * Math.round(cents / 1200);
  assert.ok(Math.abs(err) < 35, `${p.id}: ${got.toFixed(1)} Hz statt ${want} (${err.toFixed(0)} ct)`);
}
// Einzelton, Führungs-Kick, Mix
{
  const n = M.renderNote(60, 'quietsch'); finite(n, 'Einzelton'); assert.ok(n.length > RATE * 0.1);
  const g = M.renderGuide(null, { bpm: 175, bars: 2, root: 7 });
  assert.equal(g.length, Math.round((60 / 175 / 4) * RATE * 16 * 2)); finite(g, 'Kick');
  const beat = Math.round((60 / 175) * RATE);
  const e = (a) => { let s = 0; for (let i = a; i < a + 400; i++) s += g[i] * g[i]; return s; };
  assert.ok(e(beat) > 50 * e(Math.round(beat * 0.97)), 'Kick auf dem Schlag, endet vor dem nächsten');
  const mx = M.mixLayers([{ pcm: g, vol: 1 }, { pcm: M.render(notes, 'hardlead', { bpm: 175, steps: 32 }), vol: 1 }]);
  assert.ok(peak(mx) <= 0.892);
}
// ---------------------------------------------------------------- Fasching: Kick-Wechsel, Pitch-Kurve, Chaos
{
  assert.ok(T.STYLES.filter((s) => s.grp === 'kirmes').length >= 5);
  for (const s of T.STYLES) {
    if (s.kick) assert.ok(T.KICK_PATS.some((k) => k.id === s.kick), s.id + ': Kick-Muster');
    if (s.grp === 'fasching') {
      const F = s.idea.fas; assert.ok(F, s.id + ': Fasching-Ideen');
      for (const id of F.pbs) assert.ok(T.PB_PRESETS.some((p) => p.id === id), s.id + ': ' + id);
      assert.ok(['moll', 'phryg', 'harm', 'hexe'].includes(s.scale), s.id + ': dunkel');
      assert.ok(s.kick && s.kick !== 'durch', s.id + ': Kick wechselt mit Melo');
    }
  }
  for (const k of T.KICK_PATS) for (let b = 0; b < 8; b++) for (const x of k.f(b)) assert.ok(x >= 0 && x < 16, k.id);
  let d = T.applyStyle(T.defaultDesign(), 'fasching');
  assert.deepEqual(d.kick.steps, [[0, 4], [0, 4], [0, 4], [0, 4]]);
  assert.deepEqual(T.kickHits(d), [0, 4, 16, 20, 32, 36, 48, 52]);
  const z = T.kickZone(d); assert.ok(z.has(0) && z.has(7) && !z.has(8) && !z.has(15));
  // Fasching-Vorschläge: Pitch-Effekte, Lücken bei der Kick, schräge Sprünge
  let fx = 0, onKick = 0, all = 0, pbBars = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const x = T.startIdea(d, seed);
    assert.deepEqual(T.sanitize(x, M.PRESET_IDS), x, 'sanitize stabil');
    for (const n of x.lead.notes) { all++; if (n.fx >= 5 || n.fx === 1 || n.fx === 2 || n.fx === 4) fx++; if (z.has(n.s)) onKick++; }
    if (T.hasPb(x)) pbBars++;
  }
  assert.ok(fx / all > 0.2, `Pitch-Effekte ${fx}/${all}`);
  assert.ok(onKick / all < 0.25, `Töne auf der Kick ${onKick}/${all}`);
  assert.ok(pbBars >= 6, 'Pitch-Kurven in den Vorschlägen');
  // Werkzeuge
  d = T.startIdea(d, 3);
  const g2 = T.tool(d, 'gaps', -1);
  for (const n of g2.lead.notes) assert.ok(!z.has(n.s), 'Kick-Lücken');
  const st = T.tool(d, 'stutter', -1);
  assert.ok(st.lead.notes.every((n) => n.l === 1));
  for (const t of ['chaos', 'squeak', 'pfx']) { const x = T.tool(d, t, 0, 5); assert.deepEqual(T.sanitize(x, M.PRESET_IDS), x, t); }
  // Kick-Muster und Takte
  T.setKickPat(d, 'wechsel'); assert.deepEqual(d.kick.steps, [[0, 4, 8, 12], [], [0, 4, 8, 12], []]);
  T.setBars(d, 8); assert.equal(d.kick.steps.length, 8); assert.deepEqual(d.kick.steps[5], []);
  T.setBars(d, 2); assert.equal(d.kick.steps.length, 2);
  // Pitch-Kurve
  let p = T.pbPreset(T.pbClear(d, -1), 1, 'sturz');
  assert.equal(p.lead.pb.length, 2 * 16 * T.PBR);
  assert.equal(T.pbAt(p, 16), 0); assert.ok(T.pbAt(p, 31.75) < -20); assert.equal(T.pbAt(p, 5), 0);
  p = T.drawPb(p, 2, 0, 4, 12); assert.ok(Math.abs(T.pbAt(p, 3) - 6) < 0.2);
  assert.deepEqual(T.sanitize(p, M.PRESET_IDS).lead.pb, p.lead.pb);
  p = T.pbClear(T.pbClear(p, 0), 1); assert.deepEqual(p.lead.pb, []);
  assert.equal(T.sanitize({ ...d, lead: { ...d.lead, notes: [{ s: 0, l: 2, m: 60, fx: 42 }] } }, M.PRESET_IDS).lead.notes[0].fx, 9);
  assert.ok(T.checks(T.startIdea(T.applyStyle(T.defaultDesign(), 'irrenhaus'), 2)).length);
}
{
  // Pitch-Kurve im Klang: eine Oktave hoch gebogen → doppelte Frequenz
  const pb = new Array(16 * T.PBR).fill(12);
  const y = M.render([{ s: 0, l: 16, m: 69, v: 0.9 }], 'sinus', { bpm: 120, steps: 16, wrap: false, tweaks: neutral, pb });
  const got = f0(y, Math.round(RATE * 0.2), 6000), want = 880 * Math.pow(2, M.presetById('sinus').oct || 0);
  assert.ok(Math.abs(1200 * Math.log2(got / want)) < 35, `Pitch-Kurve: ${got.toFixed(1)} Hz`);
  // Effekte 5–9 und Chaos-Instrumente bleiben endlich und auf Pegel
  const fxn = [5, 6, 7, 8, 9].map((fx, i) => ({ s: i * 6, l: 5, m: 64, v: 0.9, sl: false, fx }));
  for (const id of ['maschine', 'irre', 'knarz', 'quaeker', 'roboquaek', 'quietsch']) { const x = M.render(fxn, id, { bpm: 190, steps: 32, pb }); finite(x, id); assert.ok(Math.abs(peak(x) - 0.891) < 0.01); }
  // Kick nur auf den angegebenen Schlägen
  const g = M.renderGuide(null, { bpm: 190, bars: 1, root: 0, hat: false, hits: [0, 8] });
  const step = (60 / 190 / 4) * RATE, e = (a) => { let s = 0; for (let i = Math.round(a); i < a + 300; i++) s += g[i] * g[i]; return s; };
  assert.ok(e(8 * step) > 20 * e(4 * step + 200) && e(0) > 20 * e(12 * step + 200), 'Kick-Lücken im Guide');
  assert.ok(M.PRESETS.filter((p) => p.cat === 'kirmes').length >= 10);
}
console.log('melo: ok');

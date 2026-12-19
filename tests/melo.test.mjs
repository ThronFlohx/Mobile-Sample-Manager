// Tests für den Melo-Builder (melotheory.js, riff.js, melosynth.js, melorender.js)
import assert from 'node:assert/strict';
import * as T from '../js/melotheory.js';
import * as RF from '../js/riff.js';
import * as LS from '../js/liveset.js';
import * as MG from '../js/melogen.js';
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
  assert.equal(s.bars, 8); assert.equal(s.bpm, 230); assert.equal(s.tracks.lead.src.inst, 'hardlead'); assert.equal(s.tracks.lead.src.type, 'synth');
  assert.equal(s.tracks.lead.notes.length, 1); assert.equal(s.tracks.lead.notes[0].fx, 9);
  // einstimmig: keine Überlappungen, mehrstimmig: Akkorde erlaubt
  assert.deepEqual(T.fixOverlaps([{ s: 0, l: 8, m: 60 }, { s: 4, l: 2, m: 62 }]).map((n) => n.l), [4, 2]);
  assert.equal(T.fixOverlaps([{ s: 0, l: 4, m: 60 }, { s: 0, l: 4, m: 63 }, { s: 0, l: 4, m: 63 }], true).length, 2);
}

const ids = new Set(M.PRESET_IDS);
// ---------------------------------------------------------------- Riff-Baukasten: Harmonie
{
  const A = 9, rel = (L, cr) => L.map((i) => (i + cr) % 12);
  const V = RF.barScale(A, 'moll', [7, 'M']); assert.ok(rel(V, 4).includes(8), 'V-Dur in a-Moll hat den Leitton G#');
  const N = RF.barScale(A, 'moll', [1, 'M']); assert.ok(rel(N, 10).includes(10), 'bII in Moll: B statt H');
  assert.equal(N.length, 7);
  const ctx = RF.contexts(0, 'phrdom', 'stehend'); assert.deepEqual(ctx[0].chord, [0, 'M'], 'Phrygisch-Dominant: Grundakkord Dur');
  assert.equal(RF.progLabel(9, 'abgrund'), 'Am – G – F – E');
  assert.equal(RF.progLabel(0, 'boese'), 'Cm – Db – Cm');
  for (const r of RF.RHYTHMS) { assert.equal(r.p.length, 16, r.id); assert.ok(RF.onsets(r.id).length >= 3, r.id); }
  for (const f of RF.FORMS) for (const r of f.rh) assert.ok(RF.RHYTHMS.some((x) => x.id === r), f.id + ': ' + r);
  for (const f of RF.FORMS) if (f.snd) assert.ok(ids.has(f.snd), f.id + ': Klang ' + f.snd);
}

// ---------------------------------------------------------------- Riff-Baukasten: Regeln
const isChordTone = (m, c) => RF.QUAL[c.chord[1]].some((i) => pc(m - c.cr - i) === 0);
let builds = 0, longRuns = 0, barsSeen = 0, strongHits = 0, strongCT = 0;
for (const f of RF.FORMS) {
  for (const scale of RF.KEY_SCALES) {
    for (const prog of RF.PROGS.map((p) => p.id)) {
      const rhythm = f.rh[(builds++) % f.rh.length];
      const d0 = T.defaultDesign(); d0.root = (builds * 5) % 12; d0.scale = scale;
      const rf = { ...RF.defaultRiff(), form: f.id, rhythm, prog, spice: 0, pfx: 0, seed: builds };
      const d = RF.build(d0, rf), what = `${f.id}/${rhythm}/${prog}/${scale}`, L = d.tracks.lead.notes;
      validNotes(d, what); stable(d, what);
      assert.ok(L.length >= 3, what + ': zu wenig Töne');
      assert.deepEqual(RF.build(d0, rf), d, what + ': reproduzierbar');
      const ctxs = RF.contexts(d.root, d.scale, prog), key = RF.contexts(d.root, d.scale, 'stehend')[0];
      // sauber: nur Töne aus Tonart bzw. Takt-Skala
      for (const n of L) { const b = Math.floor(n.s / T.SPB), c = ctxs[b % 4]; assert.ok(c.pcs.includes(pc(n.m)) || key.pcs.includes(pc(n.m)), `${what}: Fremdton ${T.noteName(n.m)} in Takt ${b + 1}`); }
      // Lage und Sprünge
      const ms = L.map((n) => n.m); assert.ok(Math.max(...ms) - Math.min(...ms) <= 30, what + ': Umfang ' + (Math.max(...ms) - Math.min(...ms)));
      for (let b = 0; b < d.bars; b++) { const bm = T.barNotes(d.tracks.lead, b).map((n) => n.m); if (bm.length) assert.ok(Math.max(...bm) - Math.min(...bm) <= 20, `${what}: Takt ${b + 1} Umfang ${Math.max(...bm) - Math.min(...bm)}`); }
      // Wiederholung: Takt 1–3 kehren in Takt 5–7 genau wieder (Variation nur am Phrasenende)
      for (const b of [0, 1, 2]) assert.deepEqual(T.barNotes(d.tracks.lead, b + 4).map((n) => [n.s - 4 * T.SPB, n.m]), T.barNotes(d.tracks.lead, b).map((n) => [n.s, n.m]), `${what}: Takt ${b + 5} = Takt ${b + 1}`);
      // Akkordtöne auf den Schlägen (Formen, die Akkorden folgen)
      if (['hook', 'halb', 'schrei', 'oktav', 'arp'].includes(f.id)) {
        for (const n of L) { const b = Math.floor(n.s / T.SPB); if (b % 4 === 3 || n.s % 4) continue; strongHits++; if (isChordTone(n.m, ctxs[b % 4])) strongCT++; }
      }
      // keine braven Tonleiterläufe (außer als Lauf am Phrasenende)
      for (let b = 0; b < d.bars; b++) {
        if (b % 4 === 3) continue;
        barsSeen++;
        const ns = T.barNotes(d.tracks.lead, b); let run = 0, dir = 0, mx = 0;
        for (let i = 1; i < ns.length; i++) { const dm = ns[i].m - ns[i - 1].m, a = Math.abs(dm); if (a >= 1 && a <= 2 && Math.sign(dm) === dir) run++; else { run = a >= 1 && a <= 2 ? 1 : 0; dir = Math.sign(dm); } mx = Math.max(mx, run); }
        if (mx >= 4) longRuns++;
      }
      if (f.id === 'halb') { assert.ok(L.every((n) => n.s % T.SPB >= 8), what + ': Melo nur hinten'); assert.ok(d.kick.steps.every((s) => s.join() === '0,4'), what + ': Kick vorne'); }
      if (f.poly) assert.ok(d.tracks.lead.poly && L.length > RF.onsets(rhythm).length, what + ': Stab-Akkorde');
    }
  }
}
assert.ok(strongCT / strongHits > 0.97, `Akkordtöne auf den Schlägen: ${strongCT}/${strongHits}`);
assert.ok(longRuns / barsSeen < 0.04, `Tonleiterläufe: ${longRuns}/${barsSeen}`);
// Reibung: jeder Fremdton ist ein Halbton-Anlauf in den nächsten Ton auf einem Schlag
{
  let chrom = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const f = RF.FORMS[seed % RF.FORMS.length]; if (f.poly) continue;
    const d0 = T.defaultDesign(); d0.root = seed % 12; d0.scale = RF.KEY_SCALES[seed % 5];
    const prog = RF.PROGS[seed % RF.PROGS.length].id;
    const d = RF.build(d0, { ...RF.defaultRiff(), form: f.id, rhythm: f.rh[0], prog, spice: 2, pfx: 2, seed });
    const ctxs = RF.contexts(d.root, d.scale, prog), key = RF.contexts(d.root, d.scale, 'stehend')[0], L = d.tracks.lead.notes;
    L.forEach((n, i) => {
      const c = ctxs[Math.floor(n.s / T.SPB) % 4];
      if (c.pcs.includes(pc(n.m)) || key.pcs.includes(pc(n.m))) return;
      chrom++;
      const nx = L[i + 1];
      assert.ok(nx && Math.abs(nx.m - n.m) === 1 && nx.s % 4 === 0 && nx.s - n.s <= 2, `Reibung löst sich nicht auf: ${T.noteName(n.m)} @${n.s}`);
    });
  }
  assert.ok(chrom > 10, 'Reibung kommt vor: ' + chrom);
}
// Variieren, Begleitung, Takt neu, Vorschläge
{
  const d0 = T.defaultDesign(); d0.root = 9; d0.scale = 'moll';
  const d = RF.build(d0, { ...RF.defaultRiff(), form: 'ostinato', rhythm: 'dreier', prog: 'abgrund', seed: 4 });
  const on = (x, b = 0) => T.barNotes(x.tracks.lead, b).map((n) => n.s);
  const t = RF.vary(d, 'toene', 2); assert.deepEqual(on(t), on(d), 'Neue Töne: Rhythmus bleibt'); assert.notDeepEqual(t.tracks.lead.notes.map((n) => n.m), d.tracks.lead.notes.map((n) => n.m));
  const r = RF.vary(d, 'rhythmus', 2); assert.notEqual(r.riff.rhythm, d.riff.rhythm); assert.equal(r.riff.form, 'ostinato');
  const e = RF.vary(d, 'ende', 5); for (const b of [0, 1, 2]) assert.deepEqual(T.barNotes(e.tracks.lead, b), T.barNotes(d.tracks.lead, b), 'Neue Enden: Takt ' + (b + 1) + ' bleibt');
  const a = RF.vary(d, 'akkorde', 1); assert.notEqual(a.riff.prog, d.riff.prog); assert.equal(a.riff.seed, d.riff.seed);
  // Begleitung: Lead bleibt (auch von Hand bearbeitet), Layer = Oktave, Bass offbeat, Stabs Dreiklänge
  const h = JSON.parse(JSON.stringify(d)); h.tracks.lead.notes[0].m += 1;
  const c = RF.accomp(h, { ...d.riff, layer: 'okt', bass: 'offbeat', stab: 'offbeat' });
  assert.deepEqual(c.tracks.lead.notes, T.sanitize(h).tracks.lead.notes);
  assert.deepEqual(c.tracks.konter.notes.map((n) => n.m), c.tracks.lead.notes.map((n) => n.m + 12));
  assert.ok(c.tracks.bass.notes.every((n) => n.s % 4 === 2 && n.m < 50) && c.tracks.bass.on);
  assert.ok(c.tracks.stab.on && c.tracks.stab.notes.length === d.bars * 4 * 3);
  const s = RF.build(d0, { ...d.riff, arr: 'steigern', stab: 'liegend', layer: 'terz' });
  assert.ok(s.tracks.stab.notes.every((n) => n.s >= 4 * T.SPB) && s.tracks.konter.notes.every((n) => n.s >= 4 * T.SPB), 'Steigern: Layer und Stabs erst in der zweiten Hälfte');
  const br = RF.build(d0, { ...d.riff, arr: 'break' }); assert.deepEqual(br.kick.steps[7], [0]); assert.equal(br.kick.steps[0].length, 4);
  // Takt neu: nur dieser Takt
  const rb = RF.rebar(d, 5, 3);
  for (const b of [0, 1, 2, 3, 4, 6, 7]) assert.deepEqual(T.barNotes(rb.tracks.lead, b), T.barNotes(d.tracks.lead, b));
  assert.notDeepEqual(T.barNotes(rb.tracks.lead, 5), T.barNotes(d.tracks.lead, 5));
  // Vorschläge: vier verschiedene Formen, wenn offen
  const sg = RF.suggest(d0, { form: 'auto', rhythm: 'auto', prog: 'auto' }, 7);
  assert.equal(sg.length, 4); assert.equal(new Set(sg.map((x) => x.rf.form)).size, 4);
  for (const x of sg) { validNotes(x.d, 'Vorschlag'); assert.equal(x.d.riff.form, x.rf.form); }
  const fixed = RF.suggest(d0, { form: 'hook', rhythm: 'dreier', prog: 'drama' }, 7);
  assert.ok(fixed.every((x) => x.rf.form === 'hook' && x.rf.prog === 'drama'));
  assert.ok(new Set(fixed.map((x) => JSON.stringify(x.d.tracks.lead.notes))).size === 4, 'gleiche Vorgaben, vier verschiedene Riffs');
  // 16 Takte: zweite Hälfte ist eine Variation, nicht dasselbe
  const L16 = RF.build({ ...d0, bars: 16 }, { ...d.riff, form: 'hook' });
  assert.equal(L16.bars, 16); assert.notDeepEqual(T.barNotes(L16.tracks.lead, 8).map((n) => n.m), T.barNotes(L16.tracks.lead, 0).map((n) => n.m));
}

// ---------------------------------------------------------------- Live-Set
{
  const d0 = T.defaultDesign(); d0.root = 2; d0.scale = 'phryg';
  const d = RF.build(d0, { ...RF.defaultRiff(), form: 'hook', rhythm: 'dreier', prog: 'boese', seed: 6 });
  const sc = LS.scenes(d), on = (x) => T.ROLE_IDS.filter((r) => x.tracks[r].on);
  assert.deepEqual(Object.keys(sc), LS.SCENES.map((x) => x.id));
  for (const [id, x] of Object.entries(sc)) { validNotes(T.sanitize(x, M.PRESET_IDS), 'Szene ' + id); assert.equal(x.bars, d.bars); }
  assert.deepEqual(on(sc.intro), []); assert.ok(sc.intro.kick.on && sc.intro.kick.hat);
  assert.deepEqual(on(sc.riff), ['lead']); assert.deepEqual(sc.riff.tracks.lead.notes, d.tracks.lead.notes, 'Riff-Szene = dein Riff');
  assert.ok(on(sc.druck).includes('konter') && on(sc.druck).includes('stab'), 'Druck: Layer und Stabs');
  assert.ok(sc.halb.tracks.lead.notes.every((n) => n.s % T.SPB >= 8) && sc.halb.kick.steps.every((k) => k.join() === '0,4'), 'Halbes Pattern');
  assert.ok(sc.break.kick.steps.slice(0, -1).every((k) => !k.length) && sc.break.kick.steps[d.bars - 1].length > 3, 'Break: Kick raus, am Ende Roll');
  assert.ok(sc.eskal.tracks.lead.notes.length > d.tracks.lead.notes.length && sc.eskal.tracks.konter.notes.every((n, i) => n.m === sc.eskal.tracks.lead.notes[i].m + 12));
  assert.ok(T.hasPb(sc.absturz.tracks.lead) && T.pbAt(sc.absturz.tracks.lead, (d.bars - 1) * T.SPB + 15) < -15, 'Absturz: Pitch fällt');
  const ch = LS.chain(sc, LS.DEFAULT_FLOW);
  assert.equal(ch.bars, d.bars * LS.DEFAULT_FLOW.length); assert.equal(ch.kick.steps.length, ch.bars);
  assert.equal(ch.tracks.lead.pb.length, ch.bars * T.SPB * T.PBR);
  assert.ok(ch.tracks.lead.notes.every((n) => n.s < ch.bars * T.SPB));
  const mid = T.projectMidi(ch); assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
  assert.ok(Math.abs(LS.flowSeconds(d, LS.DEFAULT_FLOW) - LS.DEFAULT_FLOW.length * d.bars * 4 * 60 / d.bpm) < 1e-9);
  const o = MR.renderAll(T.sanitize(sc.break, M.PRESET_IDS), null); finite(o.mix, 'Break-Szene'); assert.ok(peak(o.mix) <= 0.892);
}

// ---------------------------------------------------------------- MIDI
{
  const d = RF.build(T.defaultDesign(), { ...RF.defaultRiff(), form: 'schrei', rhythm: 'lang', pfx: 2, layer: 'okt', stab: 'offbeat', bass: 'offbeat', seed: 3 });
  for (const r of T.ROLE_IDS) d.tracks[r].on = true;
  const mid = T.projectMidi(d);
  assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
  assert.equal(mid[9], 1, 'Typ 1');
  let tracks = 0, bends = 0;
  for (let i = 0; i < mid.length - 4; i++) { if (mid[i] === 0x4d && mid[i + 1] === 0x54 && mid[i + 2] === 0x72 && mid[i + 3] === 0x6b) tracks++; if ((mid[i] & 0xf0) === 0xe0 && mid[i + 1] < 128 && mid[i + 2] < 128) bends++; }
  assert.ok(tracks >= 6, `Spuren: ${tracks}`); assert.ok(bends > 20, 'Pitchbend für Effekte und Kurven');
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
  const d = RF.build({ ...T.defaultDesign(), bars: 2 }, { ...RF.defaultRiff(), form: 'hook', layer: 'okt', stab: 'offbeat', bass: 'offbeat', seed: 4 });
  for (const r of T.ROLE_IDS) d.tracks[r].on = true;
  d.tracks.lead.src = { ...d.tracks.lead.src, type: 'fx', fx: { type: 'acid', style: 0, seed: 3 }, base: 48 };
  d.tracks.konter.src = { ...d.tracks.konter.src, type: 'kicktop', base: 36 };
  d.tracks.stab.src = { ...d.tracks.stab.src, type: 'lib', lib: { uid: 'x', name: 'x' }, base: 60 };
  MR.setLib('x', Float32Array.from({ length: RATE / 2 }, (_, i) => Math.sin((i * 2 * Math.PI * 261.6) / RATE)));
  const o = MR.renderAll(d, null), L = Math.round(2 * 16 * (60 / d.bpm / 4) * RATE);
  for (const k of [...T.ROLE_IDS.filter((r) => d.tracks[r].notes.length), 'kick', 'melo', 'mix']) { assert.ok(o[k], k); assert.equal(o[k].length, L, k); finite(o[k], k); }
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
// ---------------------------------------------------------------- Groove, Pumpen, Live-Aufnahme
{
  // sanitize: Standard und Grenzen
  const d0 = T.sanitize({}, M.PRESET_IDS);
  assert.equal(d0.swing, 0); assert.equal(d0.pump, 0.35);
  const dx = T.sanitize({ swing: 3, pump: -1 }, M.PRESET_IDS);
  assert.equal(dx.swing, 0.4); assert.equal(dx.pump, 0);
  // Swing: ungerade Sechzehntel kommen später, gerade bleiben
  assert.equal(M.swingT(4, 0.2), 4); assert.equal(M.swingT(5, 0.2), 5.2); assert.equal(M.swingT(5, 0), 5);
  const bpm = 180, dt = (60 / bpm / 4) * RATE;
  const onset = (x) => { for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 1e-3) return i; return -1; };
  const one = [{ s: 1, l: 1, m: 60, v: 1, fx: 0 }];
  const a = onset(M.render(one, 'hardlead', { bpm, steps: 16 })), b = onset(M.render(one, 'hardlead', { bpm, steps: 16, swing: 0.25 }));
  assert.ok(Math.abs(b - a - 0.25 * dt) < 40, `Swing verschiebt den Ton (${b - a} vs ${0.25 * dt})`);
  const ev = [{ s: 0, l: 1, m: 60, v: 1, fx: 0 }];
  assert.equal(onset(M.render(ev, 'hardlead', { bpm, steps: 16, swing: 0.25 })), onset(M.render(ev, 'hardlead', { bpm, steps: 16 })), 'Gerade Sechzehntel bleiben');
  // MIDI: mit Swing anders, ohne gleich
  const tr = [{ name: 'Lead', notes: [{ s: 0, l: 1, m: 60, v: 1, fx: 0 }, { s: 3, l: 1, m: 62, v: 1, fx: 0 }], ch: 0 }];
  assert.deepEqual(T.toMidi(tr, 180), T.toMidi(tr, 180, [], 0));
  assert.notDeepEqual(T.toMidi(tr, 180), T.toMidi(tr, 180, [], 0.25));
  // Pumpen: duckt auf dem Kick, erholt sich bis zum nächsten Schlag, loopt nahtlos
  const d = RF.build(T.sanitize({ bpm: 180, bars: 2 }, M.PRESET_IDS), RF.defaultRiff());
  d.pump = 0.8;
  const hits = T.kickHits(d), env = MR.pumpEnv(d, hits);
  assert.equal(env.length, Math.round(2 * 16 * dt));
  for (const v of env) assert.ok(v >= 0.07 && v <= 1, 'Hüllkurve im Bereich');
  const at = Math.round(hits[1] * dt);
  assert.ok(env[at + Math.round(0.006 * RATE)] < 0.3, 'Tief direkt nach dem Kick');
  assert.ok(env[at + Math.round(3.6 * dt)] > 0.9, 'Wieder oben vor dem nächsten Schlag');
  assert.ok(Math.abs(env[env.length - 1] - env[0]) < 0.25 || env[0] < 0.3, 'Nahtlos');
  // renderAll: mit Kick gepumpt, ohne Kick nicht – Spur-Cache bleibt unangetastet
  const rms = (x, a0, n) => { let q = 0; for (let i = a0; i < a0 + n; i++) q += x[i] * x[i]; return Math.sqrt(q / n); };
  const dp = clone(d), dn = clone(d); dp.pump = 0.85; dn.pump = 0;
  const op = MR.renderAll(T.sanitize(dp, M.PRESET_IDS), null), on = MR.renderAll(T.sanitize(dn, M.PRESET_IDS), null);
  const w = Math.round(0.03 * RATE), k1 = Math.round(hits[2] * dt) + 300;
  assert.ok(rms(op.lead, k1, w) < 0.5 * rms(on.lead, k1, w), 'Lead duckt beim Kick');
  const op2 = MR.renderAll(T.sanitize(dp, M.PRESET_IDS), null);
  assert.deepEqual([...op2.lead.slice(k1, k1 + 50)], [...op.lead.slice(k1, k1 + 50)], 'Wiederholt gleich (Cache nicht verändert)');
  const dk = clone(dp); dk.kick.on = false;
  const ok = MR.renderAll(T.sanitize(dk, M.PRESET_IDS), null);
  assert.ok(Math.abs(rms(ok.lead, k1, w) - rms(on.lead, k1, w)) < 1e-6, 'Ohne Kick kein Pumpen');
  finite(op.mix, 'Mix gepumpt'); assert.ok(peak(op.mix) <= 0.892);
  // Swing im Projekt-Render
  const ds = clone(d); ds.swing = 0.25;
  const os = MR.renderAll(T.sanitize(ds, M.PRESET_IDS), null);
  finite(os.mix, 'Mix mit Swing');
}
{
  // Live-Aufnahme: Abschnitte mit Starttakt und Länge
  const d = RF.build(T.sanitize({ bpm: 180, bars: 4 }, M.PRESET_IDS), RF.defaultRiff());
  const sc = LS.scenes(d);
  assert.deepEqual(LS.chainSegs(sc, LS.DEFAULT_FLOW.map((id) => ({ id, from: 0, bars: 4 }))), LS.chain(sc, LS.DEFAULT_FLOW), 'chain = chainSegs mit ganzen Blöcken');
  const segs = [{ id: 'riff', from: 2, bars: 3 }, { id: 'break', from: 0, bars: 1 }, { id: 'eskal', from: 0, bars: 6 }];
  const ch = LS.chainSegs(sc, segs);
  assert.equal(ch.bars, 10);
  assert.equal(ch.kick.steps.length, 10);
  const lead = (x, b) => x.tracks.lead.notes.filter((n) => n.s >= b * T.SPB && n.s < (b + 1) * T.SPB).map((n) => ({ ...n, s: n.s - b * T.SPB }));
  assert.deepEqual(lead(ch, 0), lead(sc.riff, 2), 'Abschnitt beginnt in Takt 3 der Szene');
  assert.deepEqual(lead(ch, 2), lead(sc.riff, 0), 'Szene loopt');
  assert.deepEqual(ch.kick.steps[3], sc.break.kick.on ? sc.break.kick.steps[0] : [], 'Break-Kick');
  assert.deepEqual(lead(ch, 8), lead(sc.eskal, 0), 'Eskalation loopt nach 4 Takten');
  for (const r of T.ROLE_IDS) { const t = ch.tracks[r]; if (t.pb.length) assert.equal(t.pb.length, 10 * T.SPB * T.PBR, `PB-Länge ${r}`); for (const n of t.notes) assert.ok(n.s >= 0 && n.s < 10 * T.SPB); }
  const mid = T.projectMidi(ch); assert.ok(mid.length > 100);
  assert.equal(LS.chainSegs(sc, []), null);
  assert.equal(LS.chainSegs(sc, [{ id: 'gibtsnicht', from: 0, bars: 2 }]), null);
}
// ---------------------------------------------------------------- melogen: Stimmungen, Strahlsuche, Sperren
{
  const barJ = (d, b, r = 'lead') => JSON.stringify(T.barNotes(d.tracks[r], b));
  for (const P of MG.MOODS) {
    for (const x of P.lead) assert.ok(M.PRESET_IDS.includes(x), `Lead-Preset ${x}`);
    assert.ok(M.PRESET_IDS.includes(P.stab.inst) && M.PRESET_IDS.includes(P.bass.inst), `Begleit-Presets ${P.id}`);
    for (const bars of [1, 2, 3, 4, 8, 16]) {
      const d = MG.applyMood(T.sanitize({ bars }), P.id, 3);
      assert.ok(d.tracks.lead.notes.length > 0, `${P.id} ${bars} Takte: leer`);
      validNotes(d, `${P.id} ${bars}`);
      stable(d, `${P.id} ${bars} sanitize`);
    }
  }
  // Regeln über viele Würfe: Akkordtöne auf den Schlägen, Grundton am Schluss, keine Riesensprünge
  for (const id of ['duester', 'hymne', 'melancholie', 'euphorie']) {
    let ok = 0, all = 0, endT = 0, ends = 0, huge = 0, ivs = 0;
    for (let s = 1; s <= 12; s++) {
      const d = MG.applyMood(T.sanitize({ bars: 8 }), id, s), ch = d.gen.chords.map((c) => RF.QUAL[c[1]].map((i) => pc(d.root + c[0] + i)));
      const ns = d.tracks.lead.notes;
      for (const n of ns) if (n.s % 16 === 0) { all++; if (ch[Math.floor(n.s / 16)].includes(pc(n.m))) ok++; }
      for (let i = 1; i < ns.length; i++) { ivs++; if (Math.abs(ns[i].m - ns[i - 1].m) > 12) huge++; }
      const last = ns[ns.length - 1];
      if (ns.some((n) => n.s >= 7 * 16)) { ends++; if (pc(last.m) === pc(d.root) || ch[7].includes(pc(last.m))) endT++; }
    }
    assert.ok(ok / all >= 0.8, `${id}: Akkordtöne auf Takt-Eins ${ok}/${all}`);
    assert.ok(endT / ends >= 0.9, `${id}: Schlusston ${endT}/${ends}`);
    assert.ok(huge / ivs <= 0.02, `${id}: Sprünge > Oktave ${huge}/${ivs}`);
  }
  // Bestimmt: gleicher Seed → gleiches Stück
  const h1 = MG.applyMood(T.sanitize({ bars: 8 }), 'hymne', 5), h2 = MG.applyMood(T.sanitize({ bars: 8 }), 'hymne', 5);
  assert.deepEqual(h1, h2, 'gleicher Seed, gleiches Stück');
  // Sperren halten über alle Änderungen
  let d = MG.toggleLock(h1, 2);
  assert.deepEqual(d.gen.locks, [2]);
  const kept = barJ(d, 2), keptStab = barJ(d, 2, 'stab');
  for (const w of [...MG.MODS.map((m) => m[0]), 'neu', 'hoeher', 'tiefer']) {
    const x = MG.modify(d, w, 9);
    assert.equal(barJ(x, 2), kept, `Sperre Lead bei ${w}`);
    assert.equal(barJ(x, 2, 'stab'), keptStab, `Sperre Akkorde bei ${w}`);
    validNotes(x, `modify ${w}`);
  }
  // Umkehren: Verlauf gespiegelt, zweimal umkehren ergibt wieder das Original
  {
    const u1 = MG.modify(h1, 'umkehren', 3), u2 = MG.modify(u1, 'umkehren', 4);
    assert.ok(u1.gen.flip && !u2.gen.flip);
    assert.notDeepEqual(u1.tracks.lead.notes, h1.tracks.lead.notes, 'Umkehren ändert die Melodie');
    assert.deepEqual(u2.tracks.lead.notes, h1.tracks.lead.notes, 'zweimal Umkehren = Original');
    let fall = 0, rise = 0;
    for (let s = 1; s <= 12; s++) {
      const a = MG.applyMood(T.sanitize({ bars: 8 }), 'duester', s), b = MG.modify(a, 'umkehren', s);
      const slope = (x) => { const ns = x.tracks.lead.notes, h = ns.length >> 1; return ns.slice(h).reduce((q, n) => q + n.m, 0) / (ns.length - h) - ns.slice(0, h).reduce((q, n) => q + n.m, 0) / h; };
      fall += slope(a); rise += slope(b);
    }
    assert.ok(rise > fall, `Umkehren dreht den Verlauf (${fall.toFixed(1)} → ${rise.toFixed(1)})`);
    // Andere Skala: eine andere Tonleiter, alle Töne gültig
    const sk = MG.modify(h1, 'skala', 2);
    assert.notEqual(sk.scale, h1.scale);
    validNotes(sk, 'skala');
    // Neue Form: anderer Form-Seed, Akkorde bleiben
    const fo = MG.modify(h1, 'form', 2);
    assert.notEqual(fo.gen.fs, h1.gen.fs);
    assert.deepEqual(fo.gen.chords, h1.gen.chords);
  }
  // Anschluss an gesperrte Takte: kein Sprung über eine Oktave an der Grenze
  for (let s = 1; s <= 8; s++) {
    const x = MG.modify(MG.toggleLock(MG.applyMood(T.sanitize({ bars: 8 }), 'duester', s), 3), 'neu', s + 1), ns = x.tracks.lead.notes;
    const i = ns.findIndex((n) => n.s >= 4 * 16);
    if (i > 0) assert.ok(Math.abs(ns[i].m - ns[i - 1].m) <= 12, `Anschluss nach Sperre (Seed ${s})`);
  }
  // Dichter / luftiger ändert die Tonanzahl in die richtige Richtung (im Mittel)
  let up = 0, dn = 0;
  for (let s = 1; s <= 10; s++) {
    const b = MG.applyMood(T.sanitize({ bars: 8 }), 'duester', s), n0 = b.tracks.lead.notes.length;
    up += MG.modify(MG.modify(b, 'dichter', 1), 'dichter', 2).tracks.lead.notes.length - n0;
    dn += MG.modify(MG.modify(b, 'luftiger', 1), 'luftiger', 2).tracks.lead.notes.length - n0;
  }
  assert.ok(up > 0 && dn < 0, `Dichte ${up} / ${dn}`);
  // Einen Takt neu würfeln: nur dieser Takt ändert sich, danach gesperrt
  const r = MG.rerollBar(d, 5, 4);
  for (let b = 0; b < 8; b++) if (b !== 5) assert.equal(barJ(r, b), barJ(d, b), `Neu würfeln berührt Takt ${b}`);
  assert.ok(r.gen.locks.includes(5) && r.gen.locks.includes(2));
  // Begleitung an/aus, volle Begleitung fürs Live-Set
  const sp = MG.setPart(d, 'bass', true);
  assert.ok(sp.tracks.bass.notes.length > 0 && sp.tracks.bass.on);
  assert.deepEqual(sp.tracks.lead.notes, d.tracks.lead.notes, 'Begleitung ändert die Melodie nicht');
  const fa = MG.fullAccomp(MG.applyMood(T.sanitize({}), 'acid', 2));
  assert.ok(fa.tracks.konter.notes.length > 0 && fa.tracks.stab.notes.length > 0);
  assert.ok(MG.describe(d).length > 3 && MG.chordNames(d).length === 8);
  // Kaputte Einstellungen werden repariert
  const bad = MG.generate(T.sanitize({ bars: 4 }), { mood: 'gibtsnicht', rs: -1, dens: 99, locks: [7, 'x', 1], chords: [[99, 'zz']] });
  assert.equal(bad.gen.mood, MG.MOODS[0].id);
  assert.deepEqual(bad.gen.locks, [1]);
  validNotes(bad, 'reparierte Einstellungen');
}
console.log('melo: ok');

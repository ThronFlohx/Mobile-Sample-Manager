// melo.js — Tab „Melo“: Hardtekk-Riff-Baukasten.
//  1 Riff (Tonart, Form, Rhythmus, Akkorde, Vorschläge, Variieren, Begleitung) → 2 Editor (Spuren, Raster, Kick, Velocity, Pitch)
//  → 3 Sound & Mix (Synth, FX-Ton, Kick-Top, Sample) → 4 Live-Set (Szenen live umschalten, Ablauf als Track) → 5 Export
// Logik: melotheory.js (Modell), riff.js (Riff-Regeln), melosynth.js/melorender.js (Klang, im Worker).
import * as E from './e2s.js';
import * as T from './melotheory.js';
import * as RF from './riff.js';
import * as LS from './liveset.js';
import * as M from './melosynth.js';
import * as MR from './melorender.js';
import { FX_TYPES, fxType } from './fxsynth.js';
import { lib } from './state.js';
import { int16ToFloatChannels, mixToMono, resample } from './dsp.js';
import { play, stop, playingKey, progress, swap, drawWave, toAllDialog, saveWav, peaksOf } from './fxcore.js';
import { saveFile } from './store.js';
import { audioCtx } from './audio.js';
import { knob, initKnobs, addKnobFormat } from './knob.js';
import { $, $$, esc, toast, modal, ic } from './ui.js';

const KEY = 'msm.melo', KEEP = 'msm.melo.keep';
export const STEPS = [
  { id: 'bauen', label: 'Riff', title: 'Riff bauen', hint: 'Das Riff entsteht nach festen Regeln aus Akkordfolge, Rhythmus und Riff-Form: Akkordtöne auf den Schlägen, Wiederholung, Variation nur am Ende einer Phrase. Vorschläge anhören, einen nehmen, dann gezielt variieren.' },
  { id: 'editor', label: 'Editor', title: 'Editor', hint: 'Jede Spur Ton für Ton: Raster, Kick, Velocity und Pitch-Kurve.' },
  { id: 'klang', label: 'Sound & Mix', title: 'Sound & Mix', hint: 'Pro Spur ein Synth – oder ein FX-Ton, deine Kick-Top oder ein Sample aus der Bibliothek, die über Pitch die Noten spielen.' },
  { id: 'live', label: 'Live-Set', title: 'Live-Set', hint: 'Wie ein Live-Act: dein Riff in Szenen zerlegt – Intro, Riff, Druck, Halbes Pattern, Break, Eskalation, Absturz. Pads antippen, die Szene wechselt im Takt. Unten baust du daraus den Ablauf eines ganzen Tracks.' },
  { id: 'export', label: 'Export', title: 'Export', hint: 'Jede Spur einzeln oder zusammen in die .all, als WAV – oder als MIDI mit Pitchbend für die DAW.' },
];
const PARTS = [['lead', 'Lead'], ['melo', 'Melo'], ['mix', 'Mit Kick']];
const COL = { lead: '#ff9f0a', konter: '#64d2ff', stab: '#bf8cff', bass: '#ff375f', fx: '#30d158', perc: '#ffd60a', kick: '#8e8e93', melo: '#30d158', mix: '#bf8cff', ton: '#ffd60a' };
const TOOLS = [['pen', 'Stift', 'pencil'], ['erase', 'Radierer', 'x'], ['slide', 'Slide', 'loop'], ['accent', 'Akzent', 'bolt'], ['fx', 'Pitch-FX', 'sparkle']];
const LENS = [[1, '1/16'], [2, '1/8'], [3, '1/8.'], [4, '1/4'], [8, '1/2'], [16, '1/1']];
const FX_SYM = T.FX.map((f) => f[2]);
const TONAL_FX = FX_TYPES.filter((t) => t.tonal);

const DEF = { v: 3, step: 0, part: 'mix', tool: 'pen', len: 2, bar: 0, scope: 'bar', trk: 'lead', icat: '', fxp: 5, rows: 'scale', seed: 1, autoSnd: true, want: { form: 'auto', rhythm: 'auto', prog: 'auto' }, sugg: [], flow: LS.DEFAULT_FLOW.slice(), quant: 'bar', rec: [], d: T.defaultDesign() };
let S = load(KEY, DEF);
S = { ...DEF, ...S };
S.d = T.sanitize(migrate(S.d), M.PRESET_IDS);
S.step = Math.max(0, Math.min(STEPS.length - 1, S.step | 0));
S.bar = Math.max(0, Math.min(S.d.bars - 1, S.bar | 0));
if (!T.ROLE_IDS.includes(S.trk)) S.trk = 'lead';
S.want = { ...DEF.want, ...(S.want || {}) };
if (!Array.isArray(S.sugg)) S.sugg = [];
if (!Array.isArray(S.flow)) S.flow = LS.DEFAULT_FLOW.slice();
S.flow = S.flow.filter((id) => LS.SCENES.some((x) => x.id === id)).slice(0, 24);
S.rec = (Array.isArray(S.rec) ? S.rec : []).filter((g) => g && LS.SCENES.some((x) => x.id === g.id) && g.bars > 0).slice(0, 400);
let keep = load(KEEP, []).filter((k) => k && k.d);
let R = null, gen = 0, timer = 0, raf = 0, switchTab = () => {}, shown = false, wantPlay = false;
let undo = [], redo = [], lastSnap = JSON.stringify(S.d);

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll */ } }
function saveKeep() { try { localStorage.setItem(KEEP, JSON.stringify(keep)); } catch (e) { /* voll */ } }
const kickDesign = () => { try { return JSON.parse(localStorage.getItem('msm.kick'))?.d || null; } catch (e) { return null; } };
/** Alte Melo-Builder-Projekte (eine Lead-Spur) ins Spur-Modell übernehmen */
function migrate(d0) {
  if (!d0 || typeof d0 !== 'object' || d0.tracks || !d0.lead) return d0;
  const L = d0.lead;
  return { ...d0, v: 2, scale: T.SCALES.some((s) => s.id === d0.scale) ? d0.scale : 'moll', tracks: { lead: { on: true, notes: L.notes || [], pb: L.pb || [], vol: L.vol, tw: L.tw, src: { type: 'synth', inst: L.inst } } }, vision: null, plan: null, motif: null };
}
const trk = () => S.d.tracks[S.trk];
const role = (r = S.trk) => T.roleById(r);

// ---------------------------------------------------------------- Rendern (Worker)
let worker = null, wid = 0;
const pend = new Map(), libSent = new Set();
function fallback(msg) {
  if (msg.job === 'note') return { pcm: MR.previewNote(msg.m, msg.t, msg.bpm, msg.kick, msg.steps) };
  if (msg.job === 'lib') { MR.setLib(msg.uid, msg.pcm); return { ok: true }; }
  return MR.renderAll(msg.d, msg.kick);
}
function send(msg, transfer = []) {
  if (worker === null) {
    try {
      worker = new Worker(new URL('./melo-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } };
      worker.onerror = () => { worker = false; libSent.clear(); for (const [id, p] of pend) { pend.delete(id); p(fallback({ job: 'mix', d: S.d, kick: kickDesign() })); } };
    } catch (e) { worker = false; }
  }
  if (!worker) return new Promise((res) => setTimeout(() => res(fallback(msg)), 0));
  return new Promise((res) => { const id = ++wid; pend.set(id, res); worker.postMessage({ id, ...msg }, transfer); });
}
/** Sample aus der Bibliothek als Mono/48 kHz an den Renderer geben */
async function ensureLibs() {
  for (const r of T.ROLE_IDS) {
    const src = S.d.tracks[r].src;
    if (src.type !== 'lib' || !src.lib || libSent.has(src.lib.uid)) continue;
    const smp = lib.samples.find((x) => x.uid === src.lib.uid);
    if (!smp) continue;
    let chs = int16ToFloatChannels(smp.pcm, smp.channels || 1);
    if ((smp.rate || 48000) !== M.RATE) chs = resample(chs, smp.rate || 48000, M.RATE);
    const mono = Float32Array.from(mixToMono(chs));
    await send({ job: 'lib', uid: src.lib.uid, pcm: mono }, worker ? [mono.buffer] : []);
    libSent.add(src.lib.uid);
  }
}
function schedule(ms = 120) {
  clearTimeout(timer);
  const my = ++gen;
  timer = setTimeout(async () => {
    await ensureLibs();
    const r = await send({ job: 'mix', d: JSON.parse(JSON.stringify(S.d)), kick: kickDesign() });
    if (my !== gen) return;
    if (r.error) { toast('Klang-Fehler: ' + r.error, 2500); return; }
    R = r;
    R.peaks = {};
    for (const k of [...T.ROLE_IDS, 'kick', 'melo', 'mix']) if (R[k]) R.peaks[k] = peaksOf(R[k], 360);
    const pk = playingKey();
    if (pk?.startsWith('ml:') && R[pk.slice(3)]) swap(pk, R[pk.slice(3)], true);
    afterRender();
    if (wantPlay) { wantPlay = false; if (!playingKey()?.startsWith('ml:')) playPart(S.part); }
  }, ms);
}

// ---------------------------------------------------------------- Vorhören einzelner Töne
const noteCache = new Map();
function playPcm(pcm, gain = 0.55) {
  try {
    const c = audioCtx(), b = c.createBuffer(1, pcm.length, M.RATE);
    b.getChannelData(0).set(pcm);
    const src = c.createBufferSource(), g = c.createGain();
    g.gain.value = gain; src.buffer = b; src.connect(g); g.connect(c.destination); src.start();
  } catch (e) { /* ohne Audio */ }
}
async function previewNote(m, r = S.trk, steps = 2) {
  const t = S.d.tracks[r], key = [m, JSON.stringify(t.src), JSON.stringify(t.tw), steps, S.d.bpm].join('|');
  let pcm = noteCache.get(key);
  if (!pcm) {
    if (t.src.type === 'synth') pcm = M.renderNote(m, t.src.inst, { bpm: S.d.bpm, steps, tweaks: t.tw, tail: 0.5 });
    else { await ensureLibs(); const res = await send({ job: 'note', m, t: JSON.parse(JSON.stringify(t)), bpm: S.d.bpm, kick: kickDesign(), steps }); pcm = res.pcm; }
    if (!pcm) return;
    if (noteCache.size > 80) noteCache.clear();
    noteCache.set(key, pcm);
  }
  playPcm(pcm);
}
const sampleNote = (r) => { const t = T.tonicOf(S.d.root); return r === 'bass' ? t - 24 : r === 'stab' ? t - 12 : r === 'perc' ? t + 12 : t; };

// ---------------------------------------------------------------- Zustand ändern
function commit(full = true) {
  const now = JSON.stringify(S.d);
  if (now !== lastSnap) { undo.push(lastSnap); redo = []; if (undo.length > 60) undo.shift(); lastSnap = now; }
  save(); schedule();
  if (full) view(); else refreshPage();
}
function setD(d) { S.d = T.sanitize(d, M.PRESET_IDS); S.bar = Math.min(S.bar, S.d.bars - 1); }
function doUndo(back = true) {
  const from = back ? undo : redo, to = back ? redo : undo;
  if (!from.length) return toast(back ? 'Nichts zum Rückgängigmachen' : 'Nichts zum Wiederholen', 1200);
  to.push(lastSnap);
  setD(JSON.parse(from.pop())); lastSnap = JSON.stringify(S.d);
  save(); schedule(); view(); toast(back ? 'Rückgängig' : 'Wiederholt', 800);
}
const scaleOf = () => T.scaleById(S.d.scale);
const keyLabel = () => `${T.NOTE_NAMES[S.d.root]} ${scaleOf().short || scaleOf().name}`;
const riff = () => (S.d.riff ? RF.cleanRiff(S.d.riff) : null);

// ---------------------------------------------------------------- Riff bauen
/** Passender Klang zur Form, solange der Lead-Klang nicht von Hand gewählt wurde */
function autoSound(rf) {
  const t = S.d.tracks.lead;
  if (!S.autoSnd || t.src.type !== 'synth') return;
  t.src.inst = RF.formById(rf.form).snd || 'hardlead';
}
function applyRiff(d, play = false) {
  setD(d); autoSound(S.d.riff);
  if (play) wantPlay = true;
  commit();
}
function rebuild(patch, best = false) {
  const rf = { ...(riff() || RF.defaultRiff()), ...patch };
  applyRiff(best ? RF.buildBest(S.d, rf) : RF.build(S.d, rf), true);
}
/** Drei weitere Vorschläge derselben Art (Form, Rhythmus, Akkordfolge) – der gewählte bleibt oben */
function moreLike(i) {
  const x = S.sugg[i]; if (!x) return;
  const more = RF.suggest(S.d, { ...x, form: x.form, rhythm: x.rhythm, prog: x.prog }, (S.seed++ * 7919 + (Date.now() % 9973)) >>> 0, 3).map((y) => y.d.riff);
  S.sugg = [x, ...more]; save();
}
function suggestions() {
  S.sugg = RF.suggest(S.d, { ...(riff() || RF.defaultRiff()), ...S.want }, (S.seed++ * 7919 + (Date.now() % 9973)) >>> 0, 4).map((x) => x.d.riff);
  save();
}

// ---------------------------------------------------------------- Bausteine
const chips = (attr, list, cur, cls = '') => `<div class="fx-chips ${cls}">${list.map(([v, l, st]) => `<button class="fx-chip${String(v) === String(cur) ? ' on' : ''}" ${attr}="${v}"${st ? ` style="${st}"` : ''}>${l}</button>`).join('')}</div>`;
const card = (title, inner, cls = '') => `<div class="kb-card ${cls}">${title ? `<h3>${title}</h3>` : ''}${inner}</div>`;
const seg = (attr, list, cur) => `<div class="seg seg-full">${list.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
function trackChips() {
  return `<div class="mk-tracks">${T.ROLES.map((r) => { const t = S.d.tracks[r.id]; return `<button class="mk-trk${S.trk === r.id ? ' on' : ''}${t.on ? '' : ' off'}" data-trk="${r.id}" style="--c:${r.color}"><b>${esc(r.name)}</b><small>${t.on ? t.notes.length + ' Töne' : 'aus'}${t.mute ? ' · M' : ''}${t.solo ? ' · S' : ''}</small></button>`; }).join('')}</div>`;
}
const srcName = (t) => (t.src.type === 'synth' ? M.presetById(t.src.inst).name : t.src.type === 'fx' ? 'FX: ' + fxType(t.src.fx.type).label.replace('\u00ad', '') : t.src.type === 'kicktop' ? 'Kick-Top' : 'Sample: ' + (t.src.lib?.name || '–'));

// ---------------------------------------------------------------- 1 Riff
const rhyBox = (id) => `<span class="rf-rhy">${[...RF.rhythmById(id).p].map((c) => `<i class="${c === 'x' ? 'x' : c === '-' ? 'h' : ''}"></i>`).join('')}</span>`;
const SWINGS = [[0, 'Gerade'], [0.08, 'Leicht'], [0.16, 'Mittel'], [0.25, 'Stark']];
const PUMPS = [[0, 'Aus'], [0.35, 'Leicht'], [0.6, 'Mittel'], [0.85, 'Hart']];
const nearest = (list, v) => list.reduce((a, x) => (Math.abs(x[0] - (v || 0)) < Math.abs(a[0] - (v || 0)) ? x : a))[0];
const sameRf = (a, b) => !!a && !!b && ['form', 'rhythm', 'prog', 'seed'].every((k) => a[k] === b[k]);
function pageBauen() {
  const D = S.d, rf = riff(), w = S.want;
  const fSel = w.form !== 'auto' ? RF.formById(w.form) : rf ? RF.formById(rf.form) : null;
  const rSel = w.rhythm !== 'auto' ? w.rhythm : rf?.rhythm;
  const pSel = w.prog !== 'auto' ? w.prog : rf?.prog;
  const cur = rf ? `<div class="kb-card rf-cur">
      <div class="rf-curhead"><div><small>Aktuelles Riff</small><b>${esc(RF.formById(rf.form).name)}</b><span>${esc(RF.rhythmById(rf.rhythm).name)} · ${esc(RF.progLabel(D.root, rf.prog))} · ${D.bars} Takte</span></div>${rhyBox(rf.rhythm)}</div>
      <div class="ml-grid rf-vary">${RF.VARY.map(([id, l]) => `<button class="ml-tbtn" data-vary="${id}">${ic('dup')}<span>${esc(l)}</span></button>`).join('')}</div>
      <p class="fx-hint">Variieren ändert immer nur eine Sache – der Rest bleibt.</p></div>` : '';
  const sug = `<button class="btn primary large kb-wide" data-act="sugg">${ic('sparkle')}<span>${S.sugg.length ? 'Neue Vorschläge' : '4 Vorschläge bauen'}</span></button>
    ${S.sugg.length ? `<div class="rf-sugg">${S.sugg.map((x, i) => { const on = sameRf(x, rf); return `<div class="rf-srow${on ? ' on' : ''}"><button class="rf-main" data-take="${i}">
      <canvas data-sv="${i}" aria-hidden="true"></canvas><div><b>${esc(RF.formById(x.form).name)}</b><small>${esc(RF.rhythmById(x.rhythm).name)} · ${esc(RF.progLabel(D.root, x.prog))}</small></div>
      <span class="rf-take">${on ? ic('check') : ic('play')}</span></button><button class="rf-more" data-more="${i}" aria-label="Mehr in dieser Art">${ic('plus')}<small>Mehr</small></button></div>`; }).join('')}</div>
      <p class="fx-hint">Antippen nimmt den Vorschlag und spielt ihn ab. „Mehr“ baut drei weitere in genau dieser Art. „Zurück“ holt den vorherigen.</p>` : ''}`;
  const base = card('Tonart & Länge', `${chips('data-root', T.NOTE_NAMES.map((n, i) => [i, n]), D.root, 'rf-roots')}
    ${chips('data-scale', RF.KEY_SCALES.map((id) => [id, esc(T.scaleById(id).name)]), D.scale)}
    <p class="fx-hint">${esc(T.scaleById(D.scale).desc || '')}</p>
    ${chips('data-bars', [2, 4, 8, 16].map((b) => [b, `${b} Takte`]), D.bars, 'kb-center')}`);
  const form = card('Riff-Form', `${chips('data-wform', [['auto', 'Offen'], ...RF.FORMS.map((f) => [f.id, esc(f.name)])], w.form)}
    <p class="fx-hint">${fSel ? esc(fSel.desc) : 'Offen: die Vorschläge probieren verschiedene Formen.'}</p>`);
  const rhy = card('Rhythmus', `${chips('data-wrhy', [['auto', 'Passend zur Form'], ...RF.RHYTHMS.map((r) => [r.id, esc(r.name)])], w.rhythm)}
    ${rSel ? `<div class="rf-rhyrow">${rhyBox(rSel)}<small>Kick auf 1, 5, 9, 13 – ■ Anschlag, ▬ gehalten</small></div>` : ''}`);
  const prog = card('Akkordfolge', `${chips('data-wprog', [['auto', 'Offen'], ...RF.PROGS.map((x) => [x.id, esc(x.name)])], w.prog)}
    ${pSel ? `<p class="fx-hint"><b>${esc(RF.progLabel(D.root, pSel))}</b> – ${esc(RF.progById(pSel).desc)}</p>` : '<p class="fx-hint">Offen: dunkle Folgen bevorzugt, oft nur ein Akkord – im Tekk trägt das Riff, nicht die Harmonie.</p>'}`);
  const r0 = rf || RF.defaultRiff();
  const feel = card('Charakter', `<div class="rf-row"><small>Reibung</small>${seg('data-spice', RF.SPICE.map(([v, l]) => [v, l]), r0.spice)}</div>
    <p class="fx-hint">${esc(RF.SPICE.find((x) => x[0] === r0.spice)[2])}. Schräge Töne nur als Anlauf in einen Schlag – nie wild verteilt.</p>
    <div class="rf-row"><small>Pitch</small>${seg('data-pfx', RF.PFX, r0.pfx)}</div>
    <div class="rf-row"><small>Aufbau</small>${chips('data-arr', RF.ARRS.map(([v, l]) => [v, l]), r0.arr)}</div>
    <p class="fx-hint">${esc(RF.ARRS.find((x) => x[0] === r0.arr)[2])}.</p>
    <div class="rf-row"><small>Groove</small>${seg('data-swing', SWINGS, nearest(SWINGS, D.swing))}</div>
    <div class="rf-row"><small>Pumpen</small>${seg('data-pump', PUMPS, nearest(PUMPS, D.pump))}</div>
    <p class="fx-hint">Groove schiebt jede zweite Sechzehntel nach hinten (auch im MIDI). Pumpen duckt alles bei jedem Kick-Schlag weg und lässt es wieder aufatmen – die Electribe kann kein Sidechain, deshalb ist das Pumpen direkt in die exportierten Loops gerechnet (nur wenn die Kick an ist).</p>`);
  const acc = card('Begleitung', `<div class="rf-row"><small>Layer</small>${chips('data-layer', RF.LAYERS, r0.layer)}</div>
    <div class="rf-row"><small>Stabs</small>${chips('data-stab', RF.STABS, r0.stab)}</div>
    <div class="rf-row"><small>Bass</small>${chips('data-bass', RF.BASS, r0.bass)}</div>
    <p class="fx-hint">Folgen den Akkorden, der Lead bleibt unverändert. Im Hardtekk ist die Kick oft selbst der Bass – Bass daher meist aus lassen.</p>`);
  const arr = card('Arrangement', `<canvas class="mk-arr" id="mkArr" aria-label="Arrangement aller Spuren"></canvas><p class="fx-hint">Antippen öffnet die Spur und den Takt im Editor.</p>`);
  return cur + sug + base + form + rhy + prog + feel + acc + arr;
}
/** Mini-Ansicht eines Vorschlags */
function drawSugg() {
  for (const cv of $$('#mlPage canvas[data-sv]')) {
    const rf = S.sugg[+cv.dataset.sv];
    if (!rf) continue;
    const c = prepCanvas(cv, 40); if (!c) continue;
    const { g, w, h } = c, d = RF.build(S.d, rf), ns = d.tracks.lead.notes, N = Math.min(4, d.bars) * T.SPB;
    g.clearRect(0, 0, w, h);
    for (let b = 0; b <= N / T.SPB; b++) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect((b * T.SPB / N) * w, 0, 1, h); }
    const vis = ns.filter((n) => n.s < N);
    if (!vis.length) continue;
    let lo = Math.min(...vis.map((n) => n.m)) - 1, hi = Math.max(...vis.map((n) => n.m)) + 1; if (hi - lo < 10) { const m = (hi + lo) / 2; lo = m - 5; hi = m + 5; }
    g.fillStyle = COL.lead;
    for (const n of vis) g.fillRect((n.s / N) * w, h - 3 - ((n.m - lo) / (hi - lo)) * (h - 6), Math.max(2, (n.l / N) * w - 1), 3);
  }
}
const ARR_ROW = 22;
function drawArr() {
  const cv = $('#mkArr'), D = S.d;
  if (!cv) return;
  const rows = T.ROLE_IDS.filter((r) => D.tracks[r].on || D.tracks[r].notes.length);
  const c = prepCanvas(cv, (rows.length + 1) * ARR_ROW + 4); if (!c) return;
  const { g, w } = c, N = D.bars * T.SPB, LW = 52, cw = (w - LW) / N;
  g.clearRect(0, 0, w, c.h);
  g.font = '600 10.5px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
  for (let b = 0; b <= D.bars; b++) { g.fillStyle = b % 4 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)'; g.fillRect(LW + b * T.SPB * cw, 0, 1, c.h); }
  rows.forEach((r, i) => {
    const t = D.tracks[r], y = i * ARR_ROW, col = role(r).color;
    g.fillStyle = t.on && !t.mute ? col : 'rgba(235,235,245,0.3)'; g.fillText(role(r).name, 2, y + ARR_ROW / 2);
    if (!t.notes.length) return;
    let lo = Math.min(...t.notes.map((n) => n.m)), hi = Math.max(...t.notes.map((n) => n.m)); if (hi - lo < 6) { lo -= 3; hi += 3; }
    g.fillStyle = hexA(col, t.on && !t.mute ? 0.95 : 0.3);
    for (const n of t.notes) g.fillRect(LW + n.s * cw, y + ARR_ROW - 4 - ((n.m - lo) / (hi - lo)) * (ARR_ROW - 8), Math.max(1.5, n.l * cw - 0.5), 2.5);
  });
  const ky = rows.length * ARR_ROW;
  g.fillStyle = D.kick.on ? '#ff375f' : 'rgba(235,235,245,0.3)'; g.fillText('Kick', 2, ky + ARR_ROW / 2);
  if (D.kick.on) { g.fillStyle = 'rgba(255,55,95,0.85)'; for (const s of T.kickHits(D)) g.fillRect(LW + s * cw, ky + 6, Math.max(1.5, cw - 0.5), ARR_ROW - 12); }
  const ps = playStep(); if (ps >= 0) { g.fillStyle = '#fff'; g.fillRect(LW + ps * cw, 0, 1.5, c.h); }
  cv._rows = rows; cv._lw = LW;
}

// ---------------------------------------------------------------- 2 Editor
function pageEditor() {
  const D = S.d, t = trk(), r = role();
  const toolBtns = TOOLS.map(([id, l, i]) => `<button class="ml-tool${S.tool === id ? ' on' : ''}" data-tool="${id}">${ic(i)}<span>${l}</span></button>`).join('');
  const sub = S.tool === 'pen' ? `<div class="ml-sub"><small>Raster / Länge:</small>${chips('data-len', LENS, S.len)}</div>`
    : S.tool === 'fx' ? `<div class="ml-sub"><small>Ton antippen:</small>${chips('data-fxp', T.FX.slice(1).map(([v, l, sym]) => [v, `${sym} ${l}`]), S.fxp, 'ml-scroll')}</div>`
      : `<p class="ml-subhint">${{ erase: 'Töne antippen oder darüber wischen zum Löschen.', slide: 'Ton antippen: rutscht in den nächsten Ton (Slide).', accent: 'Ton antippen: betont ↔ leise. Feiner geht’s im Velocity-Streifen.' }[S.tool]}</p>`;
  return `${trackChips()}
  ${t.on ? '' : `<div class="mk-off">${esc(r.name)} ist aus. <button class="btn small" data-on="${S.trk}" data-ov="1">Einschalten</button></div>`}
  <canvas class="ml-over" id="mlOver" aria-label="Übersicht aller Takte"></canvas>
  <div class="ml-tools mk-tools">${toolBtns}</div>
  ${sub}
  <div class="ml-rollbox"><div class="ml-rollbar">
    <button class="round-btn ml-mplay" data-act="mplay" aria-label="Abspielen">${ic('play')}</button>
    <button class="icon-btn" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}>${ic('undo')}</button>
    <button class="icon-btn" data-act="redo" aria-label="Wiederholen"${redo.length ? '' : ' disabled'}>${ic('redo')}</button>
    <span class="mk-barlbl">Takt ${S.bar + 1}</span>
    <button class="btn small ml-chrom" data-act="rows">${S.rows === 'chrom' ? 'Nur Skala' : 'Alle 12'}</button>
  </div>
  <div class="ml-rollwrap"><canvas class="ml-klane" id="mlKick" aria-label="Kick-Streifen"></canvas><canvas class="ml-roll" id="mlRoll" aria-label="Noten-Raster"></canvas><canvas class="ml-vlane" id="mlVel" aria-label="Velocity"></canvas><canvas class="ml-pblane" id="mlPb" aria-label="Pitch-Kurve"></canvas></div></div>
  <p class="ml-subhint ml-lanehint"><b>Kick</b> oben: Schläge an/aus. <b>Velocity</b> unten: Lautstärke je Ton ziehen. <b>Pitch</b>: eine Kurve malen – die ${esc(r.name)}-Spur wird hoch- und runtergebogen, statt sauber Töne zu spielen.</p>
  ${card('Takt ' + (S.bar + 1), `<div class="ml-grid ml-grid3">
      <button class="ml-tbtn" data-ai="bar"${D.riff ? '' : ' disabled'}>${ic('sparkle')}<span>Takt ${S.bar + 1} neu</span></button>
      <button class="ml-tbtn" data-ai="copy"${S.bar ? '' : ' disabled'}>${ic('copy')}<span>Wie Takt 1</span></button>
      <button class="ml-tbtn" data-ai="all"${D.riff ? '' : ' disabled'}>${ic('revert')}<span>Riff neu bauen</span></button></div>
    <p class="fx-hint">„Takt neu“ ändert nur die Töne dieses Takts – Form und Rhythmus bleiben. „Riff neu bauen“ setzt alle Spuren auf das Riff zurück.</p>`)}
  ${card('Bearbeiten', `${chips('data-scope', [['bar', `Nur Takt ${S.bar + 1}`], ['all', 'Alle Takte']], S.scope, 'kb-center')}
    <div class="ml-grid">${T.EDITS.map(([id, l]) => `<button class="ml-tbtn" data-edit="${id}"><span>${esc(l)}</span></button>`).join('')}</div>
    <div class="ml-grid ml-grid3">${T.PB_PRESETS.map((p) => `<button class="ml-tbtn" data-pbp="${p.id}">${ic('sliders')}<span>${esc(p.name)}</span></button>`).join('')}<button class="ml-tbtn" data-pbp="clear">${ic('minus')}<span>Pitch gerade</span></button></div>
    <button class="btn small danger-text" data-edit="clear">${ic('trash')}${S.scope === 'all' ? `${esc(r.name)} leeren` : `Takt ${S.bar + 1} leeren`}</button>`)}
  ${card('Kick', `<div class="ml-kpats">${T.KICK_PATS.map((k) => `<button class="ml-kpat" data-kpat="${k.id}"><b>${esc(k.name)}</b><small>${esc(k.desc)}</small><canvas data-kpre="${k.id}"></canvas></button>`).join('')}</div>
    <p class="fx-hint">Gilt für ${S.scope === 'all' ? 'alle Takte' : `Takt ${S.bar + 1}`}. „Halb-halb“ ist das halbe Pattern: vorne Kick, hinten Melo.</p>`)}`;
}
function prepCanvas(cv, cssH) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cssH) cv.style.height = cssH + 'px';
  const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (!w || !h) return null;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w: cv.clientWidth, h: cv.clientHeight };
}
const LABW = 38;
const RANGE = { lead: [-7, 26], konter: [-7, 31], stab: [-19, 14], bass: [-31, -5], fx: [-2, 36], perc: [-5, 26] };
const roll = {
  rows: [], rowH: 18, drag: null,
  layout() {
    const D = S.d, t = trk(), tonic = T.tonicOf(D.root), [a, b] = RANGE[S.trk];
    let lo = tonic + a, hi = tonic + b;
    for (const n of T.barNotes(t, S.bar)) { lo = Math.min(lo, n.m - 1); hi = Math.max(hi, n.m + 1); }
    const has = new Set(T.barNotes(t, S.bar).map((n) => n.m));
    this.rows = [];
    for (let m = hi; m >= lo; m--) if (S.rows === 'chrom' || T.inScale(m, D.root, D.scale) || has.has(m)) this.rows.push(m);
    this.rowH = S.rows === 'chrom' ? 17 : 24;
    const cv = $('#mlRoll');
    if (!cv) return;
    cv.style.height = this.rows.length * this.rowH + 'px';
    this.draw();
  },
  geo() { const cv = $('#mlRoll'); if (!cv) return null; const w = cv.clientWidth; return { cv, w, cw: (w - LABW) / T.SPB }; },
  rowOf(y) { return Math.max(0, Math.min(this.rows.length - 1, Math.floor(y / this.rowH))); },
  draw() {
    const cv = $('#mlRoll');
    if (!cv) return;
    const c = prepCanvas(cv);
    if (!c) return;
    const { g, w, h } = c, D = S.d, t = trk(), col = role().color, cw = (w - LABW) / T.SPB, rh = this.rowH, b0 = S.bar * T.SPB;
    const rootPc = T.mod(D.root, 12);
    g.clearRect(0, 0, w, h);
    g.font = '600 10px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle';
    this.rows.forEach((m, i) => {
      const y = i * rh, pc = T.mod(m, 12), inSc = T.inScale(m, D.root, D.scale);
      g.fillStyle = !inSc ? 'rgba(0,0,0,0.32)' : pc === rootPc ? 'rgba(255,159,10,0.09)' : i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.045)';
      g.fillRect(LABW, y, w - LABW, rh - 1);
      g.fillStyle = pc === rootPc ? 'rgba(255,159,10,0.22)' : 'rgba(255,255,255,0.05)';
      g.fillRect(0, y, LABW - 2, rh - 1);
      g.fillStyle = pc === rootPc ? '#ff9f0a' : inSc ? 'rgba(235,235,245,0.75)' : 'rgba(235,235,245,0.32)';
      g.textAlign = 'left';
      g.fillText(T.noteName(m), 4, y + rh / 2);
    });
    if (D.kick.on) { const z = T.kickZone(D); g.fillStyle = 'rgba(255,55,95,0.07)'; for (let s = 0; s < T.SPB; s++) if (z.has(b0 + s)) g.fillRect(LABW + s * cw, 0, cw, h); }
    for (let s = 0; s <= T.SPB; s++) { g.fillStyle = s % 4 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)'; g.fillRect(LABW + Math.round(s * cw) - (s === T.SPB ? 1 : 0), 0, s % 4 === 0 ? 1.5 : 1, h); }
    // andere Spuren als Schatten
    for (const r of T.ROLE_IDS) {
      if (r === S.trk || !D.tracks[r].on) continue;
      g.fillStyle = hexA(role(r).color, 0.16);
      for (const n of T.barNotes(D.tracks[r], S.bar)) { const i = this.rows.indexOf(n.m); if (i >= 0) g.fillRect(LABW + (n.s - b0) * cw + 2, i * rh + rh / 2 - 2, Math.max(3, n.l * cw - 4), 4); }
    }
    const ns = t.notes.filter((n) => n.s < b0 + T.SPB && n.s + n.l > b0);
    const yOf = (m) => { const i = this.rows.indexOf(m); return i < 0 ? -1 : i * rh; };
    for (const n of ns) {
      const y = yOf(n.m);
      if (y < 0) continue;
      const x0 = LABW + Math.max(0, n.s - b0) * cw, x1 = LABW + Math.min(T.SPB, n.s + n.l - b0) * cw;
      g.fillStyle = this.drag?.note === n ? '#fff' : hexA(col, 0.4 + 0.6 * n.v);
      rr(g, x0 + 1.5, y + 1.5, Math.max(4, x1 - x0 - 3), rh - 3, 4); g.fill();
      if (n.v >= 0.95) { g.fillStyle = '#fff'; g.fillRect(x0 + 1.5, y + 1.5, 2.5, rh - 3); }
      g.fillStyle = '#1c1c1e'; g.textAlign = 'left';
      if (n.fx) g.fillText(FX_SYM[n.fx], x0 + 5, y + rh / 2);
      if (n.sl) {
        const nx = t.notes.find((q) => q.s > n.s), ny = nx ? yOf(nx.m) : -1;
        g.strokeStyle = '#ffd60a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x1 - 4, y + rh / 2);
        g.lineTo(nx ? LABW + Math.min(T.SPB + 0.3, nx.s - b0) * cw : x1 + 6, ny >= 0 ? ny + rh / 2 : y + rh / 2 + 6); g.stroke();
      }
    }
    if (T.hasPb(t)) {
      const pxSemi = rh;
      g.strokeStyle = 'rgba(100,210,255,0.9)'; g.lineWidth = 2; g.lineJoin = 'round';
      for (const n of ns) {
        const y = yOf(n.m); if (y < 0) continue;
        const a = Math.max(n.s, b0), b = Math.min(n.s + n.l, b0 + T.SPB);
        g.beginPath();
        for (let x = a; x <= b + 1e-6; x += 0.25) { const px = LABW + (x - b0) * cw, py = Math.max(1, Math.min(h - 1, y + rh / 2 - T.pbAt(t, x) * pxSemi)); if (x === a) g.moveTo(px, py); else g.lineTo(px, py); }
        g.stroke();
      }
    }
    const ps = playStep();
    if (ps >= b0 && ps < b0 + T.SPB) { g.fillStyle = '#fff'; g.fillRect(LABW + (ps - b0) * cw, 0, 2, h); }
  },
  noteAt(step, m) { return trk().notes.find((n) => n.m === m && step >= n.s && step < n.s + n.l); },
  pos(e) {
    const G = this.geo(), r = G.cv.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const st = Math.max(0, Math.min(T.SPB - 1, Math.floor((x - LABW) / G.cw)));
    return { x, y, st, abs: S.bar * T.SPB + st, row: this.rowOf(y), m: this.rows[this.rowOf(y)] };
  },
  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = this.pos(e), t = trk();
    if (p.x < LABW) { previewNote(p.m); return; }
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    const hit = this.noteAt(p.abs, p.m);
    if (!t.on) t.on = true;
    switch (S.tool) {
      case 'erase': if (hit) { t.notes = t.notes.filter((n) => n !== hit); this.draw(); } this.drag = { t: 'erase' }; break;
      case 'slide': if (hit) { hit.sl = !hit.sl; previewNote(hit.m); commit(false); } break;
      case 'accent': if (hit) { hit.v = hit.v >= 0.95 ? 0.6 : 1; previewNote(hit.m); commit(false); } break;
      case 'fx': if (hit) { hit.fx = hit.fx === S.fxp ? 0 : S.fxp; toast(`${T.FX[hit.fx][2]} ${T.FX[hit.fx][1]}`, 700); commit(false); } break;
      default:
        if (hit) { this.drag = { t: 'grab', note: hit, st0: p.st, s0: hit.s, m0: hit.m, row0: p.row, moved: false }; previewNote(hit.m, S.trk, hit.l); }
        else {
          const l = Math.min(S.len, T.SPB - p.st), st = S.len >= 2 ? p.st - (p.st % Math.min(4, S.len)) : p.st, n = { s: S.bar * T.SPB + st, l: Math.min(l, T.SPB - st), m: p.m, v: 0.85, sl: false, fx: 0 };
          if (!t.poly) t.notes = t.notes.filter((q) => !(q.s >= n.s && q.s < n.s + n.l));
          t.notes.push(n); t.notes = T.fixOverlaps(t.notes, t.poly);
          this.drag = { t: 'new', note: n, st0: st };
          previewNote(n.m, S.trk, n.l);
        }
        this.draw();
    }
  },
  move(e) {
    const dr = this.drag;
    if (!dr) return;
    const p = this.pos(e), t = trk();
    if (dr.t === 'erase') { const hit = this.noteAt(p.abs, p.m); if (hit) { t.notes = t.notes.filter((n) => n !== hit); this.draw(); } return; }
    const n = dr.note;
    if (dr.t === 'new') { n.l = Math.max(1, p.st - dr.st0 + 1); t.notes = T.fixOverlaps(t.notes, t.poly); this.draw(); return; }
    if (dr.t === 'grab') {
      if (p.row !== dr.row0 || p.st !== dr.st0) dr.moved = true;
      if (p.m !== n.m && p.row !== dr.row0) { n.m = p.m; previewNote(n.m); }
      const s = Math.max(S.bar * T.SPB, Math.min(S.bar * T.SPB + T.SPB - n.l, dr.s0 + (p.st - dr.st0)));
      if (s !== n.s) { n.s = s; dr.moved = true; }
      this.draw();
    }
  },
  up() {
    const dr = this.drag;
    this.drag = null;
    if (!dr) return;
    const t = trk();
    if (dr.t === 'grab' && !dr.moved) t.notes = t.notes.filter((n) => n !== dr.note);
    t.notes = T.fixOverlaps(t.notes, t.poly);
    commit(false);
  },
};
/** Kick-Streifen über dem Raster */
const KH = 26;
const klane = {
  drag: null,
  draw() {
    const cv = $('#mlKick');
    if (!cv) return;
    const c = prepCanvas(cv, KH);
    if (!c) return;
    const { g, w, h } = c, D = S.d, cw = (w - LABW) / T.SPB, st = new Set(D.kick.steps[S.bar] || []);
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,55,95,0.16)'; g.fillRect(0, 0, LABW - 2, h - 1);
    g.fillStyle = D.kick.on ? '#ff375f' : 'rgba(235,235,245,0.35)'; g.font = '700 10px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText('KICK', 4, h / 2);
    for (let s = 0; s < T.SPB; s++) {
      const x = LABW + s * cw;
      g.fillStyle = s % 4 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
      g.fillRect(x + 1, 2, cw - 2, h - 5);
      if (st.has(s)) { g.fillStyle = D.kick.on ? '#ff375f' : 'rgba(255,55,95,0.35)'; rr(g, x + 2, 3, cw - 4, h - 7, 4); g.fill(); }
    }
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h - 1, w, 1);
  },
  step(e) { const cv = $('#mlKick'), r = cv.getBoundingClientRect(), cw = (r.width - LABW) / T.SPB; return Math.floor((e.clientX - r.left - LABW) / cw); },
  down(e) {
    const s = this.step(e);
    if (s < 0 || s >= T.SPB) return;
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    this.drag = { on: !S.d.kick.steps[S.bar].includes(s), last: -1 };
    this.set(s);
  },
  set(s) {
    if (s < 0 || s >= T.SPB || s === this.drag.last) return;
    this.drag.last = s;
    const D = S.d, st = new Set(D.kick.steps[S.bar]);
    if (this.drag.on) st.add(s); else st.delete(s);
    D.kick.steps[S.bar] = [...st].sort((a, b) => a - b);
    if (this.drag.on) D.kick.on = true;
    this.draw(); roll.draw();
  },
  move(e) { if (this.drag) this.set(this.step(e)); },
  up() { if (!this.drag) return; this.drag = null; commit(false); },
};
/** Velocity-Streifen: Lautstärke je Ton */
const VH = 54;
const vlane = {
  drag: false,
  draw() {
    const cv = $('#mlVel');
    if (!cv) return;
    const c = prepCanvas(cv, VH);
    if (!c) return;
    const { g, w, h } = c, cw = (w - LABW) / T.SPB, b0 = S.bar * T.SPB, col = role().color;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, LABW - 2, h);
    g.fillStyle = 'rgba(235,235,245,0.6)'; g.font = '700 9.5px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('VEL', 6, h / 2);
    for (let s = 0; s <= T.SPB; s += 4) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(LABW + s * cw, 0, 1, h); }
    for (const n of T.barNotes(trk(), S.bar)) { const bh = (h - 6) * n.v; g.fillStyle = hexA(col, 0.85); g.fillRect(LABW + (n.s - b0) * cw + 2, h - 3 - bh, Math.max(3, cw - 4), bh); }
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h - 1, w, 1);
  },
  set(e) {
    const cv = $('#mlVel'), r = cv.getBoundingClientRect(), cw = (r.width - LABW) / T.SPB;
    const s = Math.floor((e.clientX - r.left - LABW) / cw); if (s < 0 || s >= T.SPB) return;
    const v = Math.max(0.1, Math.min(1, 1 - (e.clientY - r.top - 3) / (r.height - 6)));
    let any = false;
    for (const n of trk().notes) if (n.s === S.bar * T.SPB + s) { n.v = Math.round(v * 100) / 100; any = true; }
    if (any) { this.draw(); roll.draw(); }
  },
  down(e) { e.preventDefault(); e.target.setPointerCapture?.(e.pointerId); this.drag = true; this.set(e); },
  move(e) { if (this.drag) this.set(e); },
  up() { if (!this.drag) return; this.drag = false; commit(false); },
};
/** Pitch-Streifen: freie Tonhöhen-Kurve der Spur (±24 Halbtöne) */
const PH = 92;
const pblane = {
  drag: null,
  draw() {
    const cv = $('#mlPb');
    if (!cv) return;
    const c = prepCanvas(cv, PH);
    if (!c) return;
    const { g, w, h } = c, t = trk(), cw = (w - LABW) / T.SPB, b0 = S.bar * T.SPB, mid = h / 2, k = (h / 2 - 4) / T.PB_MAX;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(100,210,255,0.1)'; g.fillRect(0, 0, LABW - 2, h);
    g.font = '600 10px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#64d2ff';
    g.fillText('PITCH', 3, 10); g.fillStyle = 'rgba(235,235,245,0.45)'; g.fillText('+24', 6, 24); g.fillText('0', 14, mid); g.fillText('−24', 6, h - 12);
    for (const v of [-24, -12, 12, 24]) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(LABW, mid - v * k, w - LABW, 1); }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(LABW, mid, w - LABW, 1);
    for (let s = 0; s <= T.SPB; s += 4) { g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(LABW + s * cw, 0, 1, h); }
    g.fillStyle = hexA(role().color, 0.16);
    for (const n of T.barNotes(t, S.bar)) g.fillRect(LABW + (n.s - b0) * cw + 1, mid - 3, Math.max(3, n.l * cw - 2), 6);
    if (!T.hasPb(t)) { g.fillStyle = 'rgba(235,235,245,0.4)'; g.textAlign = 'center'; g.fillText('Hier eine Kurve malen ↕', LABW + (w - LABW) / 2, mid - 14); return; }
    g.strokeStyle = '#64d2ff'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= T.SPB * T.PBR; i++) { const x = b0 + i / T.PBR, px = LABW + (i / T.PBR) * cw, py = mid - T.pbAt(t, Math.min(x, b0 + T.SPB - 1e-3)) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
    g.stroke();
  },
  pt(e) {
    const cv = $('#mlPb'), r = cv.getBoundingClientRect(), cw = (r.width - LABW) / T.SPB, k = (r.height / 2 - 4) / T.PB_MAX;
    let v = (r.height / 2 - (e.clientY - r.top)) / k;
    v = Math.max(-T.PB_MAX, Math.min(T.PB_MAX, Math.abs(v) < 0.8 ? 0 : v));
    return { x: S.bar * T.SPB + Math.max(0, Math.min(T.SPB - 1e-3, (e.clientX - r.left - LABW) / cw)), v, inLab: e.clientX - r.left < LABW };
  },
  down(e) {
    const p = this.pt(e);
    if (p.inLab) return;
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    this.drag = p;
    T.drawPb(S.d, S.trk, p.x, p.v, p.x, p.v);
    this.draw(); roll.draw();
  },
  move(e) {
    if (!this.drag) return;
    const p = this.pt(e);
    T.drawPb(S.d, S.trk, this.drag.x, this.drag.v, p.x, p.v);
    this.drag = p;
    this.draw(); roll.draw();
  },
  up() { if (!this.drag) return; this.drag = null; if (!T.hasPb(trk())) trk().pb = []; commit(false); },
};
function drawKickPreviews() {
  for (const cv of $$('#mlPage [data-kpre]')) {
    const k = T.kickPatById(cv.dataset.kpre), c = prepCanvas(cv);
    if (!c) continue;
    const { g, w, h } = c, cw = w / 64;
    g.clearRect(0, 0, w, h);
    for (let b = 0; b < 4; b++) {
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(b * 16 * cw, 0, 1, h);
      g.fillStyle = '#ff375f';
      for (const s of k.f(b)) g.fillRect((b * 16 + s) * cw + 1, 3, Math.max(2, cw - 1), h - 6);
    }
  }
}
/** Übersicht aller Takte der Spur (antippen wählt den Takt) */
function drawMini() {
  const cv = $('#mlOver');
  if (!cv) return;
  const c = prepCanvas(cv);
  if (!c) return;
  const { g, w, h } = c, D = S.d, N = D.bars * T.SPB, ns = trk().notes, bw = w / D.bars, col = role().color;
  g.clearRect(0, 0, w, h);
  for (let b = 0; b < D.bars; b++) { g.fillStyle = hexA(b % 4 === 0 ? '#bf8cff' : '#8e8e93', b === S.bar ? 0.3 : 0.1); g.fillRect(b * bw + 1, 0, bw - 2, h); }
  g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(S.bar * bw + 1, 1, bw - 2, h - 2);
  if (D.kick.on) { g.fillStyle = 'rgba(255,55,95,0.7)'; for (const t of T.kickHits(D)) g.fillRect((t / N) * w, h - 3, Math.max(2, w / N - 1), 3); }
  if (ns.length) {
    let lo = Math.min(...ns.map((n) => n.m)) - 2, hi = Math.max(...ns.map((n) => n.m)) + 2;
    if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = mid - 6; hi = mid + 6; }
    g.fillStyle = col;
    for (const n of ns) g.fillRect((n.s / N) * w, h - 4 - ((n.m - lo) / (hi - lo)) * (h - 8), Math.max(2, (n.l / N) * w - 1), 3);
  }
  const ps = playStep();
  if (ps >= 0) { g.fillStyle = '#fff'; g.fillRect((ps / N) * w, 0, 1.5, h); }
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------------------------------------------------------------- 3 Sound & Mix
function pageKlang() {
  const D = S.d, t = trk(), r = role();
  const srcSeg = seg('data-src', T.SRC_TYPES, t.src.type);
  let src = '';
  const baseRow = `<div class="mk-base"><span>Grundton der Quelle</span><button class="btn small plain" data-base="-12">−12</button><button class="btn small plain" data-base="-1">−</button><b>${T.noteName(t.src.base)}</b><button class="btn small plain" data-base="1">+</button><button class="btn small plain" data-base="12">+12</button></div>
    <p class="fx-hint">Der Ton, auf dem die Quelle original klingt. Stimmt er nicht, ist alles gleich verschoben – dann hier nachstellen.</p>`;
  if (t.src.type === 'synth') {
    const cur = M.presetById(t.src.inst), cat = S.icat && M.CATS.some(([c]) => c === S.icat) ? S.icat : cur.cat;
    src = `${chips('data-icat', M.CATS.map(([c, l]) => [c, esc(l)]), cat, 'ml-scroll')}
      <div class="kb-styles mk-insts">${M.PRESETS.filter((p) => p.cat === cat).map((p) => `<button class="kb-style${p.id === t.src.inst ? ' on' : ''}" data-inst="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('')}</div>`;
  } else if (t.src.type === 'fx') {
    const ft = fxType(t.src.fx.type);
    src = `<p class="fx-hint">Ein FX-Ton aus dem FX-Generator spielt die Noten – jeder Ton wird über Pitch auf die Notenhöhe gezogen. So klingt die Melo nach Effekt statt nach Instrument.</p>
      ${chips('data-fxtype', TONAL_FX.map((x) => [x.id, esc(x.label.replace('\u00ad', ''))]), ft.id, 'ml-scroll')}
      ${chips('data-fxstyle', ft.styles.map((s, i) => [i, esc(s)]), t.src.fx.style)}
      <button class="btn small" data-act="fxseed">${ic('sparkle')}Andere Variante</button>${baseRow}`;
  } else if (t.src.type === 'kicktop') {
    src = `<p class="fx-hint">Die Top-Kick aus deinem Kick-Builder wird zum Instrument – kurz, hart, gepitcht. Klassischer Trick für Kick-Melos.</p>
      <div class="kb-checks"><label class="kb-check"><input type="checkbox" data-oneshot${t.src.oneshot ? ' checked' : ''}> Ganz ausklingen lassen (One-Shot)</label></div>${baseRow}`;
  } else {
    const list = lib.samples.slice(0, 120);
    src = list.length ? `<div class="mk-libs">${list.map((x) => `<button class="mk-lib${t.src.lib?.uid === x.uid ? ' on' : ''}" data-lib="${x.uid}">${esc(x.name || 'Sample')}</button>`).join('')}</div>
      <div class="kb-checks"><label class="kb-check"><input type="checkbox" data-oneshot${t.src.oneshot ? ' checked' : ''}> Ganz ausklingen lassen (One-Shot)</label></div>${baseRow}`
      : '<p class="fx-hint">Deine Bibliothek ist leer. Lade zuerst eine .all oder Samples – dann kannst du jedes Sample als Melo-Quelle nehmen.</p>';
  }
  const tw = t.tw;
  return `${trackChips()}
  ${card(`${esc(r.name)}: Quelle`, `${srcSeg}${src}`)}
  ${card('Klang formen', `${chips('data-oct', [[-2, '−2 Okt'], [-1, '−1'], [0, '0'], [1, '+1'], [2, '+2 Okt']], tw.oct, 'kb-center')}
    <div class="fx-knobs">${[['bright', 'Hell'], ['len', 'Länge'], ['drive', 'Biss'], ['echo', 'Echo'], ['rev', 'Hall']].map(([k, l]) => knob({ attr: `data-tw="${k}"`, value: tw[k], def: 0.5, label: l, fmt: 'ml:pct' })).join('')}</div>
    <button class="btn small plain" data-act="twreset">${ic('revert')}Zurücksetzen</button>`)}
  ${card('Spur', `<div class="mk-trkset">${seg('data-on', [[1, 'An'], [0, 'Aus']], t.on ? 1 : 0)}
    <div class="seg"><button class="${t.mute ? 'on' : ''}" data-act="mute">Mute</button><button class="${t.solo ? 'on' : ''}" data-act="solo">Solo</button></div>
    <div class="seg"><button class="${t.poly ? '' : 'on'}" data-poly="0">Einstimmig</button><button class="${t.poly ? 'on' : ''}" data-poly="1">Mehrstimmig</button></div></div>
    <div class="fx-knobs">${knob({ attr: 'data-vol', value: t.vol, def: r.vol, label: 'Lautstärke', fmt: 'ml:pct' })}${knob({ attr: 'data-kvol', value: D.kick.vol, def: 0.8, label: 'Kick', fmt: 'ml:pct' })}</div>
    <p class="fx-hint">Einstimmig: Slides gleiten, ein neuer Ton schneidet den alten ab (Lead, Bass). Mehrstimmig: Akkorde und Perc.</p>`)}
  ${card('Führungs-Kick', `${seg('data-kick', [['own', 'Mein Kick-Builder'], ['std', 'Standard'], ['off', 'Aus']], !D.kick.on ? 'off' : D.kick.own ? 'own' : 'std')}
    <div class="kb-checks"><label class="kb-check"><input type="checkbox" data-hat${D.kick.hat ? ' checked' : ''}> Offbeat-Hihat</label></div>
    <p class="fx-hint">Die Kick ist im Mix nur zur Orientierung und wird auf den Grundton gestimmt – das Muster bestimmst du im Editor.</p>`)}`;
}

// ---------------------------------------------------------------- 4 Live-Set
const LIVE = { sig: '', sc: null, pcm: {}, busy: false };
let LP = { src: null, nsrc: null, t0: 0, cur: null, next: null, nextAt: 0, timer: 0 };
function liveSig() { return JSON.stringify([S.d, kickDesign()]); }
function liveScenes() {
  const sig = liveSig();
  if (sig !== LIVE.sig) { LIVE.sig = sig; LIVE.sc = LS.scenes(S.d); LIVE.pcm = {}; }
  return LIVE.sc;
}
async function renderScenes() {
  if (LIVE.busy) return;
  LIVE.busy = true;
  try {
    for (;;) {
      const sc = liveScenes(), sig = LIVE.sig, id = LS.SCENES.map((x) => x.id).find((k) => !LIVE.pcm[k]);
      if (!id) break;
      await ensureLibs();
      const r = await send({ job: 'mix', d: T.sanitize(JSON.parse(JSON.stringify(sc[id])), M.PRESET_IDS), kick: kickDesign() });
      if (sig !== LIVE.sig) continue;
      if (r.error) { toast('Klang-Fehler: ' + r.error, 2500); break; }
      LIVE.pcm[id] = { mix: r.mix, melo: r.melo };
      drawPads();
    }
  } finally { LIVE.busy = false; }
}
const barDur = () => (60 / S.d.bpm) * 4;
// Aufnahme: merkt sich, wann welche Szene ab welchem Takt lief – daraus wird der Track (WAV/MIDI)
let REC = { on: false, ev: [] };
function recStart() {
  const c = audioCtx();
  REC = { on: true, ev: [] };
  if (LP.src) {
    const k = Math.ceil((c.currentTime - LP.t0 + 0.02) / barDur()), tB = LP.t0 + k * barDur();
    if (!LP.next || LP.nextAt > tB + 0.01) REC.ev.push({ id: LP.cur, t: tB, from: k % S.d.bars });
    if (LP.next) REC.ev.push({ id: LP.next, t: LP.nextAt, from: 0 });
  }
  toast(LP.src ? 'Aufnahme läuft ab dem nächsten Takt' : 'Aufnahme bereit – Pad antippen', 1200);
}
function recEnd() {
  if (!REC.on) return;
  const now = audioCtx().currentTime, ev = REC.ev.filter((e) => e.t < now - 0.01), segs = [];
  ev.forEach((e, i) => {
    const end = i + 1 < ev.length ? ev[i + 1].t : now;
    let bars = Math.round((end - e.t) / barDur());
    if (i === ev.length - 1) bars = Math.max(1, bars);
    if (bars > 0) segs.push({ id: e.id, from: e.from, bars });
  });
  REC = { on: false, ev: [] };
  if (segs.length) { S.rec = segs.slice(0, 400); save(); toast(`Aufnahme: ${recBars()} Takte`, 1200); } else toast('Nichts aufgenommen', 900);
}
const recBars = (segs = S.rec) => segs.reduce((a, g) => a + g.bars, 0);
function recPcm(key = 'mix') {
  if (!S.rec.length || !S.rec.every((g) => LIVE.pcm[g.id]?.[key])) return null;
  const parts = S.rec.map((g) => { const x = LIVE.pcm[g.id][key], bl = x.length / S.d.bars; return { x, a: Math.round(((g.from || 0) % S.d.bars) * bl), n: Math.round(g.bars * bl) }; });
  const out = new Float32Array(parts.reduce((a, p) => a + p.n, 0));
  let o = 0;
  for (const { x, a, n } of parts) { for (let i = 0; i < n; i++) out[o + i] = x[(a + i) % x.length]; o += n; }
  return out;
}
function drawRec() {
  const b = $('#mlPage [data-act="lsrec"]'); if (b) b.classList.toggle('on', REC.on);
  const el = $('#lsRec'); if (!el) return;
  el.innerHTML = recInfo();
}
const recInfo = () => (S.rec.length ? `${S.rec.length} ${S.rec.length === 1 ? 'Abschnitt' : 'Abschnitte'} · ${recBars()} Takte · ${fmtTime(recBars() * barDur())} bei ${S.d.bpm} BPM` : 'Noch keine Aufnahme. „Aufnahme“ antippen, dann mit den Pads spielen – Stopp beendet die Aufnahme.');
function lpStop() {
  recEnd();
  clearTimeout(LP.timer);
  for (const x of [LP.src, LP.nsrc]) { if (x) { try { x.onended = null; x.stop(); } catch (e) { /* schon gestoppt */ } } }
  LP = { src: null, nsrc: null, t0: 0, cur: null, next: null, nextAt: 0, timer: 0 };
  drawPads(); drawRec();
}
/** Szene starten – läuft schon eine, wechselt sie auf dem nächsten Takt (oder am Pattern-Ende) */
function lpPlay(id) {
  const pcm = LIVE.pcm[id]?.mix;
  if (!pcm) return toast('Szene wird noch berechnet …', 900);
  if (LP.cur === id && !LP.next) return lpStop();
  if (playingKey()) stop();
  const c = audioCtx(), buf = c.createBuffer(1, pcm.length, M.RATE);
  buf.getChannelData(0).set(pcm);
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(c.destination);
  if (!LP.src) {
    const t = c.currentTime + 0.05;
    src.start(t); LP.src = src; LP.t0 = t; LP.cur = id;
    if (REC.on) REC.ev.push({ id, t, from: 0 });
    drawPads(); liveTick(); return;
  }
  const unit = S.quant === 'pat' ? barDur() * S.d.bars : barDur();
  const tN = LP.t0 + Math.ceil((c.currentTime - LP.t0 + 0.04) / unit) * unit;
  if (LP.nsrc) { try { LP.nsrc.stop(); } catch (e) { /* noch nicht gestartet */ } }
  src.start(tN);
  if (REC.on) { REC.ev = REC.ev.filter((e) => e.t <= c.currentTime); REC.ev.push({ id, t: tN, from: 0 }); }
  try { LP.src.stop(tN); } catch (e) { /* ignorieren */ }
  LP.nsrc = src; LP.next = id; LP.nextAt = tN;
  clearTimeout(LP.timer);
  LP.timer = setTimeout(() => { if (LP.nsrc !== src) return; LP.src = src; LP.nsrc = null; LP.t0 = tN; LP.cur = id; LP.next = null; drawPads(); }, Math.max(0, (tN - c.currentTime) * 1000));
  drawPads();
}
function lpPos() {
  if (!LP.src) return null;
  const t = audioCtx().currentTime - LP.t0;
  if (t < 0) return { bar: 0, beat: 0 };
  const beats = Math.floor(t / (barDur() / 4));
  return { bar: Math.floor(beats / 4) % S.d.bars, beat: beats % 4 };
}
let lraf = 0;
function liveTick() {
  cancelAnimationFrame(lraf);
  const loop = () => {
    const el = $('#lsPos');
    if (!LP.src || !el) return;
    const p = lpPos(), wait = LP.next ? Math.max(0, Math.ceil((LP.nextAt - audioCtx().currentTime) / (barDur() / 4))) : 0;
    el.innerHTML = `${REC.on ? `<span class="ls-recdot">● ${Math.max(0, Math.floor((audioCtx().currentTime - (REC.ev[0]?.t ?? 1e9)) / barDur()))} T.</span>` : ''}<b>${esc(LS.sceneById(LP.cur).name)}</b> · Takt ${p.bar + 1}/${S.d.bars} <span class="ls-beats">${[0, 1, 2, 3].map((i) => `<i class="${i === p.beat ? 'on' : ''}"></i>`).join('')}</span>${LP.next ? ` → <b>${esc(LS.sceneById(LP.next).name)}</b> in ${wait} ${wait === 1 ? 'Schlag' : 'Schlägen'}` : ''}`;
    lraf = requestAnimationFrame(loop);
  };
  lraf = requestAnimationFrame(loop);
}
function drawPads() {
  for (const b of $$('#mlPage [data-scene]')) {
    const id = b.dataset.scene;
    b.classList.toggle('on', LP.cur === id && LP.next !== id);
    b.classList.toggle('queued', LP.next === id);
    b.classList.toggle('wait', !LIVE.pcm[id]);
  }
  const st = $('#lsPos');
  if (st && !LP.src) st.innerHTML = Object.keys(LIVE.pcm).length < LS.SCENES.length ? `Szenen werden berechnet … ${Object.keys(LIVE.pcm).length}/${LS.SCENES.length}` : 'Pad antippen zum Starten';
  const fb = $('#mlPage [data-act="flowplay"]'); if (fb) fb.disabled = !flowReady();
}
const flowReady = () => S.flow.length > 0 && S.flow.every((id) => LIVE.pcm[id]);
function flowPcm(key = 'mix') {
  const parts = S.flow.map((id) => LIVE.pcm[id]?.[key]).filter(Boolean);
  if (parts.length !== S.flow.length) return null;
  const out = new Float32Array(parts.reduce((a, x) => a + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}
const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
function pageLive() {
  if (!T.ROLE_IDS.some((r) => S.d.tracks[r].notes.length)) return card('', `<p class="fx-hint">Erst ein Riff bauen – dann zerlege ich es in Szenen.</p><button class="btn primary" data-go="0">${ic('chev-l')}Zum Riff</button>`);
  liveScenes();
  const secs = LS.flowSeconds(S.d, S.flow);
  return `<div class="kb-card ls-deck">
      <div class="ls-pos" id="lsPos"></div>
      <div class="ls-pads">${LS.SCENES.map((x, i) => `<button class="ls-pad" data-scene="${x.id}" style="--c:${x.color}"><span class="ls-num">${i + 1}</span><b>${esc(x.name)}</b><small>${esc(x.desc)}</small></button>`).join('')}
        <button class="ls-pad ls-stop" data-act="lsstop"><b>${ic('stop')}Stopp</b><small>Alles aus</small></button></div>
      <button class="btn kb-wide ls-recbtn${REC.on ? ' on' : ''}" data-act="lsrec"><i class="ls-recdot-i"></i><span>Aufnahme</span></button>
      <div class="rf-row"><small>Wechsel</small>${seg('data-quant', [['bar', 'Nächster Takt'], ['pat', `Pattern-Ende (${S.d.bars} Takte)`]], S.quant)}</div>
    </div>
    <p class="fx-hint">So arbeiten Live-Acts: ein Riff, viele Zustände – Dauerdruck mit kurzen Breaks statt langer Breakdowns. Auf der Electribe ist jede Szene ein Pattern: Szenen unten einzeln in die .all, dann im Pattern-Modus live umschalten.</p>
    ${card('Deine Aufnahme', `<p class="fx-hint" id="lsRec">${recInfo()}</p>
      <div class="ml-grid">
        <button class="ml-tbtn" data-act="recplay">${ic('play')}<span>Anhören</span></button>
        <button class="ml-tbtn" data-act="recwav">${ic('download')}<span>Als WAV</span></button>
        <button class="ml-tbtn" data-act="recmidi">${ic('note')}<span>Als MIDI</span></button>
        <button class="ml-tbtn" data-act="recdel">${ic('trash')}<span>Verwerfen</span></button></div>
      <p class="fx-hint">Die Aufnahme merkt sich nur, welche Szene wann lief. Änderst du danach Riff oder Klang, spielt sie mit dem neuen Stand.</p>`)}
    ${card('Ablauf – ein ganzer Track', `<div class="ls-flow">${S.flow.length ? S.flow.map((id, i) => { const x = LS.sceneById(id); return `<button class="ls-step" data-flowdel="${i}" style="--c:${x.color}"><small>${i + 1}</small>${esc(x.name)}<i>×</i></button>`; }).join('') : '<p class="fx-hint">Leer – unten Szenen hinzufügen.</p>'}</div>
      <div class="ls-add"><small>Hinzufügen:</small>${LS.SCENES.map((x) => `<button class="fx-chip" data-flowadd="${x.id}" style="--c:${x.color}">+ ${esc(x.name)}</button>`).join('')}</div>
      <p class="fx-hint">${S.flow.length} Blöcke × ${S.d.bars} Takte = ${S.flow.length * S.d.bars} Takte · ${fmtTime(secs)} bei ${S.d.bpm} BPM. Block antippen entfernt ihn.</p>
      <div class="ml-grid">
        <button class="ml-tbtn" data-act="flowplay"${flowReady() ? '' : ' disabled'}>${ic('play')}<span>Track anhören</span></button>
        <button class="ml-tbtn" data-act="flowreset">${ic('revert')}<span>Standard-Ablauf</span></button>
        <button class="ml-tbtn" data-act="flowwav">${ic('download')}<span>Track als WAV</span></button>
        <button class="ml-tbtn" data-act="flowmidi">${ic('note')}<span>Track als MIDI</span></button></div>`)}
    ${card('Szenen auf die Electribe', `<p class="fx-hint">Jede Szene als Loop ohne Kick (deine Electribe-Kick bleibt) – oder mit Kick als Referenz.</p>
      <button class="btn primary kb-wide" data-act="lsall">${ic('layers')}<span>Szenen ohne Kick → .all</span></button>
      <button class="btn kb-wide" data-act="lsallmix">${ic('layers')}<span>Szenen mit Kick → .all</span></button>`)}`;
}

// ---------------------------------------------------------------- 5 Export
const sName = (suf) => (S.d.name || 'Melo').replace(/\s+/g, ' ').trim().slice(0, 16 - suf.length) + suf;
const SUF = { lead: ' LEAD', konter: ' KONT', stab: ' STAB', bass: ' BASS', fx: ' FX', perc: ' PERC', melo: ' MELO', kick: ' KICK', mix: ' MIX' };
const outList = () => [
  ...T.ROLE_IDS.filter((r) => S.d.tracks[r].on && S.d.tracks[r].notes.length).map((r) => [r, role(r).name, srcName(S.d.tracks[r])]),
  ['melo', 'Melo komplett', 'Alle Spuren ohne Kick'],
  ...(S.d.kick.on ? [['kick', 'Kick-Spur', 'Kick-Muster mit Lücken (und Hihat)']] : []),
  ['mix', 'Mit Kick', 'Zum Anhören oder als Referenz'],
];
function pageExport() {
  return card('Name', `<input type="text" class="kb-name" id="mlName" maxlength="11" value="${esc(S.d.name)}" autocomplete="off" aria-label="Name" placeholder="Melo">
    <p class="fx-hint">Wird mit LEAD, STAB, BASS … zum Sample-Namen (max. 16 Zeichen).</p>`)
  + `<div class="kb-outs">${outList().map(([k, label, desc]) => `<div class="kb-out" style="--c:${COL[k]}">
      <button class="round-btn kb-oplay" data-play="${k}" aria-label="${esc(label)} anhören">${ic('play')}</button>
      <div><b>${esc(label)}</b><small>${esc(desc)} · ${S.d.bars} ${S.d.bars > 1 ? 'Takte' : 'Takt'} · Loop</small><small class="kb-oname">${esc(sName(SUF[k]))}</small></div>
      <button class="btn small" data-all="${k}">.all</button><button class="btn small plain" data-wav="${k}">WAV</button></div>`).join('')}
    <div class="kb-out" style="--c:${COL.ton}">
      <button class="round-btn kb-oplay" data-act="tonplay" aria-label="Einzelton anhören">${ic('play')}</button>
      <div><b>Einzelton</b><small>Klang der Spur „${esc(role().name)}“ auf C – zum Spielen mit dem Keyboard der Electribe</small><small class="kb-oname">${esc(sName(' TON'))}</small></div>
      <button class="btn small" data-act="tonall">.all</button><button class="btn small plain" data-act="tonwav">WAV</button></div>
  </div>
  <button class="btn primary large kb-wide" data-act="kit">${ic('layers')}<span>Alle Spuren einzeln in die .all</span></button>
  <button class="btn large kb-wide" data-act="midi">${ic('note')}<span>MIDI-Datei (alle Spuren, Pitchbend)</span></button>
  <p class="fx-hint">Auf der Electribe: jede Spur auf einen eigenen Part mit Loop-Wiedergabe, Trigger auf Step 1 – das Sample-Tempo muss dem Pattern-Tempo entsprechen. Die MIDI-Datei hat eine Spur pro Stimme (eigener Kanal, Pitchbend ±24 für Pitch-FX und Kurven) plus Kick und Hihat auf Kanal 10 – öffnet jede DAW.</p>
  ${card('Meine Patterns', `<button class="btn small" data-act="keep">${ic('heart')}Aktuelles Pattern merken</button>
    <div class="kb-keep">${keep.length ? keep.map((k) => `<div class="kb-keep-row"><button class="kb-keep-load" data-load="${k.id}"><b>${esc(k.name)}</b><small>${esc(k.d.riff ? RF.formById(k.d.riff.form).name : 'Von Hand')} · ${k.d.bpm} BPM · ${esc(T.NOTE_NAMES[k.d.root] || '')} ${esc(T.scaleById(k.d.scale).name)} · ${k.d.bars} T.</small></button><button class="icon-btn" data-del="${k.id}" aria-label="Löschen">${ic('trash')}</button></div>`).join('') : '<p class="fx-hint">Noch nichts gemerkt.</p>'}</div>`)}
  ${card('Neu anfangen', `<button class="btn small danger-text" data-act="reset">${ic('trash')}Leeres Pattern (Klänge bleiben)</button>`)}`;
}
const PAGES = { live: pageLive, bauen: pageBauen, editor: pageEditor, klang: pageKlang, export: pageExport };

// ---------------------------------------------------------------- Aufbau
function renderHead() {
  const rf = riff();
  $('#mlHead').innerHTML = `
    <div class="lcd"><small>Tempo</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><b>${S.d.bpm}</b><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    <button class="lcd lcd-btn" data-act="keycycle"><small>Tonart</small><b>${esc(keyLabel())}</b></button>
    <button class="lcd lcd-btn" data-go="0"><small>Riff</small><b>${esc(rf ? RF.formById(rf.form).name : '–')}</b></button>
    <button class="lcd lcd-btn kb-undo" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}><small>Zurück</small><b>↶</b></button>`;
}
function renderSteps() {
  $('#mlSteps').innerHTML = STEPS.map((s, i) => `<button class="kb-pill${i === S.step ? ' on' : ''}" data-go="${i}"><span>${i + 1}</span>${esc(s.label)}</button>`).join('');
}
function view() {
  if (!$('#mlHead')) return;
  renderHead(); renderSteps();
  const s = STEPS[S.step];
  $('#tab-melo').classList.toggle('ml-edit', s.id === 'editor');
  $('#mlPage').innerHTML = `<h2 class="kb-title"><span>${S.step + 1}</span>${esc(s.title)}</h2><p class="kb-lead">${esc(s.hint)}</p>${PAGES[s.id]()}`;
  $('#mlNav').innerHTML = `<button class="btn" data-go="${S.step - 1}"${S.step ? '' : ' disabled'}>${ic('chev-l')}Zurück</button>
    <button class="btn primary" data-go="${S.step + 1}"${S.step < STEPS.length - 1 ? '' : ' disabled'}>${S.step < STEPS.length - 1 ? esc(STEPS[S.step + 1].label) : 'Fertig'}${ic('chev-r')}</button>`;
  renderPlayer();
  afterRender();
  drawPage();
}
function drawPage() {
  const id = STEPS[S.step].id;
  if (id === 'editor') { roll.layout(); drawMini(); klane.draw(); vlane.draw(); pblane.draw(); drawKickPreviews(); }
  if (id === 'bauen') { drawSugg(); drawArr(); }
  if (id === 'live') { drawPads(); renderScenes(); if (LP.src) liveTick(); }
}
/** Nach kleinen Änderungen: nur Zeichnungen und Kopf auffrischen, Seite bleibt (Scroll-Position, Eingaben) */
function refreshPage() {
  renderHead();
  const id = STEPS[S.step].id;
  if (id === 'editor') {
    drawPage();
    const u = $('#mlPage [data-act="undo"]'), r = $('#mlPage [data-act="redo"]');
    if (u) u.disabled = !undo.length;
    if (r) r.disabled = !redo.length;
    const tc = $('#mlPage .mk-tracks'); if (tc) tc.outerHTML = trackChips();
  } else view();
  afterRender(); renderPlayer();
}
function renderPlayer() {
  $('#mlParts').innerHTML = PARTS.map(([k, l]) => `<button class="${S.part === k ? 'on' : ''}" data-part="${k}">${l}</button>`).join('');
  const on = playingKey() === 'ml:' + S.part;
  for (const b of [$('#mlPlay'), $('#mlPage .ml-mplay')]) if (b) { b.classList.toggle('on', on); b.innerHTML = ic(on ? 'stop' : 'play'); }
}
function afterRender() {
  drawPlayer();
  const D = S.d, n = T.ROLE_IDS.reduce((a, r) => a + (D.tracks[r].on ? D.tracks[r].notes.length : 0), 0);
  $('#mlInfo').textContent = `${PARTS.find((p) => p[0] === S.part)[1]} · ${D.bars} ${D.bars > 1 ? 'Takte' : 'Takt'} · ${D.bpm} BPM · ${keyLabel()} · ${n} Töne${R ? '' : ' · wird berechnet …'}`;
}
function drawPlayer() {
  const cv = $('#mlWave');
  if (!cv) return;
  const k = S.part === 'lead' ? 'lead' : S.part;
  drawWave(cv, R?.peaks[k], { grid: S.d.bars * 4 <= 32 ? S.d.bars * 4 : S.d.bars, prog: progress('ml:' + S.part), color: COL[S.part], played: '#fff' });
}
function tick() {
  cancelAnimationFrame(raf);
  const loop = () => {
    drawPlayer();
    const id = STEPS[S.step].id;
    if (id === 'editor') { roll.draw(); drawMini(); } else if (id === 'bauen') drawArr();
    if (playingKey()?.startsWith('ml:')) raf = requestAnimationFrame(loop); else { renderPlayer(); drawPlayer(); if (id === 'editor') roll.draw(); }
  };
  raf = requestAnimationFrame(loop);
}
function playStep() {
  const k = playingKey();
  if (!k?.startsWith('ml:')) return -1;
  const p = progress(k);
  return p >= 0 ? p * S.d.bars * T.SPB : -1;
}

// ---------------------------------------------------------------- Abspielen & Export
function playPart(k) {
  if (LP.src) lpStop();
  if (!R || !R[k]) return toast(R ? 'Diese Spur ist leer oder aus' : 'Wird noch berechnet …', 900);
  const key = 'ml:' + k;
  if (playingKey() === key) { stop(); renderPlayer(); return; }
  play(key, R[k], { loop: true, onStop: () => { renderPlayer(); drawPlayer(); } });
  renderPlayer(); tick();
}
async function toAll(keys) {
  if (!R) return toast('Wird noch berechnet …', 900);
  const items = keys.filter((k) => R[k]).map((k) => ({ name: sName(SUF[k]), pcm: R[k], loop: true }));
  if (!items.length) return;
  await toAllDialog(items, switchTab, { cat: E.CAT.Phrase, what: 'Spuren', again: 'Weiter bauen' });
}
async function tonPcm() {
  const t = trk();
  if (t.src.type === 'synth') return M.renderNote(60, t.src.inst, { bpm: S.d.bpm, steps: 8, tweaks: t.tw, tail: 1.5 });
  await ensureLibs();
  return (await send({ job: 'note', m: 60, t: JSON.parse(JSON.stringify(t)), bpm: S.d.bpm, kick: kickDesign(), steps: 8 })).pcm;
}
function midiExport() {
  saveFile(T.projectMidi(S.d), `${(S.d.name || 'Melo').replace(/[^\w\- ]+/g, '').trim() || 'Melo'}.mid`, 'audio/midi');
}

// ---------------------------------------------------------------- Ereignisse
function go(i) {
  i = +i;
  if (!(i >= 0 && i < STEPS.length)) return;
  S.step = i; save(); view();
  $('#tab-melo').scrollIntoView({ block: 'start' });
}
function setBpm(v) { S.d.bpm = Math.max(120, Math.min(230, Math.round(+v) || 190)); }
const scopeBars = () => (S.scope === 'all' ? [...Array(S.d.bars).keys()] : [S.bar]);
function setSrc(type) {
  const t = trk();
  t.src.type = type;
  if (type === 'fx') { t.src.base = 48; if (!TONAL_FX.some((x) => x.id === t.src.fx.type)) t.src.fx = { type: TONAL_FX.some((x) => x.id === 'screech') ? 'screech' : TONAL_FX[0].id, style: 0, seed: 1 }; }
  if (type === 'kicktop') { t.src.base = 36; t.src.oneshot = false; }
  if (type === 'lib') { t.src.base = 60; if (!t.src.lib && lib.samples[0]) t.src.lib = { uid: lib.samples[0].uid, name: lib.samples[0].name || 'Sample' }; }
}
async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.type === 'submit' && b.closest('form')) return;
  const d = b.dataset, D = S.d;
  if (d.go != null) return go(d.go);
  if (d.part) { const was = playingKey()?.startsWith('ml:'); S.part = d.part; save(); if (was) playPart(d.part); renderPlayer(); afterRender(); return; }
  if (b.id === 'mlPlay') return playPart(S.part);
  if (d.play) return playPart(d.play);
  if (d.bpmstep) { setBpm(D.bpm + +d.bpmstep); return commit(false); }
  if (d.bars) { T.setBars(D, +d.bars); S.bar = Math.min(S.bar, D.bars - 1); if (riff()) return rebuild({}); return commit(); }
  if (d.root != null) { D.root = +d.root; if (riff()) return rebuild({}); return commit(); }
  if (d.scale) { D.scale = d.scale; if (riff()) return rebuild({}); return commit(); }
  if (d.scene) return lpPlay(d.scene);
  if (d.quant) { S.quant = d.quant; save(); for (const x of $$('[data-quant]')) x.classList.toggle('on', x === b); return; }
  if (d.flowdel != null) { S.flow.splice(+d.flowdel, 1); save(); return view(); }
  if (d.flowadd) { if (S.flow.length < 24) S.flow.push(d.flowadd); save(); return view(); }
  if (d.more != null) { moreLike(+d.more); const rf = S.sugg[1]; if (rf) applyRiff(RF.build(D, rf), true); else view(); toast('Drei weitere in dieser Art', 900); return; }
  if (d.take != null) { const rf = S.sugg[+d.take]; if (rf) applyRiff(RF.build(D, rf), true); return; }
  if (d.vary) { applyRiff(RF.vary(D, d.vary, S.seed++), true); toast(RF.VARY.find((x) => x[0] === d.vary)[1], 800); return; }
  if (d.wform) {
    S.want.form = d.wform; save();
    if (d.wform === 'auto' || !riff()) return view();
    const f = RF.formById(d.wform), rh = S.want.rhythm !== 'auto' ? S.want.rhythm : f.rh.includes(riff().rhythm) ? riff().rhythm : f.rh[0];
    return rebuild({ form: d.wform, rhythm: rh }, true);
  }
  if (d.wrhy) { S.want.rhythm = d.wrhy; save(); if (d.wrhy === 'auto' || !riff()) return view(); return rebuild({ rhythm: d.wrhy }, true); }
  if (d.wprog) { S.want.prog = d.wprog; save(); if (d.wprog === 'auto' || !riff()) return view(); return rebuild({ prog: d.wprog }); }
  if (d.swing != null) { D.swing = +d.swing; wantPlay = true; return commit(); }
  if (d.pump != null) { D.pump = +d.pump; if (+d.pump && !D.kick.on) toast('Pumpen hört man nur mit Kick', 1200); wantPlay = true; return commit(); }
  if (d.spice != null) { if (!riff()) return; return rebuild({ spice: +d.spice }); }
  if (d.pfx != null) { if (!riff()) return; return rebuild({ pfx: +d.pfx }); }
  if (d.arr) { if (!riff()) return; return rebuild({ arr: d.arr }); }
  if (d.layer || d.stab || d.bass) {
    const k = d.layer ? 'layer' : d.stab ? 'stab' : 'bass', v = d[k];
    const rf = { ...(riff() || RF.defaultRiff()), [k]: v };
    setD(RF.accomp(D, rf)); wantPlay = true; return commit();
  }
  if (d.gobar != null) { S.bar = +d.gobar; S.step = 1; save(); return view(); }
  if (d.trk) { S.trk = d.trk; save(); return view(); }
  if (d.tool) { S.tool = d.tool; save(); return view(); }
  if (d.len) { S.len = +d.len; save(); for (const x of $$('[data-len]')) x.classList.toggle('on', x === b); return; }
  if (d.fxp) { S.fxp = +d.fxp; save(); for (const x of $$('[data-fxp]')) x.classList.toggle('on', x === b); return; }
  if (d.scope) { S.scope = d.scope; save(); return view(); }
  if (d.edit) { setD(T.edit(D, S.trk, d.edit, scopeBars(), S.seed++)); toast(T.EDITS.find((x) => x[0] === d.edit)?.[1] || 'Geleert', 700); return commit(false); }
  if (d.pbp) { setD(d.pbp === 'clear' ? T.pbClear(D, S.trk, scopeBars()) : T.pbPreset(D, S.trk, scopeBars(), d.pbp, S.seed++)); return commit(false); }
  if (d.kpat) { T.setKickPat(D, d.kpat, scopeBars()); D.kick.on = d.kpat !== 'aus' || D.kick.steps.some((s) => s.length); toast(`Kick: ${T.kickPatById(d.kpat).name}`, 900); return commit(false); }
  if (d.ai) {
    if (d.ai === 'bar' && D.riff) { setD(RF.rebar(D, S.bar, S.seed++)); toast(`Takt ${S.bar + 1} neu`, 800); return commit(false); }
    if (d.ai === 'all' && D.riff) return rebuild({});
    if (d.ai === 'copy' && S.bar) {
      const t = trk(), src = riff()?.form && RF.formById(riff().form).len === 2 ? S.bar % 2 : 0;
      T.replaceBars(t, [S.bar], T.barNotes(t, src).map((n) => ({ ...n, s: n.s + (S.bar - src) * T.SPB })));
      toast(`Takt ${S.bar + 1} wie Takt ${src + 1}`, 800); return commit(false);
    }
    return;
  }
  if (d.on != null) { trk().on = (d.ov ?? d.on) === '1'; return commit(); }
  if (d.poly != null) { trk().poly = d.poly === '1'; trk().notes = T.fixOverlaps(trk().notes, trk().poly); return commit(); }
  if (d.src) { setSrc(d.src); noteCache.clear(); previewSoon(); return commit(); }
  if (d.icat) { S.icat = d.icat; save(); return view(); }
  if (d.inst) { if (S.trk === 'lead') S.autoSnd = false; trk().src.inst = d.inst; trk().src.type = 'synth'; previewSoon(); return commit(); }
  if (d.fxtype) { trk().src.fx = { type: d.fxtype, style: 0, seed: trk().src.fx.seed || 1 }; previewSoon(); return commit(); }
  if (d.fxstyle != null) { trk().src.fx.style = +d.fxstyle; previewSoon(); return commit(); }
  if (d.lib) { const x = lib.samples.find((y) => y.uid === d.lib); if (x) { trk().src.lib = { uid: x.uid, name: (x.name || 'Sample').slice(0, 20) }; previewSoon(); } return commit(); }
  if (d.base) { trk().src.base = Math.max(24, Math.min(96, trk().src.base + +d.base)); noteCache.clear(); previewSoon(); return commit(); }
  if (d.oct != null) { trk().tw.oct = +d.oct; return commit(); }
  if (d.kick) { D.kick.on = d.kick !== 'off'; D.kick.own = d.kick === 'own'; return commit(); }
  if (d.all) return toAll([d.all]);
  if (d.wav) { if (R?.[d.wav]) { saveWav(R[d.wav], sName(SUF[d.wav])); } return; }
  if (d.load) { const k = keep.find((x) => x.id === d.load); if (!k) return; setD(migrate(k.d)); toast(`„${k.name}“ geladen`, 1200); return commit(); }
  if (d.del) {
    const k = keep.find((x) => x.id === d.del); if (!k) return;
    const ok = await modal({ title: 'Löschen?', html: `<p>„${esc(k.name)}“ aus „Meine Patterns“ entfernen?</p>`, buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Löschen', value: true, cls: 'danger' }] });
    if (ok) { keep = keep.filter((x) => x !== k); saveKeep(); view(); }
    return;
  }
  switch (d.act) {
    case 'undo': return doUndo(true);
    case 'redo': return doUndo(false);
    case 'mplay': return playPart(S.part);
    case 'lsstop': return lpStop();
    case 'lsrec': if (REC.on) recEnd(); else { if (playingKey()) stop(); recStart(); } return drawRec();
    case 'recplay': { if (!S.rec.length) return toast('Noch keine Aufnahme', 900); const pcm = recPcm(); if (!pcm) return toast('Szenen werden noch berechnet …', 900); lpStop(); if (playingKey() === 'ml:rec') { stop(); return; } play('ml:rec', pcm, { onStop: () => renderPlayer() }); return; }
    case 'recwav': { if (!S.rec.length) return toast('Noch keine Aufnahme', 900); const pcm = recPcm(); if (!pcm) return toast('Szenen werden noch berechnet …', 900); saveWav(pcm, sName(' LIVE')); return; }
    case 'recmidi': { const ch = LS.chainSegs(liveScenes(), S.rec); if (!ch) return toast('Noch keine Aufnahme', 900); saveFile(T.projectMidi(ch), `${(S.d.name || 'Melo').replace(/[^\w\- ]+/g, '').trim() || 'Melo'} Live.mid`, 'audio/midi'); return; }
    case 'recdel': if (!S.rec.length) return; S.rec = []; save(); return drawRec();
    case 'flowreset': S.flow = LS.DEFAULT_FLOW.slice(); save(); return view();
    case 'flowplay': { const pcm = flowPcm(); if (!pcm) return toast('Szenen werden noch berechnet …', 900); lpStop(); if (playingKey() === 'ml:set') { stop(); return; } play('ml:set', pcm, { onStop: () => renderPlayer() }); return; }
    case 'flowwav': { const pcm = flowPcm(); if (!pcm) return toast('Szenen werden noch berechnet …', 900); saveWav(pcm, sName(' TRACK')); return; }
    case 'flowmidi': { const ch = LS.chain(liveScenes(), S.flow); if (!ch) return; saveFile(T.projectMidi(ch), `${(S.d.name || 'Melo').replace(/[^\w\- ]+/g, '').trim() || 'Melo'} Track.mid`, 'audio/midi'); return; }
    case 'lsall':
    case 'lsallmix': {
      const key = d.act === 'lsall' ? 'melo' : 'mix';
      const items = LS.SCENES.filter((x) => LIVE.pcm[x.id]?.[key] && (key === 'mix' || x.id !== 'intro')).map((x) => ({ name: sName(' ' + x.short), pcm: LIVE.pcm[x.id][key], loop: true }));
      if (items.length < LS.SCENES.length - 1) return toast('Szenen werden noch berechnet …', 900);
      await toAllDialog(items, switchTab, { cat: E.CAT.Phrase, what: 'Szenen', again: 'Weiter bauen' });
      return;
    }
    case 'sugg': suggestions(); if (S.sugg[0]) { applyRiff(RF.build(D, S.sugg[0]), true); } return;
    case 'rows': S.rows = S.rows === 'chrom' ? 'scale' : 'chrom'; save(); return view();
    case 'keycycle': { const i = RF.KEY_SCALES.indexOf(D.scale); D.scale = RF.KEY_SCALES[(i + 1) % RF.KEY_SCALES.length]; toast(`${scaleOf().name}: ${scaleOf().desc || ''}`, 1400); if (riff()) return rebuild({}); return commit(false); }
    case 'mute': trk().mute = !trk().mute; return commit();
    case 'solo': trk().solo = !trk().solo; return commit();
    case 'fxseed': trk().src.fx.seed = (trk().src.fx.seed || 1) + 1; previewSoon(); return commit();
    case 'twreset': trk().tw = T.TW_DEF(); return commit();
    case 'kit': return toAll([...T.ROLE_IDS.filter((r) => D.tracks[r].on && D.tracks[r].notes.length), ...(D.kick.on ? ['kick'] : [])]);
    case 'midi': return midiExport();
    case 'tonplay': { stop(); const pcm = await tonPcm(); if (pcm) play('ml:ton', pcm, { onStop: () => renderPlayer() }); return; }
    case 'tonwav': { const pcm = await tonPcm(); if (pcm) saveWav(pcm, sName(' TON')); return; }
    case 'tonall': { const pcm = await tonPcm(); if (pcm) toAllDialog([{ name: sName(' TON'), pcm, loop: false }], switchTab, { cat: E.CAT.Phrase, what: 'Samples' }); return; }
    case 'keep': {
      const name = D.name || `Pattern ${keep.length + 1}`;
      keep.unshift({ id: Math.random().toString(36).slice(2, 10), name, d: JSON.parse(JSON.stringify(D)), t: Date.now() });
      keep = keep.slice(0, 50); saveKeep(); toast(`„${name}“ gemerkt`, 1200); return view();
    }
    case 'reset': {
      const ok = await modal({ title: 'Leeres Pattern?', html: '<p>Alle Töne werden gelöscht. Klänge und Tempo bleiben. „Zurück“ holt alles wieder.</p>', buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Leeren', value: true, cls: 'danger' }] });
      if (ok) { for (const r of T.ROLE_IDS) { D.tracks[r].notes = []; D.tracks[r].pb = []; } D.riff = null; S.bar = 0; commit(); }
      return;
    }
    default:
  }
}
let pvTimer = 0;
function previewSoon() { clearTimeout(pvTimer); pvTimer = setTimeout(() => previewNote(sampleNote(S.trk), S.trk, 3), 60); }
function onInput(e) {
  const t = e.target;
  if ('vol' in (t.dataset || {})) { trk().vol = +t.value; if (e.type === 'change') commit(false); else schedule(80); return; }
  if ('kvol' in (t.dataset || {})) { S.d.kick.vol = +t.value; if (e.type === 'change') commit(false); else schedule(80); return; }
  if (t.dataset?.tw) { trk().tw[t.dataset.tw] = +t.value; if (e.type === 'change') commit(false); else schedule(150); return; }
  if ('oneshot' in (t.dataset || {}) && e.type === 'change') { trk().src.oneshot = t.checked; noteCache.clear(); return commit(false); }
  if ('hat' in (t.dataset || {}) && e.type === 'change') { S.d.kick.hat = t.checked; return commit(false); }
  if (t.id === 'mlName') { S.d.name = t.value.slice(0, 11); save(); const outs = $$('#mlPage .kb-oname'), L = outList(); outs.forEach((el, i) => { el.textContent = sName(L[i] ? SUF[L[i][0]] : ' TON'); }); }
}
function onArrTap(e) {
  const cv = e.target, r = cv.getBoundingClientRect(), rows = cv._rows || [], LW = cv._lw || 52;
  const i = Math.floor((e.clientY - r.top) / ARR_ROW), x = e.clientX - r.left - LW;
  if (x < 0) return;
  const b = Math.max(0, Math.min(S.d.bars - 1, Math.floor((x / (r.width - LW)) * S.d.bars)));
  if (rows[i]) S.trk = rows[i];
  S.bar = b; S.step = 1; save(); view();
}

export function initMelo(opts = {}) {
  switchTab = opts.switchTab || switchTab;
  addKnobFormat('ml:pct', (v) => Math.round(v * 100) + ' %');
  const el = $('#tab-melo');
  el.innerHTML = `
    <div class="fx-lcds kb-head" id="mlHead"></div>
    <div class="fx-player kb-player ml-player">
      <button class="round-btn fx-bplay" id="mlPlay" aria-label="Abspielen"></button>
      <div class="fx-player-main">
        <div class="seg seg-full kb-parts" id="mlParts"></div>
        <canvas class="fx-mix kb-wave" id="mlWave" aria-label="Wellenform"></canvas>
        <small id="mlInfo">Wird berechnet …</small>
      </div>
    </div>
    <div class="kb-steps" id="mlSteps"></div>
    <div class="kb-page" id="mlPage"></div>
    <div class="kb-nav" id="mlNav"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  el.addEventListener('pointerdown', (e) => {
    const id = e.target.id;
    if (id === 'mlRoll') roll.down(e); else if (id === 'mlKick') klane.down(e); else if (id === 'mlPb') pblane.down(e); else if (id === 'mlVel') vlane.down(e);
    else if (id === 'mkArr') onArrTap(e);
    else if (id === 'mlOver') {
      const r = e.target.getBoundingClientRect(), b = Math.max(0, Math.min(S.d.bars - 1, Math.floor(((e.clientX - r.left) / r.width) * S.d.bars)));
      if (b !== S.bar) { S.bar = b; save(); view(); }
    }
  });
  el.addEventListener('pointermove', (e) => { if (roll.drag && e.target.id === 'mlRoll') roll.move(e); else if (klane.drag) klane.move(e); else if (pblane.drag) pblane.move(e); else if (vlane.drag) vlane.move(e); });
  const end = (e) => { if (roll.drag) roll.up(e); if (klane.drag) klane.up(); if (pblane.drag) pblane.up(); if (vlane.drag) vlane.up(); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  initKnobs(el);
  window.addEventListener('resize', () => { if (shown) drawPage(); });
  view();
}
export function onMeloShown() {
  shown = true;
  // Erster Besuch: gleich mit Vorschlägen starten
  if (!T.ROLE_IDS.some((r) => S.d.tracks[r].notes.length)) { suggestions(); if (S.sugg[0]) { applyRiff(RF.build(S.d, S.sugg[0])); return; } }
  view();
  if (!R) schedule(0);
}
export function onMeloHidden() { shown = false; lpStop(); if (playingKey()?.startsWith('ml:')) stop(); }

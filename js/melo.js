// melo.js — Tab „Melo“: der Tekk-Komponist. Ein Co-Produzent, der erst ein Konzept entwickelt (Thema, Spannungsbogen,
// Motiv, Kick-Melo-Wechselspiel), dann komponiert, sich selbst kritisiert, auf Ansagen reagiert und aus deinen Entscheidungen lernt.
//  1 Produzent (Konzept, Chat, Selbstkritik, Arrangement, Vorgaben, Geschmack) → 2 Editor (Spuren, Raster, Kick, Velocity, Pitch)
//  → 3 Sound & Mix (Synth, FX-Ton, Kick-Top, Sample) → 4 Export (.all, WAV, MIDI mit Pitchbend)
// Logik: melotheory.js (Modell), komponist.js (Komponist & Kritiker), produzent.js (Ansagen), melosynth.js/melorender.js (Klang, im Worker).
import * as E from './e2s.js';
import * as T from './melotheory.js';
import * as K from './komponist.js';
import * as P from './produzent.js';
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

const KEY = 'msm.melo', KEEP = 'msm.melo.keep', PREFS = 'msm.melo.prefs';
export const STEPS = [
  { id: 'produzent', label: 'Produzent', title: 'Dein Co-Produzent', hint: 'Er entwickelt erst ein Konzept – Thema, Spannungsbogen, Motiv, Wechselspiel mit der Kick – und komponiert dann. Sag ihm, was du hören willst, wie einem anderen Produzenten.' },
  { id: 'editor', label: 'Editor', title: 'Editor', hint: 'Jede Spur Ton für Ton: Raster, Kick, Velocity und Pitch-Kurve. Einzelne Töne oder Takte lässt du die KI neu denken.' },
  { id: 'klang', label: 'Sound & Mix', title: 'Sound & Mix', hint: 'Pro Spur ein Synth – oder ein FX-Ton, deine Kick-Top oder ein Sample aus der Bibliothek, die über Pitch die Noten spielen.' },
  { id: 'export', label: 'Export', title: 'Export', hint: 'Jede Spur einzeln oder zusammen in die .all, als WAV – oder als MIDI mit Pitchbend für die DAW.' },
];
const PARTS = [['lead', 'Lead'], ['melo', 'Melo'], ['mix', 'Mit Kick']];
const COL = { lead: '#ff9f0a', konter: '#64d2ff', stab: '#bf8cff', bass: '#ff375f', fx: '#30d158', perc: '#ffd60a', kick: '#8e8e93', melo: '#30d158', mix: '#bf8cff', ton: '#ffd60a' };
const TOOLS = [['pen', 'Stift', 'pencil'], ['erase', 'Radierer', 'x'], ['slide', 'Slide', 'loop'], ['accent', 'Akzent', 'bolt'], ['fx', 'Pitch-FX', 'sparkle'], ['regen', 'KI-Ton', 'bulb']];
const LENS = [[1, '1/16'], [2, '1/8'], [3, '1/8.'], [4, '1/4'], [8, '1/2'], [16, '1/1']];
const FX_SYM = T.FX.map((f) => f[2]);
const ROLE_SHORT = { thema: 'T', wiederholung: 'W', antwort: 'A', variation: 'V', kontrast: 'K', break: 'B', eskalation: 'E', absturz: '↓' };
const ROLE_COL = { thema: '#ff9f0a', wiederholung: '#8e8e93', antwort: '#64d2ff', variation: '#bf8cff', kontrast: '#5e5ce6', break: '#636366', eskalation: '#ff375f', absturz: '#ff6482' };
const TONAL_FX = FX_TYPES.filter((t) => t.tonal);

const DEF = { v: 2, step: 0, part: 'mix', tool: 'pen', len: 2, bar: 0, scope: 'bar', trk: 'lead', icat: '', fxp: 5, risk: 0.5, theme: '', lockKey: false, lockBpm: false, rows: 'chrom', seed: 1, chat: [], d: T.defaultDesign() };
let S = load(KEY, DEF);
S = { ...DEF, ...S };
S.d = T.sanitize(migrate(S.d), M.PRESET_IDS);
S.step = Math.max(0, Math.min(STEPS.length - 1, S.step | 0));
S.bar = Math.max(0, Math.min(S.d.bars - 1, S.bar | 0));
if (!T.ROLE_IDS.includes(S.trk)) S.trk = 'lead';
if (!Array.isArray(S.chat)) S.chat = [];
let keep = load(KEEP, []).filter((k) => k && k.d);
let prefs = { ...K.newPrefs(), ...load(PREFS, {}) };
let R = null, gen = 0, timer = 0, raf = 0, switchTab = () => {}, shown = false, lastLearn = '';
let undo = [], redo = [], lastSnap = JSON.stringify(S.d);

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll */ } }
function saveKeep() { try { localStorage.setItem(KEEP, JSON.stringify(keep)); } catch (e) { /* voll */ } }
function savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch (e) { /* voll */ } }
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
function syncPlanKick() { if (S.d.plan) S.d.plan.forEach((p, b) => { p.kick = (S.d.kick.steps[b] || []).slice(); }); }
function commit(full = true) {
  syncPlanKick();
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
function learn(reward) {
  prefs = K.learn(prefs, S.d, reward); savePrefs();
}
/** Exportieren und Merken zählt als starkes „gefällt mir“ – einmal pro Fassung */
function learnKept() { const s = JSON.stringify(S.d.tracks.lead.notes) + S.d.vision?.seed; if (s !== lastLearn) { lastLearn = s; learn(2); } }
function say(who, t) { S.chat.push({ who, t: String(t).slice(0, 1200) }); if (S.chat.length > 30) S.chat = S.chat.slice(-30); }
const scaleOf = () => T.scaleById(S.d.scale);
const keyLabel = () => `${T.NOTE_NAMES[S.d.root]} ${scaleOf().short || scaleOf().name}`;
const theme = () => (S.d.vision ? K.themeById(S.d.vision.theme) : null);

// ---------------------------------------------------------------- Komponieren
function compose(o = {}) {
  const lock = {};
  if (S.lockKey) { lock.root = S.d.root; lock.scale = S.d.scale; }
  if (S.lockBpm) lock.bpm = S.d.bpm;
  const r = K.compose(S.d, { seed: (S.seed++ * 7919 + Date.now() % 9973) >>> 0, prefs, risk: o.risk ?? S.risk, theme: o.theme ?? (S.theme || undefined), avoid: o.avoid, bars: S.d.bars, lock });
  setD(r.d);
  const D = K.describe(S.d, r.critique), th = theme();
  say('ki', `${o.intro || 'Neues Konzept:'} „${D.title}“ – ${th.name}${S.d.vision.theme2 ? ' trifft ' + K.themeById(S.d.vision.theme2).name : ''}. ${D.text} ${r.log.join(' ')}`);
  commit();
}
function ask(text) {
  text = String(text || '').trim();
  if (!text) return;
  say('du', text);
  const r = P.command(S.d, text, { prefs, seed: (S.seed++ * 31 + 7) >>> 0 });
  if (r.action === 'undo') { say('ki', r.reply); doUndo(true); return; }
  if (r.reward) learn(r.reward);
  if (r.action === 'none' || r.action === 'explain') { say('ki', r.reply); if (r.action === 'explain' && !S.d.vision) setD(r.d); save(); return view(); }
  setD(r.d);
  say('ki', r.reply || 'Erledigt.');
  if (r.bars?.length) S.bar = r.bars[0];
  commit();
}

// ---------------------------------------------------------------- Bausteine
const chips = (attr, list, cur, cls = '') => `<div class="fx-chips ${cls}">${list.map(([v, l, st]) => `<button class="fx-chip${String(v) === String(cur) ? ' on' : ''}" ${attr}="${v}"${st ? ` style="${st}"` : ''}>${l}</button>`).join('')}</div>`;
const card = (title, inner, cls = '') => `<div class="kb-card ${cls}">${title ? `<h3>${title}</h3>` : ''}${inner}</div>`;
const seg = (attr, list, cur) => `<div class="seg seg-full">${list.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
function trackChips() {
  return `<div class="mk-tracks">${T.ROLES.map((r) => { const t = S.d.tracks[r.id]; return `<button class="mk-trk${S.trk === r.id ? ' on' : ''}${t.on ? '' : ' off'}" data-trk="${r.id}" style="--c:${r.color}"><b>${esc(r.name)}</b><small>${t.on ? t.notes.length + ' Töne' : 'aus'}${t.mute ? ' · M' : ''}${t.solo ? ' · S' : ''}</small></button>`; }).join('')}</div>`;
}
const srcName = (t) => (t.src.type === 'synth' ? M.presetById(t.src.inst).name : t.src.type === 'fx' ? 'FX: ' + fxType(t.src.fx.type).label.replace('\u00ad', '') : t.src.type === 'kicktop' ? 'Kick-Top' : 'Sample: ' + (t.src.lib?.name || '–'));

// ---------------------------------------------------------------- 1 Produzent
function pageProduzent() {
  const D = S.d, V = D.vision, th = theme();
  let vis;
  if (!V) {
    vis = card('', `<div class="mk-empty"><b>Noch kein Konzept.</b><p>${D.tracks.lead.notes.length ? 'Dein Pattern hat noch keine Idee dahinter. Ich kann eins drumherum denken – sag einfach, was ich ändern soll – oder ganz neu anfangen.' : 'Lass mich eine Idee entwickeln. Oder gib mir eine Richtung über die Vorgaben unten.'}</p>
      <button class="btn primary large kb-wide" data-act="compose">${ic('bulb')}<span>Konzept entwickeln</span></button></div>`);
  } else {
    const cr = K.critique(D, prefs), Ds = K.describe(D, cr);
    vis = `<div class="kb-card mk-vision" style="--c:${th.color}">
      <div class="mk-vhead"><span class="mk-theme">${esc(th.name)}${V.theme2 ? ` × ${esc(K.themeById(V.theme2).name)}` : ''}</span><small>${esc(th.sub)}</small></div>
      <h3 class="mk-vtitle">„${esc(Ds.title)}“</h3>
      <p class="mk-vtext">${esc(Ds.text)}</p>
      <canvas class="mk-arc" id="mkArc" aria-label="Spannungsbogen"></canvas>
      <div class="mk-meta"><span>${D.bpm} BPM</span><span>${esc(T.NOTE_NAMES[D.root])} ${esc(scaleOf().name)}</span><span>${D.bars} Takte</span><span>Bogen: ${esc(K.ARCS[V.arc]?.name || V.arc)}</span><span>Kick: ${esc(T.kickPatById(V.inter).name)}</span></div>
      <div class="mk-rate"><button class="btn small" data-act="like">${ic('heart')}Gefällt mir</button><button class="btn small plain" data-act="dislike">${ic('x')}Nicht mein Ding</button></div>
    </div>`;
  }
  const acts = `<div class="mk-acts"><button class="btn primary" data-act="compose">${ic('bulb')}<span>Neues Konzept</span></button><button class="btn" data-act="surprise">${ic('sparkle')}<span>Überrasch mich</span></button><button class="btn" data-act="variant"${V ? '' : ' disabled'}>${ic('dup')}<span>Variante</span></button></div>`;
  const chat = card('Ansagen', `<div class="mk-chat" id="mkChat">${S.chat.length ? S.chat.slice(-14).map((m) => `<div class="mk-msg ${m.who === 'du' ? 'me' : 'ai'}">${esc(m.t)}</div>`).join('') : '<div class="mk-msg ai">Sag mir, was du hören willst – z. B. „Mach das deutlich boshafter“, „Ab Takt 5 komplett eskalieren“ oder „Grundidee behalten, andere Melodie“.</div>'}</div>
    <form class="mk-say" id="mkSayForm"><input type="text" id="mkSay" placeholder="z. B. mehr Quietscher, weniger Harmonie" autocomplete="off" enterkeyhint="send" aria-label="Ansage"><button class="btn primary" type="submit" aria-label="Senden">${ic('chev-r')}</button></form>
    <div class="fx-chips mk-sugg">${P.SUGGESTIONS.map((s) => `<button class="fx-chip" data-say="${esc(s)}">${esc(s)}</button>`).join('')}</div>`);
  let crit = '';
  if (D.tracks.lead.notes.length) {
    const cr = K.critique(D, prefs), weak = cr.bars.map((b, i) => [i, b]).filter(([, b]) => b.issues.length);
    const good = [...new Set(cr.bars.flatMap((b) => b.good))].slice(0, 4);
    crit = card('Selbstkritik', `<div class="mk-score"><div class="mk-sbar"><i style="width:${Math.round(cr.score * 100)}%"></i></div><b>${Math.round(cr.score * 100)} %</b></div>
      ${good.length ? `<p class="mk-good">${ic('check')}${esc(good.join(' · '))}</p>` : ''}
      ${weak.length ? `<ul class="mk-issues">${weak.slice(0, 6).map(([i, b]) => `<li><button class="mk-bar" data-gobar="${i}">Takt ${i + 1}</button>${esc(b.issues.join(' · '))}</li>`).join('')}</ul>
      <button class="btn small" data-act="fixweak">${ic('bolt')}Schwache Takte nachbessern</button>` : '<p class="fx-hint">Keine schwachen Stellen gefunden – oder ich bin zu nett zu mir. Sag mir, was dich stört.</p>'}
      <p class="fx-hint">Der Kritiker misst Dichte, Reibung, Quietscher, Pitch-Bewegung, Sprünge, Raum, Kick-Kollisionen und ob das Motiv erkennbar bleibt – gegen den Plan des Konzepts. „Kinderlied“-Muster (brave Tonleiterläufe, gebrochene Dreiklänge) werden bestraft.</p>`);
  }
  const arr = card('Arrangement', `<canvas class="mk-arr" id="mkArr" aria-label="Arrangement aller Spuren"></canvas><p class="fx-hint">Antippen öffnet die Spur und den Takt im Editor.</p>`);
  const pre = card('Vorgaben für neue Konzepte', `${chips('data-theme', [['', 'Frei'], ...K.THEMES.map((t) => [t.id, esc(t.name), `--c:${t.color}`])], S.theme, 'mk-themes')}
    ${S.theme ? `<p class="fx-hint">${esc(K.themeById(S.theme).sub)}</p>` : '<p class="fx-hint">Frei: ich suche das Thema selbst aus – mit Blick auf deinen Geschmack.</p>'}
    <div class="fx-knobs mk-knobs">${knob({ attr: 'data-risk', value: S.risk, def: 0.5, label: 'Mut', fmt: 'mk:risk' })}</div>
    ${chips('data-bars', T.BARS.map((b) => [b, b === 1 ? '1 Takt' : `${b} Takte`]), D.bars, 'kb-center')}
    <div class="kb-checks mk-locks"><label class="kb-check"><input type="checkbox" data-lock="lockKey"${S.lockKey ? ' checked' : ''}> Tonart behalten</label><label class="kb-check"><input type="checkbox" data-lock="lockBpm"${S.lockBpm ? ' checked' : ''}> Tempo behalten</label></div>`);
  const taste = card('Dein Geschmack', `<ul class="mk-taste">${K.tasteLines(prefs).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <p class="fx-hint">Gelernt wird aus „Gefällt mir“, „Nicht mein Ding“, gemerkten und exportierten Patterns und aus Lob oder Kritik in deinen Ansagen. Mit „Mut“ hoch probiere ich bewusst Neues.</p>
    <button class="btn small plain" data-act="resetprefs">${ic('trash')}Geschmack vergessen</button>`);
  return vis + acts + chat + crit + arr + pre + taste;
}
function drawArc() {
  const cv = $('#mkArc'), D = S.d;
  if (!cv || !D.plan) return;
  const c = prepCanvas(cv, 92); if (!c) return;
  const { g, w, h } = c, n = D.bars, bw = w / n, top = 6, bot = h - 20;
  g.clearRect(0, 0, w, h);
  const A = K.analyze(D), mx = Math.max(0.01, ...A.bars.map((f) => f.intensity));
  D.plan.forEach((p, b) => {
    const col = ROLE_COL[p.role] || '#8e8e93', y = bot - p.t * (bot - top);
    g.fillStyle = hexA(col, b === S.bar ? 0.55 : 0.32); rr(g, b * bw + 2, y, bw - 4, bot - y, 4); g.fill();
    g.fillStyle = col; g.font = '700 10px -apple-system, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(bw >= 64 ? K.roleName(p.role) : bw >= 30 ? K.roleName(p.role).slice(0, 3) : ROLE_SHORT[p.role] || '', b * bw + bw / 2, h - 9);
  });
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
  A.bars.forEach((f, b) => { const x = b * bw + bw / 2, y = bot - (f.intensity / mx) * 0.95 * (bot - top); if (b) g.lineTo(x, y); else g.moveTo(x, y); });
  g.stroke();
  const ps = playStep(); if (ps >= 0) { g.fillStyle = '#fff'; g.fillRect((ps / (n * T.SPB)) * w, 0, 1.5, bot); }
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
      : `<p class="ml-subhint">${{ erase: 'Töne antippen oder darüber wischen zum Löschen.', slide: 'Ton antippen: rutscht in den nächsten Ton (Slide).', accent: 'Ton antippen: betont ↔ leise. Feiner geht’s im Velocity-Streifen.', regen: 'Ton antippen: die KI denkt genau diesen Ton neu – passend zum Konzept, der Rest bleibt.' }[S.tool]}</p>`;
  return `${trackChips()}
  ${t.on ? '' : `<div class="mk-off">${esc(r.name)} ist aus. <button class="btn small" data-on="${S.trk}" data-ov="1">Einschalten</button></div>`}
  <canvas class="ml-over" id="mlOver" aria-label="Übersicht aller Takte"></canvas>
  <div class="ml-tools mk-tools">${toolBtns}</div>
  ${sub}
  <div class="ml-rollbox"><div class="ml-rollbar">
    <button class="round-btn ml-mplay" data-act="mplay" aria-label="Abspielen">${ic('play')}</button>
    <button class="icon-btn" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}>${ic('undo')}</button>
    <button class="icon-btn" data-act="redo" aria-label="Wiederholen"${redo.length ? '' : ' disabled'}>${ic('redo')}</button>
    <span class="mk-barlbl">Takt ${S.bar + 1}${D.plan ? ' · ' + esc(K.roleName(D.plan[S.bar].role)) : ''}</span>
    <button class="btn small ml-chrom" data-act="rows">${S.rows === 'chrom' ? 'Nur Skala' : 'Alle 12'}</button>
  </div>
  <div class="ml-rollwrap"><canvas class="ml-klane" id="mlKick" aria-label="Kick-Streifen"></canvas><canvas class="ml-roll" id="mlRoll" aria-label="Noten-Raster"></canvas><canvas class="ml-vlane" id="mlVel" aria-label="Velocity"></canvas><canvas class="ml-pblane" id="mlPb" aria-label="Pitch-Kurve"></canvas></div></div>
  <p class="ml-subhint ml-lanehint"><b>Kick</b> oben: Schläge an/aus. <b>Velocity</b> unten: Lautstärke je Ton ziehen. <b>Pitch</b>: eine Kurve malen – die ${esc(r.name)}-Spur wird hoch- und runtergebogen, statt sauber Töne zu spielen.</p>
  ${card('KI für ' + esc(r.name), `<div class="ml-grid ml-grid3">
      <button class="ml-tbtn" data-ai="bar">${ic('bulb')}<span>Takt ${S.bar + 1} neu</span></button>
      <button class="ml-tbtn" data-ai="track">${ic('sparkle')}<span>Ganze Spur neu</span></button>
      <button class="ml-tbtn" data-ai="pitch">${ic('note')}<span>Neue Töne, gleicher Rhythmus</span></button></div>
    <p class="fx-hint">Konzept, Motiv und die anderen Spuren bleiben – der Komponist probiert mehrere Varianten und nimmt die, die sein Kritiker am besten findet.</p>`)}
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
      case 'regen': if (hit) { setD(K.regenNote(S.d, S.trk, hit.s, S.seed++, prefs)); const nn = trk().notes.find((n) => n.s === hit.s); if (nn) previewNote(nn.m); toast('Ton neu gedacht', 700); commit(false); } break;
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
  for (let b = 0; b < D.bars; b++) { const rc = D.plan ? ROLE_COL[D.plan[b].role] : '#8e8e93'; g.fillStyle = hexA(rc || '#8e8e93', b === S.bar ? 0.3 : 0.1); g.fillRect(b * bw + 1, 0, bw - 2, h); }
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

// ---------------------------------------------------------------- 4 Export
const sName = (suf) => (S.d.name || theme()?.name || 'Melo').replace(/\s+/g, ' ').trim().slice(0, 16 - suf.length) + suf;
const SUF = { lead: ' LEAD', konter: ' KONT', stab: ' STAB', bass: ' BASS', fx: ' FX', perc: ' PERC', melo: ' MELO', kick: ' KICK', mix: ' MIX' };
const outList = () => [
  ...T.ROLE_IDS.filter((r) => S.d.tracks[r].on && S.d.tracks[r].notes.length).map((r) => [r, role(r).name, srcName(S.d.tracks[r])]),
  ['melo', 'Melo komplett', 'Alle Spuren ohne Kick'],
  ...(S.d.kick.on ? [['kick', 'Kick-Spur', 'Kick-Muster mit Lücken (und Hihat)']] : []),
  ['mix', 'Mit Kick', 'Zum Anhören oder als Referenz'],
];
function pageExport() {
  return card('Name', `<input type="text" class="kb-name" id="mlName" maxlength="11" value="${esc(S.d.name)}" autocomplete="off" aria-label="Name" placeholder="${esc(theme()?.name || 'Melo')}">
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
    <div class="kb-keep">${keep.length ? keep.map((k) => `<div class="kb-keep-row"><button class="kb-keep-load" data-load="${k.id}"><b>${esc(k.name)}</b><small>${esc(k.d.vision ? K.themeById(k.d.vision.theme).name : 'Ohne Konzept')} · ${k.d.bpm} BPM · ${esc(T.NOTE_NAMES[k.d.root] || '')} ${esc(T.scaleById(k.d.scale).name)} · ${k.d.bars} T.</small></button><button class="icon-btn" data-del="${k.id}" aria-label="Löschen">${ic('trash')}</button></div>`).join('') : '<p class="fx-hint">Noch nichts gemerkt.</p>'}</div>`)}
  ${card('Neu anfangen', `<button class="btn small danger-text" data-act="reset">${ic('trash')}Leeres Pattern (Klänge bleiben)</button>`)}`;
}
const PAGES = { produzent: pageProduzent, editor: pageEditor, klang: pageKlang, export: pageExport };

// ---------------------------------------------------------------- Aufbau
function renderHead() {
  const th = theme();
  $('#mlHead').innerHTML = `
    <div class="lcd"><small>Tempo</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><b>${S.d.bpm}</b><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    <button class="lcd lcd-btn" data-act="keycycle"><small>Tonart</small><b>${esc(keyLabel())}</b></button>
    <button class="lcd lcd-btn" data-go="0"><small>Konzept</small><b style="${th ? `color:${th.color}` : ''}">${esc(th ? th.name : '–')}</b></button>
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
  const ch = $('#mkChat'); if (ch) ch.scrollTop = ch.scrollHeight;
}
function drawPage() {
  const id = STEPS[S.step].id;
  if (id === 'editor') { roll.layout(); drawMini(); klane.draw(); vlane.draw(); pblane.draw(); drawKickPreviews(); }
  if (id === 'produzent') { drawArc(); drawArr(); }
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
    if (id === 'editor') { roll.draw(); drawMini(); } else if (id === 'produzent') { drawArc(); drawArr(); }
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
  learnKept();
  await toAllDialog(items, switchTab, { cat: E.CAT.Phrase, what: 'Spuren', again: 'Weiter bauen' });
}
async function tonPcm() {
  const t = trk();
  if (t.src.type === 'synth') return M.renderNote(60, t.src.inst, { bpm: S.d.bpm, steps: 8, tweaks: t.tw, tail: 1.5 });
  await ensureLibs();
  return (await send({ job: 'note', m: 60, t: JSON.parse(JSON.stringify(t)), bpm: S.d.bpm, kick: kickDesign(), steps: 8 })).pcm;
}
function midiExport() {
  learnKept();
  saveFile(T.projectMidi(S.d), `${(S.d.name || theme()?.name || 'Melo').replace(/[^\w\- ]+/g, '').trim() || 'Melo'}.mid`, 'audio/midi');
}

// ---------------------------------------------------------------- Ereignisse
function go(i) {
  i = +i;
  if (!(i >= 0 && i < STEPS.length)) return;
  S.step = i; save(); view();
  $('#tab-melo').scrollIntoView({ block: 'start' });
}
function setBpm(v) { S.d.bpm = Math.max(120, Math.min(230, Math.round(+v) || 190)); if (S.d.vision) S.d.vision.bpm = S.d.bpm; }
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
  if (d.say) return ask(d.say);
  if (d.theme != null) { S.theme = d.theme; save(); return view(); }
  if (d.bars) { T.setBars(D, +d.bars); if (D.vision) D.plan = K.makePlan(D.vision, D.bars, D.vision.seed + 3); S.bar = Math.min(S.bar, D.bars - 1); return commit(); }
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
    const r = K.recompose(D, { bars: d.ai === 'bar' ? [S.bar] : null, roles: [S.trk], newMotif: d.ai === 'pitch' && S.trk === 'lead' ? 'pitch' : null, seed: S.seed++, prefs, reroll: true });
    setD(r.d); S.d.tracks[S.trk].on = true;
    toast(d.ai === 'bar' ? `Takt ${S.bar + 1} neu gedacht` : 'Spur neu gedacht', 1000);
    return commit(false);
  }
  if (d.on != null) { trk().on = (d.ov ?? d.on) === '1'; return commit(); }
  if (d.poly != null) { trk().poly = d.poly === '1'; trk().notes = T.fixOverlaps(trk().notes, trk().poly); return commit(); }
  if (d.src) { setSrc(d.src); noteCache.clear(); previewSoon(); return commit(); }
  if (d.icat) { S.icat = d.icat; save(); return view(); }
  if (d.inst) { trk().src.inst = d.inst; trk().src.type = 'synth'; previewSoon(); return commit(); }
  if (d.fxtype) { trk().src.fx = { type: d.fxtype, style: 0, seed: trk().src.fx.seed || 1 }; previewSoon(); return commit(); }
  if (d.fxstyle != null) { trk().src.fx.style = +d.fxstyle; previewSoon(); return commit(); }
  if (d.lib) { const x = lib.samples.find((y) => y.uid === d.lib); if (x) { trk().src.lib = { uid: x.uid, name: (x.name || 'Sample').slice(0, 20) }; previewSoon(); } return commit(); }
  if (d.base) { trk().src.base = Math.max(24, Math.min(96, trk().src.base + +d.base)); noteCache.clear(); previewSoon(); return commit(); }
  if (d.oct != null) { trk().tw.oct = +d.oct; return commit(); }
  if (d.kick) { D.kick.on = d.kick !== 'off'; D.kick.own = d.kick === 'own'; return commit(); }
  if (d.all) return toAll([d.all]);
  if (d.wav) { if (R?.[d.wav]) { learnKept(); saveWav(R[d.wav], sName(SUF[d.wav])); } return; }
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
    case 'compose': return compose();
    case 'surprise': return compose({ risk: 0.95, avoid: D.vision?.theme, theme: '', intro: 'Pass auf, ich riskier was:' });
    case 'variant': return ask('Variante');
    case 'like': learn(1); say('du', 'Gefällt mir.'); say('ki', 'Merk ich mir. ' + (K.tasteLines(prefs)[0] || '')); save(); return view();
    case 'dislike': learn(-1); say('du', 'Nicht mein Ding.'); return compose({ avoid: D.vision?.theme, intro: 'Okay, andere Richtung:' });
    case 'fixweak': {
      const cr = K.critique(D, prefs), weak = cr.bars.map((x, i) => [i, x]).filter(([, x]) => x.issues.length).map(([i]) => i);
      if (!weak.length) return;
      const r = K.recompose(D, { bars: weak, seed: S.seed++, prefs, reroll: true, candidates: 10 });
      setD(r.d);
      say('ki', `Takt ${weak.map((x) => x + 1).join(', ')} nachgebessert: ${Math.round(r.before.score * 100)} → ${Math.round(r.critique.score * 100)} %. ${r.log.join(' ')}`);
      return commit();
    }
    case 'resetprefs': {
      const ok = await modal({ title: 'Geschmack vergessen?', html: '<p>Alles, was ich über deine Vorlieben gelernt habe, wird gelöscht.</p>', buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Vergessen', value: true, cls: 'danger' }] });
      if (ok) { prefs = K.newPrefs(); savePrefs(); view(); }
      return;
    }
    case 'rows': S.rows = S.rows === 'chrom' ? 'scale' : 'chrom'; save(); return view();
    case 'keycycle': { const i = T.SCALES.findIndex((s) => s.id === D.scale); D.scale = T.SCALES[(i + 1) % T.SCALES.length].id; if (D.vision) D.vision.scale = D.scale; toast(`${scaleOf().name}: ${scaleOf().desc || ''}`, 1400); return commit(false); }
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
      const name = D.name || D.vision?.title?.slice(0, 18).trim() || `Pattern ${keep.length + 1}`;
      keep.unshift({ id: Math.random().toString(36).slice(2, 10), name, d: JSON.parse(JSON.stringify(D)), t: Date.now() });
      keep = keep.slice(0, 50); saveKeep(); learnKept(); toast(`„${name}“ gemerkt`, 1200); return view();
    }
    case 'reset': {
      const ok = await modal({ title: 'Leeres Pattern?', html: '<p>Alle Töne und das Konzept werden gelöscht. Klänge und Tempo bleiben. „Zurück“ holt alles wieder.</p>', buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Leeren', value: true, cls: 'danger' }] });
      if (ok) { for (const r of T.ROLE_IDS) { D.tracks[r].notes = []; D.tracks[r].pb = []; } D.vision = null; D.plan = null; D.motif = null; S.bar = 0; commit(); }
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
  if ('risk' in (t.dataset || {})) { S.risk = +t.value; save(); return; }
  if (t.dataset?.lock && e.type === 'change') { S[t.dataset.lock] = t.checked; save(); return; }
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
  addKnobFormat('mk:risk', (v) => (v < 0.25 ? 'vorsichtig' : v < 0.6 ? 'normal' : v < 0.85 ? 'mutig' : 'wild'));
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
  el.addEventListener('submit', (e) => { if (e.target.id !== 'mkSayForm') return; e.preventDefault(); const inp = $('#mkSay'); const v = inp.value; inp.value = ''; ask(v); });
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
  // Erster Besuch: gleich mit einer Idee starten
  if (!S.d.vision && !T.ROLE_IDS.some((r) => S.d.tracks[r].notes.length)) { compose({ intro: 'Hier ist meine erste Idee:' }); return; }
  view();
  if (!R) schedule(0);
}
export function onMeloHidden() { shown = false; if (playingKey()?.startsWith('ml:')) stop(); }

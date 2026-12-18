// fxbau.js — Baukasten im FX-Tab: eigene FX aus bis zu 6 Spuren bauen.
// Jede Spur ist ein Sound aus dem Generator (Typ, Art, Gene, eigene Regler) und läuft einmal, als Schleife oder als
// 16-Schritt-Muster. Darunter eine frei steckbare Effektkette. Alles live: Play drücken und drehen.
// Rückgängig/Wiederholen, Vorlagen, Zufalls-Grundgerüst, Projekte speichern, Spuren einzeln in die .all.
import * as E from './e2s.js';
import { FX_TYPES, FX_CATS, fxType, randomGenes, mutateGenes, NOTE_NAMES } from './fxsynth.js';
import {
  MAX_LAYERS, MAX_MODS, STEPS, BARS, ENDS, MODES, CAT_COLORS, PATTERNS, MODS, MOD_GROUPS, TEMPLATES, modDef, newMod, newLayer, layerFromRecipe,
  newProject, randomProject, randomSteps, randomizeMod, sanitizeProject, projectSamples,
} from './fxbuild.js';
import { voiceRackHtml, voiceClick, voiceInput, voiceSummary } from './fxui.js';
import { renderProjectAsync, peaksOf, play, stop, playingKey, progress, swap, drawWave, toAllDialog, saveWav, shareHub, fmtS, fmtBpm, knobName } from './fxcore.js';
import { knob } from './knob.js';
import { $, $$, esc, toast, modal, confirmDialog, ic } from './ui.js';

const CUR_KEY = 'msm.fx.bau', LIST_KEY = 'msm.fx.projects', PKEY = 'bau';
let el = null, opts = {};
let proj = null, saved = [];
let openLayer = null, openMod = null, voiceClip = null;
const layerPage = new Map(); // gewählte Station im Rack je Spur
let undoStack = [], redoStack = [], committed = '';
let mix = null, mixPeaks = null, mixKey = '', lanes = new Map();
let rendering = false, again = false, renderTimer = 0, saveTimer = 0, raf = 0, lastStep = -1, built = false;

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function saveCur() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(CUR_KEY, JSON.stringify(proj)); } catch (e) { /* ignore */ } }, 200); }
function saveList() { try { localStorage.setItem(LIST_KEY, JSON.stringify(saved)); } catch (e) { toast('Speicher voll – alte Projekte löschen'); } opts.onProjectsChanged?.(); }

const tname = (T) => T.label.replace('\u00ad', '');
const layer = (id) => proj.layers.find((l) => l.id === id);
const mod = (id) => proj.chain.find((m) => m.id === id);
const posTxt = (s) => `${Math.floor(s / 16) + 1}.${Math.floor((s % 16) / 4) + 1}.${(s % 4) + 1}`; // Takt.Schlag.16tel
const barsTxt = (b) => `${b} ${b === 1 ? 'Takt' : 'Takte'}`;

// ---------------------------------------------------------------- Start
export function initBau(container, o) {
  el = container; opts = o;
  const cur = load(CUR_KEY, null);
  proj = cur ? sanitizeProject(cur) : TEMPLATES[0].make({});
  saved = load(LIST_KEY, []).filter((s) => s && s.proj);
  committed = JSON.stringify(proj);
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
}
export function onShown() {
  if (!built) view();
  if (mixKey !== JSON.stringify(proj)) scheduleRender(0);
  drawAll();
}
export const savedCount = () => saved.length;

// ---------------------------------------------------------------- Ändern, Rückgängig
/** Änderung abschließen: Rückgängig-Schritt anlegen, speichern, neu zeichnen und neu rechnen */
function commit({ redraw = true } = {}) {
  const now = JSON.stringify(proj);
  if (now !== committed) { undoStack.push(committed); if (undoStack.length > 60) undoStack.shift(); redoStack = []; committed = now; }
  saveCur();
  if (redraw) view();
  scheduleRender();
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(proj)); proj = JSON.parse(undoStack.pop()); committed = JSON.stringify(proj);
  saveCur(); view(); scheduleRender();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(proj)); proj = JSON.parse(redoStack.pop()); committed = JSON.stringify(proj);
  saveCur(); view(); scheduleRender();
}
function replaceProject(p, msg) {
  proj = sanitizeProject(p); openLayer = proj.layers[0]?.id ?? null; openMod = null;
  commit();
  if (msg) toast(`${msg} – rückgängig mit ↶`, 2400);
}
/** Variante aus „Würfeln“ als neue Spur → Nummer der Spur (−1 = voll) */
export function addFromRecipe(recipe) {
  if (proj.layers.length >= MAX_LAYERS) { toast(`Maximal ${MAX_LAYERS} Spuren – erst eine löschen`); return -1; }
  const L = layerFromRecipe(recipe, proj);
  proj.layers.push(L); openLayer = L.id;
  commit({ redraw: built });
  return proj.layers.length;
}

// ---------------------------------------------------------------- Rendern
function scheduleRender(delay = 120) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(doRender, delay);
}
async function doRender() {
  if (rendering) { again = true; return; }
  rendering = true; again = false;
  setInfo();
  const key = JSON.stringify(proj);
  const res = await renderProjectAsync(proj);
  rendering = false;
  mix = res.pcm; mixPeaks = peaksOf(mix, 400); mixKey = key; lanes = new Map(res.lanes.map((l) => [l.id, l.peaks]));
  if (playingKey() === PKEY) swap(PKEY, mix, proj.end === 0);
  setInfo(); drawAll();
  if (again || key !== JSON.stringify(proj)) scheduleRender(0);
}
/** Aktueller Mix (wartet, falls gerade gerechnet wird) */
async function freshMix() {
  const key = JSON.stringify(proj);
  if (mix && mixKey === key) return mix;
  const res = await renderProjectAsync(proj);
  mix = res.pcm; mixPeaks = peaksOf(mix, 400); mixKey = key; lanes = new Map(res.lanes.map((l) => [l.id, l.peaks]));
  drawAll(); setInfo();
  return mix;
}
function setInfo() {
  const i = $('#fxbInfo');
  if (!i) return;
  const n = projectSamples(proj), busy = rendering || mixKey !== JSON.stringify(proj);
  i.innerHTML = `${barsTxt(proj.bars)} · ${fmtBpm(proj.bpm)} BPM · ${fmtS(n)} · ${ENDS[proj.end]}${busy ? ' · <span class="fx-busy">rechnet …</span>' : ''}`;
}

// ---------------------------------------------------------------- Abspielen
function togglePlay() {
  if (playingKey() === PKEY) { stop(); return; }
  if (!mix) { freshMix().then(togglePlay); return; }
  if (!proj.layers.length) { toast('Erst eine Spur hinzufügen'); return; }
  play(PKEY, mix, { loop: proj.end === 0, onStop: () => { cancelAnimationFrame(raf); lastStep = -1; setPlayBtn(); markStep(-1); drawAll(); } });
  setPlayBtn();
  const tick = () => {
    if (playingKey() !== PKEY) return;
    drawAll();
    const pr = progress(PKEY), N = projectSamples({ ...proj, end: 0 });
    const pos = mix ? (pr * mix.length) / N : 0;
    markStep(pos < 1 ? Math.floor(pos * proj.bars * STEPS) % STEPS : -1);
    raf = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}
function setPlayBtn() { const b = $('#fxbPlay'); if (b) { const on = playingKey() === PKEY; b.innerHTML = ic(on ? 'stop' : 'play'); b.classList.toggle('on', on); } }
/** Laufenden Schritt in den Schrittrastern markieren */
function markStep(s) {
  if (s === lastStep) return;
  lastStep = s;
  for (const g of $$('.fx-steps', el)) g.querySelectorAll('.fx-st').forEach((b, i) => b.classList.toggle('now', i === s));
}
function drawAll() {
  if (!el || el.hidden) return;
  const pr = progress(PKEY), grid = proj.bars * 4, N = projectSamples({ ...proj, end: 0 });
  const cv = $('#fxbMix');
  if (cv) drawWave(cv, mixPeaks, { grid: Math.round((grid * (mix?.length || N)) / N), prog: pr, color: '#bf8cff' });
  const lp = pr >= 0 && mix ? (pr * mix.length) / N : -1;
  for (const c of $$('canvas.fx-lane', el)) {
    const L = layer(c.closest('.fx-layer').dataset.lid);
    if (L) drawWave(c, lanes.get(L.id), { grid, prog: lp >= 0 && lp <= 1 ? lp : -1, color: CAT_COLORS[fxType(L.type).cat], played: '#fff' });
  }
}

// ---------------------------------------------------------------- Ansicht
function view() {
  built = true;
  const p = proj, n = p.layers.length, bi = BARS.indexOf(p.bars);
  el.innerHTML = `
    <div class="fx-rack fx-bau-head">
      <div class="fx-proj">
        <button class="fx-proj-name" data-b="rename" aria-label="Umbenennen"><b>${esc(p.name)}</b>${ic('pencil')}</button>
        <button class="lq" data-b="undo" aria-label="Rückgängig"${undoStack.length ? '' : ' disabled'}>${ic('undo')}</button>
        <button class="lq" data-b="redo" aria-label="Wiederholen"${redoStack.length ? '' : ' disabled'}>${ic('redo')}</button>
        <button class="lq" data-b="menu" aria-label="Projekt-Menü">${ic('more')}</button>
      </div>
      <div class="fx-lcds">
        ${lcd('Takte', `<b>${p.bars}</b>`, 'data-b', 'bars', bi <= 0, bi >= BARS.length - 1)}
        ${lcd('Tempo', `<input type="number" id="fxbBpm" inputmode="decimal" step="1" min="60" max="250" value="${p.bpm}" aria-label="Tempo">`, 'data-b', 'bpm')}
        <label class="lcd"><small>Ton</small><select id="fxbKey" aria-label="Grundton">${NOTE_NAMES.map((x, i) => `<option value="${i}"${i === p.key ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
        <button class="lcd lcd-btn" data-b="end" title="${['Loop: Echo und Hall laufen nahtlos über die Naht', 'Einmal: hört hart am Ende auf', 'Mit Nachklang: plus 1 Takt zum Ausklingen'][p.end]}"><small>Ende</small><b>${['Loop', 'Einmal', '+Hall'][p.end]}</b></button>
      </div>
    </div>
    <div class="fx-player">
      <button class="round-btn fx-bplay${playingKey() === PKEY ? ' on' : ''}" id="fxbPlay" data-b="play" aria-label="Abspielen">${ic(playingKey() === PKEY ? 'stop' : 'play')}</button>
      <div class="fx-player-main"><canvas class="fx-mix" id="fxbMix" data-b="play"></canvas><small id="fxbInfo"></small></div>
    </div>
    <div class="fx-sec-h"><span>Spuren <i>${n}/${MAX_LAYERS}</i></span><button class="btn small" data-b="addlayer"${n >= MAX_LAYERS ? ' disabled' : ''}>${ic('plus')}Spur</button></div>
    ${n ? `<div class="fx-layers">${p.layers.map(layerHtml).join('')}</div>` : `<div class="fx-empty-box"><p>Noch keine Spur. Nimm eine Vorlage, lass würfeln oder fang mit einer Spur an.</p>
      <div class="fx-chips"><button class="fx-chip" data-b="tpl">${ic('grid')}Vorlage</button><button class="fx-chip" data-b="random">${ic('sparkle')}Zufall</button><button class="fx-chip" data-b="addlayer">${ic('plus')}Erste Spur</button></div></div>`}
    <div class="fx-sec-h"><span>Effektkette <i>oben → unten</i></span><button class="btn small" data-b="addmod"${p.chain.length >= MAX_MODS ? ' disabled' : ''}>${ic('plus')}Effekt</button></div>
    <div class="fx-chain">${p.chain.map(modHtml).join('') || '<p class="fx-empty">Keine Effekte – mit „+ Effekt“ steckst du welche dazu.</p>'}</div>
    <div class="fx-bau-actions">
      <button class="btn primary" data-b="toall">${ic('arrow-in')}In .all</button>
      <button class="btn" data-b="save">${ic('save')}Speichern</button>
      <button class="btn" data-b="menu">${ic('more')}Mehr</button>
    </div>`;
  lastStep = -1;
  setInfo();
  requestAnimationFrame(drawAll);
}
/** Kleines Display mit − / + (wie am Gerät) */
const lcd = (label, inner, attr, key, noMinus = false, noPlus = false) => `<div class="lcd"><small>${label}</small><div>
  <button ${attr}="${key}-" aria-label="${label} runter"${noMinus ? ' disabled' : ''}>−</button>${inner}<button ${attr}="${key}+" aria-label="${label} hoch"${noPlus ? ' disabled' : ''}>+</button></div></div>`;

function layerHtml(L) {
  const T = fxType(L.type), open = openLayer === L.id;
  const modeLbl = MODES.find((m) => m[0] === L.mode)?.[1] || '';
  const where = L.mode === 'pat' ? `${L.steps.filter(Boolean).length} Schläge` : L.start ? `ab ${posTxt(L.start)}` : '';
  return `<div class="fx-layer${open ? ' open' : ''}${L.mute ? ' muted' : ''}" data-lid="${L.id}" style="--lc:${CAT_COLORS[T.cat]}">
    <div class="fx-layer-top">
      <button class="fx-layer-name" data-la="open" aria-expanded="${open}"><b>${esc(tname(T))}</b><small>${esc(T.styles[L.style] || '')} · ${modeLbl}${where ? ' · ' + where : ''}${voiceSummary(L.v) ? ' · ' + esc(voiceSummary(L.v)) : ''}</small></button>
      ${knob({ attr: 'data-lv="filt"', value: L.filt, def: 0.5, lo: 'Tiefpass', hi: 'Hochpass', label: 'Filter', cls: 'sm', fmt: 'bi' })}
      ${knob({ attr: 'data-lv="vol"', value: L.vol, def: 0.75, lo: 'Leise', hi: 'Laut', label: 'Lautstärke', cls: 'sm' })}
      <button class="fx-ms${L.mute ? ' on' : ''}" data-la="mute" aria-label="Stumm" title="Stumm">M</button>
      <button class="fx-ms fx-solo${L.solo ? ' on' : ''}" data-la="solo" aria-label="Solo" title="Solo">S</button>
    </div>
    <canvas class="fx-lane" data-la="lane" aria-label="${open && L.mode !== 'pat' ? 'Tippen setzt den Start' : 'Spur bearbeiten'}"></canvas>
    ${open ? layerEditor(L, T) : ''}
  </div>`;
}
const stepGrid = (steps, attr) => `<div class="fx-steps">${steps.map((v, i) => `<button class="fx-st s${v}${i % 4 === 0 ? ' beat' : ''}" data-${attr}="${i}" aria-label="Schritt ${i + 1}"></button>`).join('')}</div>`;
const STEP_HINT = 'Tippen: an → Akzent → Ratsche (2× pro 16tel) → aus';
function layerEditor(L, T) {
  const li = T.lens.indexOf(L.len);
  const lenTxt = T.mode === 'bars' ? `${L.len}T` : `${String(L.len).replace('.', ',')}s`;
  const kn = (path, lo, hi, v, def, name, cls = '') => knob({ attr: `data-lv="${path}"`, value: v, def, label: name, lo, hi, cls });
  const src = `${T.styles.length > 1 ? `<div class="fx-rack-row"><span>Art</span><div class="fx-chips fx-scroll">${T.styles.map((x, i) => `<button class="fx-chip${L.style === i ? ' on' : ''}" data-lstyle="${i}">${esc(x)}</button>`).join('')}</div></div>` : ''}
    ${(T.ctl || []).length ? `<div class="fx-own"><small>${esc(tname(T))}</small><div class="fx-knobs">${T.ctl.map(([k, lo, hi, def]) => kn('c.' + k, lo, hi, L.c[k] ?? def, def, knobName(k, hi), 'own')).join('')}</div></div>` : ''}`;
  return `<div class="fx-layer-ed">
    <div class="fx-ed-row">
      <button class="btn small" data-la="type">${ic('sliders')}Sound</button>
      <button class="btn small" data-la="dice">${ic('sparkle')}Würfeln</button>
      <button class="btn small" data-la="mutate">${ic('dup')}Ähnlich</button>
    </div>
    <div class="seg seg-full fx-ed-seg">${MODES.map(([m, l]) => `<button data-lmode="${m}" class="${L.mode === m ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${L.mode === 'pat' ? `${stepGrid(L.steps, 'lstep')}
      <div class="fx-chips fx-scroll">${PATTERNS.map((x) => `<button class="fx-chip" data-lpat="${x.id}">${esc(x.label)}</button>`).join('')}
        <button class="fx-chip" data-lpat="rnd">${ic('sparkle')}Zufall</button><button class="fx-chip" data-lpat="clr">Leeren</button>
        <button class="fx-chip${L.choke !== false ? ' on' : ''}" data-la="choke" title="Neuer Schlag schneidet den alten ab">Abschneiden</button></div>
      <div class="fx-pat-k">${kn('chance', 'Selten', 'Immer', L.chance ?? 1, 1, 'Chance', 'sm')}${kn('swing', 'Gerade', 'Shuffle', L.swing ?? 0, 0, 'Swing', 'sm')}<small>${STEP_HINT}</small></div>` : ''}
    <div class="fx-lcds">
      ${L.mode !== 'pat' ? lcd('Start', `<b class="lcd-pos">${posTxt(L.start)}</b>`, 'data-lstart', 's', L.start <= 0, L.start >= proj.bars * STEPS - 1) : ''}
      ${T.lens.length > 1 ? lcd('Länge', `<b>${lenTxt}</b>`, 'data-llenstep', 'l', li <= 0, li >= T.lens.length - 1) : ''}
      <button class="lcd lcd-btn${L.rev ? ' on' : ''}" data-la="rev"><small>Richtung</small><b>${L.rev ? '◀ Rück' : 'Vor ▶'}</b></button>
    </div>
    ${L.mode === 'pat' ? '' : '<p class="fx-hint">Tipp auf die Spur oben setzt den Start.</p>'}
    ${voiceRackHtml(L.v, layerPage.get(L.id) || 'src', { srcExtra: src })}
    <div class="fx-ed-row fx-ed-foot">
      <button class="fx-chip" data-la="vcopy" title="Klangweg dieser Spur merken">${ic('copy')}Klang kopieren</button>
      <button class="fx-chip" data-la="vpaste"${voiceClip ? '' : ' disabled'} title="Gemerkten Klangweg übernehmen">Einfügen</button>
      <button class="lq" data-la="up" aria-label="Spur nach oben">${ic('up')}</button>
      <button class="lq" data-la="down" aria-label="Spur nach unten">${ic('down')}</button>
      <button class="lq" data-la="dup" aria-label="Duplizieren"${proj.layers.length >= MAX_LAYERS ? ' disabled' : ''}>${ic('dup')}</button>
      <button class="lq fx-danger" data-la="del" aria-label="Spur löschen">${ic('trash')}</button>
    </div>
  </div>`;
}
function modSummary(m, d) {
  const parts = (d.o || []).map(([k, o]) => o[m.o?.[k] ?? 0]);
  if (d.steps) parts.push(`${(m.steps || []).filter(Boolean).length}/16 offen`);
  return parts.join(' · ');
}
function modHtml(m, i) {
  const d = modDef(m.fx), open = openMod === m.id, sum = modSummary(m, d);
  return `<div class="fx-mod${m.on ? '' : ' off'}${open ? ' open' : ''}" data-mid="${m.id}">
    <div class="fx-mod-top">
      <span class="fx-mod-n">${i + 1}</span>
      <input type="checkbox" class="switch fx-mod-sw" data-ma="on"${m.on ? ' checked' : ''} aria-label="${esc(d.label)} an/aus">
      <button class="fx-mod-name" data-ma="open" aria-expanded="${open}"><b>${esc(d.label)}</b><small>${esc(sum || d.desc)}</small></button>
      <button class="lq fx-chev" data-ma="open" aria-label="${open ? 'Zuklappen' : 'Einstellen'}">${ic(open ? 'up' : 'down')}</button>
    </div>
    ${open ? `<div class="fx-mod-ed">
      ${(d.o || []).map(([k, o]) => `<div class="fx-chips fx-scroll">${o.map((x, j) => `<button class="fx-chip${(m.o?.[k] ?? 0) === j ? ' on' : ''}" data-mo="${k}" data-oi="${j}">${esc(x)}</button>`).join('')}</div>`).join('')}
      ${d.steps ? `${stepGrid(m.steps, 'mstep')}<div class="fx-chips fx-scroll"><button class="fx-chip" data-mpat="8">8tel</button><button class="fx-chip" data-mpat="16">16tel</button><button class="fx-chip" data-mpat="off">Offbeat</button><button class="fx-chip" data-mpat="rnd">${ic('sparkle')}Zufall</button><button class="fx-chip" data-mpat="inv">Umkehren</button></div>` : ''}
      ${d.p?.length ? `<div class="fx-knobs">${d.p.map(([k, lo, hi, def]) => knob({ attr: `data-mv="${k}"`, value: m.v?.[k] ?? def, def, label: knobName(k, hi), lo, hi, cls: 'mod' })).join('')}</div>` : ''}
      <div class="fx-ed-row fx-ed-foot">
        <span class="fx-hint">${esc(d.desc)}</span>
        ${d.p || d.o ? `<button class="lq" data-ma="dice" aria-label="Würfeln">${ic('sparkle')}</button>` : ''}
        <button class="lq" data-ma="up" aria-label="Weiter nach vorne"${i === 0 ? ' disabled' : ''}>${ic('up')}</button>
        <button class="lq" data-ma="down" aria-label="Weiter nach hinten"${i === proj.chain.length - 1 ? ' disabled' : ''}>${ic('down')}</button>
        <button class="lq fx-danger" data-ma="del" aria-label="Entfernen">${ic('trash')}</button>
      </div>
    </div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- Ereignisse
async function onClick(e) {
  const b = e.target.closest('button, canvas');
  if (!b || b.disabled) return;
  const lay = b.closest('.fx-layer'), md = b.closest('.fx-mod');
  if (b.dataset.b) return headAction(b.dataset.b);
  if (b.dataset.bars) { proj.bars = +b.dataset.bars; for (const L of proj.layers) L.start = Math.min(L.start, proj.bars * STEPS - 1); return commit(); }
  if (b.dataset.end != null) { proj.end = +b.dataset.end; return commit(); }
  if (lay) return layerAction(b, layer(lay.dataset.lid), e);
  if (md) return modAction(b, mod(md.dataset.mid));
}
async function headAction(a) {
  switch (a) {
    case 'play': return togglePlay();
    case 'undo': return undo();
    case 'redo': return redo();
    case 'bpm-': case 'bpm+': return setBpm(proj.bpm + (a === 'bpm+' ? 1 : -1));
    case 'bars-': case 'bars+': {
      const k = Math.max(0, Math.min(BARS.length - 1, BARS.indexOf(proj.bars) + (a === 'bars+' ? 1 : -1)));
      proj.bars = BARS[k]; for (const L of proj.layers) L.start = Math.min(L.start, proj.bars * STEPS - 1);
      return commit();
    }
    case 'end': proj.end = (proj.end + 1) % ENDS.length; toast(`Ende: ${ENDS[proj.end]}`, 1400); return commit();
    case 'rename': return rename();
    case 'menu': return projectMenu();
    case 'tpl': return pickTemplate();
    case 'random': return replaceProject(randomProject({ bpm: proj.bpm, key: proj.key }), 'Zufälliges Grundgerüst');
    case 'new': return replaceProject(newProject({ bpm: proj.bpm, key: proj.key, bars: proj.bars }), 'Neues leeres Projekt');
    case 'addlayer': {
      if (proj.layers.length >= MAX_LAYERS) return;
      const type = await pickType('Spur hinzufügen');
      if (!type) return;
      const L = newLayer(type, proj);
      proj.layers.push(L); openLayer = L.id;
      return commit();
    }
    case 'addmod': return addMod();
    case 'toall': return toAll();
    case 'save': return saveProject();
  }
}
function setBpm(v) {
  if (!(v >= 60 && v <= 250)) { const i = $('#fxbBpm'); if (i) i.value = proj.bpm; return; }
  proj.bpm = Math.round(v * 10) / 10; commit();
}
async function layerAction(b, L, e) {
  if (!L) return;
  const T = fxType(L.type), i = proj.layers.indexOf(L);
  const d = b.dataset;
  const res = b.closest('.fx-voice') ? voiceClick(b, L.v, layerPage.get(L.id) || 'src') : null;
  if (res) { // Knöpfe des Klang-Racks; alles andere darin (Art, eigene Regler) läuft unten weiter
    layerPage.set(L.id, res.page);
    if (res.nav) { view(); return; }
    L.v = res.v;
    if (res.msg) toast(res.msg, 1300);
    return commit();
  }
  if (d.lstep != null) { L.steps[+d.lstep] = (L.steps[+d.lstep] + 1) % 4; b.className = `fx-st s${L.steps[+d.lstep]}${+d.lstep % 4 === 0 ? ' beat' : ''}`; return commit({ redraw: false }); }
  if (d.lstyle != null) { L.style = +d.lstyle; return commit(); }
  if (d.llen) { L.len = +d.llen; return commit(); }
  if (d.llenstep) { const k = Math.max(0, Math.min(T.lens.length - 1, T.lens.indexOf(L.len) + (d.llenstep === 'l+' ? 1 : -1))); L.len = T.lens[k]; return commit(); }
  if (d.lstart) { L.start = Math.max(0, Math.min(proj.bars * STEPS - 1, L.start + (d.lstart === 's+' ? 1 : -1))); return commit(); }
  if (d.lmode) { L.mode = d.lmode; if (L.mode === 'pat' && !L.steps.some(Boolean)) L.steps = PATTERNS[0].steps.slice(); return commit(); }
  if (d.lpat) {
    L.steps = d.lpat === 'rnd' ? randomSteps() : d.lpat === 'clr' ? Array(STEPS).fill(0) : (PATTERNS.find((x) => x.id === d.lpat)?.steps || L.steps).slice();
    return commit();
  }
  switch (d.la) {
    case 'open': openLayer = openLayer === L.id ? null : L.id; view(); return;
    case 'lane': {
      if (openLayer === L.id && L.mode !== 'pat' && e) { // Tipp auf die Spur setzt den Start (16tel-Raster)
        const r = b.getBoundingClientRect();
        L.start = Math.max(0, Math.min(proj.bars * STEPS - 1, Math.floor(((e.clientX - r.left) / r.width) * proj.bars * STEPS)));
        return commit();
      }
      openLayer = openLayer === L.id ? null : L.id; view(); return;
    }
    case 'mute': L.mute = !L.mute; if (L.mute) L.solo = false; return commit();
    case 'solo': L.solo = !L.solo; if (L.solo) L.mute = false; return commit();
    case 'choke': L.choke = L.choke === false; return commit();
    case 'rev': L.rev = !L.rev; return commit();
    case 'vcopy': voiceClip = JSON.parse(JSON.stringify(L.v)); toast('Klangweg kopiert – bei einer anderen Spur „Einfügen“', 2000); view(); return;
    case 'vpaste': if (!voiceClip) return; L.v = JSON.parse(JSON.stringify(voiceClip)); toast('Klangweg eingefügt'); return commit();
    case 'dice': { L.genes = randomGenes(); return commit(); }
    case 'mutate': { L.genes = mutateGenes(L.genes, 0.12); return commit(); }
    case 'type': {
      const type = await pickType('Anderer Sound', L.type);
      if (!type || type === L.type) return;
      const n = newLayer(type, proj, { mode: L.mode, start: L.start, steps: L.steps, vol: L.vol, filt: L.filt, choke: L.choke, v: L.v });
      Object.assign(L, { type: n.type, style: n.style, genes: n.genes, len: n.len, c: n.c });
      if (fxType(type).id === 'kick' && L.mode !== 'pat') { L.mode = 'pat'; if (!L.steps.some(Boolean)) L.steps = PATTERNS[0].steps.slice(); }
      return commit();
    }
    case 'up': if (i > 0) { proj.layers.splice(i - 1, 0, proj.layers.splice(i, 1)[0]); } return commit();
    case 'down': if (i < proj.layers.length - 1) { proj.layers.splice(i + 1, 0, proj.layers.splice(i, 1)[0]); } return commit();
    case 'dup': {
      if (proj.layers.length >= MAX_LAYERS) return;
      const c = JSON.parse(JSON.stringify(L)); c.id = Math.random().toString(36).slice(2, 9); c.solo = false;
      proj.layers.splice(i + 1, 0, c); openLayer = c.id;
      toast('Dupliziert – mit „Ähnlich“ oder „Neu würfeln“ abwandeln');
      return commit();
    }
    case 'del': {
      proj.layers.splice(i, 1);
      toast(`${tname(T)} gelöscht – rückgängig mit ↶`);
      return commit();
    }
  }
  if (b.tagName === 'CANVAS') { openLayer = openLayer === L.id ? null : L.id; view(); }
}
async function modAction(b, m) {
  if (!m) return;
  const i = proj.chain.indexOf(m), d = b.dataset;
  if (d.mstep != null) { m.steps[+d.mstep] = m.steps[+d.mstep] ? 0 : 1; b.className = `fx-st s${m.steps[+d.mstep]}${+d.mstep % 4 === 0 ? ' beat' : ''}`; return commit({ redraw: false }); }
  if (d.mo) { m.o[d.mo] = +d.oi; return commit(); }
  if (d.mpat) {
    const P = { 8: [1, 0], 16: [1], off: [0, 0, 1, 0] }[d.mpat];
    m.steps = d.mpat === 'rnd' ? randomSteps().map((v) => (v ? 1 : 0)) : d.mpat === 'inv' ? m.steps.map((v) => (v ? 0 : 1)) : Array.from({ length: STEPS }, (_, k) => P[k % P.length]);
    return commit();
  }
  switch (d.ma) {
    case 'open': openMod = openMod === m.id ? null : m.id; view(); return;
    case 'up': if (i > 0) proj.chain.splice(i - 1, 0, proj.chain.splice(i, 1)[0]); return commit();
    case 'down': if (i < proj.chain.length - 1) proj.chain.splice(i + 1, 0, proj.chain.splice(i, 1)[0]); return commit();
    case 'del': proj.chain.splice(i, 1); toast(`${modDef(m.fx).label} entfernt – rückgängig mit ↶`); return commit();
    case 'dice': randomizeMod(m); return commit();
  }
}
function setPath(o, path, v) {
  const ks = path.split('.');
  let t = o;
  for (let k = 0; k < ks.length - 1; k++) t = t[ks[k]] ||= {};
  t[ks[ks.length - 1]] = v;
}
function onInput(e) {
  const t = e.target, fin = e.type === 'change';
  const lay = t.closest('.fx-layer'), md = t.closest('.fx-mod');
  if (t.dataset.vk && lay) {
    const L = layer(lay.dataset.lid);
    if (!L || !voiceInput(t, L.v)) return;
    if (fin) commit({ redraw: false }); else { saveCur(); scheduleRender(); }
    return;
  }
  if (t.dataset.lv && lay) {
    const L = layer(lay.dataset.lid);
    if (!L) return;
    setPath(L, t.dataset.lv, +t.value);
    if (t.dataset.lv === 'start') { const s = $(`#fxbStart-${L.id}`); if (s) s.textContent = posTxt(L.start); }
    if (fin) commit({ redraw: t.dataset.lv === 'start' }); else { saveCur(); scheduleRender(); }
    return;
  }
  if (t.dataset.mv && md) {
    const m = mod(md.dataset.mid);
    if (!m) return;
    m.v[t.dataset.mv] = +t.value;
    if (fin) commit({ redraw: false }); else { saveCur(); scheduleRender(); }
    return;
  }
  if (t.dataset.ma === 'on' && md && fin) { const m = mod(md.dataset.mid); if (m) { m.on = t.checked; commit(); } return; }
  if (t.id === 'fxbKey' && fin) { proj.key = +t.value; commit(); return; }
  if (t.id === 'fxbBpm' && fin) setBpm(parseFloat(String(t.value).replace(',', '.')));
}

// ---------------------------------------------------------------- Dialoge
function pickType(title, cur = '') {
  return modal({
    title,
    html: `<div class="fx-pick">${FX_CATS.map((c) => `<div class="fx-cat">${esc(c.label)}</div><div class="fx-types">${FX_TYPES.filter((x) => x.cat === c.id)
      .map((x) => `<button class="fx-type${x.id === cur ? ' on' : ''}" data-pick="${x.id}" style="--lc:${CAT_COLORS[c.id]}">${esc(x.label)}</button>`).join('')}</div>`).join('')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-pick]', b).forEach((x) => { x.onclick = () => close(x.dataset.pick); }); },
  });
}
async function addMod() {
  const fx = await modal({
    title: 'Effekt einstecken',
    html: `<p class="small muted" style="margin:0 4px 10px">${MODS.length} Effekte in ${MOD_GROUPS.length} Gruppen. Bis zu ${MAX_MODS} hintereinander.</p>${MOD_GROUPS.map(([g, gl]) => `<div class="fx-cat">${esc(gl)}</div>
      <div class="radio-list">${MODS.filter((d) => d.g === g).map((d) => `<label data-v="${d.id}"><span>${esc(d.label)}<small>${esc(d.desc)}</small></span></label>`).join('')}</div>`).join('')}`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (!fx) return;
  const m = newMod(fx);
  proj.chain.push(m); openMod = m.id;
  commit();
  toast(`${modDef(fx).label} hängt jetzt am Ende der Kette – mit ↑ nach vorne holen`, 2400);
}
async function pickTemplate() {
  const id = await modal({
    title: 'Vorlage wählen',
    html: `<p class="small muted" style="margin:0 4px 10px">Fertiges Grundgerüst zum Weiterbauen. Tempo und Grundton bleiben.</p><div class="radio-list">${TEMPLATES.map((t) => `<label data-v="${t.id}"><span>${esc(t.label)}<small>${esc(t.desc)}</small></span></label>`).join('')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  const t = TEMPLATES.find((x) => x.id === id);
  if (t) replaceProject(t.make({ bpm: proj.bpm, key: proj.key }), `Vorlage „${t.label}“`);
}
async function rename() {
  const name = await modal({
    title: 'Projekt umbenennen', html: `<div class="form-row"><input type="text" id="fxbName" maxlength="16" value="${esc(proj.name)}" autocomplete="off"></div><p class="small muted" style="margin:6px 4px 0">So heißt das Sample später auch auf der Electribe (max. 16 Zeichen).</p>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'OK', cls: 'primary', value: (b) => $('#fxbName', b).value }],
  });
  if (name && E.sanitizeName(name)) { proj.name = E.sanitizeName(name); commit(); }
}
async function projectMenu() {
  const res = await modal({
    title: proj.name,
    html: `<div class="radio-list">
      <label data-v="tpl">${ic('grid')}<span>Vorlage laden<small>Fertige FX-Szene zum Weiterbauen</small></span></label>
      <label data-v="random">${ic('sparkle')}<span>Zufälliges Grundgerüst</span></label>
      <label data-v="new">${ic('doc-plus')}<span>Neues leeres Projekt</span></label>
      <label data-v="save">${ic('save')}<span>Speichern<small>Unter „Gemerkt“ – auch nach dem Schließen</small></span></label>
      <label data-v="saveas">${ic('dup')}<span>Als Kopie speichern</span></label>
      <label data-v="stems">${ic('layers')}<span>Spuren einzeln in die .all<small>Jede Spur mit der Effektkette als eigenes Sample</small></span></label>
      <label data-v="wav">${ic('download')}<span>Als WAV speichern<small>Mono · 48 kHz · 16 Bit</small></span></label>
      <label data-v="hub">${ic('hub')}<span>Im Sample Hub teilen</span></label>
      <label data-v="list">${ic('folder')}<span>Gespeicherte Projekte</span></label>
    </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (!res) return;
  if (['tpl', 'random', 'new'].includes(res)) return headAction(res);
  if (res === 'save') return saveProject();
  if (res === 'saveas') { proj.id = Math.random().toString(36).slice(2, 9); proj.name = E.sanitizeName(proj.name.slice(0, 13) + ' 2') || 'Kopie'; commit(); return saveProject(); }
  if (res === 'list') return opts.showMode('keep');
  if (!proj.layers.length) return toast('Erst eine Spur hinzufügen');
  if (res === 'stems') return toAllStems();
  const pcm = await freshMix();
  if (res === 'wav') return saveWav(pcm, proj.name);
  if (res === 'hub') return shareHub(pcm, E.sanitizeName(proj.name) || 'FX');
}
function saveProject() {
  const i = saved.findIndex((s) => s.id === proj.id), entry = { id: proj.id, name: proj.name, at: Date.now(), proj: JSON.parse(JSON.stringify(proj)) };
  if (i >= 0) saved.splice(i, 1);
  saved.unshift(entry);
  if (saved.length > 30) saved.length = 30;
  saveList();
  toast(i >= 0 ? 'Gespeichert (überschrieben) – unter „Gemerkt“' : 'Gespeichert – unter „Gemerkt“', 2200);
}

// ---------------------------------------------------------------- In die .all
async function toAll() {
  if (!proj.layers.length) return toast('Erst eine Spur hinzufügen');
  const pcm = await freshMix();
  const name = await toAllDialog([{ name: E.sanitizeName(proj.name) || 'FX', pcm, loop: proj.end === 0 }], opts.switchTab);
  if (typeof name === 'string' && name !== proj.name) { proj.name = name; commit(); }
}
async function toAllStems() {
  const used = proj.layers.filter((l) => !l.mute);
  if (!used.length) return toast('Alle Spuren sind stumm');
  toast('Spuren werden einzeln gerechnet …', 1800);
  const items = [];
  for (const L of used) {
    const one = { ...proj, layers: proj.layers.map((x) => ({ ...x, solo: x.id === L.id, mute: false })) };
    const { pcm } = await renderProjectAsync(one);
    items.push({ name: E.sanitizeName(`${fxType(L.type).short} ${proj.name}`).slice(0, 16), pcm, loop: proj.end === 0 });
  }
  await toAllDialog(items, opts.switchTab);
}

// ---------------------------------------------------------------- Gespeicherte Projekte (Liste unter „Gemerkt“)
export function savedListHtml() {
  if (!saved.length) return '<p class="fx-empty">Noch keine Projekte. Im Baukasten auf „Speichern“ tippen.</p>';
  const d = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  return `<div class="group fx-projs">${saved.map((s) => {
    const p = s.proj;
    return `<div class="cell fx-proj-row">
      <div class="fx-proj-t"><b>${esc(s.name)}</b><small>${p.layers.length} ${p.layers.length === 1 ? 'Spur' : 'Spuren'} · ${barsTxt(p.bars)} · ${fmtBpm(p.bpm)} BPM · ${d(s.at)}</small>
        <span class="fx-proj-dots">${p.layers.map((l) => `<i style="background:${CAT_COLORS[fxType(l.type).cat]}"></i>`).join('')}</span></div>
      <button class="btn small" data-proj="open" data-pid="${s.id}">Öffnen</button>
      <button class="lq" data-proj="menu" data-pid="${s.id}" aria-label="Mehr">${ic('more')}</button>
    </div>`;
  }).join('')}</div>`;
}
export async function projectAction(act, pid) {
  const s = saved.find((x) => x.id === pid);
  if (!s) return;
  if (act === 'open') return openSaved(s);
  const res = await modal({
    title: s.name,
    html: `<div class="radio-list">
      <label data-v="open">${ic('layers')}<span>Im Baukasten öffnen</span></label>
      <label data-v="dup">${ic('dup')}<span>Duplizieren</span></label>
      <label data-v="del" style="color:var(--red)">${ic('trash')}<span>Löschen</span></label>
    </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (res === 'open') return openSaved(s);
  if (res === 'dup') {
    const id = Math.random().toString(36).slice(2, 9), name = E.sanitizeName(s.name.slice(0, 13) + ' 2') || 'Kopie';
    saved.unshift({ id, name, at: Date.now(), proj: { ...JSON.parse(JSON.stringify(s.proj)), id, name } });
    saveList(); opts.showMode('keep');
  } else if (res === 'del') {
    if (!(await confirmDialog('Projekt löschen?', `„${esc(s.name)}“ wird gelöscht.`, 'Löschen', true))) return;
    saved = saved.filter((x) => x !== s); saveList(); opts.showMode('keep');
  }
}
function openSaved(s) {
  replaceProject(s.proj, `„${s.name}“ geöffnet`);
  opts.showMode('bau');
}
// für Tests/Debug
export const _state = () => ({ proj, saved, undo: undoStack.length });

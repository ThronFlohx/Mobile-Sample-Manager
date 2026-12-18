// fx.js — Tab „FX“: Oldschool-Tekk-Effekte generieren (Acid, Hoover, Sirene, Trillerpfeife, Metall, Platten-Stopp …).
// Typ wählen, Charakter und „Gerät“ einstellen, „Würfeln“ → 6 Varianten, „Szene-Kit“ → von jedem Typ eine. Regler wirken live auf alle Varianten (gleiche
// Gene, neue Einstellungen). „Mehr davon“ züchtet aus einer Variante 6 ähnliche. Behaltene Varianten werden als
// Rezept gespeichert (wenige Bytes) und bei Bedarf neu berechnet. Alles offline, auf dem Gerät.
import * as E from './e2s.js';
import * as O from './ops.js';
import * as P from './pitch.js';
import { FX_TYPES, FX_CATS, ERAS, KIT, GLOBALS, GATES, fxType, ctlDefaults, render, randomGenes, mutateGenes, styleOf, loopsByDefault, NOTE_NAMES, RATE } from './fxsynth.js';
import { floatChannelsToInt16, encodeWav } from './dsp.js';
import { audioCtx, stopSample } from './audio.js';
import { lib } from './state.js';
import { addSampleObjects } from './library.js';
import { saveFile } from './store.js';
import { $, $$, esc, toast, modal, alertDialog, ic, switchRow } from './ui.js';

const KEY = 'msm.fx', KEEP_KEY = 'msm.fx.keep', BATCH = 6;
const DEF = { type: 'bass', bpm: 150, key: 9, bright: 0.5, drive: 0.45, space: 0.3, era: 1, ...GLOBALS, styles: {}, lens: {}, ctl: {}, more: false, wild: false, n: 1 };
let S = load(KEY, DEF);
S = { ...DEF, ...S, styles: { ...S.styles }, lens: { ...S.lens }, ctl: { ...S.ctl } };
let keep = load(KEEP_KEY, []);
let results = []; // { id, recipe, pcm, peaks, name }
let switchTab = () => {};
let playing = null; // { id, src, t0, dur }
let rerenderTimer = 0, renderGen = 0;

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function saveS() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
function saveKeep() { try { localStorage.setItem(KEEP_KEY, JSON.stringify(keep.map(({ id, name, recipe }) => ({ id, name, recipe })))); } catch (e) { /* ignore */ } }

const T = () => fxType(S.type);
const curStyle = () => S.styles[S.type] ?? -1; // −1 = Zufall
const curLen = () => (T().lens.includes(S.lens[S.type]) ? S.lens[S.type] : T().len);
const ctlOf = (type) => ({ ...ctlDefaults(fxType(type)), ...(S.ctl[type] || {}) });
/** Alle Einstellungen für einen Typ (Standard: den gewählten) */
const params = (type = S.type) => ({
  bpm: S.bpm, len: type === S.type ? curLen() : fxType(type).len, key: S.key, bright: S.bright, drive: S.drive, space: S.space, era: S.era,
  style: type === S.type ? curStyle() : -1, pitch: S.pitch, mel: S.mel, noise: S.noise, tube: S.tube, press: S.press, echo: S.echo,
  decay: S.decay, gate: S.gate, rev: S.rev, c: ctlOf(type),
});
/** Grundregler, die auch „wild“ gewürfelte Varianten live übernehmen */
const baseParams = () => ({ bpm: S.bpm, key: S.key, bright: S.bright, drive: S.drive, space: S.space, era: S.era, pitch: S.pitch });
const lenTxt = (t, v) => (t.mode === 'bars' ? `${v} ${v === 1 ? 'Takt' : 'Takte'}` : `${String(v).replace('.', ',')} s`);
const lenShort = (t, v) => (t.mode === 'bars' ? `${v}T` : `${String(v).replace('.', ',')}s`);
const fmtS = (n) => (n / RATE).toFixed(n / RATE < 10 ? 2 : 1).replace('.', ',') + ' s';

// ---------------------------------------------------------------- Rendern (im Worker, sonst direkt)
let worker = null, wid = 0;
const pending = new Map();
function getWorker() {
  if (worker === false) return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./fx-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p.res(e.data.pcm); } };
      worker.onerror = () => { worker = false; for (const p of pending.values()) p.res(render(p.recipe)); pending.clear(); };
    } catch (e) { worker = false; return null; }
  }
  return worker;
}
function renderAsync(recipe) {
  const w = getWorker();
  if (!w) return new Promise((res) => setTimeout(() => res(render(recipe)), 0));
  return new Promise((res) => { const id = ++wid; pending.set(id, { res, recipe }); w.postMessage({ id, recipe }); });
}

function peaksOf(pcm, w = 300) {
  const out = new Float32Array(w * 2), step = pcm.length / w;
  for (let x = 0; x < w; x++) {
    let mn = 0, mx = 0;
    for (let i = Math.floor(x * step), e = Math.min(pcm.length, Math.floor((x + 1) * step)); i < e; i++) { const v = pcm[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    out[2 * x] = mn; out[2 * x + 1] = mx;
  }
  return out;
}
function nameFor(recipe) {
  const t = fxType(recipe.type), n = S.n++;
  saveS();
  return E.sanitizeName(`${t.short} ${lenShort(t, recipe.params.len)} ${n}`);
}

// ---------------------------------------------------------------- Aufbau
export function initFx(opts) {
  switchTab = opts.switchTab || switchTab;
  const el = $('#tab-fx');
  el.innerHTML = `
    <div class="fx-hero">
      <div class="fx-hero-ic">${ic('bolt')}</div>
      <div><b>Oldschool-Tekk-FX</b><span>Wie damals auf der Free Party: Acid, Hoover, Sirene, Trillerpfeife, Metall – roh, dreckig, im Takt. Alles direkt auf dem Handy gerechnet.</span></div>
    </div>
    <div id="fxTypes"></div>
    <p class="fx-desc" id="fxDesc"></p>
    <div class="group fx-set" id="fxSet"></div>
    <button class="btn primary large fx-roll" id="fxRoll">${ic('sparkle')}<span>Würfeln</span></button>
    <div class="fx-wild" id="fxWild"></div>
    <button class="btn large fx-kit" id="fxKit">${ic('layers')}<span>Szene-Kit würfeln <small>${KIT.length} FX, von allem was dabei</small></span></button>
    <div id="fxResults"></div>
    <div id="fxKeep"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  renderControls();
  renderKeep();
}
export function onFxShown() { drawAll(); }
export function onFxHidden() { stopPlay(); }

function renderControls() {
  const t = T();
  $('#fxTypes').innerHTML = FX_CATS.map((c) => `<div class="fx-cat">${esc(c.label)}</div><div class="fx-types">${FX_TYPES.filter((x) => x.cat === c.id)
    .map((x) => `<button class="fx-type${x.id === S.type ? ' on' : ''}" data-type="${x.id}">${esc(x.label)}</button>`).join('')}</div>`).join('');
  $('#fxDesc').textContent = t.desc;
  const st = curStyle(), len = curLen();
  const tonal = !!t.tonal, era = ERAS[S.era] || ERAS[0];
  $('#fxSet').innerHTML = `
    ${t.styles.length > 1 ? `<div class="cell col"><span class="cell-label">Art</span>
      <div class="fx-chips">${[[-1, 'Zufall'], ...t.styles.map((s, i) => [i, s])].map(([i, s]) => `<button class="fx-chip${st === i ? ' on' : ''}" data-style="${i}">${esc(s)}</button>`).join('')}</div></div>` : ''}
    ${t.ctl?.length ? `<div class="cell fx-own-h"><span class="cell-label">${esc(t.label.replace('\u00ad', ''))}-Regler</span></div>${t.ctl.map((d) => ctlSlider(d, ctlOf(t.id)[d[0]])).join('')}` : ''}
    <div class="cell col"><span class="cell-label">Gerät <small>${esc(era.desc)}</small></span>
      <div class="fx-chips">${ERAS.map((e, i) => `<button class="fx-chip${S.era === i ? ' on' : ''}" data-era="${i}">${esc(e.label)}</button>`).join('')}</div></div>
    <div class="cell col"><span class="cell-label">Länge${t.mode === 'bars' ? ` <small>bei ${fmtBpm(S.bpm)} BPM = ${fmtS(Math.round(((len * 240) / S.bpm) * RATE))}</small>` : ''}</span>
      <div class="seg seg-full">${t.lens.map((v) => `<button data-len="${v}" class="${v === len ? 'on' : ''}">${lenTxt(t, v)}</button>`).join('')}</div></div>
    <div class="cell"><span class="cell-label">Tempo</span>
      <div class="stepper sm"><button data-bpmstep="-1" aria-label="Langsamer">−</button><input type="number" id="fxBpm" inputmode="decimal" step="1" min="60" max="250" value="${S.bpm}" aria-label="Tempo"><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    <div class="cell"><span class="cell-label">Grundton${tonal ? '' : ' <small>hier ohne Einfluss</small>'}</span>
      <select id="fxKey">${NOTE_NAMES.map((n, i) => `<option value="${i}"${i === S.key ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="cell"><span class="cell-label">Tonhöhe${tonal ? '' : ' <small>hier ohne Einfluss</small>'}</span>
      <div class="stepper sm"><button data-pitchstep="-1" aria-label="Tiefer">−</button><input type="text" id="fxPitch" readonly value="${S.pitch > 0 ? '+' : ''}${S.pitch} HT" aria-label="Tonhöhe in Halbtönen"><button data-pitchstep="1" aria-label="Höher">+</button></div></div>
    ${slider('bright', 'Dunkel', 'Hell')}
    ${slider('drive', 'Sauber', 'Brutal')}
    ${slider('space', 'Trocken', 'Hall')}
    <details class="fx-more"${S.more ? ' open' : ''}><summary><span>Mehr Regler</span><small>Melodie, Rauschen, Röhre, Druck, Echo, Zerhacken, Rückwärts</small></summary>
      ${slider('mel', 'Monoton', 'Melodie')}
      ${slider('noise', 'Ton', 'Rauschen')}
      ${slider('tube', 'Clean', 'Röhre')}
      ${slider('press', 'Dünn', 'Druck')}
      ${slider('echo', 'Ohne', 'Echo')}
      ${slider('decay', 'Kurz', 'Voll', 'Ausklang')}
      <div class="cell col"><span class="cell-label">Zerhacken <small>Gate im Takt</small></span>
        <div class="fx-chips">${GATES.map((x, i) => `<button class="fx-chip${S.gate === i ? ' on' : ''}" data-gate="${i}">${x}</button>`).join('')}
          <button class="fx-chip${S.rev ? ' on' : ''}" data-rev="1">Rückwärts</button></div></div>
      <div class="cell"><button class="btn small plain" data-reset="1">Alle Regler zurücksetzen</button></div>
    </details>`;
  const det = $('#fxSet .fx-more');
  if (det) det.ontoggle = () => { S.more = det.open; saveS(); };
  $('#fxWild').innerHTML = `<button class="fx-chip${S.wild ? ' on' : ''}" data-wild="1">${ic('sparkle')}Regler mitwürfeln</button><span>${S.wild ? 'Jede Variante bekommt eigene Regler – viel unterschiedlicher' : 'Alle 6 Varianten mit deinen Reglern'}</span>`;
}
const fmtBpm = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
const slider = (k, a, b, title = '') => `<div class="cell fx-slider"><span>${a}</span><input type="range" min="0" max="1" step="0.01" data-p="${k}" value="${S[k]}" aria-label="${title || a + ' bis ' + b}"><span>${b}</span></div>`;
const ctlSlider = ([k, a, b], v) => `<div class="cell fx-slider fx-own"><span>${esc(a)}</span><input type="range" min="0" max="1" step="0.01" data-ctl="${k}" value="${v}" aria-label="${esc(a)} bis ${esc(b)}"><span>${esc(b)}</span></div>`;

// ---------------------------------------------------------------- Ereignisse
async function onClick(e) {
  const b = e.target.closest('button, [data-act]');
  if (!b) return;
  if (b.dataset.type) { S.type = b.dataset.type; saveS(); stopPlay(); renderControls(); return; }
  if (b.dataset.style != null) { S.styles[S.type] = +b.dataset.style; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.pitchstep) { S.pitch = Math.max(-12, Math.min(12, S.pitch + +b.dataset.pitchstep)); saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.gate != null) { S.gate = +b.dataset.gate; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.rev) { S.rev = !S.rev; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.wild) { S.wild = !S.wild; saveS(); renderControls(); return; }
  if (b.dataset.reset) { Object.assign(S, GLOBALS); delete S.ctl[S.type]; saveS(); renderControls(); scheduleRerender(); toast('Regler zurückgesetzt'); return; }
  if (b.dataset.era != null) { S.era = +b.dataset.era; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.len) { S.lens[S.type] = +b.dataset.len; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.bpmstep) { setBpm(S.bpm + +b.dataset.bpmstep); return; }
  if (b.id === 'fxRoll') return roll();
  if (b.id === 'fxKit') return rollKit();
  if (b.id === 'fxResAll') return toAllMany(results.filter((r) => r.pcm));
  const card = b.closest('.fx-card');
  const item = card && (results.find((r) => r.id === card.dataset.id) || keep.find((r) => r.id === card.dataset.id));
  if (!item) return;
  switch (b.dataset.act) {
    case 'play': return playing?.id === item.id ? stopPlay() : play(item);
    case 'keep': return toggleKeep(item);
    case 'more': return breed(item);
    case 'toall': return toAll(item);
    case 'menu': return itemMenu(item);
  }
}
function onInput(e) {
  const t = e.target;
  if (t.dataset.p) { S[t.dataset.p] = +t.value; saveS(); scheduleRerender(); return; }
  if (t.dataset.ctl) { S.ctl[S.type] = { ...ctlOf(S.type), [t.dataset.ctl]: +t.value }; saveS(); scheduleRerender(); return; }
  if (t.id === 'fxKey' && e.type === 'change') { S.key = +t.value; saveS(); scheduleRerender(); return; }
  if (t.id === 'fxBpm' && e.type === 'change') setBpm(parseFloat(String(t.value).replace(',', '.')));
}
function setBpm(v) {
  if (!(v >= 60 && v <= 250)) { $('#fxBpm').value = S.bpm; return; }
  S.bpm = Math.round(v * 10) / 10; saveS(); renderControls(); scheduleRerender();
}

// ---------------------------------------------------------------- Würfeln, Live-Regler, Züchten
async function roll() {
  stopPlay();
  const p = params();
  const batch = Array.from({ length: BATCH }, () => ({ type: S.type, genes: randomGenes(), params: S.wild ? wildParams(p) : { ...p }, wild: S.wild || undefined }));
  await showBatch(batch, `${T().label}${p.style >= 0 ? ' · ' + T().styles[p.style] : ''}`);
}
/** „Regler mitwürfeln“: eigene Regler, Melodie, Rauschen, Röhre … zufällig – Grundregler bleiben */
function wildParams(p) {
  const R = Math.random, c = {};
  for (const k of Object.keys(p.c)) c[k] = Math.round(R() * 100) / 100;
  return { ...p, c, mel: Math.round(R() * 70) / 100, noise: R() < 0.3 ? Math.round(R() * 50) / 100 : 0, tube: Math.round(R() * 90) / 100,
    press: Math.round(R() * 90) / 100, echo: Math.round(R() * 90) / 100, decay: R() < 0.25 ? Math.round((0.3 + R() * 0.6) * 100) / 100 : 1,
    gate: R() < 0.2 ? 1 + Math.floor(R() * 4) : 0, rev: R() < 0.08 };
}
/** Szene-Kit: von jedem wichtigen Typ eine Variante, alle mit Tempo, Grundton, Reglern und Gerät von oben */
async function rollKit() {
  stopPlay();
  const batch = KIT.map(([type, style]) => ({ type, genes: randomGenes(), params: { ...params(type), len: fxType(type).len, style } }));
  await showBatch(batch, `Szene-Kit · ${batch.length} FX`, null, true);
  toast('Szene-Kit fertig – „Alle in .all“ legt alles auf einmal ab', 2600);
}
async function breed(item) {
  stopPlay();
  const p = { ...item.recipe.params };
  const batch = Array.from({ length: BATCH }, (_, i) => ({ type: item.recipe.type, genes: mutateGenes(item.recipe.genes, 0.06 + i * 0.03), params: p, wild: item.recipe.wild }));
  await showBatch(batch, `Mehr wie „${item.name}“`, item);
  toast('6 ähnliche Varianten – je weiter unten, desto mutiger', 2600);
}
async function showBatch(recipes, title, parent = null, kit = false) {
  const gen = ++renderGen;
  results = recipes.map((recipe, i) => ({ id: 'r' + Date.now().toString(36) + i, recipe, pcm: null, peaks: null, name: '' }));
  results.forEach((r) => { r.name = nameFor(r.recipe); });
  results.title = title; results.parent = parent; results.kit = kit;
  renderResults();
  $('#fxResults').scrollIntoView({ behavior: 'smooth', block: 'start' });
  for (const r of results) {
    const pcm = await renderAsync(r.recipe);
    if (gen !== renderGen) return;
    r.pcm = pcm; r.peaks = peaksOf(pcm);
    updateCard(r);
  }
}
/** Regler geändert: aktuelle Varianten mit gleichen Genen neu berechnen (wie ein Synth-Preset) */
function scheduleRerender() {
  clearTimeout(rerenderTimer);
  if (!results.length) return;
  rerenderTimer = setTimeout(async () => {
    const gen = ++renderGen, p = params();
    stopPlay();
    for (const r of results) {
      const own = r.recipe.params;
      if (results.kit) r.recipe = { ...r.recipe, params: { ...params(r.recipe.type), len: own.len, style: own.style } }; // Kit: jeder Typ behält Länge und Art
      else if (r.recipe.type !== S.type) continue;
      else if (r.recipe.wild) r.recipe = { ...r.recipe, params: { ...own, ...baseParams(), len: p.len } }; // wild: eigene Regler bleiben
      // gezüchtete Varianten behalten die Art ihres Vorbilds, gewürfelte folgen der Auswahl
      else r.recipe = { ...r.recipe, params: { ...p, style: results.parent ? own.style : p.style } };
      r.pcm = null; updateCard(r);
    }
    for (const r of results) {
      if (r.pcm) continue;
      const pcm = await renderAsync(r.recipe);
      if (gen !== renderGen) return;
      r.pcm = pcm; r.peaks = peaksOf(pcm); updateCard(r);
    }
  }, 280);
}

// ---------------------------------------------------------------- Karten
function cardHtml(r, kept) {
  const t = fxType(r.recipe.type), p = r.recipe.params;
  const isKept = keep.some((k) => k.id === r.id || (k.recipe.genes.join() === r.recipe.genes.join() && k.recipe.type === r.recipe.type));
  const meta = r.pcm ? `${t.mode === 'bars' ? lenTxt(t, p.len) + ' · ' : ''}${t.styles[styleOf(r.recipe)]}${p.era ? ` · ${ERAS[p.era]?.label}` : ''}${t.mode === 'bars' ? ` · ${fmtBpm(p.bpm)} BPM` : ''} · ${fmtS(r.pcm.length)}` : 'wird berechnet …';
  return `<div class="fx-card${playing?.id === r.id ? ' playing' : ''}" data-id="${r.id}">
    <div class="fx-card-top">
      <button class="round-btn fx-play" data-act="play" aria-label="Abspielen"${r.pcm ? '' : ' disabled'}>${ic(playing?.id === r.id ? 'stop' : 'play')}</button>
      <div class="fx-card-t"><b>${esc(r.name)}</b><small>${meta}</small></div>
      <button class="lq fx-heart${isKept ? ' on' : ''}" data-act="keep" aria-label="Behalten">${ic('heart')}</button>
      <button class="lq" data-act="menu" aria-label="Mehr">${ic('more')}</button>
    </div>
    <canvas class="fx-wave" data-act="play"></canvas>
    <div class="fx-card-actions">
      <button class="btn small" data-act="more"${r.pcm ? '' : ' disabled'}>${ic('layers')}Mehr davon</button>
      <button class="btn small primary" data-act="toall"${r.pcm ? '' : ' disabled'}>${ic('arrow-in')}In .all</button>
    </div>
  </div>`;
}
function renderResults() {
  const box = $('#fxResults');
  if (!results.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="group-head"><div class="group-title">${esc(results.title || 'Varianten')}</div>
      <div class="group-head-actions"><button class="btn small plain" id="fxResAll">${ic('arrow-in')}Alle in .all</button></div></div>
    <div class="fx-list">${results.map((r) => cardHtml(r)).join('')}</div>
    <p class="list-hint">Regler oben ändern alle Varianten live · ♥ behält sie (auch nach dem Schließen) · „Mehr davon“ züchtet Ähnliche</p>`;
  drawAll();
}
function renderKeep() {
  const box = $('#fxKeep');
  if (!keep.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="group-head"><div class="group-title">Behalten (${keep.length})</div>
      <div class="group-head-actions"><button class="btn small plain" id="fxKeepAll">${ic('arrow-in')}Alle in .all</button></div></div>
    <div class="fx-list">${keep.map((r) => cardHtml(r, true)).join('')}</div>`;
  $('#fxKeepAll').onclick = () => toAllMany(keep);
  drawAll();
  // Behaltene Varianten bei Bedarf (im Hintergrund) neu berechnen
  (async () => {
    for (const k of keep) {
      if (k.pcm) continue;
      k.pcm = await renderAsync(k.recipe); k.peaks = peaksOf(k.pcm);
      updateCard(k);
    }
  })();
}
function updateCard(r) {
  for (const el of $$(`.fx-card[data-id="${r.id}"]`)) {
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(r);
    el.replaceWith(tmp.firstElementChild);
  }
  drawAll();
}
function drawAll() {
  for (const cv of $$('#tab-fx canvas.fx-wave')) {
    const id = cv.closest('.fx-card').dataset.id;
    const r = results.find((x) => x.id === id) || keep.find((x) => x.id === id);
    drawWave(cv, r);
  }
}
function drawWave(cv, r, prog = -1) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(10, Math.round(cv.clientWidth * dpr)), h = Math.max(10, Math.round(cv.clientHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, w, h);
  if (!r?.peaks) {
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, h / 2 - 1, w, 2);
    return;
  }
  const n = r.peaks.length / 2, mid = h / 2;
  // Taktstriche bei taktgenauen Effekten
  const t = fxType(r.recipe.type);
  if (t.mode === 'bars') {
    g.fillStyle = 'rgba(255,255,255,0.08)';
    const beats = r.recipe.params.len * 4;
    for (let b = 1; b < beats; b++) g.fillRect(Math.round((b / beats) * w), b % 4 ? h * 0.35 : 0, 1, b % 4 ? h * 0.3 : h);
  }
  for (let x = 0; x < w; x++) {
    const i = Math.min(n - 1, Math.floor((x / w) * n));
    const mn = r.peaks[2 * i], mx = r.peaks[2 * i + 1];
    g.fillStyle = prog >= 0 && x / w <= prog ? '#ffd60a' : '#bf8cff';
    g.fillRect(x, mid - mx * mid * 0.95, 1, Math.max(1, (mx - mn) * mid * 0.95));
  }
}

// ---------------------------------------------------------------- Abspielen
function play(r) {
  stopPlay(); stopSample();
  if (!r.pcm) return;
  const c = audioCtx(), buf = c.createBuffer(1, r.pcm.length, RATE);
  buf.getChannelData(0).set(r.pcm);
  const src = c.createBufferSource();
  src.buffer = buf; src.connect(c.destination);
  playing = { id: r.id, src, t0: c.currentTime, dur: buf.duration };
  src.onended = () => { if (playing?.src === src) stopPlay(); };
  src.start();
  for (const el of $$(`.fx-card[data-id="${r.id}"]`)) { el.classList.add('playing'); $('.fx-play', el).innerHTML = ic('stop'); }
  const tick = () => {
    if (!playing || playing.src !== src) return;
    const prog = (c.currentTime - playing.t0) / playing.dur;
    for (const cv of $$(`.fx-card[data-id="${r.id}"] canvas.fx-wave`)) drawWave(cv, r, prog);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function stopPlay() {
  if (!playing) return;
  const p = playing; playing = null;
  try { p.src.onended = null; p.src.stop(); } catch (e) { /* ignore */ }
  for (const el of $$(`.fx-card[data-id="${p.id}"]`)) { el.classList.remove('playing'); const b = $('.fx-play', el); if (b) b.innerHTML = ic('play'); }
  drawAll();
}

// ---------------------------------------------------------------- Behalten
function toggleKeep(r) {
  const same = (k) => k.id === r.id || (k.recipe.type === r.recipe.type && k.recipe.genes.join() === r.recipe.genes.join() && JSON.stringify(k.recipe.params) === JSON.stringify(r.recipe.params));
  const i = keep.findIndex(same);
  if (i >= 0) { keep.splice(i, 1); toast('Nicht mehr behalten'); }
  else {
    keep.unshift({ id: 'k' + Date.now().toString(36), name: r.name, recipe: JSON.parse(JSON.stringify(r.recipe)), pcm: r.pcm, peaks: r.peaks });
    if (keep.length > 60) keep.length = 60;
    toast('Behalten ♥ – unten in „Behalten“', 2000);
  }
  saveKeep();
  renderKeep();
  for (const x of results) updateCard(x);
}

async function itemMenu(r) {
  const inKeep = keep.includes(r);
  const res = await modal({
    title: r.name,
    html: `<div class="radio-list">
      <label data-v="rename">${ic('pencil')}<span>Umbenennen</span></label>
      <label data-v="wav">${ic('download')}<span>Als WAV speichern<small>Mono · 48 kHz · 16 Bit</small></span></label>
      <label data-v="hub">${ic('hub')}<span>Im Sample Hub teilen</span></label>
      ${inKeep ? `<label data-v="del" style="color:var(--red)">${ic('trash')}<span>Aus „Behalten“ entfernen</span></label>` : ''}
    </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (res === 'rename') {
    const name = await modal({
      title: 'Umbenennen', html: `<div class="form-row"><input type="text" id="fxName" maxlength="16" value="${esc(r.name)}" autocomplete="off"></div>`,
      buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'OK', cls: 'primary', value: (b) => $('#fxName', b).value }],
    });
    if (name && E.sanitizeName(name)) { r.name = E.sanitizeName(name); if (inKeep) saveKeep(); updateCard(r); }
  } else if (res === 'wav') {
    await saveFile(encodeWav([r.pcm], RATE), `${r.name.replace(/[^\w\- ]+/g, '').trim() || 'FX'}.wav`, 'audio/wav');
  } else if (res === 'hub') {
    (await import('./hub.js')).shareToHub([makeSample(r, r.name, 501, { cat: E.CAT.FX })], 'FX-Generator');
  } else if (res === 'del') {
    keep = keep.filter((k) => k !== r); saveKeep(); renderKeep(); for (const x of results) updateCard(x);
  }
}

// ---------------------------------------------------------------- In die .all
function makeSample(r, name, osc, { cat = E.CAT.FX, loop = false, gain = false } = {}) {
  return E.createSample({ pcm: floatChannelsToInt16([r.pcm]), rate: RATE, channels: 1, name, osc, category: cat, loop, plus12db: gain });
}
const catOptions = (sel) => E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${c.name}</option>`).join('');
const newLibWarn = () => (!lib.loaded ? '<div class="warn">Es ist noch keine e2sSample.all geöffnet – es wird eine neue, leere Bibliothek angelegt. Besser vorher im Tab „Bibliothek“ deine Datei öffnen.</div>' : '');

async function toAll(r) { return toAllMany([r]); }
async function toAllMany(list) {
  for (const r of list) if (!r.pcm) { r.pcm = await renderAsync(r.recipe); r.peaks = peaksOf(r.pcm); }
  const startDef = O.firstFreeSlot(lib.samples) ?? 501;
  const need = list.reduce((a, r) => a + r.pcm.length * 2, 0);
  const opts = await modal({
    title: list.length > 1 ? `${list.length} FX in die .all` : 'In e2sSample.all übernehmen',
    html: `${newLibWarn()}
      ${list.length === 1 ? `<div class="form-row"><label>Name</label><input type="text" id="fxaName" maxlength="16" value="${esc(list[0].name)}" autocomplete="off"></div>` : ''}
      <div class="form-row"><label>${list.length > 1 ? 'Ab Slot (nächste freie)' : 'Slot'}</label><input type="number" id="fxaSlot" value="${startDef}" min="19" max="999"></div>
      <div class="muted small" id="fxaInfo" style="margin:-6px 4px 12px"></div>
      <div class="form-row"><label>Kategorie</label><select id="fxaCat">${catOptions(E.CAT.FX)}</select></div>
      <div class="form-row">${switchRow('fxaLoop', 'Als Loop abspielen', list.length === 1 && loopsByDefault(list[0].recipe))}</div>
      <div class="form-row">${switchRow('fxaGain', '+12 dB')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Übernehmen', cls: 'primary',
      validate: (b) => { if (!E.isUserSlot(+$('#fxaSlot', b).value)) { toast('Slot muss 19–421 oder 501–999 sein'); return false; } return true; },
      value: (b) => ({ slot: +$('#fxaSlot', b).value, name: $('#fxaName', b)?.value, cat: +$('#fxaCat', b).value, loop: $('#fxaLoop', b).checked, gain: $('#fxaGain', b).checked }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const v = +$('#fxaSlot', b).value;
        const slots = list.length > 1 ? O.freeSlots(lib.samples, v || 501, list.length) : [v];
        const occ = list.length === 1 && lib.samples.find((s) => s.osc === v);
        const free = P.freeBytes(lib.samples, list.length === 1 ? [v] : []);
        $('#fxaInfo', b).innerHTML = (!E.isUserSlot(v) ? 'Erlaubt: 19–421 und 501–999' : occ ? `Belegt mit „${esc(occ.name)}“ – wird ersetzt.` : list.length > 1 ? `Slots ${slots[0] ?? '–'}–${slots[slots.length - 1] ?? '–'}` : 'Slot ist frei.')
          + ` · braucht ${P.fmtSec1(E.bytesToSec(need))}${need > free ? ' – <span style="color:var(--red)">zu wenig Speicher frei!</span>' : ''}`;
      };
      $('#fxaSlot', b).oninput = upd; upd();
    },
  });
  if (!opts) return;
  const slots = list.length > 1 ? O.freeSlots(lib.samples, opts.slot || 501, list.length) : [opts.slot];
  if (slots.length < list.length) return alertDialog('Nicht genug Platz', 'Ab diesem Slot gibt es nicht genug freie Slots.');
  const free = P.freeBytes(lib.samples, list.length === 1 ? slots : []);
  if (need > free) return alertDialog('Zu wenig Speicher', P.tooBigHtml({ need, free, names: list.map((r) => ({ name: r.name, bytes: r.pcm.length * 2 })), esc, hintPitch: false }));
  if (list.length === 1 && opts.name && E.sanitizeName(opts.name)) list[0].name = E.sanitizeName(opts.name);
  const samples = list.map((r, i) => makeSample(r, r.name, slots[i], opts));
  addSampleObjects(samples);
  const go = await modal({
    title: 'Übernommen',
    html: `<p>${samples.length > 1 ? `${samples.length} FX auf Slot ${slots[0]}–${slots[slots.length - 1]}` : `„${esc(samples[0].name)}“ liegt jetzt auf Slot ${slots[0]}`}.</p><p class="small">Am Ende die Bibliothek exportieren, um sie aufs Gerät zu bringen.</p>`,
    buttons: [{ label: 'Weiter generieren', value: false, cls: 'ghost' }, { label: 'Zur Bibliothek', value: true, cls: 'primary' }],
  });
  if (go) switchTab('lib');
}

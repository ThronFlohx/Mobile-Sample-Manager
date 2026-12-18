// fx.js — Tab „FX“: Oldschool-Tekk-Effekte. Drei Bereiche:
//  · Würfeln   – Sound wählen, einstellen, 6 Varianten würfeln, „Mehr davon“ züchtet Ähnliche
//  · Baukasten – eigene FX aus Spuren, Step-Mustern und einer frei steckbaren Effektkette bauen (fxbau.js)
//  · Gemerkt   – behaltene Varianten (♥) und gespeicherte Baukasten-Projekte
// Alles offline, auf dem Gerät. Behaltene Varianten sind Rezepte (wenige Bytes) und werden bei Bedarf neu berechnet.
import * as E from './e2s.js';
import { FX_TYPES, FX_CATS, ERAS, KIT, GLOBALS, GATES, fxType, ctlDefaults, randomGenes, mutateGenes, styleOf, loopsByDefault, NOTE_NAMES, RATE } from './fxsynth.js';
import { renderAsync, peaksOf, play, stop, playingKey, progress, drawWave, toAllDialog, saveWav, shareHub, fmtS, fmtBpm } from './fxcore.js';
import * as Bau from './fxbau.js';
import { $, $$, esc, toast, modal, ic } from './ui.js';

const KEY = 'msm.fx', KEEP_KEY = 'msm.fx.keep', BATCH = 6;
const DEF = { v: 2, mode: 'roll', type: 'siren', cat: '', bpm: 150, key: 9, bright: 0.5, drive: 0.45, space: 0.3, era: 1, ...GLOBALS, styles: {}, lens: {}, ctl: {}, open: { klang: true, fx: false }, wild: false, n: 1 };
let S = load(KEY, DEF);
S = { ...DEF, ...S, styles: { ...S.styles }, lens: { ...S.lens }, ctl: { ...S.ctl }, open: { ...DEF.open, ...S.open } };
if (!['roll', 'bau', 'keep'].includes(S.mode)) S.mode = 'roll';
if (S.v !== 2) { S.v = 2; S.type = 'siren'; S.cat = ''; } // FX zuerst – früher startete der Tab beim Bass
let keep = load(KEEP_KEY, []);
let results = []; // { id, recipe, pcm, peaks, name }
let switchTab = () => {};
let rerenderTimer = 0, renderGen = 0, raf = 0;

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function saveS() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
function saveKeep() { try { localStorage.setItem(KEEP_KEY, JSON.stringify(keep.map(({ id, name, recipe }) => ({ id, name, recipe })))); } catch (e) { /* ignore */ } }

const T = () => fxType(S.type);
const curCat = () => (FX_CATS.some((c) => c.id === S.cat) ? S.cat : T().cat);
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
const tname = (t) => t.label.replace('\u00ad', '');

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
    <div class="seg seg-full fx-modes" id="fxModes" role="tablist">
      <button data-mode="roll">${ic('sparkle')}Würfeln</button>
      <button data-mode="bau">${ic('layers')}Baukasten</button>
      <button data-mode="keep">${ic('heart')}Gemerkt<span class="fx-badge" id="fxKeepN"></span></button>
    </div>
    <div class="fx-view" id="fxRollView">
      <p class="fx-intro">Sirene, Acid, Laser, Riser … aussuchen, einstellen, würfeln – das Beste merken oder in den Baukasten legen.</p>
      <div class="fx-step"><span>1</span>Sound</div>
      <div class="seg seg-full seg-wrap fx-cats" id="fxCats"></div>
      <div class="fx-types" id="fxTypes"></div>
      <p class="fx-desc" id="fxDesc"></p>
      <div class="fx-step"><span>2</span>Einstellen</div>
      <div id="fxSet"></div>
      <div class="fx-step"><span>3</span>Würfeln</div>
      <button class="btn primary large fx-roll" id="fxRoll">${ic('sparkle')}<span>6 Varianten würfeln</span></button>
      <div class="fx-roll-opts" id="fxRollOpts"></div>
      <div id="fxResults"></div>
    </div>
    <div class="fx-view" id="fxBauView"></div>
    <div class="fx-view" id="fxKeepView"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  Bau.initBau($('#fxBauView'), { switchTab: (t) => switchTab(t), showMode: setMode, onProjectsChanged: updateBadge });
  renderControls();
  setMode(S.mode, true);
}
export function onFxShown() { if (S.mode === 'bau') Bau.onShown(); drawAll(); }
export function onFxHidden() { stop(); }

function setMode(m, initial = false) {
  if (S.mode !== m) stop();
  S.mode = m; saveS();
  for (const b of $$('#fxModes button')) b.classList.toggle('on', b.dataset.mode === m);
  $('#fxRollView').hidden = m !== 'roll';
  $('#fxBauView').hidden = m !== 'bau';
  $('#fxKeepView').hidden = m !== 'keep';
  if (m === 'bau') Bau.onShown();
  if (m === 'keep') renderKeep();
  updateBadge();
  if (!initial) $('#tab-fx').scrollIntoView({ block: 'start' });
  drawAll();
}
function updateBadge() {
  const n = keep.length + Bau.savedCount();
  const b = $('#fxKeepN');
  if (b) b.textContent = n ? String(n) : '';
}

function renderControls() {
  const t = T(), cat = curCat();
  $('#fxCats').innerHTML = FX_CATS.map((c) => `<button data-cat="${c.id}" class="${c.id === cat ? 'on' : ''}">${esc(c.short || c.label)}</button>`).join('');
  $('#fxTypes').innerHTML = FX_TYPES.filter((x) => x.cat === cat).map((x) => `<button class="fx-type${x.id === S.type ? ' on' : ''}" data-type="${x.id}">${esc(x.label)}</button>`).join('');
  $('#fxDesc').innerHTML = t.cat === cat ? `<b>${esc(tname(t))}:</b> ${esc(t.desc)}` : 'Tippe einen Sound an.';
  const st = curStyle(), len = curLen(), tonal = !!t.tonal, era = ERAS[S.era] || ERAS[0];
  const own = t.ctl?.length ? t.ctl.map((d) => ctlSlider(d, ctlOf(t.id)[d[0]])).join('') : '';
  $('#fxSet').innerHTML = `
    <div class="group fx-set">
      ${t.styles.length > 1 ? `<div class="cell col"><span class="cell-label">Art</span>
        <div class="fx-chips">${[[-1, 'Zufall'], ...t.styles.map((s, i) => [i, s])].map(([i, s]) => `<button class="fx-chip${st === i ? ' on' : ''}" data-style="${i}">${esc(s)}</button>`).join('')}</div></div>` : ''}
      ${t.lens.length > 1 ? `<div class="cell col"><span class="cell-label">Länge${t.mode === 'bars' ? ` <small>= ${fmtS(Math.round(((len * 240) / S.bpm) * RATE))}</small>` : ''}</span>
        <div class="seg seg-full">${t.lens.map((v) => `<button data-len="${v}" class="${v === len ? 'on' : ''}">${lenTxt(t, v)}</button>`).join('')}</div></div>` : ''}
      <div class="cell fx-tkp">
        <label><span>Tempo</span><div class="stepper sm"><button data-bpmstep="-1" aria-label="Langsamer">−</button><input type="number" id="fxBpm" inputmode="decimal" step="1" min="60" max="250" value="${S.bpm}" aria-label="Tempo"><button data-bpmstep="1" aria-label="Schneller">+</button></div></label>
        <label><span>Grundton</span><select id="fxKey"${tonal ? '' : ' disabled'}>${NOTE_NAMES.map((n, i) => `<option value="${i}"${i === S.key ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      </div>
    </div>
    ${panel('klang', `Klang · ${esc(tname(t))}`, 'Eigene Regler, Tonhöhe, Hell, Brutal, Melodie', `
      ${own ? `<div class="cell fx-sub">Nur für ${esc(tname(t))}</div>${own}<div class="cell fx-sub">Für alle Sounds</div>` : ''}
      <div class="cell"><span class="cell-label">Tonhöhe${tonal ? '' : ' <small>hier ohne Einfluss</small>'}</span>
        <div class="stepper sm"><button data-pitchstep="-1" aria-label="Tiefer">−</button><input type="text" id="fxPitch" readonly value="${S.pitch > 0 ? '+' : ''}${S.pitch} HT" aria-label="Tonhöhe in Halbtönen"><button data-pitchstep="1" aria-label="Höher">+</button></div></div>
      ${slider('bright', 'Dunkel', 'Hell')}${slider('drive', 'Sauber', 'Brutal')}${slider('mel', 'Monoton', 'Melodie')}${slider('noise', 'Ton', 'Rauschen')}`)}
    ${panel('fx', 'Effekte & Gerät', `${esc(era.label)} · Röhre, Druck, Hall, Echo, Zerhacken`, `
      <div class="cell col"><span class="cell-label">Gerät <small>${esc(era.desc)}</small></span>
        <div class="fx-chips">${ERAS.map((e, i) => `<button class="fx-chip${S.era === i ? ' on' : ''}" data-era="${i}">${esc(e.label)}</button>`).join('')}</div></div>
      ${slider('tube', 'Clean', 'Röhre')}${slider('press', 'Dünn', 'Druck')}${slider('space', 'Trocken', 'Hall')}${slider('echo', 'Ohne', 'Echo')}${slider('decay', 'Kurz', 'Voll', 'Ausklang')}
      <div class="cell col"><span class="cell-label">Zerhacken <small>Gate im Takt</small></span>
        <div class="fx-chips">${GATES.map((x, i) => `<button class="fx-chip${S.gate === i ? ' on' : ''}" data-gate="${i}">${x}</button>`).join('')}
          <button class="fx-chip${S.rev ? ' on' : ''}" data-rev="1">Rückwärts</button></div></div>`)}
    <div class="fx-reset"><button class="btn small plain" data-reset="1">${ic('revert')}Regler zurücksetzen</button></div>`;
  for (const d of $$('#fxSet details[data-panel]')) d.ontoggle = () => { S.open[d.dataset.panel] = d.open; saveS(); };
  $('#fxRollOpts').innerHTML = `
    <button class="fx-chip${S.wild ? ' on' : ''}" data-wild="1">${ic('sparkle')}Regler mitwürfeln</button>
    <button class="fx-chip" id="fxKit">${ic('layers')}Szene-Kit (${KIT.length} FX)</button>
    <span>${S.wild ? 'Jede Variante bekommt eigene, zufällige Regler.' : 'Alle 6 Varianten mit deinen Reglern.'}</span>`;
}
const panel = (id, title, sub, body) => `<details class="group fx-panel" data-panel="${id}"${S.open[id] ? ' open' : ''}><summary><b>${title}</b><small>${sub}</small></summary>${body}</details>`;
const slider = (k, a, b, title = '') => `<div class="cell fx-slider"><span>${a}</span><input type="range" min="0" max="1" step="0.01" data-p="${k}" value="${S[k]}" aria-label="${title || a + ' bis ' + b}"><span>${b}</span></div>`;
const ctlSlider = ([k, a, b], v) => `<div class="cell fx-slider fx-own"><span>${esc(a)}</span><input type="range" min="0" max="1" step="0.01" data-ctl="${k}" value="${v}" aria-label="${esc(a)} bis ${esc(b)}"><span>${esc(b)}</span></div>`;

// ---------------------------------------------------------------- Ereignisse
async function onClick(e) {
  if (e.target.closest('#fxBauView')) return; // eigener Handler im Baukasten
  const b = e.target.closest('button, [data-act]');
  if (!b) return;
  if (b.dataset.mode) return setMode(b.dataset.mode);
  if (b.dataset.cat) { S.cat = b.dataset.cat; saveS(); renderControls(); return; }
  if (b.dataset.type) { S.type = b.dataset.type; S.cat = fxType(S.type).cat; saveS(); stop(); renderControls(); return; }
  if (b.dataset.style != null) { S.styles[S.type] = +b.dataset.style; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.pitchstep) { S.pitch = Math.max(-12, Math.min(12, S.pitch + +b.dataset.pitchstep)); saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.gate != null) { S.gate = +b.dataset.gate; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.rev) { S.rev = !S.rev; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.wild) { S.wild = !S.wild; saveS(); renderControls(); return; }
  if (b.dataset.reset) { Object.assign(S, GLOBALS, { bright: DEF.bright, drive: DEF.drive, space: DEF.space }); delete S.ctl[S.type]; saveS(); renderControls(); scheduleRerender(); toast('Regler zurückgesetzt'); return; }
  if (b.dataset.era != null) { S.era = +b.dataset.era; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.len) { S.lens[S.type] = +b.dataset.len; saveS(); renderControls(); scheduleRerender(); return; }
  if (b.dataset.bpmstep) { setBpm(S.bpm + +b.dataset.bpmstep); return; }
  if (b.id === 'fxRoll') return roll();
  if (b.id === 'fxKit') return rollKit();
  if (b.id === 'fxResAll') return toAllMany(results.filter((r) => r.pcm));
  if (b.id === 'fxKeepAll') return toAllMany(keep);
  if (b.dataset.proj) return Bau.projectAction(b.dataset.proj, b.dataset.pid);
  const card = b.closest('.fx-card');
  const item = card && (results.find((r) => r.id === card.dataset.id) || keep.find((r) => r.id === card.dataset.id));
  if (!item) return;
  switch (b.dataset.act) {
    case 'play': return playingKey() === item.id ? stop() : playItem(item);
    case 'keep': return toggleKeep(item);
    case 'more': return breed(item);
    case 'bau': return toBau(item);
    case 'toall': return toAllMany([item]);
    case 'menu': return itemMenu(item);
  }
}
function onInput(e) {
  const t = e.target;
  if (t.closest('#fxBauView')) return;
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
  stop();
  const p = params();
  const batch = Array.from({ length: BATCH }, () => ({ type: S.type, genes: randomGenes(), params: S.wild ? wildParams(p) : { ...p }, wild: S.wild || undefined }));
  await showBatch(batch, `${tname(T())}${p.style >= 0 ? ' · ' + T().styles[p.style] : ''}`);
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
  stop();
  const batch = KIT.map(([type, style]) => ({ type, genes: randomGenes(), params: { ...params(type), len: fxType(type).len, style } }));
  await showBatch(batch, `Szene-Kit · ${batch.length} FX`, null, true);
  toast('Szene-Kit fertig – „Alle in .all“ legt alles auf einmal ab', 2600);
}
async function breed(item) {
  stop();
  if (S.mode !== 'roll') setMode('roll');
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
    stop();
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
function cardHtml(r) {
  const t = fxType(r.recipe.type), p = r.recipe.params;
  const isKept = keep.some((k) => k.id === r.id || (k.recipe.genes.join() === r.recipe.genes.join() && k.recipe.type === r.recipe.type));
  const meta = r.pcm ? `${t.mode === 'bars' ? lenTxt(t, p.len) + ' · ' : ''}${t.styles[styleOf(r.recipe)]}${p.era ? ` · ${ERAS[p.era]?.label}` : ''}${t.mode === 'bars' ? ` · ${fmtBpm(p.bpm)} BPM` : ''} · ${fmtS(r.pcm.length)}` : 'wird berechnet …';
  const on = playingKey() === r.id, dis = r.pcm ? '' : ' disabled';
  return `<div class="fx-card${on ? ' playing' : ''}" data-id="${r.id}">
    <div class="fx-card-top">
      <button class="round-btn fx-play" data-act="play" aria-label="Abspielen"${dis}>${ic(on ? 'stop' : 'play')}</button>
      <div class="fx-card-t"><b>${esc(r.name)}</b><small>${meta}</small></div>
      <button class="lq fx-heart${isKept ? ' on' : ''}" data-act="keep" aria-label="Merken">${ic('heart')}</button>
      <button class="lq" data-act="menu" aria-label="Mehr">${ic('more')}</button>
    </div>
    <canvas class="fx-wave" data-act="play"></canvas>
    <div class="fx-card-actions">
      <button class="btn small" data-act="more"${dis}>${ic('dup')}Mehr davon</button>
      <button class="btn small" data-act="bau"${dis}>${ic('layers')}Baukasten</button>
      <button class="btn small primary" data-act="toall"${dis}>${ic('arrow-in')}In .all</button>
    </div>
  </div>`;
}
function renderResults() {
  const box = $('#fxResults');
  if (!results.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="group-head"><div class="group-title">${esc(results.title || 'Varianten')}</div>
      <div class="group-head-actions"><button class="btn small plain" id="fxResAll">${ic('arrow-in')}Alle in .all</button></div></div>
    <div class="fx-list">${results.map((r) => cardHtml(r)).join('')}</div>
    <p class="list-hint">Regler oben ändern alle Varianten live · ♥ merkt sie dir · „Baukasten“ legt sie als Spur in dein Projekt</p>`;
  drawAll();
}
function renderKeep() {
  const box = $('#fxKeepView');
  box.innerHTML = `
    <div class="group-head"><div class="group-title">Baukasten-Projekte (${Bau.savedCount()})</div></div>
    ${Bau.savedListHtml()}
    <div class="group-head"><div class="group-title">Gemerkte Varianten (${keep.length})</div>
      ${keep.length ? '<div class="group-head-actions"><button class="btn small plain" id="fxKeepAll">' + ic('arrow-in') + 'Alle in .all</button></div>' : ''}</div>
    ${keep.length ? `<div class="fx-list">${keep.map((r) => cardHtml(r)).join('')}</div>` : '<p class="fx-empty">Noch nichts gemerkt. Beim Würfeln auf ♥ tippen, dann landet die Variante hier.</p>'}`;
  drawAll();
  updateBadge();
  (async () => { // Gemerkte Varianten bei Bedarf (im Hintergrund) neu berechnen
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
function findItem(id) { return results.find((x) => x.id === id) || keep.find((x) => x.id === id); }
function drawAll() {
  for (const cv of $$('#tab-fx .fx-card canvas.fx-wave')) {
    const r = findItem(cv.closest('.fx-card').dataset.id);
    if (r) drawWave(cv, r.peaks, { grid: fxType(r.recipe.type).mode === 'bars' ? r.recipe.params.len * 4 : 0, prog: progress(r.id) });
  }
}

// ---------------------------------------------------------------- Abspielen
function playItem(r) {
  if (!r.pcm) return;
  const id = r.id;
  play(id, r.pcm, { onStop: () => { cancelAnimationFrame(raf); for (const el of $$(`.fx-card[data-id="${id}"]`)) { el.classList.remove('playing'); const b = $('.fx-play', el); if (b) b.innerHTML = ic('play'); } drawAll(); } });
  for (const el of $$(`.fx-card[data-id="${id}"]`)) { el.classList.add('playing'); $('.fx-play', el).innerHTML = ic('stop'); }
  const tick = () => {
    if (playingKey() !== id) return;
    for (const cv of $$(`.fx-card[data-id="${id}"] canvas.fx-wave`)) drawWave(cv, r.peaks, { grid: fxType(r.recipe.type).mode === 'bars' ? r.recipe.params.len * 4 : 0, prog: progress(id) });
    raf = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- Merken, Baukasten, Menü
function toggleKeep(r) {
  const same = (k) => k.id === r.id || (k.recipe.type === r.recipe.type && k.recipe.genes.join() === r.recipe.genes.join() && JSON.stringify(k.recipe.params) === JSON.stringify(r.recipe.params));
  const i = keep.findIndex(same);
  if (i >= 0) { keep.splice(i, 1); toast('Nicht mehr gemerkt'); }
  else {
    keep.unshift({ id: 'k' + Date.now().toString(36), name: r.name, recipe: JSON.parse(JSON.stringify(r.recipe)), pcm: r.pcm, peaks: r.peaks });
    if (keep.length > 60) keep.length = 60;
    toast('Gemerkt ♥ – oben unter „Gemerkt“', 2000);
  }
  saveKeep();
  if (S.mode === 'keep') renderKeep();
  for (const x of results) updateCard(x);
  updateBadge();
}
function toBau(r) {
  const n = Bau.addFromRecipe(r.recipe);
  if (n < 0) return;
  toast(`Liegt im Baukasten als Spur ${n} – oben auf „Baukasten“ tippen`, 2800);
}

async function itemMenu(r) {
  const inKeep = keep.includes(r);
  const res = await modal({
    title: r.name,
    html: `<div class="radio-list">
      <label data-v="rename">${ic('pencil')}<span>Umbenennen</span></label>
      <label data-v="wav">${ic('download')}<span>Als WAV speichern<small>Mono · 48 kHz · 16 Bit</small></span></label>
      <label data-v="hub">${ic('hub')}<span>Im Sample Hub teilen</span></label>
      ${inKeep ? `<label data-v="del" style="color:var(--red)">${ic('trash')}<span>Nicht mehr merken</span></label>` : ''}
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
    await saveWav(r.pcm, r.name);
  } else if (res === 'hub') {
    shareHub(r.pcm, r.name);
  } else if (res === 'del') {
    keep = keep.filter((k) => k !== r); saveKeep(); renderKeep(); for (const x of results) updateCard(x);
  }
}

async function toAllMany(list) {
  for (const r of list) if (!r.pcm) { r.pcm = await renderAsync(r.recipe); r.peaks = peaksOf(r.pcm); }
  const name = await toAllDialog(list.map((r) => ({ name: r.name, pcm: r.pcm, loop: list.length === 1 && loopsByDefault(r.recipe) })), switchTab);
  if (typeof name === 'string' && list.length === 1) { list[0].name = name; if (keep.includes(list[0])) saveKeep(); updateCard(list[0]); }
}

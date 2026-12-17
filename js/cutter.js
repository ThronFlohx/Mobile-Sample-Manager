// cutter.js — Tab "Melodie-Cutter": mehrere Spuren, 1–4 Takte ausschneiden, synchron schneiden,
// time-stretchen und in die .all übernehmen bzw. als WAV exportieren.
import * as E from './e2s.js';
import * as O from './ops.js';
import { detectBpm, nearestOnset, mixToMono, computePeaks, renderLoop, floatChannelsToInt16, encodeWav } from './dsp.js';
import { decodeAudioFile, bufferFromChannels, LoopPlayer, stopSample } from './audio.js';
import { lib, onChange } from './state.js';
import { addSampleObjects } from './library.js';
import { $, $$, esc, fmtSec, fmtNum, toast, busy, setBusyText, modal, alertDialog, confirmDialog, ic, switchRow } from './ui.js';
import { saveFile, makeZip } from './store.js';
import * as P from './pitch.js';

const COLORS = ['#0a84ff', '#ff9f0a', '#30d158', '#bf5af2', '#ff375f', '#64d2ff', '#ffd60a', '#ac8e68'];
const C = {
  sources: [],          // { id, name, rate, chs, mono, dur, bpm, firstBeat, info, buf, peaks }
  lanes: [],            // { id, srcId, name, start, bars, group, selected, color, result, resultKey, resultBuf }
  activeId: null,
  targetBpm: null,
  mode: 'pv',
  snap: true,
  playing: null,        // { kind: 'orig'|'result'|'mix', ids: [] }
};
let idCounter = 1;
let groupCounter = 1;
const player = new LoopPlayer();
let switchTab = () => {};

const srcOf = (lane) => C.sources.find((s) => s.id === lane.srcId);
const laneById = (id) => C.lanes.find((l) => l.id === id);
const activeLane = () => laneById(C.activeId);
const beatDur = (src) => 60 / src.bpm;
const regionLen = (lane) => lane.bars * 4 * beatDur(srcOf(lane));
const groupLanes = (lane) => (lane.group ? C.lanes.filter((l) => l.group === lane.group) : [lane]);
const laneEl = (id) => $(`#lanes .lane[data-id="${id}"]`);

// ---------------------------------------------------------------- Init
export function initCutter(opts) {
  switchTab = opts.switchTab;
  $('#btnCutImport0').onclick = () => $('#fileLoop').click();
  $('#btnCutImport').onclick = () => $('#fileLoop').click();
  $('#fileLoop').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) importFiles(fs); };
  try { const t = parseFloat(localStorage.getItem('msm.targetBpm')); if (t > 0) C.targetBpm = t; } catch (e) { /* ignore */ }

  $('#targetBpm').onchange = () => setTargetBpm(parseFloat(String($('#targetBpm').value).replace(',', '.')));
  $$('.stepper [data-step]').forEach((b) => { b.onclick = () => setTargetBpm(Math.round(((C.targetBpm || 120) + +b.dataset.step) * 10) / 10); });
  $$('#modeSeg button').forEach((b) => {
    b.onclick = () => { $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b)); C.mode = b.dataset.mode; invalidateAll(); setSummary(); };
  });
  $('#xfMs').oninput = () => { $('#xfLabel').textContent = $('#xfMs').value + ' ms'; invalidateAll(); setSummary(); };
  $('#optNorm').addEventListener('change', setSummary);
  setSummary();
  $('#optNorm').onchange = invalidateAll;
  $('#metroOn').onchange = () => { player.metroOn = $('#metroOn').checked; };
  $('#metroVol').oninput = () => { player.metroVol = +$('#metroVol').value; };
  player.metroVol = +$('#metroVol').value;
  $('#btnPlayMix').onclick = () => (C.playing?.kind === 'mix' ? stop() : playMix());
  $('#btnBulkAll').onclick = bulkToAll;
  $('#btnBulkWav').onclick = bulkWav;
  $('#btnBulkHub').onclick = async () => {
    const lanes = C.lanes.filter((l) => l.selected);
    if (!lanes.length) return;
    const ss = await lanesToSamples(lanes.map((l) => l.id));
    (await import('./hub.js')).shareToHub(ss, 'Cutter');
  };
  player.onFrame = drawPlayheads;
  player.onBeat = (b) => {
    $$('#beatDots i').forEach((d, i) => { d.classList.toggle('on', i === b % 4); d.classList.toggle('first', i === 0 && b === 0); });
  };
  initLaneEvents();
  onChange(() => { if (C.lanes.length) updateFooter(); });
  window.addEventListener('resize', () => { for (const l of C.lanes) drawLane(l); });
}

export function onTabHidden() { stop(); }
export function onTabShown() { for (const l of C.lanes) drawLane(l); }

function setTargetBpm(v) {
  if (!(v >= 30 && v <= 300)) { $('#targetBpm').value = C.targetBpm; return; }
  C.targetBpm = v;
  $('#targetBpm').value = v;
  try { localStorage.setItem('msm.targetBpm', String(v)); } catch (e) { /* ignore */ }
  invalidateAll();
}

function setSummary() {
  $('#setSummary').textContent = `${C.mode === 'pv' ? 'Melodie' : 'Drums'} · ${$('#xfMs').value} ms${$('#optNorm').checked ? ' · Normalisiert' : ''}`;
}

function invalidateAll() {
  if (C.playing && C.playing.kind !== 'orig') stop();
  for (const l of C.lanes) updateLaneMeta(l);
  updateFooter();
}
function invalidateLane(lane) {
  if (C.playing && C.playing.ids.includes(lane.id) && C.playing.kind !== 'orig') stop();
  updateLaneMeta(lane);
}

// ---------------------------------------------------------------- Import
async function importFiles(files) {
  stop();
  const added = [];
  const failed = [];
  await busy('Lade Audio…', async () => {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setBusyText(`Lade ${i + 1}/${files.length}: ${f.name}`);
      try {
        const dec = await decodeAudioFile(f);
        const mono = mixToMono(dec.channels);
        setBusyText(`Erkenne Tempo: ${f.name}`);
        await new Promise((r) => setTimeout(r, 0));
        const det = detectBpm(mono, dec.rate);
        const src = {
          id: 's' + idCounter++, name: f.name.replace(/\.[^.]+$/, ''), rate: dec.rate, chs: dec.channels, mono,
          dur: mono.length / dec.rate, bpm: det.bpm, firstBeat: det.firstBeat % (60 / det.bpm), det, buf: null, peaks: null,
        };
        C.sources.push(src);
        added.push(src);
      } catch (err) { failed.push(f.name); }
    }
  });
  if (failed.length) alertDialog('Nicht lesbar', esc(failed.join(', ')) + '<br><br><span class="muted small">Unterstützt: WAV, MP3, M4A/AAC (je nach Browser auch AIFF, FLAC, OGG).</span>');
  if (!added.length) return;

  let sync = false;
  if (added.length > 1) {
    sync = await modal({
      title: `${added.length} Dateien geladen`,
      html: `<p>Gehören die Dateien zum selben Song (z.&nbsp;B. Vocals + Melodie als Stems)?</p>
             <p class="small">Dann werden sie <b>synchron</b> geschnitten: gleiches Tempo, gleicher Ausschnitt – die Samples bleiben später auf dem Electribe exakt im Takt zueinander.</p>`,
      buttons: [{ label: 'Getrennt', value: false, cls: 'ghost' }, { label: 'Synchron schneiden', value: true, cls: 'primary' }],
    }) || false;
  }
  if (!(C.targetBpm > 0)) C.targetBpm = Math.round(added[0].bpm);
  const group = sync ? 'g' + groupCounter++ : null;
  if (sync) { // gemeinsames Tempo & Raster vom längsten Stem übernehmen
    const ref = [...added].sort((a, b) => b.det.confidence - a.det.confidence)[0];
    for (const s of added) { s.bpm = ref.bpm; s.firstBeat = ref.firstBeat; }
  }
  let firstNew = null;
  for (const src of added) {
    const lane = newLane(src, { group });
    if (!firstNew) firstNew = lane;
  }
  if (sync) { const st = firstNew.start; for (const l of groupLanes(firstNew)) l.start = clampStart(l, st); }
  C.activeId = firstNew.id;
  renderLanes();
  toast((added.length === 1 ? `${added[0].name}: ${fmtNum(added[0].bpm)} BPM erkannt` : `${added.length} Spuren angelegt${sync ? ' · synchron' : ''}`) + ' · Mono 48 kHz', 3200);
}

function defaultName(src, letterIdx) {
  const base = E.sanitizeName(src.name).replace(/\s+/g, ' ').trim().slice(0, 13).trim() || 'Loop';
  return `${base} ${String.fromCharCode(65 + (letterIdx % 26))}`;
}

function newLane(src, { group = null, start = null, bars = 4, nameIdx = null } = {}) {
  const sameSrc = C.lanes.filter((l) => l.srcId === src.id).length;
  const lane = {
    id: 'l' + idCounter++, srcId: src.id, name: defaultName(src, nameIdx ?? sameSrc), bars, group, selected: true,
    color: COLORS[C.lanes.length % COLORS.length], start: 0, result: null, resultKey: '', resultBuf: null,
  };
  C.lanes.push(lane);
  if (start == null) {
    let s = src.firstBeat;
    if (src.dur > regionLen(lane) * 2) s = snapT(src, Math.min(src.dur * 0.1, src.dur - regionLen(lane) * 1.5));
    lane.start = clampStart(lane, s);
  } else lane.start = clampStart(lane, start);
  return lane;
}

// ---------------------------------------------------------------- Raster & Position
function snapT(src, t) { const bd = beatDur(src); return src.firstBeat + Math.round((t - src.firstBeat) / bd) * bd; }
function clampStart(lane, t) { const src = srcOf(lane); return Math.max(0, Math.min(Math.max(0, src.dur - regionLen(lane)), t)); }

/** Start setzen – bei synchronen Spuren für die ganze Gruppe. */
function setStart(lane, t, { snap = C.snap, redraw = true } = {}) {
  const src = srcOf(lane);
  let s = snap ? snapT(src, t) : t;
  if (snap) {
    const bd = beatDur(src), max = Math.max(0, src.dur - regionLen(lane));
    if (s > max) s -= Math.ceil((s - max) / bd - 1e-9) * bd;
    if (s < 0) s += Math.ceil(-s / bd - 1e-9) * bd;
  }
  for (const l of groupLanes(lane)) {
    l.start = clampStart(l, s);
    invalidateLane(l);
    if (redraw) drawLane(l);
  }
}

function setBars(lane, bars) {
  for (const l of groupLanes(lane)) { l.bars = bars; l.start = clampStart(l, l.start); invalidateLane(l); }
  renderLanes();
}

function setSrcBpm(lane, bpm, firstBeat = null) {
  const lanes = groupLanes(lane);
  const srcs = new Set(lanes.map(srcOf));
  for (const s of srcs) {
    s.bpm = bpm;
    // Raster am aktuellen Ausschnitt verankern, damit nichts springt
    s.firstBeat = firstBeat != null ? firstBeat : lane.start % (60 / bpm);
  }
  for (const l of C.lanes) if (srcs.has(srcOf(l))) { l.start = clampStart(l, l.start); invalidateLane(l); }
  renderLanes();
  if (C.playing?.kind === 'orig') playOrig(activeLane());
}

// ---------------------------------------------------------------- Rendering der Spuren
function groupLabel(g) {
  const ids = [...new Set(C.lanes.filter((l) => l.group).map((l) => l.group))];
  return 'Sync ' + (ids.indexOf(g) + 1);
}

function laneHtml(l) {
  const src = srcOf(l);
  const active = l.id === C.activeId;
  const others = C.lanes.filter((x) => x.id !== l.id);
  const groupOpts = `<option value="">Keine</option>` + others.map((o) =>
    `<option value="${o.id}"${l.group && o.group === l.group ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
  const srcOpts = C.sources.map((s) => `<option value="${s.id}"${s.id === l.srcId ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<div class="lane${active ? ' active' : ''}" data-id="${l.id}" style="--lane:${l.color}">
    <div class="lane-head" data-act="activate">
      <span class="lane-sel${l.selected ? ' on' : ''}" data-act="sel" title="Für Mix & Export auswählen">${ic('check')}</span>
      <input class="lane-name" data-act="name" value="${esc(l.name)}" maxlength="16" spellcheck="false" autocomplete="off" aria-label="Sample-Name">
      <div class="lane-quick">
        <button data-act="play" title="Ergebnis anhören">${ic('play')}</button>
        <button data-act="more" title="Mehr">${ic('more')}</button>
      </div>
    </div>
    <div class="lane-meta" data-act="activate"></div>
    <canvas class="ov" data-act="ov"></canvas>
    <div class="lane-body"><div><div class="lane-inner">
      <div class="sublabel"><span>Ausschnitt · ziehen zum Feinjustieren</span><span class="region-info"></span></div>
      <canvas class="detail"></canvas>
      <div class="nudges">
        <button data-nudge="-bar" title="1 Takt zurück">${ic('chev-ll')}</button>
        <button data-nudge="-beat" title="1 Beat zurück">${ic('chev-l')}</button>
        <button data-nudge="-10ms">−10ms</button>
        <button data-nudge="+10ms">+10ms</button>
        <button data-nudge="+beat" title="1 Beat vor">${ic('chev-r')}</button>
        <button data-nudge="+bar" title="1 Takt vor">${ic('chev-rr')}</button>
      </div>
      <div class="nudges">
        <button data-act="orig">${ic('play', 'inline')}Original</button>
        <button data-act="onset">${ic('target', 'inline')}Transient</button>
        <button data-act="gridhere">${ic('grid', 'inline')}Raster hier</button>
      </div>
      <div class="subgroup">
        <div class="cell"><span class="cell-label">Datei</span><select data-act="src">${srcOpts}</select></div>
        <div class="cell"><span class="cell-label">Tempo</span>
          <div class="bpm-ctrl">
            <button class="mini" data-act="half">÷2</button>
            <input type="number" data-act="bpm" inputmode="decimal" step="0.1" value="${src.bpm}">
            <button class="mini" data-act="double">×2</button>
            <button class="mini" data-act="detect" title="Tempo erkennen">${ic('sparkle')}</button>
            <button class="mini" data-act="tap" title="Tap-Tempo">Tap</button>
          </div>
        </div>
        <div class="cell"><span class="cell-label">Länge</span>
          <div class="seg">${[1, 2, 4].map((b) => `<button data-bars="${b}" class="${b === l.bars ? 'on' : ''}">${b} ${b === 1 ? 'Takt' : 'Takte'}</button>`).join('')}</div>
        </div>
        <div class="cell"><span class="cell-label">Synchron mit</span><select data-act="group">${groupOpts}</select></div>
        <label class="cell"><span class="cell-label">Am Beat-Raster einrasten</span><input type="checkbox" class="switch" data-act="snap"${C.snap ? ' checked' : ''}></label>
      </div>
      <div class="lane-hint" data-role="bpminfo">${bpmInfo(src)}</div>
      <div class="lane-actions">
        <button class="btn primary" data-act="toall">${ic('arrow-in')}In e2sSample.all übernehmen</button>
        <button class="btn" data-act="wav">${ic('download')}WAV</button>
        <button class="btn" data-act="next">${ic('copy')}Nächster Abschnitt</button>
      </div>
    </div></div></div>
  </div>`;
}

function bpmInfo(src) {
  const d = src.det;
  if (!d) return '';
  const alts = d.candidates.filter((c) => Math.abs(c.bpm - d.bpm) > 2).slice(0, 2).map((c) => fmtNum(c.bpm)).join(' / ');
  return `Erkannt: ${fmtNum(d.bpm)} BPM${d.confidence < 0.35 ? ' (unsicher)' : ''}${alts ? ' · Alternativen: ' + alts : ''}`;
}

function renderLanes() {
  const has = C.lanes.length > 0;
  $('#cutEmpty').hidden = has;
  $('#cutEditor').hidden = !has;
  if (!has) return;
  $('#targetBpm').value = C.targetBpm;
  $('#lanes').innerHTML = C.lanes.map(laneHtml).join('');
  for (const l of C.lanes) { attachCanvas(l); updateLaneMeta(l); drawLane(l); }
  updateFooter();
}

function updateLaneMeta(l) {
  const el = laneEl(l.id);
  if (!el) return;
  const src = srcOf(l);
  const outLen = (l.bars * 4 * 60) / C.targetBpm;
  const pct = (C.targetBpm / src.bpm - 1) * 100;
  el.querySelector('.lane-meta').innerHTML =
    `<span class="chip">${ic('note')}${esc(src.name.slice(0, 22))}</span>` +
    `<span class="chip">${l.bars} T · ${fmtNum(src.bpm)} → ${fmtNum(C.targetBpm)} BPM</span>` +
    (l.group ? `<span class="chip sync">${ic('link')}${groupLabel(l.group)}</span>` : '') +
    `<span>${fmtSec(outLen)}${Math.abs(pct) > 0.05 ? ` · ${pct > 0 ? '+' : ''}${fmtNum(pct)} %` : ''}</span>`;
  const ri = el.querySelector('.region-info');
  if (ri) ri.textContent = `${fmtSec(l.start)} – ${fmtSec(l.start + regionLen(l))}`;
}

function updateFooter() {
  const n = C.lanes.filter((l) => l.selected).length;
  $('#bulkCount').textContent = n ? String(n) : '';
  $('#btnBulkAll').disabled = !n;
  $('#btnBulkWav').disabled = !n;
  $('#btnBulkHub').disabled = !n;
  $('#btnPlayMix').disabled = !n;
  $('#mixInfo').textContent = n ? `${n} Spur${n > 1 ? 'en' : ''} · ${fmtNum(C.targetBpm)} BPM` : 'Keine Spur ausgewählt';
  updateMemory();
}

/** Wie viel Platz die ausgewählten Spuren in der .all brauchen würden */
function laneBytes(l) {
  const src = srcOf(l);
  return Math.round(((l.bars * 4 * 60) / C.targetBpm) * src.rate) * src.chs.length * 2;
}
function updateMemory() {
  const s1 = (s) => s.toFixed(1).replace('.', ',') + ' s';
  const used = E.totalBytes(lib.samples);
  const need = C.lanes.filter((l) => l.selected).reduce((a, l) => a + laneBytes(l), 0);
  const free = E.MAX_DATA_SIZE - used;
  const over = need > free;
  $('#cutMemUsed').style.width = Math.min(100, (used / E.MAX_DATA_SIZE) * 100) + '%';
  const needEl = $('#cutMemNeed');
  needEl.style.width = Math.min(100 - Math.min(100, (used / E.MAX_DATA_SIZE) * 100), (need / E.MAX_DATA_SIZE) * 100) + '%';
  needEl.classList.toggle('over', over);
  $('#cutMemText').textContent = `${s1(Math.max(0, E.bytesToSec(free)))} frei`;
  $('#cutMemSub').textContent = (lib.loaded ? '' : 'Noch keine .all geöffnet · ')
    + (need ? `Ausgewählte Spuren brauchen ${s1(E.bytesToSec(need))}${over ? ' – passt nicht mehr!' : ` · danach ${s1(E.bytesToSec(free - need))} frei`}` : 'Keine Spur ausgewählt');
}

function setActive(id) {
  if (C.activeId === id) return;
  C.activeId = id;
  $$('#lanes .lane').forEach((el) => el.classList.toggle('active', el.dataset.id === id));
  const l = laneById(id);
  requestAnimationFrame(() => drawLane(l));
}

// ---------------------------------------------------------------- Interaktion
let tapTimes = [];
function initLaneEvents() {
  const root = $('#lanes');
  root.addEventListener('click', async (e) => {
    const laneDiv = e.target.closest('.lane');
    if (!laneDiv) return;
    const lane = laneById(laneDiv.dataset.id);
    const nudge = e.target.closest('[data-nudge]');
    if (nudge) {
      const bd = beatDur(srcOf(lane));
      const d = { '-bar': -4 * bd, '+bar': 4 * bd, '-beat': -bd, '+beat': bd, '-10ms': -0.01, '+10ms': 0.01 }[nudge.dataset.nudge];
      setStart(lane, lane.start + d, { snap: false });
      if (C.playing?.kind === 'orig') playOrig(lane);
      return;
    }
    const barsBtn = e.target.closest('[data-bars]');
    if (barsBtn) { setBars(lane, +barsBtn.dataset.bars); return; }
    const actEl = e.target.closest('[data-act]');
    const act = actEl?.dataset.act;
    switch (act) {
      case 'sel':
        lane.selected = !lane.selected;
        actEl.classList.toggle('on', lane.selected);
        updateFooter();
        return;
      case 'name': setActive(lane.id); return;
      case 'activate': case 'ov':
        if (act === 'activate') setActive(lane.id);
        return;
      case 'play': return C.playing?.kind === 'result' && C.playing.ids[0] === lane.id ? stop() : playResult(lane);
      case 'orig': return C.playing?.kind === 'orig' && C.playing.ids[0] === lane.id ? stop() : playOrig(lane);
      case 'more': return laneMenu(lane);
      case 'onset': {
        const src = srcOf(lane);
        setStart(lane, nearestOnset(src.mono, src.rate, lane.start), { snap: false });
        toast('Start auf Transient gesetzt');
        return;
      }
      case 'gridhere': setSrcBpm(lane, srcOf(lane).bpm, lane.start % beatDur(srcOf(lane))); toast('Raster am Ausschnitt ausgerichtet'); return;
      case 'half': setSrcBpm(lane, Math.round((srcOf(lane).bpm / 2) * 100) / 100); return;
      case 'double': setSrcBpm(lane, Math.round(srcOf(lane).bpm * 2 * 100) / 100); return;
      case 'detect': {
        const src = srcOf(lane);
        let det;
        await busy('Erkenne Tempo…', async () => { det = detectBpm(src.mono, src.rate); });
        src.det = det;
        setSrcBpm(lane, det.bpm, det.firstBeat % (60 / det.bpm));
        toast(`${fmtNum(det.bpm)} BPM erkannt`);
        return;
      }
      case 'tap': {
        const now = performance.now();
        tapTimes = tapTimes.filter((t) => now - t < 2500);
        tapTimes.push(now);
        const info = laneDiv.querySelector('[data-role=bpminfo]');
        if (tapTimes.length >= 3) {
          const iv = []; for (let i = 1; i < tapTimes.length; i++) iv.push(tapTimes[i] - tapTimes[i - 1]);
          const bpm = Math.round((60000 / (iv.reduce((a, b) => a + b, 0) / iv.length)) * 10) / 10;
          setSrcBpm(lane, bpm);
          toast(`Getappt: ${fmtNum(bpm)} BPM`);
        } else if (info) info.textContent = 'Weiter im Takt tippen…';
        return;
      }
      case 'toall': return laneToAll(lane);
      case 'wav': return laneWav([lane]);
      case 'next': return nextSection(lane);
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.dataset.act === 'name') {
      const lane = laneById(e.target.closest('.lane').dataset.id);
      lane.name = e.target.value;
    }
  });
  root.addEventListener('change', (e) => {
    const t = e.target;
    const lane = laneById(t.closest('.lane')?.dataset.id);
    if (!lane) return;
    switch (t.dataset.act) {
      case 'name': lane.name = E.sanitizeName(t.value) || lane.name; t.value = lane.name; updateGroupSelects(); break;
      case 'bpm': {
        const v = parseFloat(String(t.value).replace(',', '.'));
        if (v >= 30 && v <= 300) setSrcBpm(lane, v); else t.value = srcOf(lane).bpm;
        break;
      }
      case 'src':
        lane.srcId = t.value;
        lane.start = clampStart(lane, lane.start);
        lane.result = null;
        renderLanes();
        break;
      case 'group': {
        const target = laneById(t.value);
        if (!target) lane.group = null;
        else {
          if (!target.group) target.group = 'g' + groupCounter++;
          lane.group = target.group;
          // Tempo/Raster/Länge/Start der Gruppe übernehmen
          const ts = srcOf(target), ls = srcOf(lane);
          if (ls !== ts) { ls.bpm = ts.bpm; ls.firstBeat = ts.firstBeat; }
          lane.bars = target.bars;
          lane.start = clampStart(lane, target.start);
        }
        cleanupGroups();
        renderLanes();
        toast(target ? 'Synchron verbunden' : 'Verbindung gelöst');
        break;
      }
      case 'snap': C.snap = t.checked; $$('#lanes [data-act=snap]').forEach((x) => { x.checked = C.snap; }); break;
    }
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.act === 'name') e.target.blur(); });
}

function updateGroupSelects() { // Namen in den "Synchron mit"-Listen aktualisieren
  for (const l of C.lanes) {
    const sel = laneEl(l.id)?.querySelector('[data-act=group]');
    if (!sel) continue;
    for (const opt of sel.options) { const o = laneById(opt.value); if (o) opt.textContent = o.name; }
  }
}

function cleanupGroups() {
  const counts = {};
  for (const l of C.lanes) if (l.group) counts[l.group] = (counts[l.group] || 0) + 1;
  for (const l of C.lanes) if (l.group && counts[l.group] < 2) l.group = null;
}

async function laneMenu(lane) {
  const res = await modal({
    title: lane.name,
    html: `<div class="radio-list">
      <label data-v="next">${ic('copy')}<span>Nächster Abschnitt<small>Neue Spur mit den folgenden ${lane.bars} Takten${lane.group ? ' (ganze Sync-Gruppe)' : ''}</small></span></label>
      <label data-v="dup">${ic('layers')}<span>Spur duplizieren<small>Gleiche Datei, gleiche Stelle</small></span></label>
      <label data-v="unsync">${ic('link')}<span>${lane.group ? 'Synchronisierung lösen' : 'Nicht synchronisiert'}<small>${lane.group ? 'Spur unabhängig schneiden' : 'Verbinden über „Synchron mit“'}</small></span></label>
      <label data-v="del" style="color:var(--red)">${ic('trash')}<span>Spur entfernen</span></label>
    </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (res === 'next') nextSection(lane);
  else if (res === 'dup') {
    const n = newLane(srcOf(lane), { start: lane.start, bars: lane.bars });
    C.activeId = n.id; renderLanes(); scrollLane(n.id);
  } else if (res === 'unsync' && lane.group) { lane.group = null; cleanupGroups(); renderLanes(); }
  else if (res === 'del') {
    if (!(await confirmDialog('Spur entfernen?', `„${esc(lane.name)}“ wird aus dem Cutter entfernt.`, 'Entfernen', true))) return;
    stop();
    C.lanes = C.lanes.filter((l) => l !== lane);
    C.sources = C.sources.filter((s) => C.lanes.some((l) => l.srcId === s.id));
    cleanupGroups();
    if (C.activeId === lane.id) C.activeId = C.lanes[0]?.id ?? null;
    renderLanes();
  }
}

/** Neue Spur(en) für die direkt folgenden Takte – bei Sync-Gruppen für die ganze Gruppe. */
function nextSection(lane) {
  const lanes = groupLanes(lane);
  const newGroup = lane.group ? 'g' + groupCounter++ : null;
  let first = null;
  for (const l of lanes) {
    const src = srcOf(l);
    const start = l.start + regionLen(l);
    if (start + regionLen(l) > src.dur + 0.01) { toast('Ende der Datei erreicht'); return; }
    const n = newLane(src, { group: newGroup, start, bars: l.bars });
    n.start = start;
    if (!first) first = n;
  }
  C.activeId = first.id;
  renderLanes();
  scrollLane(first.id);
  toast(lanes.length > 1 ? `${lanes.length} synchrone Spuren für die nächsten ${lane.bars} Takte` : `Nächste ${lane.bars} Takte als neue Spur`);
}

function scrollLane(id) { requestAnimationFrame(() => laneEl(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }

// ---------------------------------------------------------------- Canvas
function sizeCanvas(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(10, Math.round(cv.clientWidth * dpr)), h = Math.max(10, Math.round(cv.clientHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, dpr };
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

const caches = new Map(); // laneId → { ov, detail }

function drawLane(l) {
  const el = laneEl(l.id);
  if (!el) return;
  const src = srcOf(l);
  // ---- Übersicht
  const cv = el.querySelector('canvas.ov');
  const { w, h } = sizeCanvas(cv);
  if (!src.peaks || src.peaks.mins.length !== w) src.peaks = computePeaks(src.mono, w);
  const ov = document.createElement('canvas'); ov.width = w; ov.height = h;
  let g = ov.getContext('2d');
  const bar = 4 * beatDur(src);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  if (src.dur / bar < w / 4) for (let t = src.firstBeat; t < src.dur; t += bar) g.fillRect(Math.round((t / src.dur) * w), 0, 1, h);
  const xs = (l.start / src.dur) * w, xe = ((l.start + regionLen(l)) / src.dur) * w;
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    g.fillStyle = x >= xs && x <= xe ? l.color : 'rgba(235,235,245,0.28)';
    const y0 = mid - src.peaks.maxs[x] * mid * 0.92, y1 = mid - src.peaks.mins[x] * mid * 0.92;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
  g.fillStyle = hexA(l.color, 0.16);
  g.fillRect(xs, 0, Math.max(2, xe - xs), h);
  // ---- Detail
  const cd = el.querySelector('canvas.detail');
  let detail = null;
  if (cd && l.id === C.activeId && cd.clientWidth > 0) {
    const s2 = sizeCanvas(cd);
    detail = document.createElement('canvas'); detail.width = s2.w; detail.height = s2.h;
    g = detail.getContext('2d');
    const { a, b } = detailView(l);
    const x = (t) => ((t - a) / (b - a)) * s2.w;
    const dx0 = x(l.start), dx1 = x(l.start + regionLen(l));
    g.fillStyle = hexA(l.color, 0.1);
    g.fillRect(dx0, 0, dx1 - dx0, s2.h);
    const pk = peaksRange(src.mono, s2.w, Math.round(a * src.rate), Math.round(b * src.rate));
    const m2 = s2.h / 2;
    for (let px = 0; px < s2.w; px++) {
      g.fillStyle = px >= dx0 && px <= dx1 ? l.color : 'rgba(235,235,245,0.22)';
      const y0 = m2 - pk.maxs[px] * m2 * 0.92, y1 = m2 - pk.mins[px] * m2 * 0.92;
      g.fillRect(px, y0, 1, Math.max(1, y1 - y0));
    }
    const bd = beatDur(src);
    g.font = `600 ${11 * s2.dpr}px -apple-system, system-ui, sans-serif`;
    for (let k = -1; k <= l.bars * 4 + 1; k++) {
      const px = Math.round(x(l.start + k * bd));
      if (px < 0 || px > s2.w) continue;
      const isBar = ((k % 4) + 4) % 4 === 0;
      g.fillStyle = isBar ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.12)';
      g.fillRect(px, 0, isBar ? 1.5 * s2.dpr : 1, s2.h);
      if (isBar && k >= 0 && k < l.bars * 4) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillText(String(k / 4 + 1), px + 5 * s2.dpr, 14 * s2.dpr); }
    }
    g.fillStyle = '#fff';
    g.fillRect(Math.round(dx0) - s2.dpr, 0, 2 * s2.dpr, s2.h);
    g.fillRect(Math.round(dx1) - s2.dpr, 0, 2 * s2.dpr, s2.h);
  }
  caches.set(l.id, { ov, detail });
  blit(l, -1);
  updateLaneMeta(l);
}

function blit(l, srcTime) {
  const el = laneEl(l.id);
  const cache = caches.get(l.id);
  if (!el || !cache) return;
  const src = srcOf(l);
  const cv = el.querySelector('canvas.ov');
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(cache.ov, 0, 0);
  if (srcTime >= 0) { g.fillStyle = '#fff'; g.fillRect((srcTime / src.dur) * cv.width - 1, 0, 2, cv.height); }
  const cd = el.querySelector('canvas.detail');
  if (cache.detail && cd) {
    const gd = cd.getContext('2d');
    gd.clearRect(0, 0, cd.width, cd.height);
    gd.drawImage(cache.detail, 0, 0);
    if (srcTime >= 0) {
      const { a, b } = detailView(l);
      gd.fillStyle = '#fff';
      gd.fillRect(((srcTime - a) / (b - a)) * cd.width - 1, 0, 2, cd.height);
    }
  }
}

function detailView(l) { const pad = beatDur(srcOf(l)); return { a: l.start - pad, b: l.start + regionLen(l) + pad }; }

function peaksRange(mono, w, fa, fb) {
  const mins = new Float32Array(w), maxs = new Float32Array(w);
  const span = fb - fa;
  for (let x = 0; x < w; x++) {
    const i0 = fa + Math.floor((x * span) / w), i1 = Math.max(i0 + 1, fa + Math.floor(((x + 1) * span) / w));
    let mn = 0, mx = 0;
    const step = Math.max(1, Math.floor((i1 - i0) / 48));
    for (let i = Math.max(0, i0); i < Math.min(mono.length, i1); i += step) { const v = mono[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    mins[x] = mn; maxs[x] = mx;
  }
  return { mins, maxs };
}

function attachCanvas(l) {
  const el = laneEl(l.id);
  const ov = el.querySelector('canvas.ov');
  let drag = null;
  const tAt = (e) => { const r = ov.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * srcOf(l).dur; };
  ov.addEventListener('pointerdown', (e) => {
    setActive(l.id);
    ov.setPointerCapture(e.pointerId);
    const t = tAt(e);
    if (t >= l.start && t <= l.start + regionLen(l)) drag = { off: t - l.start };
    else { drag = { off: regionLen(l) / 2 }; setStart(l, t - drag.off); }
  });
  ov.addEventListener('pointermove', (e) => { if (drag) setStart(l, tAt(e) - drag.off); });
  const endO = () => { if (drag) { drag = null; if (C.playing?.kind === 'orig') playOrig(l); } };
  ov.addEventListener('pointerup', endO);
  ov.addEventListener('pointercancel', endO);

  const cd = el.querySelector('canvas.detail');
  let dd = null;
  cd.addEventListener('pointerdown', (e) => {
    cd.setPointerCapture(e.pointerId);
    const { a, b } = detailView(l);
    dd = { x: e.clientX, start: l.start, secPerPx: (b - a) / cd.getBoundingClientRect().width };
  });
  cd.addEventListener('pointermove', (e) => {
    if (!dd) return;
    setStart(l, dd.start - (e.clientX - dd.x) * dd.secPerPx, { snap: false });
  });
  const endD = () => { if (dd) { dd = null; if (C.playing?.kind === 'orig') playOrig(l); } };
  cd.addEventListener('pointerup', endD);
  cd.addEventListener('pointercancel', endD);
}

// ---------------------------------------------------------------- Stretching & Wiedergabe
function paramsKey(l) {
  const src = srcOf(l);
  return JSON.stringify([l.srcId, l.start, l.bars, src.bpm, C.targetBpm, C.mode, +$('#xfMs').value, $('#optNorm').checked]);
}

async function ensureResults(lanes) {
  const todo = lanes.filter((l) => !(l.result && l.resultKey === paramsKey(l)));
  if (!todo.length) return;
  await busy('Time-Stretching…', async () => {
    for (let i = 0; i < todo.length; i++) {
      const l = todo[i];
      setBusyText(todo.length > 1 ? `Time-Stretching ${i + 1}/${todo.length}: ${l.name}` : 'Time-Stretching…');
      await new Promise((r) => setTimeout(r, 0));
      const src = srcOf(l);
      l.result = renderLoop(src.chs, src.rate, {
        startSec: l.start, bars: l.bars, srcBpm: src.bpm, targetBpm: C.targetBpm, mode: C.mode,
        crossfadeMs: +$('#xfMs').value, mono: true, doNormalize: $('#optNorm').checked,
      });
      l.resultKey = paramsKey(l);
      l.resultRate = src.rate;
      l.resultBuf = null;
    }
  });
}

function setPlayingUI() {
  for (const l of C.lanes) {
    const el = laneEl(l.id);
    if (!el) continue;
    const playRes = C.playing?.ids.includes(l.id) && C.playing.kind !== 'orig';
    const pb = el.querySelector('[data-act=play]');
    pb.classList.toggle('playing', !!playRes);
    pb.innerHTML = ic(playRes && C.playing.kind === 'result' ? 'stop' : 'play');
    const ob = el.querySelector('[data-act=orig]');
    const isOrig = C.playing?.kind === 'orig' && C.playing.ids[0] === l.id;
    ob.innerHTML = `${ic(isOrig ? 'stop' : 'play', 'inline')}Original`;
  }
  const mix = C.playing?.kind === 'mix';
  $('#btnPlayMix').classList.toggle('playing', mix);
  $('#btnPlayMix').innerHTML = ic(mix ? 'stop' : 'play');
}

function stop() {
  player.stop();
  C.playing = null;
  setPlayingUI();
  $$('#beatDots i').forEach((d) => d.classList.remove('on', 'first'));
}

function startPlayer(kind, lanes, items, bpm, beats) {
  stopSample();
  player.metroOn = $('#metroOn').checked;
  player.play(items, { beatDur: 60 / bpm, beatsPerLoop: beats });
  C.playing = { kind, ids: lanes.map((l) => l.id) };
  setPlayingUI();
}

function playOrig(lane) {
  const src = srcOf(lane);
  if (!src.buf) src.buf = bufferFromChannels(src.chs, src.rate);
  startPlayer('orig', [lane], [{ buffer: src.buf, loopStart: lane.start, loopEnd: lane.start + regionLen(lane) }], src.bpm, lane.bars * 4);
}

async function playResult(lane) {
  await ensureResults([lane]);
  if (!lane.resultBuf) lane.resultBuf = bufferFromChannels(lane.result, lane.resultRate);
  startPlayer('result', [lane], [{ buffer: lane.resultBuf }], C.targetBpm, lane.bars * 4);
}

async function playMix() {
  const lanes = C.lanes.filter((l) => l.selected);
  if (!lanes.length) return;
  await ensureResults(lanes);
  for (const l of lanes) if (!l.resultBuf) l.resultBuf = bufferFromChannels(l.result, l.resultRate);
  const maxBars = Math.max(...lanes.map((l) => l.bars));
  startPlayer('mix', lanes, lanes.map((l) => ({ buffer: l.resultBuf })), C.targetBpm, maxBars * 4);
}

function drawPlayheads(elapsed) {
  for (const l of C.lanes) {
    const playing = C.playing && C.playing.ids.includes(l.id);
    if (!playing || elapsed < 0) { blit(l, -1); continue; }
    const len = C.playing.kind === 'orig' ? regionLen(l) : (l.bars * 4 * 60) / C.targetBpm;
    const frac = (elapsed % len) / len;
    blit(l, l.start + frac * regionLen(l));
  }
}

// ---------------------------------------------------------------- Ausgabe
const catOptions = (sel = E.CAT.Loop) => E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${c.name}</option>`).join('');
const newLibWarn = () => (!lib.loaded ? '<div class="warn">Es ist noch keine e2sSample.all geöffnet – es wird eine neue, leere Bibliothek angelegt. Besser vorher im Tab „Bibliothek“ deine Datei öffnen.</div>' : '');

function makeSample(l, name, osc, opts) {
  const s = E.createSample({
    pcm: floatChannelsToInt16(l.result), rate: l.resultRate, channels: l.result.length, name, osc,
    category: opts.cat, loop: opts.loop, plus12db: opts.gain,
  });
  return opts.pitch ? P.pitchUpSample(s, opts.pitch, { suffix: opts.suffix }) : s;
}

/** Bytes einer Spur in der .all (optional hochgepitcht) */
const laneAllBytes = (l, pitch) => {
  const b = l.result ? l.result[0].length * 2 * l.result.length : laneBytes(l);
  return pitch ? P.pitchedBytes(b, pitch, l.result ? l.result.length : 1) : b;
};

/** Speicher prüfen, bevor übernommen wird. true = passt. */
async function checkFits(lanes, slots, opts) {
  const need = lanes.reduce((a, l) => a + laneAllBytes(l, opts.pitch), 0);
  const free = P.freeBytes(lib.samples, slots);
  if (need <= free) return true;
  const names = lanes.map((l) => ({ name: E.sanitizeName(l.name), bytes: laneAllBytes(l, opts.pitch) }));
  const octave = lanes.reduce((a, l) => a + laneAllBytes(l, 12), 0);
  const canOct = (opts.pitch || 0) < 12 && octave <= free;
  const go = await modal({
    title: lanes.length > 1 ? 'Samples sind zu groß für den Speicher' : 'Sample ist zu groß für den Speicher',
    html: P.tooBigHtml({ need, free, names, esc, hintPitch: (opts.pitch || 0) < 12 && !canOct })
      + (canOct ? `<p class="small">Eine Oktave höher (am Electribe Pitch −48) bräuchte nur <b>${P.fmtSec1(E.bytesToSec(octave))}</b> – das passt.</p>` : ''),
    buttons: canOct
      ? [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Oktave höher übernehmen', value: true, cls: 'primary' }]
      : [{ label: 'OK', value: false, cls: 'primary' }],
  });
  if (!go) return false;
  opts.pitch = 12;
  if (opts.suffix == null) opts.suffix = true;
  return true;
}

const pitchFormHtml = (pre) => `
      <div class="form-row"><label>Speicher halbieren (1 Oktave hoch)</label>${P.pitchSelectHtml(pre + 'Pitch', 0)}</div>
      <div class="form-row" id="${pre}SufRow" hidden>${switchRow(pre + 'Suf', 'Hinweis „-48“ an Namen hängen', true)}</div>`;
const pitchFormVal = (b, pre) => ({ pitch: +$('#' + pre + 'Pitch', b).value, suffix: $('#' + pre + 'Suf', b).checked });

async function laneToAll(lane) {
  await ensureResults([lane]);
  const def = O.firstFreeSlot(lib.samples) ?? 501;
  const opts = await modal({
    title: 'In e2sSample.all übernehmen',
    html: `${newLibWarn()}
      <div class="form-row"><label>Name</label><input type="text" id="taName" maxlength="16" value="${esc(E.sanitizeName(lane.name))}" autocomplete="off"></div>
      <div class="form-row"><label>Slot</label><input type="number" id="taSlot" value="${def}" min="19" max="999"></div>
      <div class="muted small" id="taInfo" style="margin:-6px 4px 12px"></div>
      <div class="form-row"><label>Kategorie</label><select id="taCat">${catOptions()}</select></div>
      <div class="form-row">${switchRow('taLoop', 'Als Loop abspielen', true)}</div>
      <div class="form-row">${switchRow('taGain', '+12 dB')}</div>
      ${pitchFormHtml('ta')}
      <div class="muted small" id="taMem" style="margin:0 4px"></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Übernehmen', cls: 'primary',
      validate: (b) => { if (!E.isUserSlot(+$('#taSlot', b).value)) { toast('Slot muss 19–421 oder 501–999 sein'); return false; } if (!$('#taName', b).value.trim()) { toast('Bitte einen Namen eingeben'); return false; } return true; },
      value: (b) => ({ slot: +$('#taSlot', b).value, name: $('#taName', b).value, cat: +$('#taCat', b).value, loop: $('#taLoop', b).checked, gain: $('#taGain', b).checked, ...pitchFormVal(b, 'ta') }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const v = +$('#taSlot', b).value;
        const occ = lib.samples.find((s) => s.osc === v);
        $('#taInfo', b).innerHTML = !E.isUserSlot(v) ? 'Erlaubt: 19–421 und 501–999' : occ ? `Belegt mit „${esc(occ.name)}“ – wird ersetzt.` : 'Slot ist frei.';
        const pitch = +$('#taPitch', b).value;
        $('#taSufRow', b).hidden = !pitch;
        const need = laneAllBytes(lane, pitch), free = P.freeBytes(lib.samples, [v]);
        $('#taMem', b).innerHTML = `Braucht ${P.fmtSec1(E.bytesToSec(need))} · ${need <= free ? `danach ${P.fmtSec1(E.bytesToSec(free - need))} frei` : `<span style="color:var(--red)">nur ${P.fmtSec1(E.bytesToSec(free))} frei – zu groß!</span>`}`;
      };
      $('#taSlot', b).oninput = upd; $('#taPitch', b).onchange = upd; upd();
    },
  });
  if (!opts) return;
  lane.name = E.sanitizeName(opts.name);
  const inp = laneEl(lane.id)?.querySelector('.lane-name'); if (inp) inp.value = lane.name;
  if (!(await checkFits([lane], [opts.slot], opts))) return;
  let s;
  await busy(opts.pitch ? 'Pitche…' : 'Übernehme…', async () => { s = makeSample(lane, lane.name, opts.slot, opts); });
  addSampleObjects([s]);
  await afterTransfer(`„${esc(s.name)}“ liegt jetzt auf Slot ${opts.slot}.${pitchNote(opts)}`);
}

async function bulkToAll() {
  const lanes = C.lanes.filter((l) => l.selected);
  if (!lanes.length) return;
  const startDef = O.firstFreeSlot(lib.samples) ?? 501;
  const opts = await modal({
    title: `${lanes.length} Spur${lanes.length > 1 ? 'en' : ''} übernehmen`,
    html: `${newLibWarn()}
      <div class="form-row"><label>Namen</label>
        <div class="group" style="background:var(--bg3)">${lanes.map((l, i) => `<div class="cell" style="padding:6px 12px"><span class="lane-dot" style="--lane:${l.color}"></span><input type="text" data-i="${i}" class="bulk-name" maxlength="16" value="${esc(E.sanitizeName(l.name))}" style="background:transparent;padding:8px 4px"></div>`).join('')}</div>
      </div>
      <div class="form-row"><label>Ab Slot (nächste freie Slots)</label><input type="number" id="bkSlot" value="${startDef}" min="19" max="999"></div>
      <div class="form-row"><label>Belegung</label><div class="preview-list" id="bkPrev"></div></div>
      <div class="form-row"><label>Kategorie</label><select id="bkCat">${catOptions()}</select></div>
      <div class="form-row">${switchRow('bkLoop', 'Als Loop abspielen', true)}</div>
      <div class="form-row">${switchRow('bkGain', '+12 dB')}</div>
      ${pitchFormHtml('bk')}
      <div class="muted small" id="bkMem" style="margin:0 4px"></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Übernehmen', cls: 'primary',
      value: (b) => ({
        names: $$('.bulk-name', b).map((x) => E.sanitizeName(x.value) || 'Loop'),
        slot: +$('#bkSlot', b).value, cat: +$('#bkCat', b).value, loop: $('#bkLoop', b).checked, gain: $('#bkGain', b).checked, ...pitchFormVal(b, 'bk'),
      }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const slots = O.freeSlots(lib.samples, +$('#bkSlot', b).value || 501, lanes.length);
        const names = $$('.bulk-name', b).map((x) => E.sanitizeName(x.value));
        $('#bkPrev', b).innerHTML = lanes.map((l, i) => `<div><span>${slots[i] ?? '–'}</span><span class="dim">${esc(names[i])}</span></div>`).join('')
          + (slots.length < lanes.length ? '<div class="dim">Nicht genug freie Slots!</div>' : '');
        const pitch = +$('#bkPitch', b).value;
        $('#bkSufRow', b).hidden = !pitch;
        const need = lanes.reduce((a, l) => a + laneAllBytes(l, pitch), 0), free = P.freeBytes(lib.samples);
        $('#bkMem', b).innerHTML = `Braucht ${P.fmtSec1(E.bytesToSec(need))} · ${need <= free ? `danach ${P.fmtSec1(E.bytesToSec(free - need))} frei` : `<span style="color:var(--red)">nur ${P.fmtSec1(E.bytesToSec(free))} frei – zu groß!</span>`}`;
      };
      $('#bkSlot', b).oninput = upd; $('#bkPitch', b).onchange = upd;
      $$('.bulk-name', b).forEach((x) => { x.oninput = upd; });
      upd();
    },
  });
  if (!opts) return;
  const slots = O.freeSlots(lib.samples, opts.slot || 501, lanes.length);
  if (slots.length < lanes.length) { alertDialog('Nicht genug Platz', 'Ab diesem Slot gibt es nicht genug freie Slots.'); return; }
  lanes.forEach((l, i) => { l.name = opts.names[i]; });
  await ensureResults(lanes);
  if (!(await checkFits(lanes, slots, opts))) return;
  let samples;
  await busy(opts.pitch ? 'Pitche…' : 'Übernehme…', async () => { samples = lanes.map((l, i) => makeSample(l, l.name, slots[i], opts)); });
  addSampleObjects(samples);
  renderLanes();
  await afterTransfer(`${samples.length} Sample${samples.length > 1 ? "s" : ""} auf Slot ${slots[0]}${samples.length > 1 ? '–' + slots[slots.length - 1] : ''} übernommen.${pitchNote(opts)}`);
}

/** Für den Sample Hub: Spuren-Übersicht und fertige Samples (gestretcht, als Loop) */
export function cutterLanes() {
  return C.lanes.map((l) => ({ id: l.id, name: E.sanitizeName(l.name), bars: l.bars, selected: !!l.selected, sub: `${C.targetBpm} BPM` }));
}
export async function lanesToSamples(ids) {
  const lanes = ids.map((id) => C.lanes.find((l) => l.id === id)).filter(Boolean);
  await ensureResults(lanes);
  return lanes.map((l, i) => makeSample(l, E.sanitizeName(l.name) || 'Loop', 501 + i, { cat: E.CAT.Loop, loop: true }));
}

const pitchNote = (opts) => (opts.pitch ? ' <br>Eine Oktave höher gespeichert – am Electribe den <b>Pitch auf −48</b> stellen.' : '');

async function afterTransfer(msg) {
  const go = await modal({
    title: 'Übernommen',
    html: `<p>${msg}</p><p class="small">Am Ende die Bibliothek exportieren, um sie aufs Gerät zu bringen.</p>`,
    buttons: [{ label: 'Weiter schneiden', value: false, cls: 'ghost' }, { label: 'Zur Bibliothek', value: true, cls: 'primary' }],
  });
  if (go) switchTab('lib');
}

async function laneWav(lanes) {
  await ensureResults(lanes);
  const fname = (l) => `${(E.sanitizeName(l.name) || 'loop').replace(/[^\w\- ]+/g, '_').trim()}_${Math.round(C.targetBpm)}bpm.wav`;
  if (lanes.length === 1) { await saveFile(encodeWav(lanes[0].result, lanes[0].resultRate), fname(lanes[0]), 'audio/wav'); return; }
  let zip;
  await busy('Packe ZIP…', async () => {
    const used = new Set();
    zip = makeZip(lanes.map((l) => {
      let n = fname(l); let k = 2;
      while (used.has(n)) n = n.replace(/(_\d+)?\.wav$/, `_${k++}.wav`);
      used.add(n);
      return { name: n, data: encodeWav(l.result, l.resultRate) };
    }));
  });
  await saveFile(zip, `melodie-cuts_${Math.round(C.targetBpm)}bpm.zip`, 'application/zip');
}

async function bulkWav() {
  const lanes = C.lanes.filter((l) => l.selected);
  if (lanes.length) await laneWav(lanes);
}


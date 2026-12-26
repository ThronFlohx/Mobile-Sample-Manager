// cutter.js — Tab "Melodie-Cutter": mehrere Spuren, 1–4 Takte ausschneiden, synchron schneiden,
// time-stretchen und in die .all übernehmen bzw. als WAV exportieren.
// Aufbau: Übersicht (Tempo, kompakte Spurliste, Export) ↔ Editor für jeweils eine Spur.
import * as E from './e2s.js';
import * as O from './ops.js';
import { detectBpm, nearestOnset, mixToMono, computePeaks, renderLoop, floatChannelsToInt16, encodeWav } from './dsp.js';
import { decodeAudioFile, bufferFromChannels, LoopPlayer, stopSample, resampleHQ } from './audio.js';
import * as ST from './stems.js';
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
  view: 'list',         // 'list' | 'edit'
  metro: false,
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
// Längen: bis 4 Takte eine Datei; 8 und 16 Takte werden beim Speichern in Dateien à 4 Takte geteilt
// (für Pattern-Ketten, z. B. Blechtribe Sync Groups: jede Datei auf ein Pattern der Kette)
const BAR_OPTS = [1, 2, 4, 8, 16];
const PART_BARS = 4;
const partCount = (l) => (l.bars > PART_BARS ? l.bars / PART_BARS : 1);

// ---------------------------------------------------------------- Init
export function initCutter(opts) {
  switchTab = opts.switchTab;
  $('#btnCutImport0').onclick = () => $('#fileLoop').click();
  $('#btnCutImport').onclick = () => $('#fileLoop').click();
  $('#fileLoop').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) importFiles(fs); };
  try { const t = parseFloat(localStorage.getItem('msm.targetBpm')); if (t > 0) C.targetBpm = t; } catch (e) { /* ignore */ }

  $$('#modeSeg button').forEach((b) => {
    b.onclick = () => { $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b)); C.mode = b.dataset.mode; invalidateAll(); setSummary(); };
  });
  $('#xfMs').oninput = () => { $('#xfLabel').textContent = $('#xfMs').value + ' ms'; invalidateAll(); setSummary(); };
  $('#optNorm').addEventListener('change', setSummary);
  setSummary();
  $('#optNorm').onchange = invalidateAll;
  try { setMetro(localStorage.getItem('msm.metro') === '1'); } catch (e) { setMetro(false); }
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
    $$('#tab-loop .beat-dots').forEach((g) => [...g.children].forEach((d, i) => { d.classList.toggle('on', i === b % 4); d.classList.toggle('first', i === 0 && b === 0); }));
  };
  initLaneEvents();
  checkStemCrash();
  onChange(() => { if (C.lanes.length) updateFooter(); });
  let rz = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { for (const l of C.lanes) drawLane(l); }); });
}

export function onTabHidden() { stop(); histPushed = false; } // Editor bleibt offen; Zurück führt dann direkt zur Liste
export function onTabShown() { for (const l of C.lanes) drawLane(l); updateSubtitle(); }

function setTargetBpm(v) {
  if (!(v >= 30 && v <= 300)) { $$('.tgt-bpm').forEach((x) => { x.value = C.targetBpm; }); return; }
  C.targetBpm = v;
  $$('.tgt-bpm').forEach((x) => { x.value = v; });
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
  updateSubtitle();
}
function invalidateLane(lane) {
  if (C.playing && C.playing.ids.includes(lane.id) && C.playing.kind !== 'orig') stop();
  updateLaneMeta(lane);
}


// ---------------------------------------------------------------- Import
/** Von außen geteilte Dateien (Teilen-Menü des Handys) */
export function importShared(files) { return importFiles(files); }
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
  if (failed.length) alertDialog('Nicht lesbar', esc(failed.join(', ')) + '<br><br><span class="muted small">Unterstützt: WAV, MP3, M4A/AAC, Videos (MP4, MOV – der Ton wird übernommen), je nach Browser auch AIFF, FLAC, OGG.</span>');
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
  // Eine Datei → direkt in den Editor, mehrere → Übersicht
  if (added.length === 1 && C.lanes.length === 1) openEditor(firstNew.id);
  else { if (C.view === 'edit' && histPushed) { histPushed = false; history.back(); } C.view = 'list'; render(); flashRow(firstNew.id); }
  toast((added.length === 1 ? `${added[0].name}: ${fmtBpm(added[0].bpm)} BPM erkannt` : `${added.length} Spuren angelegt${sync ? ' · synchron' : ''}`) + ' · Mono 48 kHz', 3200);
}

// ---------------------------------------------------------------- Stem-Splitter
// Erst schneiden, dann trennen: Getrennt wird nur der Ausschnitt einer Spur (plus etwas Kontext davor und danach),
// nicht der ganze Song – geht viel schneller und braucht weniger Akku. Vocals und Music kommen als neue,
// miteinander synchrone Spuren direkt unter das Original (das abgewählt wird).
const stemQueue = [];
let stemRun = null; // { lane, phase, p, eta, cancel }
let wakeLock = null;
const STEM_RATE = 44100; // das Modell rechnet mit 44,1 kHz

/** Bereich, der getrennt wird: Ausschnitt ± 1 Takt (mind. 2 s) – Kontext fürs Modell und Spielraum zum Verschieben */
function stemRange(l) {
  const src = srcOf(l), pad = Math.max(4 * beatDur(src), 2);
  return { a: Math.max(0, l.start - pad), b: Math.min(src.dur, l.start + regionLen(l) + pad) };
}
const fmtDur = (sec) => (sec >= 90 ? `${Math.round(sec / 60)} min` : `${Math.max(5, Math.round(sec / 5) * 5)} s`);

async function askStems(lane) {
  const src = srcOf(lane);
  if (src.stem) { toast('Diese Spur ist schon ein Stem'); return; }
  if (stemRun?.lane === lane || stemQueue.some((j) => j.lane === lane)) { toast('Läuft schon für diese Spur'); return; }
  const o = ST.getOpts();
  const { a, b } = stemRange(lane);
  const cached = {};
  for (const k of Object.keys(ST.MODELS)) cached[k] = await ST.isCached(k);
  const hint = (st) => {
    const m = ST.MODELS[st.model];
    const big = st.model === 'scnet-large';
    return `Dauer etwa ${fmtDur((b - a) * m.rtf)} · braucht ${m.ram} Arbeitsspeicher${big && !ST.IOS ? ' (eher für neuere Handys, Tablets und PCs)' : ''}.${big && ST.IOS ? ' <b>Auf iPad/iPhone kann „Beste“ abstürzen</b> (weißer Bildschirm) – Safari erlaubt Seiten dort weniger Speicher. „Schnell“ ist sicherer.' : ''}${cached[st.model] ? '' : ` Beim ersten Mal ca. ${ST.ENGINE_MB + m.mb} MB Download, danach offline.`}`;
  };
  const st = { model: ST.MODELS[o.model] ? o.model : 'scnet', noDrums: o.noDrums };
  const ok = await modal({
    title: 'Stems trennen',
    html: `<p>Der Ausschnitt von <b>${esc(lane.name)}</b> (${barsTxt(lane.bars)}) wird per KI in <b>Vocals</b> und <b>Music</b> getrennt. Beide kommen als neue, synchrone Spuren dazu – das Original bleibt.</p>
      <div class="group stem-opts">
        <label class="cell"><span class="cell-label">Drums entfernen<small>Music-Spur ohne Schlagzeug</small></span><input type="checkbox" class="switch" data-st="noDrums"${st.noDrums ? ' checked' : ''}></label>
        <div class="cell"><span class="cell-label">Qualität</span><div class="seg" data-st="model">${Object.entries(ST.MODELS).map(([k, v]) => `<button data-v="${k}" class="${st.model === k ? 'on' : ''}">${v.label}</button>`).join('')}</div></div>
        <p class="stem-hint" data-role="hint">${hint(st)}</p>
      </div>`,
    buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Trennen', value: true, cls: 'primary' }],
    onOpen: (box) => {
      $('[data-st=noDrums]', box).onchange = (e) => { st.noDrums = e.target.checked; };
      $$('[data-st=model] button', box).forEach((btn) => {
        btn.onclick = () => {
          st.model = btn.dataset.v;
          $$('[data-st=model] button', box).forEach((x) => x.classList.toggle('on', x === btn));
          $('[data-role=hint]', box).innerHTML = hint(st);
        };
      });
    },
  });
  if (!ok) return;
  ST.setOpts({ ...o, ...st });
  stemQueue.push({ lane, src, a, b, start: lane.start, bars: lane.bars, model: st.model, noDrums: st.noDrums });
  renderStemJob();
  if (!stemRun) nextStem();
}

async function nextStem() {
  const job = stemQueue.shift();
  if (!job) { stemRun = null; renderStemJob(); releaseWake(); refreshStemBtn(); return; }
  stemRun = { lane: job.lane, phase: 'prep', p: 0, eta: null, cancel: () => { stemRun.cancelled = true; } };
  renderStemJob(); refreshStemBtn();
  try { wakeLock = wakeLock || (await navigator.wakeLock?.request('screen')); } catch (e) { /* ignore */ }
  try {
    const { src, a, b } = job;
    const i0 = Math.floor(a * src.rate), i1 = Math.min(src.chs[0].length, Math.ceil(b * src.rate));
    const part = src.chs.slice(0, 2).map((c) => c.subarray(i0, i1));
    const chs = await resampleHQ(part, src.rate, STEM_RATE);
    if (stemRun.cancelled) throw Object.assign(new Error('abgebrochen'), { cancelled: true });
    const t = ST.split(chs, { // eigene Kopien von resampleHQ → werden ohne weitere Kopie an den Worker übergeben
      model: job.model, drums: job.noDrums,
      onProgress: (d) => { stemRun.phase = d.phase; stemRun.p = d.p; stemRun.eta = d.eta ?? null; renderStemJob(); },
    });
    stemRun.cancel = t.cancel;
    const r = await t.promise;
    const [vox, mus] = await resampleHQ([r.vocals, r.music], STEM_RATE, src.rate);
    addStemLanes(job, { vocals: vox, music: mus });
  } catch (e) {
    if (!e.cancelled) {
      const tip = e.download || /fetch|network|Download/i.test(e.message || '')
        ? 'Das Original bleibt erhalten. Prüfe die Internetverbindung und versuch es nochmal – nach dem ersten erfolgreichen Download geht es auch offline.'
        : 'Das Original bleibt erhalten. Meist reicht der Arbeitsspeicher des Geräts nicht – andere Apps/Tabs schließen, „Schnell“ wählen und nochmal versuchen.';
      alertDialog('Stems trennen fehlgeschlagen', esc(e.message || String(e)) + `<br><br><span class="muted small">${tip}</span>`);
    }
    else toast('Stem-Trennung abgebrochen');
  }
  nextStem();
}

/** Beim Start: Wurde die App während einer Trennung beendet? (iPad/iPhone: weißer Bildschirm bei vollem Speicher) */
function checkStemCrash() {
  const c = ST.takeCrashed();
  if (!c) return;
  const wasBest = c.model === 'scnet-large';
  if (wasBest) ST.setOpts({ ...ST.getOpts(), model: 'scnet' });
  setTimeout(() => alertDialog('Stem-Trennung unterbrochen',
    `Die letzte Trennung ist nicht fertig geworden – vermutlich war der Arbeitsspeicher des Geräts voll${ST.IOS ? ' (iPad und iPhone beenden die App dann einfach, es bleibt ein weißer Bildschirm)' : ''}.` +
    (wasBest ? '<br><br>Ich habe die Qualität auf <b>„Schnell“</b> umgestellt – die braucht deutlich weniger Speicher.' : '<br><br>Andere Apps schließen und es nochmal versuchen; kürzere Ausschnitte helfen auch.') +
    '<br><br><span class="muted small">Falls du die App nur selbst geschlossen hast, kannst du diesen Hinweis ignorieren.</span>'), 600);
}

function releaseWake() { try { wakeLock?.release(); } catch (e) { /* ignore */ } wakeLock = null; }

function addStemLanes(job, st) {
  const { src: orig, lane: ref, a, noDrums } = job;
  if (!C.sources.includes(orig)) return; // Original inzwischen gelöscht
  // Name passt in 16 Zeichen – bei 8/16 Takten inkl. Teil-Nummer („… Vocals 1“, „… Vocals 2“)
  const nameOf = (suffix) => {
    const room = 16 - suffix.length - (job.bars > PART_BARS ? 2 : 0);
    return `${E.sanitizeName(ref.name).replace(/\s+/g, ' ').trim().slice(0, room).trim() || 'Loop'}${suffix}`;
  };
  const bd = beatDur(orig);
  const group = 'g' + groupCounter++;
  const made = [];
  for (const [key, label, name] of [['vocals', 'Vocals', nameOf(' Vocals')], ['music', noDrums ? 'Music ohne Drums' : 'Music', nameOf(' Music')]]) {
    const mono = st[key];
    const src = {
      id: 's' + idCounter++, name: `${orig.name} · ${label} ab ${fmtPos(job.start, 0)}`, rate: orig.rate, chs: [mono], mono,
      dur: mono.length / orig.rate, bpm: orig.bpm, firstBeat: (((orig.firstBeat - a) % bd) + bd) % bd, det: orig.det, buf: null, peaks: null, stem: label,
      offset: a, // Position im Original-Song (für die Anzeige)
    };
    C.sources.push(src);
    const lane = newLane(src, { group, start: job.start - a, bars: job.bars, pitch: ref.pitch });
    lane.start = job.start - a; // exakt an derselben Stelle wie das Original (ohne Einrasten)
    lane.name = name;
    made.push(lane);
  }
  // direkt unter das Original einsortieren
  const at = C.lanes.indexOf(ref);
  if (at >= 0) { C.lanes = C.lanes.filter((l) => !made.includes(l)); C.lanes.splice(at + 1, 0, ...made); ref.selected = false; }
  C.activeId = made[0].id;
  if (C.view === 'edit') render(); else { render(); flashRow(made[0].id); }
  toast(`Stems fertig: Vocals + ${noDrums ? 'Music ohne Drums' : 'Music'} – Original abgewählt`, 3400);
}

/** Knopf im Editor an laufende Trennung anpassen */
function refreshStemBtn() {
  const btn = $('#cutEdit [data-act=stems]');
  if (!btn) return;
  const l = activeLane(), busyHere = stemRun?.lane === l || stemQueue.some((j) => j.lane === l);
  btn.disabled = busyHere;
  btn.querySelector('.stem-btn-t span').textContent = busyHere ? 'Stems werden getrennt …' : 'Stems trennen';
  btn.querySelector('small').hidden = busyHere;
}

function renderStemJob() {
  const el = $('#stemJob');
  if (!el) return;
  if (!stemRun) { el.hidden = true; el.innerHTML = ''; return; }
  const r = stemRun, more = stemQueue.length ? ` · danach noch ${stemQueue.length}` : '';
  const pct = Math.round((r.p || 0) * 100);
  const what = r.phase === 'prep' ? 'Bereite vor …' : r.phase === 'load' ? `Lade KI-Modell … ${pct} %` : `Trenne Stems … ${pct} %`;
  const eta = r.phase === 'run' && r.eta != null && r.p < 1 ? ` · noch ca. ${fmtDur(r.eta)}` : '';
  el.hidden = false;
  el.innerHTML = `<div class="stem-job-row"><span class="stem-job-ic">${ic('layers')}</span>
      <div class="stem-job-t"><b>Stems: ${esc(r.lane.name)}</b><small>${what}${eta}${more}</small></div>
      <button class="btn small" data-act="stem-cancel">Abbrechen</button></div>
    <div class="prog"><i style="width:${r.phase === 'prep' ? 0 : pct}%"></i></div>`;
  el.querySelector('[data-act=stem-cancel]').onclick = () => { stemQueue.length = 0; stemRun?.cancel(); };
}

function defaultName(src, letterIdx) {
  const base = E.sanitizeName(src.name).replace(/\s+/g, ' ').trim().slice(0, 13).trim() || 'Loop';
  return `${base} ${String.fromCharCode(65 + (letterIdx % 26))}`;
}

function newLane(src, { group = null, start = null, bars = 4, pitch = 0, nameIdx = null } = {}) {
  const sameSrc = C.lanes.filter((l) => l.srcId === src.id).length;
  const lane = {
    id: 'l' + idCounter++, srcId: src.id, name: defaultName(src, nameIdx ?? sameSrc), bars, pitch, group, selected: true,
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
  refreshLanes();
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
  refreshLanes();
  if (C.playing?.kind === 'orig') playOrig(activeLane());
}


/** Nach Tempo-/Längenänderung: Liste & offenen Editor aktualisieren, ohne den Editor neu aufzubauen */
function refreshLanes() {
  renderList();
  updateFooter();
  const l = activeLane(), box = $('#cutEdit');
  if (C.view !== 'edit' || !l || !edEl()) return;
  $$('[data-bars]', box).forEach((b) => { b.classList.toggle('on', +b.dataset.bars === l.bars); b.disabled = !barsFit(l, +b.dataset.bars); });
  const pt = $('[data-role=parts]', box);
  if (pt) pt.textContent = partsTxt(l);
  const bi = $('[data-act=bpm]', box);
  if (bi) bi.value = srcOf(l).bpm;
  const info = $('[data-role=bpminfo]', box);
  if (info) info.innerHTML = bpmInfo(srcOf(l));
  drawLane(l);
}

// ---------------------------------------------------------------- Darstellung
// Zwei Ansichten: Übersicht (Tempo, kompakte Spurliste, Export) und Editor (eine Spur im Detail).
function groupLabel(g) {
  const ids = [...new Set(C.lanes.filter((l) => l.group).map((l) => l.group))];
  return 'Sync ' + (ids.indexOf(g) + 1);
}
/** Tonhöhe einer Spur in Halbtönen (auf 0,1 genau), ändert das Tempo nicht */
const PITCH_MAX = 12;
const pitchTxt = (v) => (v ? `${v > 0 ? '+' : '−'}${String(Math.abs(v)).replace('.', ',')}` : '0');
const pitchLabel = (v) => (v ? `${pitchTxt(v)} ${Math.abs(v) === 1 ? 'Halbton' : 'Halbtöne'}` : 'Original');
const outLenOf = (l) => (l.bars * 4 * 60) / C.targetBpm;
const fmtBpm = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const barsTxt = (b) => `${b} ${b === 1 ? 'Takt' : 'Takte'}`;
const partsTxt = (l) => (partCount(l) > 1 ? `→ ${partCount(l)} Dateien à ${PART_BARS} Takte` : '1 Datei');
/** Passt die Länge in die Datei? (alle Spuren der Sync-Gruppe) */
const barsFit = (l, b) => groupLanes(l).every((x) => { const s = srcOf(x); return (b * 4 * 60) / s.bpm <= s.dur + 0.05; });
const fmtPos = (t, d = 1) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(d).padStart(3 + d, '0').replace('.', ',')}`; };

function render() {
  const has = C.lanes.length > 0;
  $('#cutEmpty').hidden = has;
  $('#cutEditor').hidden = !has;
  if (!has) { C.view = 'list'; updateSubtitle(); return; }
  if (!activeLane()) C.activeId = C.lanes[0].id;
  $('#cutList').hidden = C.view === 'edit';
  $('#cutEdit').hidden = C.view !== 'edit';
  if (C.view === 'edit') renderEditor(); else $('#cutEdit').innerHTML = '';
  $$('.tgt-bpm').forEach((x) => { x.value = C.targetBpm; });
  renderList();
  updateFooter();
  setPlayingUI();
  updateSubtitle();
}

function updateSubtitle() {
  if (!$('#tab-loop').classList.contains('active')) return;
  const l = activeLane();
  $('#fileLabel').textContent = C.view === 'edit' && l
    ? `Spur ${C.lanes.indexOf(l) + 1} von ${C.lanes.length} · ${l.name}`
    : C.lanes.length ? `${C.lanes.length} Spur${C.lanes.length > 1 ? 'en' : ''} · Ziel ${fmtBpm(C.targetBpm)} BPM` : '1–4 Takte schneiden & auf dein Tempo stretchen';
}

// ---- Übersicht
/** Spuren in Anzeige-Reihenfolge: synchrone Spuren stehen als Block zusammen */
function laneBlocks() {
  const out = [], seen = new Set();
  for (const l of C.lanes) {
    if (seen.has(l.id)) continue;
    const ls = groupLanes(l);
    ls.forEach((x) => seen.add(x.id));
    out.push({ group: l.group, lanes: ls });
  }
  return out;
}

function rowSub(l) {
  const src = srcOf(l);
  return `${barsTxt(l.bars)}${partCount(l) > 1 ? ` (${partCount(l)}×${PART_BARS})` : ''}${l.pitch ? ` · ${pitchTxt(l.pitch)} HT` : ''} · ${fmtPos(l.start + (src.offset || 0))} · ${fmtBpm(src.bpm)} BPM`;
}

function rowHtml(l) {
  return `<div class="lrow${l.selected ? '' : ' off'}" data-id="${l.id}" style="--lane:${l.color}">
    <span class="lane-sel${l.selected ? ' on' : ''}" data-act="sel" role="checkbox" aria-checked="${l.selected}" title="Im Mix & Export">${ic('check')}</span>
    <div class="lrow-main" data-act="open">
      <div class="lrow-name">${esc(l.name)}</div>
      <div class="lrow-sub">${rowSub(l)}</div>
    </div>
    <canvas class="mini" data-act="open"></canvas>
    <button class="lq" data-act="play" title="Ergebnis anhören" aria-label="Anhören">${ic('play')}</button>
    <button class="lq" data-act="more" title="Mehr" aria-label="Mehr">${ic('more')}</button>
  </div>`;
}

function renderList() {
  const root = $('#laneList');
  root.innerHTML = laneBlocks().map((b) => (b.group
    ? `<div class="sync-block" style="--lane:${b.lanes[0].color}"><div class="sync-head">${ic('link')}<span>${groupLabel(b.group)} · synchron</span><small>gleicher Ausschnitt & Tempo</small></div>${b.lanes.map(rowHtml).join('')}</div>`
    : b.lanes.map(rowHtml).join(''))).join('');
  const n = C.lanes.filter((l) => l.selected).length;
  $('#btnCutSelAll').textContent = n === C.lanes.length ? 'Keine' : 'Alle';
  for (const l of C.lanes) drawMini(l);
}

function rowEl(id) { return $(`#laneList .lrow[data-id="${id}"]`); }

// ---- Editor
function editorHtml(l) {
  const src = srcOf(l);
  const idx = C.lanes.indexOf(l);
  const others = C.lanes.filter((x) => x.id !== l.id);
  const groupOpts = `<option value="">Keine</option>` + others.map((o) =>
    `<option value="${o.id}"${l.group && o.group === l.group ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
  const srcOpts = C.sources.map((s) => `<option value="${s.id}"${s.id === l.srcId ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  const chips = C.lanes.length > 1 ? `<div class="ed-chips">${laneBlocks().flatMap((b) => b.lanes).map((x) =>
    `<button class="lchip${x.id === l.id ? ' on' : ''}" data-act="goto" data-id="${x.id}" style="--lane:${x.color}"><i></i><span>${esc(x.name)}</span>${x.group ? ic('link') : ''}</button>`).join('')}</div>` : '';
  return `
    <div class="ed-top">
      <button class="btn small plain ed-back" data-act="back">${ic('chev-l')}Alle Spuren</button>
      ${C.lanes.length > 1 ? `<div class="ed-step"><button class="mini" data-act="prev" aria-label="Vorherige Spur"${idx === 0 ? ' disabled' : ''}>${ic('chev-l')}</button><span>${idx + 1}/${C.lanes.length}</span><button class="mini" data-act="nextlane" aria-label="Nächste Spur"${idx === C.lanes.length - 1 ? ' disabled' : ''}>${ic('chev-r')}</button></div>` : ''}
    </div>
    ${chips}
    <div class="card ed-main" style="--lane:${l.color}" data-id="${l.id}">
      <div class="ed-head">
        <span class="lane-sel${l.selected ? ' on' : ''}" data-act="sel" role="checkbox" aria-checked="${l.selected}" title="Im Mix & Export">${ic('check')}</span>
        <input class="lane-name" data-act="name" value="${esc(l.name)}" maxlength="16" spellcheck="false" autocomplete="off" aria-label="Sample-Name">
        <button class="lq" data-act="more" title="Mehr" aria-label="Mehr">${ic('more')}</button>
      </div>
      <div class="ed-meta"></div>
      <div class="ed-label"><span>Ganze Datei · Ausschnitt ziehen</span></div>
      <canvas class="ov"></canvas>
      <div class="ed-label"><span>Ausschnitt · ziehen zum Feinjustieren</span><span class="region-info"></span></div>
      <canvas class="detail"></canvas>
      <div class="nudges">
        <button data-nudge="-bar" title="1 Takt zurück" aria-label="1 Takt zurück">${ic('chev-ll')}</button>
        <button data-nudge="-beat" title="1 Beat zurück" aria-label="1 Beat zurück">${ic('chev-l')}</button>
        <button data-nudge="-10ms">−10 ms</button>
        <button data-nudge="+10ms">+10 ms</button>
        <button data-nudge="+beat" title="1 Beat vor" aria-label="1 Beat vor">${ic('chev-r')}</button>
        <button data-nudge="+bar" title="1 Takt vor" aria-label="1 Takt vor">${ic('chev-rr')}</button>
      </div>
      <div class="ed-tools">
        <button class="chipbtn" data-act="onset">${ic('target')}Transient</button>
        <button class="chipbtn" data-act="gridhere">${ic('grid')}Raster hier</button>
        <label class="chipbtn snap"><input type="checkbox" class="switch sm" data-act="snap"${C.snap ? ' checked' : ''}>Einrasten</label>
      </div>
      <div class="ed-play">
        <button class="btn primary" data-act="play">${ic('play')}<span>Ergebnis</span></button>
        <button class="btn" data-act="orig">${ic('play')}<span>Original</span></button>
        <span class="beat-dots"><i></i><i></i><i></i><i></i></span>
        <button class="metro-btn${C.metro ? ' on' : ''}" data-act="metro" title="Metronom an/aus" aria-label="Metronom">${ic('metro')}</button>
      </div>
    </div>

    ${src.stem ? '' : `<button class="stem-btn" data-act="stems">${ic('layers')}<span class="stem-btn-t"><span>Stems trennen</span><small>Vocals · Music · Drums entfernen</small></span>${ic('chev-r')}</button>`}

    <div class="group ed-settings">
      <div class="cell col">
        <div class="row-between"><span class="cell-label">Takte</span><span class="muted small" data-role="parts">${partsTxt(l)}</span></div>
        <div class="seg bars-seg">${BAR_OPTS.map((b) => `<button data-bars="${b}" class="${b === l.bars ? 'on' : ''}"${barsFit(l, b) ? '' : ' disabled'}>${b}</button>`).join('')}</div>
      </div>
      <div class="cell col">
        <div class="row-between"><span class="cell-label">Tempo der Datei</span><span class="muted small" data-role="stretch"></span></div>
        <div class="bpm-ctrl">
          <button class="mini" data-act="half" title="Halbes Tempo">÷2</button>
          <input type="number" data-act="bpm" inputmode="decimal" step="0.01" value="${src.bpm}" aria-label="Tempo der Datei">
          <button class="mini" data-act="double" title="Doppeltes Tempo">×2</button>
          <button class="mini" data-act="detect" title="Tempo neu erkennen">${ic('sparkle')}</button>
          <button class="mini tap" data-act="tap" title="Im Takt tippen">Tap</button>
        </div>
        <div class="lane-hint" data-role="bpminfo">${bpmInfo(src)}</div>
      </div>
      <div class="cell"><span class="cell-label">Ziel-Tempo</span>
        <div class="stepper sm"><button data-step="-1" aria-label="Langsamer">−</button><input type="number" class="tgt-bpm" inputmode="decimal" step="0.1" min="30" max="300" value="${C.targetBpm}" aria-label="Ziel-Tempo"><button data-step="1" aria-label="Schneller">+</button></div>
      </div>
      <div class="cell col">
        <div class="row-between"><span class="cell-label">Tonhöhe</span><span class="muted small" data-role="pitch"></span></div>
        <input type="range" data-act="pitch" min="-${PITCH_MAX}" max="${PITCH_MAX}" step="1" value="${l.pitch}" aria-label="Tonhöhe in Halbtönen">
        <div class="nudges pitch-nudges">
          <button data-pstep="-1" aria-label="Einen Halbton tiefer">−1</button>
          <button data-pstep="-0.1" aria-label="Etwas tiefer">−0,1</button>
          <button data-pstep="0" aria-label="Originale Tonhöhe">0</button>
          <button data-pstep="0.1" aria-label="Etwas höher">+0,1</button>
          <button data-pstep="1" aria-label="Einen Halbton höher">+1</button>
        </div>
        <div class="lane-hint">In Halbtönen · das Tempo bleibt gleich</div>
      </div>
      ${C.sources.length > 1 ? `<div class="cell"><span class="cell-label">Datei</span><select data-act="src">${srcOpts}</select></div>` : ''}
      ${C.lanes.length > 1 ? `<div class="cell"><span class="cell-label">Synchron mit</span><select data-act="group">${groupOpts}</select></div>` : ''}
    </div>
    ${l.group ? `<p class="list-hint">${ic('link', 'inline')}Synchron mit ${groupLanes(l).filter((x) => x !== l).map((x) => esc(x.name)).join(', ')} – Ausschnitt, Länge, Tempo und Tonhöhe gelten für alle.</p>` : ''}

    <div class="ed-actions">
      <button class="btn primary" data-act="toall">${ic('arrow-in')}In e2sSample.all übernehmen</button>
      <button class="btn" data-act="wav">${ic('download')}WAV</button>
      <button class="btn" data-act="next">${ic('copy')}Nächster Abschnitt</button>
    </div>`;
}

function bpmInfo(src) {
  const d = src.det;
  if (!d) return '';
  const alts = d.candidates.filter((c) => Math.abs(c.bpm - src.bpm) > 2).slice(0, 3);
  return `Erkannt: ${fmtBpm(d.bpm)} BPM${d.confidence < 0.35 ? ' (unsicher)' : ''}${alts.length ? ` · Alternativ: ${alts.map((c) => `<button class="alt" data-act="altbpm" data-bpm="${c.bpm}">${fmtBpm(c.bpm)}</button>`).join('')}` : ''}`;
}

function renderEditor() {
  const l = activeLane();
  const box = $('#cutEdit');
  box.innerHTML = editorHtml(l);
  attachCanvas(l);
  drawLane(l);
  updateLaneMeta(l);
  showPitch(l.pitch);
  refreshStemBtn();
  requestAnimationFrame(() => box.querySelector('.lchip.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
}
const edEl = () => $('#cutEdit .ed-main');

function updateLaneMeta(l) {
  const row = rowEl(l.id);
  if (row) row.querySelector('.lrow-sub').textContent = rowSub(l);
  const ed = edEl();
  if (!ed || ed.dataset.id !== l.id) return;
  const src = srcOf(l);
  const pct = (C.targetBpm / src.bpm - 1) * 100;
  ed.querySelector('.ed-meta').innerHTML =
    `<span class="chip">${ic('note')}${esc(src.name.slice(0, 24))}</span>` +
    `<span class="chip">${barsTxt(l.bars)} · ${fmtSec(outLenOf(l))}</span>` +
    (partCount(l) > 1 ? `<span class="chip parts">${partCount(l)} Dateien à ${PART_BARS} Takte</span>` : '') +
    (l.pitch ? `<span class="chip">${pitchTxt(l.pitch)} HT</span>` : '') +
    (l.group ? `<span class="chip sync">${ic('link')}${groupLabel(l.group)}</span>` : '');
  const off = srcOf(l).offset || 0; // Stems: Position im Song anzeigen
  ed.querySelector('.region-info').textContent = `${fmtPos(l.start + off, 2)} – ${fmtPos(l.start + off + regionLen(l), 2)}`;
  const st = $('#cutEdit [data-role=stretch]');
  if (st) st.textContent = `→ ${fmtBpm(C.targetBpm)} BPM${Math.abs(pct) > 0.05 ? ` (${pct > 0 ? '+' : ''}${fmtNum(pct)} %)` : ''}`;
}

/** Tonhöhe setzen (gilt für die ganze Sync-Gruppe). Läuft gerade das Ergebnis, spielt es mit der neuen Tonhöhe weiter. */
let replayT = 0;
function setPitch(lane, v) {
  v = Math.round(Math.max(-PITCH_MAX, Math.min(PITCH_MAX, v)) * 10) / 10 || 0;
  const again = !!replayT || (C.playing?.kind === 'result' && C.playing.ids[0] === lane.id);
  if (v !== lane.pitch) for (const l of groupLanes(lane)) { l.pitch = v; invalidateLane(l); }
  showPitch(v);
  if (again && !C.playing) {
    clearTimeout(replayT);
    replayT = setTimeout(() => { replayT = 0; if (C.view === 'edit' && activeLane() === lane && !C.playing) playResult(lane); }, 350);
  }
}
function showPitch(v) {
  const lab = $('#cutEdit [data-role=pitch]'), r = $('#cutEdit input[data-act=pitch]');
  if (lab) lab.textContent = pitchLabel(v);
  if (r) r.value = v;
}

function updateFooter() {
  const sel = C.lanes.filter((l) => l.selected);
  const n = sel.length;
  $('#bulkCount').textContent = n ? `${n} von ${C.lanes.length}` : 'keine';
  $('#btnBulkAll').disabled = !n;
  $('#btnBulkWav').disabled = !n;
  $('#btnBulkHub').disabled = !n;
  $('#btnPlayMix').disabled = !n;
  $('#mixInfo').textContent = n
    ? `▶ spielt ${n === C.lanes.length && n > 1 ? 'alle ' : ''}${n} Spur${n > 1 ? 'en' : ''} zusammen im Ziel-Tempo`
    : 'Keine Spur ausgewählt – Haken in der Liste setzen';
  updateMemory();
}

/** Wie viel Platz die ausgewählten Spuren in der .all brauchen würden */
function laneBytes(l) {
  const src = srcOf(l);
  return Math.round(outLenOf(l) * src.rate) * src.chs.length * 2;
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
    + (need ? `Auswahl braucht ${s1(E.bytesToSec(need))}${over ? ' – passt nicht mehr!' : ` · danach ${s1(E.bytesToSec(free - need))} frei`}` : 'Keine Spur ausgewählt');
}

// ---- Navigation Übersicht ↔ Editor (inkl. Zurück-Geste des Handys)
let histPushed = false;
function openEditor(id) {
  C.activeId = id;
  if (C.view !== 'edit') {
    C.view = 'edit';
    try { history.pushState({ cutEdit: 1 }, ''); histPushed = true; } catch (e) { histPushed = false; }
    window.scrollTo({ top: 0 });
  }
  render();
}
function closeEditor() {
  if (histPushed) { history.back(); return; } // popstate schließt
  showList();
}
function showList() {
  const id = C.activeId;
  C.view = 'list';
  if (C.playing?.kind === 'orig') stop();
  render();
  requestAnimationFrame(() => rowEl(id)?.scrollIntoView({ block: 'center' }));
}
window.addEventListener('popstate', () => {
  if (!histPushed) return;
  histPushed = false;
  if (C.view === 'edit') showList();
});
function gotoLane(id) {
  if (!laneById(id) || id === C.activeId) return;
  if (C.playing?.kind === 'orig') stop();
  C.activeId = id;
  render();
}

/** Namen überall nachziehen (Liste, Chips, Sync-Auswahl, Untertitel) */
function updateNames() {
  for (const l of C.lanes) {
    const r = rowEl(l.id);
    if (r) r.querySelector('.lrow-name').textContent = l.name;
    const c = $(`#cutEdit .lchip[data-id="${l.id}"] span`);
    if (c) c.textContent = l.name;
  }
  const sel = $('#cutEdit [data-act=group]');
  if (sel) for (const opt of sel.options) { const o = laneById(opt.value); if (o) opt.textContent = o.name; }
  updateSubtitle();
}

// ---------------------------------------------------------------- Interaktion
let tapTimes = [];
function toggleSel(lane) {
  lane.selected = !lane.selected;
  $$(`[data-id="${lane.id}"] > [data-act=sel], #cutEdit .ed-main[data-id="${lane.id}"] [data-act=sel]`).forEach((x) => { x.classList.toggle('on', lane.selected); x.setAttribute('aria-checked', lane.selected); });
  rowEl(lane.id)?.classList.toggle('off', !lane.selected);
  const n = C.lanes.filter((l) => l.selected).length;
  $('#btnCutSelAll').textContent = n === C.lanes.length ? 'Keine' : 'Alle';
  if (C.playing?.kind === 'mix') stop();
  updateFooter();
}

function initLaneEvents() {
  const tab = $('#tab-loop');
  tab.addEventListener('click', async (e) => {
    // Global: Ziel-Tempo-Stepper (in Übersicht und Editor), Metronom
    const step = e.target.closest('.stepper [data-step]');
    if (step) { setTargetBpm(Math.round(((C.targetBpm || 120) + +step.dataset.step) * 10) / 10); return; }
    const metro = e.target.closest('[data-act=metro]');
    if (metro) { setMetro(!C.metro); return; }

    // Zeile in der Übersicht
    const row = e.target.closest('.lrow');
    if (row) {
      const lane = laneById(row.dataset.id);
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'sel') return toggleSel(lane);
      if (act === 'play') return C.playing?.kind === 'result' && C.playing.ids[0] === lane.id ? stop() : playResult(lane);
      if (act === 'more') return laneMenu(lane);
      return openEditor(lane.id);
    }

    // Editor
    if (!e.target.closest('#cutEdit')) return;
    const lane = activeLane();
    if (!lane) return;
    const nudge = e.target.closest('[data-nudge]');
    if (nudge) {
      const bd = beatDur(srcOf(lane));
      const d = { '-bar': -4 * bd, '+bar': 4 * bd, '-beat': -bd, '+beat': bd, '-10ms': -0.01, '+10ms': 0.01 }[nudge.dataset.nudge];
      setStart(lane, lane.start + d, { snap: false });
      if (C.playing?.kind === 'orig') playOrig(lane);
      return;
    }
    const ps = e.target.closest('[data-pstep]');
    if (ps) { const d = +ps.dataset.pstep; setPitch(lane, d ? lane.pitch + d : 0); return; }
    const barsBtn = e.target.closest('[data-bars]');
    if (barsBtn) { setBars(lane, +barsBtn.dataset.bars); return; }
    const actEl = e.target.closest('[data-act]');
    switch (actEl?.dataset.act) {
      case 'back': return closeEditor();
      case 'goto': return gotoLane(actEl.dataset.id);
      case 'prev': return gotoLane(C.lanes[C.lanes.indexOf(lane) - 1]?.id);
      case 'nextlane': return gotoLane(C.lanes[C.lanes.indexOf(lane) + 1]?.id);
      case 'sel': return toggleSel(lane);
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
      case 'altbpm': setSrcBpm(lane, +actEl.dataset.bpm); toast(`Tempo der Datei: ${fmtBpm(+actEl.dataset.bpm)} BPM`); return;
      case 'detect': {
        const src = srcOf(lane);
        let det;
        await busy('Erkenne Tempo…', async () => { await new Promise((r) => setTimeout(r, 0)); det = detectBpm(src.mono, src.rate); });
        src.det = det;
        setSrcBpm(lane, det.bpm, det.firstBeat % (60 / det.bpm));
        toast(`${fmtBpm(det.bpm)} BPM erkannt`);
        return;
      }
      case 'tap': {
        const now = performance.now();
        tapTimes = tapTimes.filter((t) => now - t < 2500);
        tapTimes.push(now);
        const info = $('#cutEdit [data-role=bpminfo]');
        if (tapTimes.length >= 3) {
          const iv = []; for (let i = 1; i < tapTimes.length; i++) iv.push(tapTimes[i] - tapTimes[i - 1]);
          const bpm = Math.round((60000 / (iv.reduce((a, b) => a + b, 0) / iv.length)) * 10) / 10;
          setSrcBpm(lane, bpm);
          toast(`Getappt: ${fmtBpm(bpm)} BPM`);
        } else if (info) info.textContent = `Weiter im Takt tippen … (${tapTimes.length}/3)`;
        return;
      }
      case 'toall': return laneToAll(lane);
      case 'wav': return laneWav([lane]);
      case 'next': return nextSection(lane);
      case 'stems': return askStems(lane);
    }
  });
  tab.addEventListener('input', (e) => {
    if (e.target.dataset.act === 'name') { const l = activeLane(); if (l) l.name = e.target.value; }
    if (e.target.dataset.act === 'pitch') $('#cutEdit [data-role=pitch]').textContent = pitchLabel(+e.target.value);
  });
  tab.addEventListener('change', (e) => {
    const t = e.target;
    if (t.classList.contains('tgt-bpm')) { setTargetBpm(parseFloat(String(t.value).replace(',', '.'))); return; }
    if (!t.closest('#cutEdit')) return;
    const lane = activeLane();
    if (!lane) return;
    switch (t.dataset.act) {
      case 'name': lane.name = E.sanitizeName(t.value) || 'Loop'; t.value = lane.name; updateNames(); break;
      case 'bpm': {
        const v = parseFloat(String(t.value).replace(',', '.'));
        if (v >= 30 && v <= 300) setSrcBpm(lane, v); else t.value = srcOf(lane).bpm;
        break;
      }
      case 'src':
        lane.srcId = t.value;
        lane.start = clampStart(lane, lane.start);
        lane.result = null;
        render();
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
          lane.pitch = target.pitch;
          lane.start = clampStart(lane, target.start);
        }
        cleanupGroups();
        render();
        toast(target ? 'Synchron verbunden' : 'Verbindung gelöst');
        break;
      }
      case 'pitch': setPitch(lane, +t.value); break;
      case 'snap': C.snap = t.checked; break;
    }
  });
  tab.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.act === 'name') e.target.blur(); });
  $('#btnCutSelAll').onclick = () => {
    const all = C.lanes.every((l) => l.selected);
    for (const l of C.lanes) l.selected = !all;
    if (C.playing?.kind === 'mix') stop();
    renderList(); updateFooter();
  };
}

function setMetro(on) {
  C.metro = on;
  player.metroOn = on;
  $$('#tab-loop .metro-btn').forEach((b) => b.classList.toggle('on', on));
  try { localStorage.setItem('msm.metro', on ? '1' : '0'); } catch (e) { /* ignore */ }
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
      <label data-v="edit">${ic('scissors')}<span>Schneiden & bearbeiten<small>Ausschnitt, Tempo, Länge</small></span></label>
      <label data-v="next">${ic('copy')}<span>Nächster Abschnitt<small>Neue Spur mit ${lane.bars === 1 ? 'dem folgenden Takt' : `den folgenden ${lane.bars} Takten`}${lane.group ? ' (ganze Sync-Gruppe)' : ''}</small></span></label>
      ${srcOf(lane).stem ? '' : `<label data-v="stems">${ic('layers')}<span>Stems trennen<small>Vocals / Music aus diesem Ausschnitt</small></span></label>`}
      <label data-v="dup">${ic('copy')}<span>Spur duplizieren<small>Gleiche Datei, gleiche Stelle</small></span></label>
      ${lane.group ? `<label data-v="unsync">${ic('link')}<span>Synchronisierung lösen<small>Spur unabhängig schneiden</small></span></label>` : ''}
      <label data-v="del" style="color:var(--red)">${ic('trash')}<span>Spur entfernen</span></label>
    </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (res === 'edit') openEditor(lane.id);
  else if (res === 'next') nextSection(lane);
  else if (res === 'stems') askStems(lane);
  else if (res === 'dup') {
    const n = newLane(srcOf(lane), { start: lane.start, bars: lane.bars, pitch: lane.pitch });
    C.activeId = n.id;
    if (C.view === 'edit') render(); else { render(); flashRow(n.id); }
  } else if (res === 'unsync' && lane.group) { lane.group = null; cleanupGroups(); render(); }
  else if (res === 'del') {
    if (!(await confirmDialog('Spur entfernen?', `„${esc(lane.name)}“ wird aus dem Cutter entfernt.`, 'Entfernen', true))) return;
    stop();
    const i = C.lanes.indexOf(lane);
    C.lanes = C.lanes.filter((l) => l !== lane);
    C.sources = C.sources.filter((s) => C.lanes.some((l) => l.srcId === s.id));
    cleanupGroups();
    if (C.activeId === lane.id) C.activeId = (C.lanes[i] || C.lanes[i - 1])?.id ?? null;
    if (!C.lanes.length && C.view === 'edit') { if (histPushed) { histPushed = false; history.back(); } C.view = 'list'; }
    render();
  }
}

function flashRow(id) {
  requestAnimationFrame(() => { const r = rowEl(id); if (!r) return; r.scrollIntoView({ block: 'center', behavior: 'smooth' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1200); });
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
  }
  for (const l of lanes) {
    const start = l.start + regionLen(l);
    const n = newLane(srcOf(l), { group: newGroup, start, bars: l.bars, pitch: l.pitch });
    n.start = start;
    if (!first) first = n;
  }
  C.activeId = first.id;
  render();
  if (C.view === 'list') flashRow(first.id);
  toast(`${lanes.length > 1 ? `${lanes.length} synchrone Spuren` : 'Neue Spur'} für den nächsten Abschnitt (${barsTxt(lane.bars)})`);
}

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

/** Peaks einer Quelle für eine bestimmte Breite (pro Breite zwischengespeichert) */
function srcPeaks(src, w) {
  if (!src.peaksW) src.peaksW = new Map();
  let p = src.peaksW.get(w);
  if (!p) { p = computePeaks(src.mono, w); src.peaksW.set(w, p); }
  return p;
}

/** Übersicht der ganzen Datei mit markiertem Ausschnitt */
function paintOverview(g, w, h, l, { grid = true, dim = 0.28 } = {}) {
  const src = srcOf(l);
  const pk = srcPeaks(src, w);
  const bar = 4 * beatDur(src);
  if (grid) { g.fillStyle = 'rgba(255,255,255,0.06)'; if (src.dur / bar < w / 4) for (let t = src.firstBeat; t < src.dur; t += bar) g.fillRect(Math.round((t / src.dur) * w), 0, 1, h); }
  const xs = (l.start / src.dur) * w, xe = ((l.start + regionLen(l)) / src.dur) * w;
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    g.fillStyle = x >= xs && x <= xe ? l.color : `rgba(235,235,245,${dim})`;
    const y0 = mid - pk.maxs[x] * mid * 0.92, y1 = mid - pk.mins[x] * mid * 0.92;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
  g.fillStyle = hexA(l.color, 0.16);
  g.fillRect(xs, 0, Math.max(2, xe - xs), h);
}

function drawMini(l) {
  const cv = rowEl(l.id)?.querySelector('canvas.mini');
  if (!cv || !cv.clientWidth) return;
  const { w, h } = sizeCanvas(cv);
  const g = cv.getContext('2d');
  g.clearRect(0, 0, w, h);
  paintOverview(g, w, h, l, { grid: false, dim: 0.22 });
}

const caches = new Map(); // laneId → { ov, detail }

/** Spur neu zeichnen: Mini-Ansicht in der Liste + (falls offen) Editor-Ansichten */
function drawLane(l) {
  drawMini(l);
  const ed = edEl();
  if (!ed || ed.dataset.id !== l.id) { updateLaneMeta(l); return; }
  const src = srcOf(l);
  // ---- Übersicht
  const cv = ed.querySelector('canvas.ov');
  const { w, h } = sizeCanvas(cv);
  const ov = document.createElement('canvas'); ov.width = w; ov.height = h;
  paintOverview(ov.getContext('2d'), w, h, l);
  // ---- Detail
  const cd = ed.querySelector('canvas.detail');
  let detail = null;
  if (cd && cd.clientWidth > 0) {
    const s2 = sizeCanvas(cd);
    detail = document.createElement('canvas'); detail.width = s2.w; detail.height = s2.h;
    const g = detail.getContext('2d');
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
      // Grenze zwischen zwei Dateien (je 4 Takte)
      if (partCount(l) > 1 && k > 0 && k < l.bars * 4 && k % (PART_BARS * 4) === 0) {
        g.fillStyle = 'rgba(255,214,10,0.9)';
        g.fillRect(px - s2.dpr, 0, 2 * s2.dpr, s2.h);
        g.fillText(`Datei ${k / (PART_BARS * 4) + 1}`, px + 5 * s2.dpr, s2.h - 6 * s2.dpr);
      }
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
  const ed = edEl();
  const cache = caches.get(l.id);
  if (!ed || ed.dataset.id !== l.id || !cache) return;
  const src = srcOf(l);
  const cv = ed.querySelector('canvas.ov');
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(cache.ov, 0, 0);
  if (srcTime >= 0) { g.fillStyle = '#fff'; g.fillRect((srcTime / src.dur) * cv.width - 1, 0, 2, cv.height); }
  const cd = ed.querySelector('canvas.detail');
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
  const ed = edEl();
  const ov = ed.querySelector('canvas.ov');
  let drag = null;
  const tAt = (e) => { const r = ov.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * srcOf(l).dur; };
  ov.addEventListener('pointerdown', (e) => {
    ov.setPointerCapture(e.pointerId);
    const t = tAt(e);
    if (t >= l.start && t <= l.start + regionLen(l)) drag = { off: t - l.start };
    else { drag = { off: regionLen(l) / 2 }; setStart(l, t - drag.off); }
  });
  ov.addEventListener('pointermove', (e) => { if (drag) setStart(l, tAt(e) - drag.off); });
  const endO = () => { if (drag) { drag = null; if (C.playing?.kind === 'orig') playOrig(l); } };
  ov.addEventListener('pointerup', endO);
  ov.addEventListener('pointercancel', endO);

  const cd = ed.querySelector('canvas.detail');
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

// ---------------------------------------------------------------- Wiedergabe
function setPlayingUI() {
  const k = C.playing?.kind;
  for (const l of C.lanes) {
    const on = !!C.playing?.ids.includes(l.id) && k !== 'orig';
    const pb = rowEl(l.id)?.querySelector('[data-act=play]');
    if (pb) { pb.classList.toggle('playing', on); pb.innerHTML = ic(on && k === 'result' ? 'stop' : 'play'); }
    rowEl(l.id)?.classList.toggle('is-playing', !!C.playing?.ids.includes(l.id));
  }
  const ed = edEl();
  if (ed) {
    const id = ed.dataset.id;
    const res = k === 'result' && C.playing.ids[0] === id;
    const org = k === 'orig' && C.playing.ids[0] === id;
    const pb = ed.querySelector('[data-act=play]'), ob = ed.querySelector('[data-act=orig]');
    pb.innerHTML = `${ic(res ? 'stop' : 'play')}<span>Ergebnis</span>`; pb.classList.toggle('playing', res);
    ob.innerHTML = `${ic(org ? 'stop' : 'play')}<span>Original</span>`; ob.classList.toggle('playing', org);
  }
  const mix = k === 'mix';
  $('#btnPlayMix').classList.toggle('playing', mix);
  $('#btnPlayMix').innerHTML = ic(mix ? 'stop' : 'play');
}

function stop() {
  clearTimeout(replayT); replayT = 0;
  player.stop();
  C.playing = null;
  setPlayingUI();
  $$('#tab-loop .beat-dots i').forEach((d) => d.classList.remove('on', 'first'));
}

function startPlayer(kind, lanes, items, bpm, beats) {
  clearTimeout(replayT); replayT = 0;
  stopSample();
  player.metroOn = C.metro;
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
  const ed = edEl();
  if (!ed) return;
  const l = laneById(ed.dataset.id);
  if (!l) return;
  const playing = C.playing && C.playing.ids.includes(l.id);
  if (!playing || elapsed < 0) { blit(l, -1); return; }
  const len = C.playing.kind === 'orig' ? regionLen(l) : outLenOf(l);
  const frac = (elapsed % len) / len;
  blit(l, l.start + frac * regionLen(l));
}

// ---------------------------------------------------------------- Stretching & Wiedergabe
function paramsKey(l) {
  const src = srcOf(l);
  return JSON.stringify([l.srcId, l.start, l.bars, src.bpm, C.targetBpm, C.mode, +$('#xfMs').value, $('#optNorm').checked, l.pitch]);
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
        crossfadeMs: +$('#xfMs').value, mono: true, doNormalize: $('#optNorm').checked, pitch: l.pitch,
      });
      l.resultKey = paramsKey(l);
      l.resultRate = src.rate;
      l.resultBuf = null;
    }
  });
}


// ---------------------------------------------------------------- Ausgabe
const catOptions = (sel = E.CAT.Loop) => E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${c.name}</option>`).join('');
const newLibWarn = () => (!lib.loaded ? '<div class="warn">Es ist noch keine e2sSample.all geöffnet – es wird eine neue, leere Bibliothek angelegt. Besser vorher im Tab „Bibliothek“ deine Datei öffnen.</div>' : '');

/**
 * Ausgabe-Dateien einer Spur (nach ensureResults): bis 4 Takte eine Datei, bei 8/16 Takten je 4 Takte.
 * Alle Teile stammen aus EINEM durchgehenden Stretch – an den Übergängen der Pattern-Kette gibt es keinen Bruch.
 */
function laneOutputs(l) {
  const n = partCount(l), len = l.result[0].length;
  if (n === 1) return [{ lane: l, idx: 0, count: 1, pcm: l.result, rate: l.resultRate }];
  return Array.from({ length: n }, (_, k) => {
    const a = Math.round((k * len) / n), b = Math.round(((k + 1) * len) / n);
    return { lane: l, idx: k, count: n, pcm: l.result.map((c) => c.slice(a, b)), rate: l.resultRate };
  });
}
/** Name einer Ausgabe-Datei (max. 16 Zeichen): bei Teilen „Name 1“, „Name 2“ … */
function outName(name, idx, count) {
  const base = E.sanitizeName(name) || 'Loop';
  if (count === 1) return base;
  const suf = ' ' + (idx + 1);
  return base.slice(0, 16 - suf.length).trim() + suf;
}
const itemBytes = (it, pitch) => { const b = it.pcm[0].length * 2 * it.pcm.length; return pitch ? P.pitchedBytes(b, pitch, it.pcm.length) : b; };

function makeSample(it, name, osc, opts) {
  const s = E.createSample({
    pcm: floatChannelsToInt16(it.pcm), rate: it.rate, channels: it.pcm.length, name, osc,
    category: opts.cat, loop: opts.loop, plus12db: opts.gain,
  });
  return opts.pitch ? P.pitchUpSample(s, opts.pitch, { suffix: opts.suffix }) : s;
}

/** Speicher prüfen, bevor übernommen wird (items = Ausgabe-Dateien mit .name). true = passt. */
async function checkFits(items, slots, opts) {
  const need = items.reduce((a, it) => a + itemBytes(it, opts.pitch), 0);
  const free = P.freeBytes(lib.samples, slots);
  if (need <= free) return true;
  const names = items.map((it) => ({ name: it.name, bytes: itemBytes(it, opts.pitch) }));
  const octave = items.reduce((a, it) => a + itemBytes(it, 12), 0);
  const canOct = (opts.pitch || 0) < 12 && octave <= free;
  const go = await modal({
    title: items.length > 1 ? 'Samples sind zu groß für den Speicher' : 'Sample ist zu groß für den Speicher',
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
  if (partCount(lane) > 1) return bulkToAll([lane]); // mehrere Dateien → Dialog mit Namen & Slots je Datei
  await ensureResults([lane]);
  const item = laneOutputs(lane)[0];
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
        const need = itemBytes(item, pitch), free = P.freeBytes(lib.samples, [v]);
        $('#taMem', b).innerHTML = `Braucht ${P.fmtSec1(E.bytesToSec(need))} · ${need <= free ? `danach ${P.fmtSec1(E.bytesToSec(free - need))} frei` : `<span style="color:var(--red)">nur ${P.fmtSec1(E.bytesToSec(free))} frei – zu groß!</span>`}`;
      };
      $('#taSlot', b).oninput = upd; $('#taPitch', b).onchange = upd; upd();
    },
  });
  if (!opts) return;
  lane.name = E.sanitizeName(opts.name);
  const inp = $(`#cutEdit .ed-main[data-id="${lane.id}"] .lane-name`); if (inp) inp.value = lane.name;
  updateNames();
  item.name = lane.name;
  if (!(await checkFits([item], [opts.slot], opts))) return;
  let s;
  await busy(opts.pitch ? 'Pitche…' : 'Übernehme…', async () => { s = makeSample(item, lane.name, opts.slot, opts); });
  addSampleObjects([s]);
  await afterTransfer(`„${esc(s.name)}“ liegt jetzt auf Slot ${opts.slot}.${pitchNote(opts)}`);
}

async function bulkToAll(only) {
  const lanes = Array.isArray(only) ? only : C.lanes.filter((l) => l.selected);
  if (!lanes.length) return;
  await ensureResults(lanes);
  const items = lanes.flatMap(laneOutputs);
  const multi = items.length > lanes.length;
  const startDef = O.firstFreeSlot(lib.samples) ?? 501;
  const opts = await modal({
    title: multi && lanes.length === 1 ? `${items.length} Dateien à ${PART_BARS} Takte übernehmen` : `${items.length} Sample${items.length > 1 ? 's' : ''} übernehmen`,
    html: `${newLibWarn()}
      ${multi ? `<p class="small muted" style="margin:0 4px 12px">${barsTxt(Math.max(...lanes.map((l) => l.bars)))} werden in Dateien à ${PART_BARS} Takte geteilt – jede auf ein Pattern deiner Kette (z. B. Blechtribe Sync Group), in dieser Reihenfolge.</p>` : ''}
      <div class="form-row"><label>Namen</label>
        <div class="group" style="background:var(--bg3)">${items.map((it, i) => `<div class="cell" style="padding:6px 12px"><span class="lane-dot" style="--lane:${it.lane.color}"></span><input type="text" data-i="${i}" class="bulk-name" maxlength="16" value="${esc(outName(it.lane.name, it.idx, it.count))}" style="background:transparent;padding:8px 4px">${it.count > 1 ? `<span class="muted small" style="white-space:nowrap">Takt ${it.idx * PART_BARS + 1}–${(it.idx + 1) * PART_BARS}</span>` : ''}</div>`).join('')}</div>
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
        const slots = O.freeSlots(lib.samples, +$('#bkSlot', b).value || 501, items.length);
        const names = $$('.bulk-name', b).map((x) => E.sanitizeName(x.value));
        $('#bkPrev', b).innerHTML = items.map((it, i) => `<div><span>${slots[i] ?? '–'}</span><span class="dim">${esc(names[i])}</span></div>`).join('')
          + (slots.length < items.length ? '<div class="dim">Nicht genug freie Slots!</div>' : '');
        const pitch = +$('#bkPitch', b).value;
        $('#bkSufRow', b).hidden = !pitch;
        const need = items.reduce((a, it) => a + itemBytes(it, pitch), 0), free = P.freeBytes(lib.samples);
        $('#bkMem', b).innerHTML = `Braucht ${P.fmtSec1(E.bytesToSec(need))} · ${need <= free ? `danach ${P.fmtSec1(E.bytesToSec(free - need))} frei` : `<span style="color:var(--red)">nur ${P.fmtSec1(E.bytesToSec(free))} frei – zu groß!</span>`}`;
      };
      $('#bkSlot', b).oninput = upd; $('#bkPitch', b).onchange = upd;
      $$('.bulk-name', b).forEach((x) => { x.oninput = upd; });
      upd();
    },
  });
  if (!opts) return;
  const slots = O.freeSlots(lib.samples, opts.slot || 501, items.length);
  if (slots.length < items.length) { alertDialog('Nicht genug Platz', 'Ab diesem Slot gibt es nicht genug freie Slots.'); return; }
  items.forEach((it, i) => { it.name = opts.names[i]; if (it.count === 1) it.lane.name = opts.names[i]; });
  if (!(await checkFits(items, slots, opts))) return;
  let samples;
  await busy(opts.pitch ? 'Pitche…' : 'Übernehme…', async () => { samples = items.map((it, i) => makeSample(it, it.name, slots[i], opts)); });
  addSampleObjects(samples);
  render();
  await afterTransfer(`${samples.length} Sample${samples.length > 1 ? "s" : ""} auf Slot ${slots[0]}${samples.length > 1 ? '–' + slots[slots.length - 1] : ''} übernommen.${pitchNote(opts)}`);
}

/** Für den Sample Hub: Spuren-Übersicht und fertige Samples (gestretcht, als Loop) */
export function cutterLanes() {
  return C.lanes.map((l) => ({ id: l.id, name: E.sanitizeName(l.name), bars: l.bars, selected: !!l.selected, sub: `${C.targetBpm} BPM` }));
}
export async function lanesToSamples(ids) {
  const lanes = ids.map((id) => C.lanes.find((l) => l.id === id)).filter(Boolean);
  await ensureResults(lanes);
  return lanes.flatMap(laneOutputs).map((it, i) => makeSample(it, outName(it.lane.name, it.idx, it.count), 501 + i, { cat: E.CAT.Loop, loop: true }));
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
  const items = lanes.flatMap(laneOutputs);
  const safe = (t) => (E.sanitizeName(t) || 'loop').replace(/[^\w\- ]+/g, '_').trim();
  const fname = (it) => `${safe(it.lane.name)}${it.count > 1 ? `_${it.idx + 1}von${it.count}` : ''}_${Math.round(C.targetBpm)}bpm.wav`;
  if (items.length === 1) { await saveFile(encodeWav(items[0].pcm, items[0].rate), fname(items[0]), 'audio/wav'); return; }
  let zip;
  await busy('Packe ZIP…', async () => {
    const used = new Set();
    zip = makeZip(items.map((it) => {
      let n = fname(it); let k = 2;
      while (used.has(n)) n = n.replace(/(_\d+)?\.wav$/, `_${k++}.wav`);
      used.add(n);
      return { name: n, data: encodeWav(it.pcm, it.rate) };
    }));
  });
  const zipName = lanes.length === 1 ? `${safe(lanes[0].name)}_${lanes[0].bars}takte_${Math.round(C.targetBpm)}bpm.zip` : `melodie-cuts_${Math.round(C.targetBpm)}bpm.zip`;
  await saveFile(zip, zipName, 'application/zip');
}

async function bulkWav() {
  const lanes = C.lanes.filter((l) => l.selected);
  if (lanes.length) await laneWav(lanes);
}


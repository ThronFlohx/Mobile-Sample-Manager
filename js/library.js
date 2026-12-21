// library.js — Tab "Bibliothek": Anzeige & Bearbeitung der e2sSample.all
import * as E from './e2s.js';
import * as O from './ops.js';
import { trailingSilenceCut, cutInt16, computePeaks, floatChannelsToInt16, mixToMono, normalize, encodeWavInt16 } from './dsp.js';
import { lib, commit, patternOut, loadLibrary, onChange, undo, redo, canUndo, canRedo, setHandle } from './state.js';
import * as PT from './pattern.js';
import { $, $$, esc, fmtSec, fmtMB, toast, busy, setBusyText, modal, confirmDialog, alertDialog, ic, switchRow } from './ui.js';
import { playSample, stopSample, isPlaying, decodeAudioFile, conversionLabel } from './audio.js';
import { saveFile, canShareFiles, makeZip } from './store.js';
import * as P from './pitch.js';

const sel = new Set();
let anchorUid = null;
let addStartSlot = null;

const catName = (id) => E.CATEGORIES[id] ?? 'User';
const sampleByUid = (uid) => lib.samples.find((s) => s.uid === uid);
const selectedSamples = () => lib.samples.filter((s) => sel.has(s.uid));

export function initLibrary() {
  $('#btnOpen').onclick = pickAllFile;
  $('#btnOpen2').onclick = pickAllFile;
  $('#fileAll').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { setHandle('all', null); openFile(f); } };
  $('#btnNew').onclick = newLibrary;
  $('#btnNew2').onclick = newLibrary;
  $('#btnAdd').onclick = () => { addStartSlot = null; $('#fileAudio').click(); };
  $('#fileAudio').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) addFiles(fs, addStartSlot); };
  $('#btnExport').onclick = exportAll;
  $('#btnUndo').onclick = () => { const l = undo(); if (l != null) toast('Rückgängig: ' + (l || 'Änderung')); };
  $('#btnRedo').onclick = () => { const l = redo(); if (l != null) toast('Wiederholt: ' + (l || 'Änderung')); };
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || !$('#modal').hidden) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? $('#btnRedo').click() : $('#btnUndo').click(); }
    if (e.key === 'Delete' && sel.size && $('#tab-lib').classList.contains('active')) doAction('delete');
  });
  $('#search').oninput = render;
  $$('#viewSeg button').forEach((b) => {
    b.onclick = () => {
      $$('#viewSeg button').forEach((x) => x.classList.toggle('on', x === b));
      $('#showEmpty').checked = b.dataset.view === 'all';
      render();
    };
  });
  $('#btnSelectAll').onclick = () => {
    const vis = visibleSamples();
    const all = vis.length && vis.every((s) => sel.has(s.uid));
    if (all) vis.forEach((s) => sel.delete(s.uid)); else vis.forEach((s) => sel.add(s.uid));
    render();
  };
  $('#btnSelNone').onclick = () => { sel.clear(); render(); };
  $$('#selBar [data-act]').forEach((b) => { b.onclick = () => doAction(b.dataset.act); });
  initListEvents();
  onChange(render);
  render();
}

// ---------------------------------------------------------------- Laden / Neu / Export
/** .all wählen – am Computer (File System Access) mit Handle, damit „Speichern“ die Datei überschreiben kann */
async function pickAllFile() {
  if (window.showOpenFilePicker && !matchMedia('(pointer: coarse)').matches) {
    try {
      const [h] = await window.showOpenFilePicker({ types: [{ description: 'Electribe Sample-Datei', accept: { 'application/octet-stream': ['.all'] } }] });
      const f = await h.getFile();
      if (await openFile(f)) setHandle('all', h);
      return;
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  $('#fileAll').click();
}

export async function openFile(file) {
  if (lib.loaded && lib.dirty && !(await confirmDialog('Andere Datei öffnen?', 'Ungespeicherte Änderungen gehen verloren. Tipp: vorher „Speichern“.', 'Öffnen'))) return false;
  try {
    await busy('Lese ' + file.name + ' …', async () => {
      const buf = await file.arrayBuffer();
      const { samples, errors } = E.parseAll(buf);
      // Eine bereits geladene Pattern-Datei bleibt erhalten und wird neu verknüpft
      const pat = lib.pat;
      let links = {};
      if (pat) { const d = PT.detectOffset(pat, samples); pat.offset = d.offset; pat.check = d; links = PT.linkRefs(pat, d.offset, samples); }
      loadLibrary({ samples, fileName: file.name, fmtTpl: E.fmtTemplateFrom(samples), dirty: true, pat, patLinks: links });
      sel.clear();
      toast(samples.length + ' Samples geladen' + (errors ? ` (${errors} fehlerhaft übersprungen)` : ''));
    });
    return true;
  } catch (err) {
    alertDialog('Datei konnte nicht gelesen werden', esc(err.message || String(err)));
    return false;
  }
}

async function newLibrary() {
  const ok = await confirmDialog('Neue leere Bibliothek',
    `<div class="warn">Beim Import am Electribe ersetzt eine .all-Datei <b>alle</b> Samples auf dem Gerät. Eine neue, leere Bibliothek enthält nur die Samples, die du hier hinzufügst.</div>
     Tipp: Meist ist es besser, die exportierte e2sSample.all vom Gerät zu öffnen und zu ergänzen.`, 'Leer anlegen');
  if (!ok) return;
  loadLibrary({ samples: [], fileName: 'e2sSample.all (neu)', fmtTpl: null, dirty: true });
  setHandle('all', null);
  sel.clear();
}

export function ensureLibrary() {
  if (!lib.loaded) loadLibrary({ samples: [], fileName: 'e2sSample.all (neu)', fmtTpl: null });
}

async function exportAll() {
  const total = lib.samples.reduce((a, s) => a + E.sampleBytes(s), 0);
  if (total > E.MAX_DATA_SIZE) {
    const go = await confirmDialog('Speicher überschritten',
      `Die Samples belegen ${fmtSec1(E.bytesToSec(total))} (${fmtMB(total)}), der Electribe akzeptiert max. ${Math.floor(E.MAX_SECONDS)} s (${fmtMB(E.MAX_DATA_SIZE)}). Der Import am Gerät wird vermutlich fehlschlagen.<br><br>Tipp: „Stille kürzen“ oder Samples löschen.`, 'Trotzdem exportieren', true);
    if (!go) return;
  }
  let bytes, pbytes = null, pinfo = null;
  await busy('Baue e2sSample.all …', async () => {
    bytes = E.buildAll(lib.samples, lib.fmtTpl);
    if (lib.pat) { pinfo = patternOut(); pbytes = pinfo.bytes; }
  });
  const share = canShareFiles();
  const opts = await modal({
    title: 'Exportieren',
    html: `<p>e2sSample.all · ${fmtMB(bytes.length)} · ${lib.samples.length} Samples</p>
      ${lib.pat ? `<div class="form-row">${switchRow('exPat', `Pattern-Datei mit exportieren (${pinfo.changed} Verweise angepasst${pinfo.pitched ? `, ${pinfo.pitched}× Pitch −48` : ''})`, true)}</div>` : ''}
      <p class="muted small">Auf dem Handy: „Teilen“ → „In Dateien sichern“ (iOS) bzw. Speicherort wählen. Auf der SD-Karte muss die Datei genau <b>e2sSample.all</b> heißen${lib.pat ? `, die Pattern-Datei <b>${esc(patFileName())}</b>` : ''}.</p>`,
    buttons: share
      ? [{ label: 'Herunterladen', value: (b) => ({ mode: 'download', pat: !!$('#exPat', b)?.checked }) }, { label: 'Teilen / Sichern…', cls: 'primary', value: (b) => ({ mode: 'share', pat: !!$('#exPat', b)?.checked }) }]
      : [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'Herunterladen', cls: 'primary', value: (b) => ({ mode: 'download', pat: !!$('#exPat', b)?.checked }) }],
  });
  if (!opts) return;
  const files = [{ bytes, name: 'e2sSample.all' }];
  if (opts.pat && pbytes) files.push({ bytes: pbytes, name: patFileName() });
  const res = await saveFiles(files, opts.mode === 'share');
  if (res !== 'aborted') toast(files.length > 1 ? 'Exportiert (.all + Patterns)' : 'Exportiert');
}

export const patFileName = () => (lib.pat && lib.pat.name ? lib.pat.name.replace(/\s*\(\d+\)(?=\.)/, '') : 'e2sSample.e2sallpat');

/** Eine oder mehrere Dateien sichern (Teilen-Menü, sonst Download) */
async function saveFiles(files, preferShare) {
  if (files.length === 1) return saveFile(files[0].bytes, files[0].name, 'application/octet-stream', { preferShare });
  if (preferShare) {
    try {
      const fs = files.map((f) => new File([f.bytes], f.name, { type: 'application/octet-stream' }));
      if (navigator.canShare && navigator.canShare({ files: fs })) { await navigator.share({ files: fs }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'aborted'; }
  }
  for (const f of files) { await saveFile(f.bytes, f.name, 'application/octet-stream', { preferShare: false }); await new Promise((r) => setTimeout(r, 400)); }
  return 'downloaded';
}


// ---------------------------------------------------------------- Samples hinzufügen
export async function addFiles(files, startSlot) {
  ensureLibrary();
  const free = O.countFreeSlots(lib.samples);
  if (!free) return alertDialog('Kein Platz', 'Alle Slots sind belegt.');
  const memFree = P.freeBytes(lib.samples);
  if (memFree < E.SEC_BYTES * 0.05) {
    return alertDialog('Sample ist zu groß für den Speicher',
      `<p>Der Speicher der e2sSample.all ist voll (${Math.floor(E.MAX_SECONDS)} s belegt).</p><p class="muted small">Lösche Samples oder verkleinere sie mit „Speicher halbieren“ (1 Oktave höher, am Electribe Pitch −48) bzw. „Stille kürzen“.</p>`);
  }
  const start = startSlot ?? O.firstFreeSlot(lib.samples);
  const catOpts = `<option value="auto">Automatisch (aus Dateiname)</option>` + E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  const opts = await modal({
    title: files.length === 1 ? '1 Sample hinzufügen' : files.length + ' Samples hinzufügen',
    html: `
      <div class="form-row"><label>Ab Slot (nächste freie Slots werden genutzt)</label><input type="number" id="addSlot" value="${start}" min="19" max="999"></div>
      <div class="form-row"><label>Kategorie</label><select id="addCat">${catOpts}</select></div>
      <div class="form-row">${switchRow('addNorm', 'Normalisieren')}</div>
      <div class="form-row">${switchRow('addTrim', 'Stille am Ende kürzen', true)}</div>
      <div class="form-row">${switchRow('addLoop', 'Als Loop abspielen')}</div>
      <div class="form-row"><label>Speicher halbieren (1 Oktave hoch)</label>${P.pitchSelectHtml('addPitch', 0)}</div>
      <div class="form-row" id="addSufRow" hidden>${switchRow('addSuf', 'Hinweis „-48“ an Namen hängen', true)}</div>
      <div class="muted small" style="margin:0 4px">Alle Dateien werden automatisch ins Electribe-Format umgewandelt: <b>Mono · 48 kHz · 16 Bit</b>. ${free} Slots · ${P.fmtSec1(E.bytesToSec(memFree))} Speicher frei.</div>`,
    onOpen: (b) => { const u = () => { $('#addSufRow', b).hidden = !+$('#addPitch', b).value; }; $('#addPitch', b).onchange = u; u(); },
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Hinzufügen', cls: 'primary',
      value: (b) => ({ slot: +$('#addSlot', b).value, cat: $('#addCat', b).value, norm: $('#addNorm', b).checked, trim: $('#addTrim', b).checked, loop: $('#addLoop', b).checked, pitch: +$('#addPitch', b).value, suffix: $('#addSuf', b).checked }),
    }],
  });
  if (!opts) return;
  const slots = O.freeSlots(lib.samples, opts.slot || start, files.length);
  const added = [];
  const failed = [];
  const converted = [];
  const tooBig = [];     // { raw (ungepitcht), name, bytes }
  let used = E.totalBytes(lib.samples);
  let slotIdx = 0;
  await busy('Importiere…', async () => {
    for (let i = 0; i < files.length && slotIdx < slots.length; i++) {
      const f = files[i];
      setBusyText(`Importiere ${i + 1}/${files.length}: ${f.name}`);
      try {
        const dec = await decodeAudioFile(f); // → Mono · 48 kHz
        let chs = dec.channels;
        if (dec.info.converted) converted.push(`${f.name}: ${conversionLabel(dec.info)}`);
        if (opts.norm) chs = normalize(chs);
        let pcm = floatChannelsToInt16(chs);
        if (opts.trim) {
          const cut = trailingSilenceCut(pcm, chs.length, dec.rate);
          if (!cut.silent && cut.newFrames < cut.frames) pcm = cutInt16(pcm, chs.length, cut.newFrames, dec.rate);
        }
        const base = f.name.replace(/\.[^.]+$/, '');
        const category = opts.cat === 'auto' ? O.guessCategory(base, E.CAT) : +opts.cat;
        const raw = E.createSample({ pcm, rate: dec.rate, channels: chs.length, name: base, osc: slots[slotIdx], category, loop: opts.loop });
        if (opts.pitch) setBusyText(`Pitche ${f.name} eine Oktave höher…`);
        const s = opts.pitch ? P.pitchUpSample(raw, opts.pitch, { suffix: opts.suffix }) : raw;
        const bytes = E.sampleBytes(s);
        if (used + bytes > E.MAX_DATA_SIZE) { tooBig.push({ raw, name: s.name, bytes }); continue; }
        used += bytes;
        slotIdx++;
        added.push(s);
      } catch (err) {
        failed.push(f.name);
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  });
  if (added.length) {
    commit([...lib.samples, ...added], added.length + ' Samples hinzugefügt');
    sel.clear(); added.forEach((s) => sel.add(s.uid));
    render();
    scrollToUid(added[0].uid);
  }
  const skipped = files.length - added.length - failed.length - tooBig.length;
  let msg = `${added.length} hinzugefügt`;
  if (failed.length) msg += `, ${failed.length} fehlgeschlagen`;
  if (tooBig.length) msg += `, ${tooBig.length} zu groß für den Speicher`;
  if (skipped > 0) msg += `, ${skipped} ohne freien Slot`;
  if (converted.length) msg += ` · ${converted.length} in Mono 48 kHz umgewandelt`;
  if (opts.pitch && added.length) msg += ' · Pitch am Electribe: −48';
  if (tooBig.length) return handleTooBig(tooBig, opts, failed);
  if (failed.length) alertDialog('Import', esc(msg) + '<br><br><span class="muted small">Nicht lesbar: ' + esc(failed.join(', ')) + '</span>');
  else toast(msg, 3200);
}

/** Fehlermeldung „Sample ist zu groß für den Speicher“ – mit Angebot, eine Oktave höher einzufügen. */
async function handleTooBig(tooBig, opts, failed = []) {
  const need = tooBig.reduce((a, x) => a + x.bytes, 0);
  const free = P.freeBytes(lib.samples);
  const canOctave = (opts.pitch || 0) < 12;
  const octBytes = tooBig.reduce((a, x) => a + P.pitchedBytes(E.sampleBytes(x.raw), 12, x.raw.channels), 0);
  const html = P.tooBigHtml({ need, free, names: tooBig, esc, hintPitch: false })
    + (canOctave ? `<p class="small">Eine Oktave höher (Pitch −48) bräuchte ${octBytes <= free ? 'nur' : 'immer noch'} <b>${P.fmtSec1(E.bytesToSec(octBytes))}</b>.</p>` : '')
    + (failed.length ? `<p class="muted small">Nicht lesbar: ${esc(failed.join(', '))}</p>` : '');
  const buttons = [{ label: 'OK', value: false, cls: canOctave ? 'ghost' : 'primary' }];
  if (canOctave) buttons.push({ label: 'Oktave höher einfügen', value: true, cls: 'primary' });
  const go = await modal({ title: tooBig.length > 1 ? 'Samples sind zu groß für den Speicher' : 'Sample ist zu groß für den Speicher', html, buttons });
  if (!go) return;
  const added = [], still = [];
  let used = E.totalBytes(lib.samples);
  await busy('Pitche um eine Oktave…', async () => {
    const slots = O.freeSlots(lib.samples, tooBig[0].raw.osc, tooBig.length);
    let k = 0;
    for (const x of tooBig) {
      if (k >= slots.length) break;
      const s = P.pitchUpSample({ ...x.raw, osc: slots[k] }, 12, { suffix: opts.suffix !== false });
      const bytes = E.sampleBytes(s);
      if (used + bytes > E.MAX_DATA_SIZE) { still.push({ raw: x.raw, name: s.name, bytes }); continue; }
      used += bytes; k++; added.push(s);
      await new Promise((r) => setTimeout(r, 0));
    }
  });
  if (added.length) {
    commit([...lib.samples, ...added], `${added.length} Samples hinzugefügt (−48)`);
    sel.clear(); added.forEach((s) => sel.add(s.uid));
    render();
    scrollToUid(added[0].uid);
    toast(`${added.length} eine Oktave höher hinzugefügt · am Electribe Pitch −48 einstellen`, 4000);
  }
  if (still.length) handleTooBig(still, { ...opts, pitch: 12 });
}

/** Wird von der Loop-Werkstatt genutzt */
export function addSampleObject(sample) {
  ensureLibrary();
  const existing = lib.samples.find((s) => s.osc === sample.osc);
  const rest = lib.samples.filter((s) => s.osc !== sample.osc);
  commit([...rest, sample], existing ? `Slot ${sample.osc} ersetzt` : `Sample auf Slot ${sample.osc}`);
  sel.clear(); sel.add(sample.uid);
  render();
}

/** Mehrere Samples auf einmal übernehmen (Melodie-Cutter). Belegte Ziel-Slots werden ersetzt. */
export function addSampleObjects(samples) {
  ensureLibrary();
  const oscs = new Set(samples.map((s) => s.osc));
  commit([...lib.samples.filter((s) => !oscs.has(s.osc)), ...samples], `${samples.length} Samples übernommen`);
  sel.clear(); samples.forEach((s) => sel.add(s.uid));
  render();
}

/**
 * Fremde Samples einfügen (zweite .all, Teilen-Empfang). Mit Speicherprüfung.
 * at = Ziel-Slot → dort einfügen und Platz machen; sonst nächste freie Slots.
 */
export async function insertSamples(list, { at = null, label, exact = false, slots: wanted = null } = {}) {
  ensureLibrary();
  if (!list.length) return false;
  const need = list.reduce((a, s) => a + E.sampleBytes(s), 0);
  const free = P.freeBytes(lib.samples);
  if (need > free) {
    await alertDialog(list.length > 1 ? 'Samples sind zu groß für den Speicher' : 'Sample ist zu groß für den Speicher',
      P.tooBigHtml({ need, free, names: list.map((s) => ({ name: s.name, bytes: E.sampleBytes(s) })), esc }));
    return false;
  }
  const used = new Set(lib.samples.map((s) => s.osc));
  const own = exact && at == null && new Set(list.map((s) => s.osc)).size === list.length && list.every((s) => E.isUserSlot(s.osc) && !used.has(s.osc));
  // slots: genau diese (freien) Ziel-Slots verwenden, z. B. für ein Pattern aus dem Sample Hub
  const exactOk = wanted && wanted.length === list.length && new Set(wanted).size === wanted.length && wanted.every((o) => E.isUserSlot(o) && !used.has(o));
  const slots = exactOk ? wanted : own ? list.map((s) => s.osc) : O.freeSlots(lib.samples, at ?? O.firstFreeSlot(lib.samples) ?? 501, list.length);
  const fallback = slots.length < list.length ? O.freeSlots(lib.samples, 19, list.length) : slots;
  if (fallback.length < list.length) { await alertDialog('Kein Platz', 'Es gibt nicht genug freie Slots.'); return false; }
  const fresh = list.map((s, i) => ({ ...s, uid: E.newUid(), osc: fallback[i] }));
  let next = [...lib.samples, ...fresh];
  if (at != null) {
    try { next = O.smartMove(next, new Set(fresh.map((s) => s.uid)), at); } catch (e) { /* dann eben auf freie Slots */ }
  }
  commit(next, label || `${fresh.length} Sample${fresh.length > 1 ? 's' : ''} eingefügt`);
  sel.clear(); fresh.forEach((s) => sel.add(s.uid));
  render();
  const first = lib.samples.find((s) => s.uid === fresh[0].uid);
  if (first) requestAnimationFrame(() => scrollToUid(first.uid));
  return lib.samples.filter((s) => sel.has(s.uid));
}

export const getSelected = () => selectedSamples();
export const selectUids = (uids) => { sel.clear(); uids.forEach((u) => sel.add(u)); render(); if (uids.length) requestAnimationFrame(() => scrollToUid(uids[0])); };
export const clearSelection = () => { sel.clear(); render(); };

// ---------------------------------------------------------------- Rendering
// Werks-Slots (unter 501) sind standardmäßig eingeklappt
const FACTORY_END = 500;
const isFactory = (osc) => osc <= FACTORY_END;
let showFactory = localStorage.getItem('showFactory') === '1';
function setShowFactory(on) { showFactory = on; try { localStorage.setItem('showFactory', on ? '1' : '0'); } catch (e) { /* ignore */ } }

function visibleSamples() {
  const q = $('#search').value.trim().toLowerCase();
  if (!q) return showFactory ? lib.samples : lib.samples.filter((s) => !isFactory(s.osc));
  return lib.samples.filter((s) => s.name.toLowerCase().includes(q) || String(s.osc) === q || catName(s.category).toLowerCase().includes(q));
}

function renderHeader() {
  const count = lib.samples.length;
  if ($('#tab-lib').classList.contains('active')) $('#fileLabel').textContent = lib.loaded ? `${lib.fileName} · ${count} Samples${lib.pat ? ' · Patterns' : ''}${lib.dirty ? ' · nicht gespeichert' : ''}` : 'Keine Datei geladen';
  $('#btnSave').disabled = !lib.loaded;
  $('#btnSave').classList.toggle('dirty', lib.loaded && lib.dirty);
  $('#btnUndo').disabled = !canUndo();
  $('#btnRedo').disabled = !canRedo();
}

const peakCache = new WeakMap();
let observer = null;
function drawThumb(cv) {
  const s = sampleByUid(cv.dataset.uid);
  if (!s) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth || 80, h = cv.clientHeight || 30;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  let pk = peakCache.get(s.pcm);
  if (!pk || pk.mins.length !== cv.width) { pk = computePeaks(s.pcm, cv.width, s.channels); peakCache.set(s.pcm, pk); }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = s.plus12db ? '#ff9f0a' : 'rgba(235,235,245,0.55)';
  const mid = cv.height / 2;
  // Für die Vorschau auf den lautesten Punkt normalisieren (max. ×8), sonst sind leise Samples nur ein Strich
  let peak = 0;
  for (let x = 0; x < cv.width; x++) peak = Math.max(peak, -pk.mins[x], pk.maxs[x]);
  const amp = Math.min(8, 0.95 / Math.max(peak * (s.plus12db ? 4 : 1), 1e-4)) * (s.plus12db ? 4 : 1);
  for (let x = 0; x < cv.width; x++) {
    const a = Math.max(-1, pk.mins[x] * amp), b = Math.min(1, pk.maxs[x] * amp);
    const y0 = mid - b * mid, y1 = mid - a * mid;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
}

function rowHtml(s) {
  const dur = E.sampleDuration(s);
  const badges = (s.plus12db ? '<span class="badge gain">+12dB</span>' : '') + (!s.oneShot ? '<span class="badge loop">LOOP</span>' : '') + (s.channels === 2 ? '<span class="badge st">ST</span>' : '') + (P.pitchSemisOf(s) && !/\s-\d+$/.test(s.name) ? `<span class="badge pitch" title="Am Electribe Pitch −48 einstellen">−48</span>` : '');
  return `<li class="row${sel.has(s.uid) ? ' sel' : ''}" data-uid="${s.uid}" data-osc="${s.osc}">
    <span class="slot">${s.osc}</span>
    <button class="play${isPlaying(s.uid) ? ' playing' : ''}" aria-label="Abspielen">${ic(isPlaying(s.uid) ? 'stop' : 'play')}</button>
    <div class="meta"><div class="name">${esc(s.name || '(ohne Name)')}</div>
      <div class="sub">${badges}${fmtSec(dur)} · ${catName(s.category)}${s.rate !== 48000 ? ` · ${(s.rate / 1000).toFixed(1).replace('.', ',')} kHz` : ''}</div></div>
    <canvas class="wave" data-uid="${s.uid}"></canvas>
    <button class="more" aria-label="Details">${ic('more')}</button>
    <span class="handle" title="Ziehen zum Verschieben">${ic('grip')}</span>
  </li>`;
}
const emptyRowHtml = (osc) => `<li class="row empty" data-osc="${osc}"><span class="slot">${osc}</span><span>Leer</span><button class="btn small plain add-here" data-add="${osc}">${ic('plus')}Sample</button></li>`;

export function render() {
  renderHeader();
  const has = lib.loaded;
  $('#emptyState').hidden = has;
  $('#libBar').hidden = !has;
  $('#btnAdd').disabled = !has;
  $('#btnExport').disabled = !has;
  // Auswahl bereinigen
  const uids = new Set(lib.samples.map((s) => s.uid));
  for (const u of [...sel]) if (!uids.has(u)) sel.delete(u);

  renderMemory();

  const list = $('#list');
  if (!has) { list.innerHTML = ''; updateSelBar(); return; }
  const searching = !!$('#search').value.trim();
  const showEmpty = $('#showEmpty').checked && !searching;
  let html = '';
  if (searching) {
    const vis = visibleSamples();
    html = vis.map(rowHtml).join('') || '<li class="empty-state small">Keine Treffer.</li>';
  } else {
    const byOsc = new Map(lib.samples.map((s) => [s.osc, s]));
    const oscs = showEmpty ? [...new Set([...E.allUserSlots(), ...lib.samples.map((s) => s.osc)])].sort((a, b) => a - b) : lib.samples.map((s) => s.osc);
    const item = (osc) => (byOsc.has(osc) ? rowHtml(byOsc.get(osc)) : emptyRowHtml(osc));
    const fac = oscs.filter(isFactory), usr = oscs.filter((o) => !isFactory(o));
    // Werks-Bereich: eine aufklappbare Zeile
    const facSamples = lib.samples.filter((x) => isFactory(x.osc));
    const facSec = E.bytesToSec(E.totalBytes(facSamples));
    html += `<li class="sec-toggle${showFactory ? ' open' : ''}" data-toggle="factory" role="button" aria-expanded="${showFactory}">
      <span class="sec-chev">${ic('chev-r')}</span>
      <span class="sec-main"><span class="sec-title">Werks-Slots 19–421</span>
      <span class="sec-sub">${facSamples.length ? `${facSamples.length} Sample${facSamples.length > 1 ? 's' : ''} · ${fmtSec1(facSec)} · ersetzen Werks-Samples` : 'leer · hier liegen die Werks-Samples des Electribe'}</span></span></li>`;
    if (showFactory) {
      html += fac.map(item).join('');
      html += '<li class="sec-label">User-Slots 501–999</li>';
    }
    html += usr.map(item).join('');
    if (!usr.length && !showEmpty) html += '<li class="empty-state small">Noch keine User-Samples – tippe auf „Samples“.</li>';
  }
  list.innerHTML = html;
  const q = $('#search').value.trim();
  $('#listCount').textContent = q ? `${visibleSamples().length} Treffer` : `${lib.samples.length} Sample${lib.samples.length === 1 ? '' : 's'}`;
  if (observer) observer.disconnect();
  observer = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { drawThumb(en.target); observer.unobserve(en.target); }
  }, { rootMargin: '200px' });
  $$('canvas.wave', list).forEach((c) => observer.observe(c));
  updateSelBar();
}

/** Speicheranzeige: freie Sekunden (wie Korg: Mono, 48 kHz) + Anteil der Auswahl */
function renderMemory() {
  const total = E.totalBytes(lib.samples);
  const selBytes = E.totalBytes(selectedSamples());
  const usedSec = E.bytesToSec(total);
  const freeSec = E.MAX_SECONDS - usedSec;
  const full = total > E.MAX_DATA_SIZE, warn = !full && total > E.MAX_DATA_SIZE * 0.85;
  const pctAll = Math.min(100, (total / E.MAX_DATA_SIZE) * 100);
  const pctSel = Math.min(pctAll, (selBytes / E.MAX_DATA_SIZE) * 100);
  const fill = $('#memFill'), selFill = $('#memSel');
  fill.style.width = pctAll - pctSel + '%';
  selFill.style.width = pctSel + '%';
  for (const el of [fill, $('#memFree')]) { el.classList.toggle('full', full); el.classList.toggle('warn', warn); }
  $('#memFree').textContent = full ? `${fmtSec1(-freeSec)} zu viel` : `${fmtSec1(freeSec)} frei`;
  $('#memTotal').textContent = `von ${Math.floor(E.MAX_SECONDS)} s · Mono 48 kHz`;
  const selTxt = selBytes ? ` · Auswahl ${fmtSec1(E.bytesToSec(selBytes))}` : '';
  $('#memText').textContent = `${fmtSec1(usedSec)} belegt${selTxt} · ${O.countFreeSlots(lib.samples)} Slots frei`;
}
const fmtSec1 = (s) => s.toFixed(1).replace('.', ',') + ' s';

function updateSelBar() {
  const n = sel.size;
  $('#selBar').hidden = n === 0 || !$('#tab-lib').classList.contains('active');
  document.body.classList.toggle('has-sel', !$('#selBar').hidden);
  const ss = selectedSamples();
  const selSec = E.bytesToSec(E.totalBytes(ss));
  $('#selCount').textContent = (n === 1 ? '1 ausgewählt' : `${n} ausgewählt`) + (n ? ` · ${fmtSec1(selSec)}` : '');
  if (lib.loaded) renderMemory();
  if (lib.loaded) updateSelectAllLabel();
}
export function refreshSelBar() { updateSelBar(); }
function updateSelectAllLabel() {
  const vis = visibleSamples();
  $('#btnSelectAll').textContent = vis.length && vis.every((s) => sel.has(s.uid)) ? 'Keine auswählen' : 'Alle auswählen';
}

function scrollToUid(uid) {
  const s = sampleByUid(uid);
  if (s && isFactory(s.osc) && !showFactory && !$('#search').value.trim()) { setShowFactory(true); render(); }
  const el = $(`#list [data-uid="${uid}"]`);
  if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); }
}

// ---------------------------------------------------------------- Listen-Interaktion
function toggleSel(uid, range = false) {
  if (range && anchorUid && sampleByUid(anchorUid)) {
    const vis = $('#showEmpty').checked && !$('#search').value.trim() ? lib.samples.filter((s) => showFactory || !isFactory(s.osc)) : visibleSamples();
    const a = vis.findIndex((s) => s.uid === anchorUid), b = vis.findIndex((s) => s.uid === uid);
    if (a >= 0 && b >= 0) {
      const [x, y] = a < b ? [a, b] : [b, a];
      for (let i = x; i <= y; i++) sel.add(vis[i].uid);
      render();
      return;
    }
  }
  if (sel.has(uid)) sel.delete(uid); else sel.add(uid);
  anchorUid = uid;
  render();
}

function initListEvents() {
  const list = $('#list');
  let pressTimer = null, pressStart = null, longPressed = false;

  list.addEventListener('click', (e) => {
    if (e.target.closest('[data-toggle=factory]')) { setShowFactory(!showFactory); render(); return; }
    const row = e.target.closest('.row');
    if (!row) return;
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) { addStartSlot = +addBtn.dataset.add; $('#fileAudio').click(); return; }
    const uid = row.dataset.uid;
    if (!uid) return;
    if (e.target.closest('.play')) { togglePlay(uid); return; }
    if (e.target.closest('.more')) { openDetails(uid); return; }
    if (e.target.closest('.handle')) return;
    if (longPressed) { longPressed = false; return; }
    toggleSel(uid, e.shiftKey);
  });

  // Langes Drücken = Bereichsauswahl
  list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.row[data-uid]');
    if (!row || e.target.closest('.handle, .play, .more')) return;
    longPressed = false;
    pressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      longPressed = true;
      if (navigator.vibrate) navigator.vibrate(15);
      const uid = row.dataset.uid;
      if (anchorUid && anchorUid !== uid) toggleSel(uid, true);
      else { sel.add(uid); anchorUid = uid; render(); }
      toast('Bereich ausgewählt');
    }, 520);
  });
  const cancelPress = (e) => {
    if (!pressStart) return;
    if (e.type === 'pointermove' && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) < 10) return;
    clearTimeout(pressTimer); pressStart = null;
  };
  list.addEventListener('pointermove', cancelPress);
  list.addEventListener('pointerup', cancelPress);
  list.addEventListener('pointercancel', cancelPress);
  list.addEventListener('contextmenu', (e) => { if (e.target.closest('.row')) e.preventDefault(); });

  // Drag & Drop am Griff
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.handle');
    const row = handle && handle.closest('.row[data-uid]');
    if (!row) return;
    e.preventDefault();
    startDrag(row, e);
  });
}

function startDrag(row, e) {
  const uid = row.dataset.uid;
  const moving = sel.has(uid) ? new Set(sel) : new Set([uid]);
  const rows = $$('#list .row').filter((r) => moving.has(r.dataset.uid));
  rows.forEach((r) => r.classList.add('dragging'));
  let target = null;
  let scrollV = 0;
  const scroller = setInterval(() => { if (scrollV) window.scrollBy(0, scrollV); }, 16);
  const clearMarks = () => $$('#list .drop-before, #list .drop-on').forEach((r) => r.classList.remove('drop-before', 'drop-on'));
  const onMove = (ev) => {
    const y = ev.clientY;
    scrollV = y < 110 ? -12 : y > window.innerHeight - 170 ? 12 : 0;
    const el = document.elementFromPoint(ev.clientX, y);
    const r = el && el.closest('#list .row');
    clearMarks();
    target = null;
    if (!r || moving.has(r.dataset.uid)) return;
    if (r.classList.contains('empty')) { r.classList.add('drop-on'); target = { osc: +r.dataset.osc }; return; }
    const rect = r.getBoundingClientRect();
    const after = y > rect.top + rect.height / 2;
    if (after) {
      const next = r.nextElementSibling;
      if (next && next.classList.contains('row')) next.classList.add('drop-before');
      else r.classList.add('drop-on');
    } else r.classList.add('drop-before');
    target = { uid: r.dataset.uid, after };
  };
  const onUp = () => {
    clearInterval(scroller);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    clearMarks();
    rows.forEach((r) => r.classList.remove('dragging'));
    if (!target) return;
    try {
      const next = target.osc ? O.rippleMove(lib.samples, moving, target.osc) : O.reorderTo(lib.samples, moving, target.uid, target.after);
      commit(next, 'Verschoben');
      toast(moving.size === 1 ? 'Verschoben' : `${moving.size} Samples verschoben`);
    } catch (err) { toast(err.message); }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function togglePlay(uid) {
  if (isPlaying(uid)) { stopSample(); return; }
  const s = sampleByUid(uid);
  const setBtn = (on) => {
    const b = $(`#list [data-uid="${uid}"] .play`);
    if (b) { b.classList.toggle('playing', on); b.innerHTML = ic(on ? 'stop' : 'play'); }
  };
  playSample(s, () => setBtn(false));
  setBtn(true);
}

// ---------------------------------------------------------------- Detail-Ansicht
async function openDetails(uid) {
  const s = sampleByUid(uid);
  if (!s) return;
  const catOpts = E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === s.category ? ' selected' : ''}>${c.name}</option>`).join('');
  const res = await modal({
    title: `Slot ${s.osc}`,
    html: `
      <div class="form-row"><label>Name (max. 16 Zeichen)</label><input type="text" id="dName" maxlength="16" value="${esc(s.name)}" autocomplete="off"></div>
      <div class="form-row"><label>Kategorie</label><select id="dCat">${catOpts}</select></div>
      <div class="form-row">${switchRow('dGain', '+12 dB', s.plus12db)}</div>
      <div class="form-row">${switchRow('dLoop', 'Loop (statt One-Shot)', !s.oneShot)}</div>
      <div class="info-grid">
        <span>Länge</span><span>${fmtSec(E.sampleDuration(s))}</span>
        <span>Format</span><span>${s.rate} Hz · ${s.channels === 2 ? 'Stereo' : 'Mono'} · 16 Bit</span>
        <span>Größe</span><span>${fmtMB(E.sampleBytes(s))}</span>
        ${lib.pat ? `<span>In Patterns</span><span>${patternUse(s)}</span>` : ''}
        ${P.pitchSemisOf(s) ? `<span>Pitch am Electribe</span><span><b>−48</b> (1 Oktave höher gespeichert)</span>` : ''}
      </div>
      <div class="chips">
        <button class="btn small" id="dPlay">${ic('play')}Abspielen</button>
        ${P.pitchSemisOf(s) ? `<button class="btn small" id="dOrig">${ic('play')}Original (−48)</button>` : ''}
        <button class="btn small" id="dTrim">${ic('scissors')}Stille kürzen</button>
        <button class="btn small" id="dPitch">${ic('sparkle')}Speicher halbieren</button>
        <button class="btn small" id="dWav">${ic('download')}WAV</button>
        <button class="btn small" id="dMove">${ic('move')}Slot ändern</button>
        <button class="btn small danger" id="dDel">${ic('trash')}Löschen</button>
      </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Speichern', cls: 'primary',
      value: (b) => ({ name: $('#dName', b).value, cat: +$('#dCat', b).value, gain: $('#dGain', b).checked, loop: $('#dLoop', b).checked }),
    }],
    onOpen: (b, close) => {
      $('#dPlay', b).onclick = () => (isPlaying(uid) ? stopSample() : playSample({ ...s, plus12db: $('#dGain', b).checked }));
      const only = (act) => () => { close(null); sel.clear(); sel.add(uid); render(); doAction(act); };
      $('#dTrim', b).onclick = only('trim');
      $('#dPitch', b).onclick = only('pitch');
      if ($('#dOrig', b)) $('#dOrig', b).onclick = () => (isPlaying(uid) ? stopSample() : playSample({ ...s, plus12db: $('#dGain', b).checked }, null, { playbackRate: 1 / P.factorFor(P.pitchSemisOf(s)) }));
      $('#dWav', b).onclick = only('wav');
      $('#dMove', b).onclick = only('move');
      $('#dDel', b).onclick = only('delete');
    },
  });
  stopSample();
  if (!res) return;
  let n = { ...s, name: E.sanitizeName(res.name), category: res.cat, plus12db: res.gain };
  if (res.loop !== !s.oneShot) n = E.setLoopMode(n, res.loop);
  if (n.name === s.name && n.category === s.category && n.plus12db === s.plus12db && n.oneShot === s.oneShot) return;
  commit(lib.samples.map((x) => (x.uid === uid ? n : x)), 'Sample bearbeitet');
}

function patternUse(s) {
  const st = PT.patternStats(lib.pat, lib.pat.offset, lib.patLinks, lib.samples);
  const ps = st.uses.get(s.uid);
  if (!ps || !ps.size) return '<span class="dim">nicht verwendet</span>';
  const list = [...ps].sort((a, b) => a - b).map((p) => String(p + 1).padStart(3, '0'));
  return `${ps.size}× · ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' …' : ''}`;
}

// ---------------------------------------------------------------- Aktionen auf Auswahl
async function doAction(act) {
  const ss = selectedSamples();
  if (!ss.length) return;
  const uids = new Set(ss.map((s) => s.uid));
  switch (act) {
    case 'up':
    case 'down':
      commit(O.shiftSelection(lib.samples, uids, act === 'up' ? -1 : 1), 'Verschoben');
      requestAnimationFrame(() => scrollToUid(ss[act === 'up' ? 0 : ss.length - 1].uid));
      break;
    case 'move': return actMove(ss, uids);
    case 'rename': return actRename(ss, uids);
    case 'sort': return actSort(ss, uids);
    case 'gain': {
      const on = !ss.every((s) => s.plus12db);
      commit(lib.samples.map((s) => (uids.has(s.uid) ? { ...s, plus12db: on } : s)), on ? '+12 dB an' : '+12 dB aus');
      toast(`+12 dB ${on ? 'aktiviert' : 'deaktiviert'} für ${ss.length} Sample${ss.length > 1 ? 's' : ''}`);
      break;
    }
    case 'loop': {
      const on = !ss.every((s) => !s.oneShot);
      commit(lib.samples.map((s) => (uids.has(s.uid) ? E.setLoopMode(s, on) : s)), on ? 'Loop an' : 'Loop aus');
      toast(on ? 'Loop aktiviert' : 'One-Shot aktiviert');
      break;
    }
    case 'more': return actMore(ss);
    case 'shareqr': return (await import('./share.js')).shareQR(ss);
    case 'sharefile': return (await import('./share.js')).shareFile(ss);
    case 'sharehub': return (await import('./hub.js')).shareToHub(ss, '.all');
    case 'trim': return actTrim(ss, uids);
    case 'pitch': return actPitch(ss);
    case 'category': return actCategory(ss, uids);
    case 'wav': return actWav(ss);
    case 'delete': {
      const ok = await confirmDialog(ss.length === 1 ? 'Sample löschen?' : `${ss.length} Samples löschen?`,
        `<div class="preview-list">${ss.slice(0, 50).map((s) => `<div><span>${s.osc}</span><span>${esc(s.name)}</span></div>`).join('')}${ss.length > 50 ? '<div class="dim">…</div>' : ''}</div>
         <p class="muted small">Rückgängig machen ist möglich (↶).</p>`, 'Löschen', true);
      if (!ok) return;
      stopSample();
      commit(lib.samples.filter((s) => !uids.has(s.uid)), `${ss.length} gelöscht`);
      sel.clear();
      render();
      toast(`${ss.length} gelöscht`);
      break;
    }
  }
}

/** Alle weiteren Aktionen, übersichtlich gruppiert */
async function actMore(ss) {
  const gainOn = ss.every((s) => s.plus12db), loopOn = ss.every((s) => !s.oneShot);
  const tile = (act, icon, label, cls = '') => `<button class="tile ${cls}" data-v="${act}">${ic(icon)}<span>${label}</span></button>`;
  const res = await modal({
    title: ss.length === 1 ? `„${ss[0].name}“` : `${ss.length} Samples`,
    html: `
      <div class="tile-title">Eigenschaften</div>
      <div class="tiles">${tile('category', 'tag', 'Kategorie')}${tile('gain', 'bolt', gainOn ? '+12 dB aus' : '+12 dB an', gainOn ? 'on' : '')}${tile('loop', 'loop', loopOn ? 'Als One-Shot' : 'Als Loop', loopOn ? 'on' : '')}${tile('sort', 'sort', 'Sortieren')}</div>
      <div class="tile-title">Audio</div>
      <div class="tiles">${tile('trim', 'scissors', 'Stille kürzen')}${tile('pitch', 'sparkle', 'Speicher halbieren')}${tile('wav', 'download', 'Als WAV')}</div>
      <div class="tile-title">Teilen</div>
      <div class="tiles">${tile('shareqr', 'qr', 'Per QR-Code')}${tile('sharefile', 'share', 'Als Kit-Datei')}${tile('sharehub', 'hub', 'Im Sample Hub')}</div>`,
    buttons: [{ label: 'Schließen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => { $$('.tile', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (!res) return;
  await new Promise((r) => setTimeout(r, 260));
  doAction(res);
}

const MOVE_FN = { smart: O.smartMove, insert: O.rippleMove, swap: O.swapMove };
const MOVE_DESC = {
  smart: 'Samples am Ziel weichen zur nächsten Lücke aus – nach vorn oder hinten, wo am wenigsten bewegt werden muss.',
  insert: 'Samples am Ziel rücken nach hinten bis zur nächsten Lücke.',
  swap: 'Samples am Ziel wandern auf die alten Slots der Auswahl.',
};

async function actMove(ss, uids) {
  const first = ss[0].osc;
  let result = null;
  const res = await modal({
    title: ss.length === 1 ? `„${ss[0].name}“ verschieben` : `${ss.length} Samples verschieben`,
    html: `
      <div class="form-row"><label>Ziel-Slot (erster Slot des Blocks)</label>
        <div class="slot-input"><button class="mini" data-d="-1" aria-label="Slot davor">−</button><input type="number" id="mvSlot" value="${first}" min="19" max="999" inputmode="numeric"><button class="mini" data-d="1" aria-label="Slot danach">+</button></div></div>
      <div class="form-row"><div class="seg seg-full" id="mvMode"><button data-m="smart" class="on">Platz machen</button><button data-m="insert">Nach hinten</button><button data-m="swap">Tauschen</button></div>
        <div class="muted small mv-desc" id="mvDesc"></div></div>
      <div class="form-row"><label id="mvHead">Vorschau</label><div class="preview-list" id="mvPrev"></div></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Verschieben', cls: 'primary',
      validate: () => { if (!result || result.error) { toast(result?.error || 'Ungültiger Slot'); return false; } return true; },
      value: () => result,
    }],
    onOpen: (b) => {
      const upd = () => {
        const v = +$('#mvSlot', b).value;
        const mode = $('#mvMode .on', b).dataset.m;
        $('#mvDesc', b).textContent = MOVE_DESC[mode];
        if (!v || v < 1) { result = { error: 'Bitte einen Slot eingeben' }; $('#mvPrev', b).innerHTML = '<div class="dim">Bitte einen Slot eingeben.</div>'; return; }
        try {
          const next = MOVE_FN[mode](lib.samples, uids, v);
          const ch = O.slotChanges(lib.samples, next);
          const mine = ch.filter((c) => uids.has(c.s.uid)), others = ch.filter((c) => !uids.has(c.s.uid));
          result = { next, moved: others.length };
          const line = (c, cls = '') => `<div class="${cls}"><span>${esc(c.s.name)}</span><span class="dim">${c.from} → <b>${c.to}</b></span></div>`;
          const fwd = others.filter((c) => c.to < c.from).length, bwd = others.length - fwd;
          $('#mvHead', b).textContent = others.length
            ? `Vorschau · ${others.length} andere${others.length === 1 ? 's Sample weicht' : ' Samples weichen'} aus${fwd && bwd ? ` (${fwd} nach vorn, ${bwd} nach hinten)` : fwd ? ' (nach vorn)' : ' (nach hinten)'}`
            : 'Vorschau · keine anderen Samples betroffen';
          $('#mvPrev', b).innerHTML = (mine.length ? mine.map((c) => line(c, 'mv-sel')).join('') : '<div class="dim">Auswahl liegt bereits dort.</div>')
            + others.map((c) => line(c, c.to < c.from ? 'mv-fwd' : 'mv-bwd')).join('');
          if (!E.isUserSlot(v)) $('#mvPrev', b).insertAdjacentHTML('afterbegin', '<div class="dim">Slot ' + v + ' ist kein User-Slot – es wird der nächste gültige genommen (19–421, 501–999).</div>');
        } catch (err) {
          result = { error: err.message };
          $('#mvHead', b).textContent = 'Vorschau';
          $('#mvPrev', b).innerHTML = `<div class="dim">${esc(err.message)}</div>`;
        }
      };
      $('#mvSlot', b).oninput = upd;
      $$('[data-d]', b).forEach((x) => { x.onclick = () => { const inp = $('#mvSlot', b); const v = +inp.value || first; const n = +x.dataset.d > 0 ? O.firstUserSlotFrom(v + 1) : O.prevUserSlot(v); if (n) inp.value = n; upd(); }; });
      $$('#mvMode button', b).forEach((x) => { x.onclick = () => { $$('#mvMode button', b).forEach((y) => y.classList.toggle('on', y === x)); upd(); }; });
      upd();
    },
  });
  if (!res || !res.next) return;
  commit(res.next, 'Verschoben');
  requestAnimationFrame(() => scrollToUid(ss[0].uid));
  toast(res.moved ? `Verschoben · ${res.moved} andere ausgewichen` : 'Verschoben');
}

async function actRename(ss, uids) {
  const multi = ss.length > 1;
  const res = await modal({
    title: multi ? `${ss.length} Samples umbenennen` : 'Umbenennen',
    html: `
      <div class="form-row"><label>${multi ? 'Basis-Name (wird durchnummeriert)' : 'Name'}</label><input type="text" id="rnName" maxlength="16" value="${esc(multi ? '' : ss[0].name)}" placeholder="${multi ? 'z. B. Snare' : ''}" autocomplete="off"></div>
      ${multi ? `<div class="form-row"><label>Start-Nummer</label><input type="number" id="rnStart" value="1" min="0" max="999"></div>
      <div class="form-row"><label>Vorschau (Reihenfolge von oben nach unten)</label><div class="preview-list" id="rnPrev"></div></div>` : ''}
      <div class="muted small">Max. 16 Zeichen, nur ASCII (Umlaute werden umgeschrieben).</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Umbenennen', cls: 'primary',
      value: (b) => ({ name: $('#rnName', b).value, start: multi ? +$('#rnStart', b).value : 1 }),
    }],
    onOpen: (b) => {
      if (!multi) return;
      const upd = () => {
        const names = O.batchNames($('#rnName', b).value || 'Sample', ss.length, +$('#rnStart', b).value || 0);
        $('#rnPrev', b).innerHTML = ss.map((s, i) => `<div><span class="dim">${s.osc} ${esc(s.name)}</span><span>→ ${esc(names[i])}</span></div>`).join('');
      };
      $('#rnName', b).oninput = upd; $('#rnStart', b).oninput = upd; upd();
    },
  });
  if (!res || !res.name.trim()) return;
  commit(O.renameMany(lib.samples, uids, res.name, res.start), 'Umbenannt');
  toast(multi ? `${ss.length} Samples umbenannt` : 'Umbenannt');
}

async function actSort(ss, uids) {
  let scope = uids;
  let scopeLabel = `${ss.length} ausgewählte Samples`;
  if (ss.length < 2) { scope = new Set(lib.samples.map((s) => s.uid)); scopeLabel = `alle ${lib.samples.length} Samples`; }
  const res = await modal({
    title: 'Sortieren',
    html: `<p class="muted small">Gilt für ${scopeLabel}. Die Samples werden auf ihre bisherigen Slots neu verteilt.</p>
      <div class="form-row radio-list">${Object.entries(O.SORT_KEYS).map(([k, v], i) => `<label><input type="radio" name="sortKey" value="${k}"${i === 0 ? ' checked' : ''}> ${v.label}</label>`).join('')}</div>
      <div class="form-row">${switchRow('sortCompact', 'Lücken schließen')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Sortieren', cls: 'primary',
      value: (b) => ({ key: $('input[name=sortKey]:checked', b).value, compact: $('#sortCompact', b).checked }),
    }],
  });
  if (!res) return;
  try {
    commit(O.sortSamples(lib.samples, scope, res.key, res.compact), 'Sortiert');
    toast('Sortiert');
  } catch (err) { alertDialog('Sortieren nicht möglich', esc(err.message)); }
}

export function trimAll() {
  if (!lib.loaded || !lib.samples.length) return;
  return actTrim(lib.samples, new Set(lib.samples.map((s) => s.uid)), true);
}

async function actTrim(ss, uids, all = false) {
  const compute = (db) => ss.map((s) => ({ s, ...trailingSilenceCut(s.pcm, s.channels, s.rate, { thresholdDb: db }) }))
    .filter((r) => !r.silent && r.frames - r.newFrames > r.s.rate * 0.02);
  let rows = compute(-60);
  const res = await modal({
    title: all ? 'Stille am Ende kürzen – alle Samples' : 'Stille am Ende kürzen',
    html: `<p class="small">Es wird <b>nur das Ende</b> gekürzt. Der Anfang bleibt unverändert, damit alle Samples im Sequencer im Takt bleiben.</p>
      <div class="form-row"><label>Als „Stille“ gilt alles leiser als</label>
        <select id="trDb"><option value="-70">−70 dB (sehr vorsichtig)</option><option value="-60" selected>−60 dB (empfohlen)</option><option value="-50">−50 dB</option><option value="-40">−40 dB (aggressiv)</option></select></div>
      <div class="form-row"><label>Vorschau</label><div class="preview-list" id="trPrev"></div></div>
      <div class="muted small" id="trSum"></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'Kürzen', cls: 'primary', value: (b) => +$('#trDb', b).value }],
    onOpen: (b) => {
      const upd = () => {
        rows = compute(+$('#trDb', b).value);
        $('#trPrev', b).innerHTML = rows.length
          ? rows.map((r) => `<div><span>${r.s.osc} ${esc(r.s.name)}</span><span class="dim">${fmtSec(r.frames / r.s.rate)} → ${fmtSec(r.newFrames / r.s.rate)}</span></div>`).join('')
          : '<div class="dim">Nichts zu kürzen – die Samples enden bereits ohne Stille.</div>';
        const saved = rows.reduce((a, r) => a + (r.frames - r.newFrames) * r.s.channels * 2, 0);
        $('#trSum', b).textContent = rows.length ? `${rows.length} von ${ss.length} Samples · spart ${fmtSec1(E.bytesToSec(saved))} (${fmtMB(saved)})` : '';
      };
      $('#trDb', b).onchange = upd; upd();
    },
  });
  if (res == null || !rows.length) return;
  const map = new Map(rows.map((r) => [r.s.uid, E.withNewPcm(r.s, cutInt16(r.s.pcm, r.s.channels, r.newFrames, r.s.rate))]));
  commit(lib.samples.map((s) => map.get(s.uid) || s), 'Stille gekürzt');
  toast(`${rows.length} Sample${rows.length > 1 ? 's' : ''} gekürzt`);
}

async function actPitch(ss) {
  const semis = P.OCTAVE;
  let suffix = true;
  // Mehr als eine Oktave (Pitch −48) geht nicht exakt – bereits optimierte Samples bleiben wie sie sind.
  const plan = () => ss.map((s) => {
    const ok = !P.pitchSemisOf(s);
    const nb = ok ? P.pitchedBytes(E.sampleBytes(s), semis, s.channels) : E.sampleBytes(s);
    return { s, ok, nb, saved: E.sampleBytes(s) - nb };
  });
  // Pattern-Datei geladen: Parts mit diesen Samples, die auf Pitch 0 stehen, gehen automatisch auf −48
  const parts = lib.pat ? PT.partsByPitch(lib.pat, lib.pat.offset, lib.patLinks, lib.samples, new Set(plan().filter((r) => r.ok).map((r) => r.s.uid)), lib.patPitch) : null;
  const patHtml = !parts || !(parts.zero.length + parts.own.length) ? '' : `<p class="small" id="ptPat">${parts.zero.length
    ? `<b>Patterns:</b> ${parts.zero.length} ${parts.zero.length === 1 ? 'Part' : 'Parts'} in ${parts.patterns} ${parts.patterns === 1 ? 'Pattern' : 'Patterns'} ${parts.zero.length === 1 ? 'geht' : 'gehen'} automatisch von Pitch 0 auf <b>−48</b>.` : '<b>Patterns:</b> Kein Part mit diesen Samples steht auf Pitch 0.'}${parts.own.length
    ? ` ${parts.own.length} ${parts.own.length === 1 ? 'Part hat' : 'Parts haben'} schon einen eigenen Pitch und ${parts.own.length === 1 ? 'bleibt' : 'bleiben'} so – die klingen danach eine Oktave höher, bitte selbst anpassen.` : ''}</p>`;
  const res = await modal({
    title: ss.length === 1 ? 'Speicher halbieren' : `${ss.length} Samples: Speicher halbieren`,
    html: `<p class="small">Das Sample wird <b>eine Oktave höher</b> (doppelt so schnell) gespeichert und braucht nur noch <b>die halbe Zeit</b>. Mit <b>Pitch −48</b> am Part (= exakt 12 Halbtöne) klingt es auf der Electribe wieder wie das Original.${lib.pat ? '' : ' Den stellst du dort selbst ein – oder lädst vorher deine Pattern-Datei dazu, dann macht es die App.'}</p>
      ${patHtml}
      <p class="muted small">Höhen über ca. 12 kHz gehen dabei verloren – für Melodie-Loops meist unhörbar.</p>
      <div class="form-row">${switchRow('ptSuf', 'Hinweis „-48“ an Namen hängen', true)}</div>
      <div class="form-row"><label>Vorschau</label><div class="preview-list" id="ptPrev"></div></div>
      <div class="muted small" id="ptSum"></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'Halbieren', cls: 'primary', value: () => ({ semis, suffix }) }],
    onOpen: (b) => {
      const upd = () => {
        suffix = $('#ptSuf', b).checked;
        const rows = plan();
        $('#ptPrev', b).innerHTML = rows.map((r) => {
          const nm = r.ok && suffix ? P.suffixName(r.s.name, semis) : r.s.name;
          return `<div><span>${r.s.osc} ${esc(nm)}</span><span class="dim">${r.ok ? `${P.fmtSec1(E.bytesToSec(E.sampleBytes(r.s)))} → ${P.fmtSec1(E.bytesToSec(r.nb))}` : 'bereits optimiert'}</span></div>`;
        }).join('');
        const saved = rows.reduce((a, r) => a + r.saved, 0);
        const freeAfter = P.freeBytes(lib.samples) + saved;
        $('#ptSum', b).innerHTML = `Spart <b>${P.fmtSec1(E.bytesToSec(saved))}</b> · danach ${freeAfter >= 0 ? P.fmtSec1(E.bytesToSec(freeAfter)) + ' frei' : P.fmtSec1(E.bytesToSec(-freeAfter)) + ' zu viel'}`
          + (rows.some((r) => !r.ok) ? '<br>Bereits optimierte Samples (−48) bleiben unverändert – mehr als eine Oktave lässt sich an der Electribe nicht exakt zurückstellen.' : '');
      };
      $('#ptSuf', b).onchange = upd;
      upd();
    },
  });
  if (!res) return;
  stopSample();
  const rows = plan().filter((r) => r.ok);
  if (!rows.length) return;
  const map = new Map();
  await busy('Pitche…', async () => {
    let i = 0;
    for (const r of rows) {
      setBusyText(`Pitche ${++i}/${rows.length}: ${r.s.name}`);
      await new Promise((ok) => setTimeout(ok, 0));
      map.set(r.s.uid, P.pitchUpSample(r.s, semis, { suffix: res.suffix }));
    }
  });
  const saved = rows.reduce((a, r) => a + E.sampleBytes(r.s) - E.sampleBytes(map.get(r.s.uid)), 0);
  commit(lib.samples.map((s) => map.get(s.uid) || s), 'Speicher optimiert (−48)', parts ? { patPitch: PT.withPitch(lib.patPitch, parts.zero, P.E2_PITCH) } : {});
  toast(`${P.fmtSec1(E.bytesToSec(saved))} gespart · ${parts?.zero.length ? `${parts.zero.length}× Pitch −48 in den Patterns gesetzt – Pattern-Datei mit exportieren` : 'am Electribe Pitch −48 einstellen'}`, 4200);
}

async function actCategory(ss, uids) {
  const cur = ss[0].category;
  const res = await modal({
    title: 'Kategorie setzen',
    html: `<div class="form-row"><select id="catSel">${E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${c.name}</option>`).join('')}</select></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'Übernehmen', cls: 'primary', value: (b) => +$('#catSel', b).value }],
  });
  if (res == null) return;
  commit(lib.samples.map((s) => (uids.has(s.uid) ? { ...s, category: res } : s)), 'Kategorie');
  toast('Kategorie: ' + catName(res));
}

const safeFile = (s) => `${String(s.osc).padStart(3, '0')}_${(s.name || 'sample').replace(/[^\w\- ]+/g, '_').trim()}.wav`;
async function actWav(ss) {
  const wavOf = (s) => encodeWavInt16(s.pcm, s.rate, s.channels);
  if (ss.length === 1) { await saveFile(wavOf(ss[0]), safeFile(ss[0]), 'audio/wav'); return; }
  let zip;
  await busy('Packe ZIP…', async () => { zip = makeZip(ss.map((s) => ({ name: safeFile(s), data: wavOf(s) }))); });
  await saveFile(zip, 'electribe-samples.zip', 'application/zip');
}

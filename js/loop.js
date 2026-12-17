// loop.js — Tab "Loop-Werkstatt": BPM erkennen, 1–4 Takte ausschneiden, time-stretchen, in die .all übertragen
import * as E from './e2s.js';
import * as O from './ops.js';
import { detectBpm, nearestOnset, mixToMono, computePeaks, renderLoop, floatChannelsToInt16, encodeWav } from './dsp.js';
import { decodeAudioFile, bufferFromChannels, LoopPlayer, stopSample } from './audio.js';
import { lib } from './state.js';
import { addSampleObject } from './library.js';
import { $, $$, esc, fmtSec, fmtMB, fmtNum, toast, busy, modal, alertDialog } from './ui.js';
import { saveFile } from './store.js';

const L = {
  loaded: false, name: '', rate: 44100, chs: null, mono: null, dur: 0,
  srcBpm: 120, firstBeat: 0, targetBpm: null, bars: 4, start: 0,
  result: null, resultKey: '', fullBuf: null, resultBuf: null,
  playing: null, lastSlot: null,
};
const player = new LoopPlayer();
let switchTab = () => {};
let playFrac = -1;

const beatDur = () => 60 / L.srcBpm;
const regionLen = () => L.bars * 4 * beatDur();
const clampStart = (t) => Math.max(0, Math.min(Math.max(0, L.dur - regionLen()), t));
const snapOn = () => $('#snapGrid').checked;
function snapT(t) {
  const bd = beatDur();
  return L.firstBeat + Math.round((t - L.firstBeat) / bd) * bd;
}
function setStart(t, snap = snapOn()) {
  let s = snap ? snapT(t) : t;
  const max = Math.max(0, L.dur - regionLen());
  if (snap) {
    const bd = beatDur();
    if (s > max) s -= Math.ceil((s - max) / bd - 1e-9) * bd;
    if (s < 0) s += Math.ceil(-s / bd - 1e-9) * bd;
  }
  L.start = clampStart(s);
  invalidate();
  drawAll();
}

export function initLoop(opts) {
  switchTab = opts.switchTab;
  $('#btnLoopImport').onclick = () => $('#fileLoop').click();
  $('#fileLoop').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); };
  $('#srcBpm').onchange = () => {
    const v = parseFloat(String($('#srcBpm').value).replace(',', '.'));
    if (!(v >= 30 && v <= 300)) { $('#srcBpm').value = L.srcBpm; return; }
    setSrcBpm(v, true);
  };
  $('#targetBpm').onchange = () => {
    const v = parseFloat(String($('#targetBpm').value).replace(',', '.'));
    if (!(v >= 30 && v <= 300)) { $('#targetBpm').value = L.targetBpm; return; }
    L.targetBpm = v; invalidate(); updateInfo();
    try { localStorage.setItem('msm.targetBpm', String(v)); } catch (e) { /* ignore */ }
  };
  $('#bpmHalf').onclick = () => setSrcBpm(Math.round((L.srcBpm / 2) * 100) / 100, false);
  $('#bpmDouble').onclick = () => setSrcBpm(Math.round(L.srcBpm * 2 * 100) / 100, false);
  $('#btnDetect').onclick = () => runDetection();
  initTap();
  $$('#barsSeg button').forEach((b) => {
    b.onclick = () => {
      $$('#barsSeg button').forEach((x) => x.classList.toggle('on', x === b));
      L.bars = +b.dataset.bars;
      setStart(L.start, false);
      updateInfo();
    };
  });
  $$('[data-nudge]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.nudge;
      const d = { '-bar': -4 * beatDur(), '+bar': 4 * beatDur(), '-beat': -beatDur(), '+beat': beatDur(), '-10ms': -0.01, '+10ms': 0.01 }[k];
      setStart(L.start + d, false);
      restartIfOrig();
    };
  });
  $('#btnSnapOnset').onclick = () => { setStart(nearestOnset(L.mono, L.rate, L.start), false); restartIfOrig(); toast('Start auf Transient gesetzt'); };
  $('#btnGridHere').onclick = () => { L.firstBeat = L.start % beatDur(); drawAll(); toast('Raster am Ausschnitt ausgerichtet'); };
  $('#stretchMode').onchange = invalidate;
  $('#xfMs').oninput = () => { $('#xfLabel').textContent = $('#xfMs').value + ' ms'; invalidate(); };
  $('#optMono').onchange = invalidate;
  $('#optNorm').onchange = invalidate;
  $('#btnPlayOrig').onclick = () => (L.playing === 'orig' ? stop() : playOrig());
  $('#btnPlayResult').onclick = () => (L.playing === 'result' ? stop() : playResult());
  $('#btnStop').onclick = stop;
  $('#metroOn').onchange = () => { player.metroOn = $('#metroOn').checked; };
  $('#metroVol').oninput = () => { player.metroVol = +$('#metroVol').value; };
  player.metroVol = +$('#metroVol').value;
  player.onFrame = (frac) => { playFrac = frac; drawOverlay(); };
  player.onBeat = (b) => {
    const dots = $$('#beatDots i');
    dots.forEach((d, i) => { d.classList.toggle('on', i === b % 4); d.classList.toggle('first', i === 0 && b % 16 === 0); });
  };
  $('#btnToAll').onclick = transferToAll;
  $('#btnSaveWav').onclick = saveWav;
  initCanvas();
  window.addEventListener('resize', () => { if (L.loaded) { overviewCache = null; detailCache = null; drawAll(); } });
  try { const t = parseFloat(localStorage.getItem('msm.targetBpm')); if (t > 0) L.targetBpm = t; } catch (e) { /* ignore */ }
}

export function onTabHidden() { stop(); }
export function onTabShown() { if (L.loaded) { overviewCache = null; detailCache = null; drawAll(); } }

// ---------------------------------------------------------------- Import & BPM
async function importFile(file) {
  stop();
  try {
    await busy('Lade ' + file.name + ' …', async () => {
      const dec = await decodeAudioFile(file);
      L.chs = dec.channels;
      L.rate = dec.rate;
      L.mono = mixToMono(dec.channels);
      L.dur = L.mono.length / L.rate;
      L.name = file.name.replace(/\.[^.]+$/, '');
      L.fullBuf = null;
      L.loaded = true;
      overviewPeaks = null;
    });
    $('#loopEditor').hidden = false;
    $('#loopFileLabel').textContent = `${file.name} · ${fmtSec(L.dur)} · ${L.rate} Hz · ${L.chs.length === 2 ? 'Stereo' : 'Mono'}`;
    await runDetection(true);
  } catch (err) {
    alertDialog('Datei konnte nicht geladen werden', esc(err.message || String(err)) + '<br><br><span class="muted small">Unterstützt: WAV, MP3, M4A/AAC (und je nach Browser AIFF, FLAC, OGG).</span>');
  }
}

async function runDetection(initial = false) {
  let r;
  await busy('Erkenne Tempo…', async () => { r = detectBpm(L.mono, L.rate); });
  L.srcBpm = r.bpm;
  L.firstBeat = r.firstBeat % beatDur();
  $('#srcBpm').value = r.bpm;
  const alts = r.candidates.filter((c) => Math.abs(c.bpm - r.bpm) > 2).slice(0, 2).map((c) => fmtNum(c.bpm)).join(' / ');
  $('#bpmInfo').textContent = `Erkannt: ${fmtNum(r.bpm)} BPM${r.confidence < 0.35 ? ' (unsicher)' : ''}${alts ? ' · Alternativen: ' + alts : ''}`;
  if (initial) {
    if (!(L.targetBpm > 0)) L.targetBpm = Math.round(r.bpm);
    $('#targetBpm').value = L.targetBpm;
    // erster Downbeat ab ~0
    let s = L.firstBeat;
    if (L.dur > regionLen() * 2) s = snapT(Math.min(L.dur * 0.1, L.dur - regionLen() * 1.5));
    L.start = clampStart(s);
  }
  overviewCache = null;
  invalidate();
  updateInfo();
  drawAll();
}

function setSrcBpm(v, reDetectPhase) {
  const anchor = L.start;
  L.srcBpm = v;
  $('#srcBpm').value = v;
  if (reDetectPhase) {
    // Raster am aktuellen Ausschnitt-Start verankern, damit der Ausschnitt nicht springt
    L.firstBeat = anchor % beatDur();
  } else {
    L.firstBeat = L.firstBeat % beatDur();
  }
  L.start = clampStart(L.start);
  overviewCache = null;
  invalidate();
  updateInfo();
  drawAll();
  restartIfOrig();
}

function initTap() {
  let taps = [];
  $('#btnTap').onclick = () => {
    const now = performance.now();
    taps = taps.filter((t) => now - t < 2500);
    taps.push(now);
    if (taps.length >= 3) {
      const iv = [];
      for (let i = 1; i < taps.length; i++) iv.push(taps[i] - taps[i - 1]);
      const avg = iv.reduce((a, b) => a + b, 0) / iv.length;
      const bpm = Math.round((60000 / avg) * 10) / 10;
      setSrcBpm(bpm, true);
      $('#bpmInfo').textContent = `Getappt: ${fmtNum(bpm)} BPM (${taps.length} Taps)`;
    } else {
      $('#bpmInfo').textContent = 'Weiter im Takt tippen…';
    }
  };
}

function updateInfo() {
  const factor = L.srcBpm / L.targetBpm;
  const outLen = (L.bars * 4 * 60) / L.targetBpm;
  const pct = (L.targetBpm / L.srcBpm - 1) * 100;
  $('#stretchInfo').textContent = Math.abs(factor - 1) < 1e-4
    ? `Kein Stretching nötig · ${fmtSec(outLen)}`
    : `${pct > 0 ? '+' : ''}${fmtNum(pct)} % Tempo · Ergebnis ${fmtSec(outLen)}`;
  $('#regionInfo').textContent = `Start ${fmtSec(L.start)} · Länge ${fmtSec(regionLen())}`;
  const ch = $('#optMono').checked ? 1 : L.chs ? L.chs.length : 1;
  $('#resultInfo').textContent = `Ergebnis: ${L.bars} Takt${L.bars > 1 ? 'e' : ''} @ ${fmtNum(L.targetBpm)} BPM · ${fmtSec(outLen)} · ca. ${fmtMB(outLen * L.rate * ch * 2)}`;
}

function paramsKey() {
  return JSON.stringify([L.start, L.bars, L.srcBpm, L.targetBpm, $('#stretchMode').value, +$('#xfMs').value, $('#optMono').checked, $('#optNorm').checked, L.name]);
}
function invalidate() {
  if (L.playing === 'result') stop();
  updateInfo();
}

async function ensureResult() {
  const key = paramsKey();
  if (L.result && L.resultKey === key) return L.result;
  await busy('Time-Stretching…', async () => {
    L.result = renderLoop(L.chs, L.rate, {
      startSec: L.start, bars: L.bars, srcBpm: L.srcBpm, targetBpm: L.targetBpm,
      mode: $('#stretchMode').value, crossfadeMs: +$('#xfMs').value, mono: $('#optMono').checked, doNormalize: $('#optNorm').checked,
    });
    L.resultKey = key;
    L.resultBuf = null;
  });
  return L.result;
}

// ---------------------------------------------------------------- Wiedergabe
function setPlayButtons() {
  $('#btnPlayOrig').textContent = L.playing === 'orig' ? '■ Original stoppen' : '▶ Original-Loop';
  $('#btnPlayResult').textContent = L.playing === 'result' ? '■ Ergebnis stoppen' : '▶ Ergebnis-Loop';
}
function stop() {
  player.stop();
  L.playing = null;
  setPlayButtons();
  $$('#beatDots i').forEach((d) => d.classList.remove('on', 'first'));
}
function playOrig() {
  if (!L.loaded) return;
  stopSample();
  if (!L.fullBuf) L.fullBuf = bufferFromChannels(L.chs, L.rate);
  player.metroOn = $('#metroOn').checked;
  player.play(L.fullBuf, { loopStart: L.start, loopEnd: L.start + regionLen(), bpm: L.srcBpm, beats: L.bars * 4 });
  L.playing = 'orig';
  setPlayButtons();
}
function restartIfOrig() { if (L.playing === 'orig') playOrig(); }
async function playResult() {
  if (!L.loaded) return;
  stopSample();
  const res = await ensureResult();
  if (!L.resultBuf) L.resultBuf = bufferFromChannels(res, L.rate);
  player.metroOn = $('#metroOn').checked;
  player.play(L.resultBuf, { loopStart: 0, loopEnd: L.resultBuf.duration, bpm: L.targetBpm, beats: L.bars * 4 });
  L.playing = 'result';
  setPlayButtons();
}

// ---------------------------------------------------------------- Ausgabe
async function transferToAll() {
  if (!L.loaded) return;
  const res = await ensureResult();
  const newLib = !lib.loaded;
  const def = L.lastSlot && !lib.samples.some((s) => s.osc === L.lastSlot) ? L.lastSlot : O.firstFreeSlot(lib.samples) ?? 501;
  const baseName = E.sanitizeName(L.name).slice(0, 11).trim() || 'Loop';
  const defName = `${baseName} ${Math.round(L.targetBpm)}`.slice(0, 16);
  const catOpts = E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === E.CAT.Loop ? ' selected' : ''}>${c.name}</option>`).join('');
  const opts = await modal({
    title: 'In e2sSample.all übertragen',
    html: `${newLib ? '<div class="warn">Es ist noch keine .all-Datei geöffnet. Es wird eine neue, leere Bibliothek angelegt. Besser: zuerst im Tab „Bibliothek“ deine e2sSample.all öffnen.</div>' : ''}
      <div class="form-row"><label>Slot</label><input type="number" id="taSlot" value="${def}" min="19" max="999"></div>
      <div class="muted small" id="taInfo" style="margin:-6px 0 10px"></div>
      <div class="form-row"><label>Name</label><input type="text" id="taName" maxlength="16" value="${esc(defName)}" autocomplete="off"></div>
      <div class="form-row"><label>Kategorie</label><select id="taCat">${catOpts}</select></div>
      <div class="form-row"><label class="toggle"><input type="checkbox" id="taLoop" checked> Als Loop abspielen</label></div>
      <div class="form-row"><label class="toggle"><input type="checkbox" id="taGain"> +12 dB</label></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Übertragen', cls: 'primary',
      validate: (b) => { const v = +$('#taSlot', b).value; if (!E.isUserSlot(v)) { toast('Slot muss 19–421 oder 501–999 sein'); return false; } return true; },
      value: (b) => ({ slot: +$('#taSlot', b).value, name: $('#taName', b).value, cat: +$('#taCat', b).value, loop: $('#taLoop', b).checked, gain: $('#taGain', b).checked }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const v = +$('#taSlot', b).value;
        const occ = lib.samples.find((s) => s.osc === v);
        $('#taInfo', b).innerHTML = !E.isUserSlot(v) ? 'Erlaubt: 19–421 und 501–999' : occ ? `⚠️ Belegt mit „${esc(occ.name)}“ – wird ersetzt.` : 'Slot ist frei.';
      };
      $('#taSlot', b).oninput = upd; upd();
    },
  });
  if (!opts) return;
  const sample = E.createSample({
    pcm: floatChannelsToInt16(res), rate: L.rate, channels: res.length, name: opts.name || defName,
    osc: opts.slot, category: opts.cat, loop: opts.loop, plus12db: opts.gain,
  });
  addSampleObject(sample);
  L.lastSlot = opts.slot + 1;
  const go = await modal({
    title: 'Übertragen ✓',
    html: `„${esc(sample.name)}“ liegt jetzt auf Slot ${opts.slot}. Vergiss nicht, die Bibliothek am Ende zu exportieren.`,
    buttons: [{ label: 'Hier bleiben', value: false, cls: 'ghost' }, { label: 'Zur Bibliothek', value: true, cls: 'primary' }],
  });
  if (go) switchTab('lib');
}

async function saveWav() {
  if (!L.loaded) return;
  const res = await ensureResult();
  const name = `${(L.name || 'loop').replace(/[^\w\- ]+/g, '_')}_${Math.round(L.targetBpm)}bpm_${L.bars}bar.wav`;
  await saveFile(encodeWav(res, L.rate), name, 'audio/wav');
}

// ---------------------------------------------------------------- Canvas
let overviewPeaks = null, overviewCache = null, detailCache = null;
const cvO = () => $('#cvOverview');
const cvD = () => $('#cvDetail');

function sizeCanvas(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(10, Math.round(cv.clientWidth * dpr)), h = Math.max(10, Math.round(cv.clientHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, dpr };
}

function drawWave(g, mins, maxs, w, h, color) {
  const mid = h / 2;
  g.fillStyle = color;
  for (let x = 0; x < w; x++) {
    const y0 = mid - maxs[x] * mid * 0.95, y1 = mid - mins[x] * mid * 0.95;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
}

function renderOverviewCache() {
  const cv = cvO();
  const { w, h } = sizeCanvas(cv);
  if (!overviewPeaks || overviewPeaks.mins.length !== w) overviewPeaks = computePeaks(L.mono, w);
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const g = off.getContext('2d');
  g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h);
  // Takt-Raster
  const bar = 4 * beatDur();
  g.fillStyle = 'rgba(255,255,255,0.07)';
  if (L.dur / bar < w / 3) for (let t = L.firstBeat; t < L.dur; t += bar) g.fillRect(Math.round((t / L.dur) * w), 0, 1, h);
  drawWave(g, overviewPeaks.mins, overviewPeaks.maxs, w, h, '#5b6377');
  overviewCache = { canvas: off, key: `${w}x${h}` };
}

function detailView() {
  const pad = beatDur();
  return { a: L.start - pad, b: L.start + regionLen() + pad };
}

function renderDetailCache() {
  const cv = cvD();
  const { w, h } = sizeCanvas(cv);
  const { a, b } = detailView();
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const g = off.getContext('2d');
  g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h);
  const span = b - a;
  const x = (t) => ((t - a) / span) * w;
  // Ausschnitt-Hintergrund
  g.fillStyle = 'rgba(255,106,43,0.10)';
  g.fillRect(x(L.start), 0, x(L.start + regionLen()) - x(L.start), h);
  // Peaks für sichtbaren Bereich
  const fa = Math.round(a * L.rate), fb = Math.round(b * L.rate);
  const pk = computePeaksRange(L.mono, w, fa, fb);
  // Wellenform: innerhalb hell, außerhalb gedimmt
  const mid = h / 2;
  const xs = x(L.start), xe = x(L.start + regionLen());
  for (let px = 0; px < w; px++) {
    g.fillStyle = px >= xs && px <= xe ? '#ff8a55' : '#454b5a';
    const y0 = mid - pk.maxs[px] * mid * 0.95, y1 = mid - pk.mins[px] * mid * 0.95;
    g.fillRect(px, y0, 1, Math.max(1, y1 - y0));
  }
  // Beat-Linien (relativ zum Ausschnitt-Start, damit 1/2/3/4 stimmen)
  const bd = beatDur();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  g.font = `${11 * dpr}px system-ui, sans-serif`;
  for (let k = -1; k <= L.bars * 4 + 1; k++) {
    const t = L.start + k * bd;
    const px = Math.round(x(t));
    if (px < 0 || px > w) continue;
    const isBar = ((k % 4) + 4) % 4 === 0;
    g.fillStyle = isBar ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)';
    g.fillRect(px, 0, isBar ? 2 : 1, h);
    if (isBar && k >= 0 && k < L.bars * 4) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillText(String(k / 4 + 1), px + 4 * dpr, 13 * dpr); }
  }
  // Start/Ende-Marker
  g.fillStyle = '#ff6a2b';
  g.fillRect(Math.round(xs) - 1, 0, 3, h);
  g.fillRect(Math.round(xe) - 1, 0, 3, h);
  detailCache = { canvas: off };
}

function computePeaksRange(mono, w, fa, fb) {
  // wie computePeaks, aber mit Bereichen außerhalb der Datei (→ 0)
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

function drawAll() {
  if (!L.loaded) return;
  renderOverviewCache();
  renderDetailCache();
  drawOverlay();
  updateInfo();
}

function drawOverlay() {
  if (!L.loaded) return;
  // Übersicht
  const co = cvO();
  if (!overviewCache || overviewCache.key !== `${co.width}x${co.height}`) renderOverviewCache();
  const g = co.getContext('2d');
  const w = co.width, h = co.height;
  g.drawImage(overviewCache.canvas, 0, 0);
  const xs = (L.start / L.dur) * w, xe = ((L.start + regionLen()) / L.dur) * w;
  g.fillStyle = 'rgba(255,106,43,0.28)';
  g.fillRect(xs, 0, Math.max(2, xe - xs), h);
  g.fillStyle = '#ff6a2b';
  g.fillRect(xs, 0, 2, h); g.fillRect(Math.max(xs + 2, xe - 2), 0, 2, h);
  // Detail
  const cd = cvD();
  if (!detailCache) renderDetailCache();
  const gd = cd.getContext('2d');
  gd.drawImage(detailCache.canvas, 0, 0);
  if (playFrac >= 0) {
    const { a, b } = detailView();
    const t = L.start + playFrac * regionLen();
    const px = ((t - a) / (b - a)) * cd.width;
    gd.fillStyle = L.playing === 'result' ? '#3ccf91' : '#ffffff';
    gd.fillRect(px - 1, 0, 2, cd.height);
    g.fillStyle = '#ffffff';
    g.fillRect((t / L.dur) * w, 0, 1, h);
  }
}

function initCanvas() {
  // Übersicht: tippen setzt Start, im Ausschnitt ziehen verschiebt
  const co = cvO();
  let drag = null;
  const tAt = (e, cv) => { const r = cv.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * L.dur; };
  co.addEventListener('pointerdown', (e) => {
    if (!L.loaded) return;
    co.setPointerCapture(e.pointerId);
    const t = tAt(e, co);
    if (t >= L.start && t <= L.start + regionLen()) drag = { off: t - L.start };
    else { drag = { off: regionLen() / 2 }; setStart(t - drag.off); }
  });
  co.addEventListener('pointermove', (e) => { if (drag) { setStart(tAt(e, co) - drag.off); } });
  const endO = () => { if (drag) { drag = null; restartIfOrig(); } };
  co.addEventListener('pointerup', endO);
  co.addEventListener('pointercancel', endO);

  // Detail: horizontal ziehen = fein verschieben (Wellenform folgt dem Finger)
  const cd = cvD();
  let dd = null;
  cd.addEventListener('pointerdown', (e) => {
    if (!L.loaded) return;
    cd.setPointerCapture(e.pointerId);
    const { a, b } = detailView();
    dd = { x: e.clientX, start: L.start, secPerPx: (b - a) / cd.getBoundingClientRect().width };
  });
  cd.addEventListener('pointermove', (e) => {
    if (!dd) return;
    const t = dd.start - (e.clientX - dd.x) * dd.secPerPx;
    L.start = clampStart(t);
    invalidate();
    renderDetailCache();
    drawOverlay();
  });
  const endD = () => {
    if (!dd) return;
    dd = null;
    drawAll();
    restartIfOrig();
  };
  cd.addEventListener('pointerup', endD);
  cd.addEventListener('pointercancel', endD);
}

// hum.js — Tab „Summen“: Melodie übers Handymikrofon einsummen/einsingen. Metronom im eingestellten Tempo,
// Tonhöhe wird live erkannt, danach automatisch aufs Raster und die Tonart gezogen. Falsche Töne hoch/runter ziehen,
// 1/2/4/8 Takte zuschneiden, einen von 50 Klängen wählen und als Loop in die .all oder als WAV.
//  1 Aufnehmen → 2 Noten → 3 Zuschnitt → 4 Klang & Export
import * as E from './e2s.js';
import * as H from './humcore.js';
import * as Y from './humsynth.js';
import { audioCtx } from './audio.js';
import { play, stop, playingKey, progress, swap, drawWave, toAllDialog, saveWav, peaksOf } from './fxcore.js';
import { knob, initKnobs, addKnobFormat } from './knob.js';
import { $, $$, esc, toast, ic, alertDialog } from './ui.js';

const KEY = 'msm.hum';
export const STEPS = [
  { id: 'rec', label: 'Aufnehmen', title: 'Melodie einsummen', hint: 'Tempo einstellen, Aufnehmen drücken und nach dem Vorzählen summen oder singen – so lange du willst. Stopp beendet die Aufnahme.' },
  { id: 'notes', label: 'Noten', title: 'Noten prüfen', hint: 'Die Töne liegen schon im Raster und in der Tonart. Einen falschen Ton antippen und hoch oder runter ziehen.' },
  { id: 'cut', label: 'Zuschnitt', title: 'Zuschneiden', hint: 'Wähle 1, 2, 4 oder 8 Takte. Tippe in die Noten, um das Fenster dorthin zu setzen, oder schiebe es mit den Pfeilen.' },
  { id: 'sound', label: 'Klang', title: 'Klang & Export', hint: 'Einen von 50 Klängen antippen – er spielt sofort im Loop. Dann Feinschliff und ab in die .all.' },
];
const BARS = [1, 2, 4, 8];
const MAX_SEC = 180;
const DEF = { v: 1, step: 0, bpm: 140, recBpm: 140, countIn: 1, met: 0.6, grid: 4, key: 'auto', lat: 0, autoLat: 0.04, raw: [], notes: [], detKey: null, tun: 0, bars: 4, start: 0, preset: 'hardlead', tw: Y.defaultTweaks(), name: '' };

let S = load();
let switchTab = () => {}, sel = -1, undo = [], R = { full: null, loop: null }, part = 'mel';
let rec = null, voice = null, raf = 0, liveTimer = 0;

function load() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { s = {}; }
  s = { ...DEF, ...s, tw: { ...Y.defaultTweaks(), ...(s.tw || {}) } };
  const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
  s.step = num(s.step | 0, 0, STEPS.length - 1, 0);
  s.bpm = Math.round(num(s.bpm, 60, 220, 140)); s.recBpm = num(s.recBpm, 60, 220, s.bpm);
  s.countIn = [0, 1, 2].includes(s.countIn) ? s.countIn : 1;
  s.grid = H.GRIDS.some((g) => g[0] === s.grid) ? s.grid : 4;
  s.bars = BARS.includes(s.bars) ? s.bars : 4;
  s.raw = Array.isArray(s.raw) ? s.raw.filter((r) => r && Number.isFinite(r.t0) && Number.isFinite(r.t1) && Number.isFinite(r.pf)) : [];
  s.notes = Array.isArray(s.notes) ? s.notes.filter((n) => n && Number.isInteger(n.s) && n.s >= 0 && n.l >= 1 && Number.isFinite(n.m)) : [];
  if (!Y.PRESETS.some((p) => p.id === s.preset)) s.preset = DEF.preset;
  return s;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll */ } }
const de = (x, n = 0) => x.toFixed(n).replace('.', ',');
const spb = () => S.grid * 4; // Schritte pro Takt
const totalBars = () => Math.max(1, Math.ceil(H.lastStep(S.notes) / spb()));
const preset = () => Y.presetById(S.preset);
const keyText = () => (S.key === 'chrom' ? 'Chromatisch' : S.detKey == null ? '–' : H.keyName(S.detKey));
const hasNotes = () => S.notes.length > 0;

// ---------------------------------------------------------------- Noten aus der Aufnahme ableiten
function rebuild() {
  const q = H.quantize(S.raw, { bpm: S.recBpm, grid: S.grid, offset: S.autoLat + S.lat / 1000, key: S.key });
  S.notes = q.notes; S.detKey = q.key; S.tun = q.tun; sel = -1;
}
function pushUndo() { undo.push(JSON.stringify({ notes: S.notes, grid: S.grid, key: S.key, lat: S.lat, detKey: S.detKey })); if (undo.length > 50) undo.shift(); }
function doUndo() {
  if (!undo.length) return toast('Nichts zum Rückgängigmachen', 1200);
  Object.assign(S, JSON.parse(undo.pop())); sel = -1; save(); schedule(); view(); toast('Rückgängig', 900);
}
const maxStart = () => Math.max(0, totalBars() - S.bars);
function clampCrop() { S.start = Math.max(0, Math.min(S.start, maxStart())); }

// ---------------------------------------------------------------- Rendern (Worker)
let worker = null, wid = 0, timer = 0;
const pend = new Map();
function renderAsync(notes, opts) {
  const msg = { notes, preset: S.preset, opts };
  if (worker === null) {
    try {
      worker = new Worker(new URL('./hum-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data.pcm); } };
      worker.onerror = () => { worker = false; for (const [id, p] of pend) { pend.delete(id); p(null); } };
    } catch (e) { worker = false; }
  }
  if (!worker) return new Promise((res) => setTimeout(() => res(Y.render(msg.notes, msg.preset, msg.opts)), 0));
  return new Promise((res) => { const id = ++wid; pend.set(id, res); worker.postMessage({ id, ...JSON.parse(JSON.stringify(msg)) }); });
}
function jobs() {
  const base = { bpm: S.bpm, grid: S.grid, tweaks: S.tw };
  return {
    full: { notes: S.notes, opts: { ...base, steps: totalBars() * spb() } },
    loop: { notes: H.crop(S.notes, S.start * spb(), S.bars * spb()), opts: { ...base, steps: S.bars * spb() } },
  };
}
function schedule(ms = 120) {
  clearTimeout(timer);
  if (!hasNotes()) { R = { full: null, loop: null }; drawPlayer(); return; }
  timer = setTimeout(async () => {
    const J = jobs(), want = S.step <= 1 ? ['full', 'loop'] : ['loop', 'full'];
    for (const k of want) {
      const sig = JSON.stringify([J[k], S.preset]);
      if (R[k]?.sig === sig) continue;
      const pcm = await renderAsync(J[k].notes, J[k].opts);
      if (!pcm || JSON.stringify([jobs()[k], S.preset]) !== sig) continue;
      R[k] = { sig, pcm, peaks: peaksOf(pcm, 400) };
      if (playingKey() === 'hm:' + k) swap('hm:' + k, pcm, true);
      drawPlayer(); renderInfo();
    }
  }, ms);
}

// ---------------------------------------------------------------- Aufnahme
async function startRec() {
  if (!navigator.mediaDevices?.getUserMedia) return alertDialog('Kein Mikrofon', 'Dieser Browser erlaubt keinen Zugriff aufs Mikrofon. Öffne die App über https in Safari oder Chrome.');
  stop();
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) { /* ignore */ }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  } catch (e) {
    restoreSession();
    return alertDialog('Mikrofon gesperrt', 'Die App darf das Mikrofon nicht benutzen. Erlaube den Zugriff in den Einstellungen (iPhone: Einstellungen → Safari → Mikrofon, bzw. beim Home-Bildschirm-Symbol nach dem Neustart erneut erlauben).');
  }
  const c = audioCtx();
  try { await c.resume(); } catch (e) { /* ignore */ }
  const sr = c.sampleRate, src = c.createMediaStreamSource(stream), sink = c.createGain();
  sink.gain.value = 0; sink.connect(c.destination);
  const beat = 60 / S.bpm, t0 = c.currentTime + 0.25, bar1 = t0 + S.countIn * 4 * beat;
  const track = stream.getAudioTracks()[0];
  const inLat = track?.getSettings?.().latency || 0.01;
  const outLat = (c.outputLatency || 0) + (c.baseLatency || 0);
  rec = { c, sr, stream, src, sink, node: null, tracker: new H.PitchTracker(sr), chunks: [], first: null, next: null, beat, t0, bar1, nextClick: 0, clickT: t0, lat: outLat + inLat || 0.04, live: [] };
  const onChunk = (buf, frame) => {
    if (!rec) return;
    if (rec.first === null) { rec.first = frame; rec.next = frame; }
    const gap = frame - rec.next;
    if (gap > 0 && gap < sr) { const z = new Float32Array(gap); rec.tracker.push(z); rec.chunks.push(z); }
    rec.next = frame + buf.length;
    rec.tracker.push(buf); rec.chunks.push(buf);
    if ((rec.next / sr) - rec.bar1 > MAX_SEC) { toast('3 Minuten erreicht – Aufnahme beendet', 2500); stopRec(); }
  };
  try {
    if (c.audioWorklet && window.AudioWorkletNode) {
      await c.audioWorklet.addModule(new URL('./hum-rec.js', import.meta.url));
      rec.node = new AudioWorkletNode(c, 'msm-hum-rec', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
      rec.node.port.onmessage = (e) => onChunk(e.data.buf, e.data.frame);
    } else throw new Error('kein Worklet');
  } catch (e) {
    rec.node = c.createScriptProcessor(2048, 1, 1);
    rec.node.onaudioprocess = (ev) => onChunk(ev.inputBuffer.getChannelData(0).slice(), Math.round((c.currentTime - 2048 / sr) * sr));
  }
  src.connect(rec.node); rec.node.connect(sink);
  rec.sched = setInterval(metronome, 25); metronome();
  liveTimer = setInterval(updateLive, 220);
  view(); tick();
}
function metronome() {
  if (!rec) return;
  const c = rec.c;
  while (rec.clickT < c.currentTime + 0.15) {
    if (S.met > 0.01) {
      const o = c.createOscillator(), g = c.createGain(), down = rec.nextClick % 4 === 0;
      o.frequency.value = down ? 2000 : 1500; o.type = 'sine';
      const v = S.met * (rec.clickT < rec.bar1 ? 0.9 : 0.7) * (down ? 1 : 0.7);
      g.gain.setValueAtTime(0.0001, rec.clickT); g.gain.exponentialRampToValueAtTime(v, rec.clickT + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, rec.clickT + 0.05);
      o.connect(g).connect(c.destination); o.start(rec.clickT); o.stop(rec.clickT + 0.06);
    }
    rec.nextClick++; rec.clickT += rec.beat;
  }
}
/** Messpunkte mit Zeiten relativ zum ersten Takt */
function recFrames() {
  const off = rec.first === null ? 0 : rec.first / rec.sr - rec.bar1;
  return rec.tracker.frames.map((f) => ({ ...f, t: f.t + off }));
}
function updateLive() {
  if (!rec) return;
  const fr = recFrames();
  rec.trace = fr;
  rec.live = H.quantize(H.segment(fr), { bpm: S.bpm, grid: S.grid, offset: rec.lat + S.lat / 1000, key: 'chrom' }).notes;
  const last = fr[fr.length - 1];
  const el = $('#hmLiveNote');
  if (el) {
    const v = last && last.c > 0.75 && last.rms > 0.004 && last.hz >= H.F_MIN && last.hz <= H.F_MAX;
    el.textContent = v ? H.noteName(Math.round(H.hzToMidi(last.hz))) : '·';
  }
  drawRoll();
}
function restoreSession() { try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ } }
function stopRec(cancel = false) {
  if (!rec) return;
  const r = rec; rec = null;
  clearInterval(r.sched); clearInterval(liveTimer);
  try { r.src.disconnect(); r.node.disconnect(); r.sink.disconnect(); } catch (e) { /* ignore */ }
  if (r.node.port) r.node.port.onmessage = null; else r.node.onaudioprocess = null;
  r.stream.getTracks().forEach((t) => t.stop());
  restoreSession();
  if (cancel) { view(); return; }
  rec = r; const fr = recFrames(); rec = null;
  const raw = H.segment(fr).filter((n) => n.t1 > 0);
  // Stimme zum Vergleichen behalten (ab Takt 1, auf 48 kHz)
  voice = null;
  if (r.first !== null) {
    let n = 0; for (const c of r.chunks) n += c.length;
    const all = new Float32Array(n); let o = 0; for (const c of r.chunks) { all.set(c, o); o += c.length; }
    const from = Math.max(0, Math.round((r.bar1 + r.lat - r.first / r.sr) * r.sr));
    voice = resample(all.subarray(from), r.sr, Y.RATE);
    let pk = 0; for (const v of voice) pk = Math.max(pk, Math.abs(v));
    if (pk > 0) for (let i = 0; i < voice.length; i++) voice[i] *= 0.89 / pk;
  }
  if (!raw.length) { view(); return toast('Keine Melodie erkannt – lauter oder näher ans Mikrofon', 3200); }
  pushUndo();
  S.raw = raw; S.recBpm = S.bpm; S.autoLat = r.lat;
  rebuild();
  const tb = totalBars();
  S.bars = tb <= 1 ? 1 : tb <= 2 ? 2 : tb <= 4 ? 4 : 8;
  S.start = H.bestStart(S.notes, spb(), S.bars);
  S.step = 1; part = 'mel';
  save(); R = { full: null, loop: null }; schedule(0); view();
  toast(`${S.notes.length} Noten erkannt${S.detKey != null && S.key === 'auto' ? ` · ${H.keyName(S.detKey)}` : ''}`, 2200);
}
function resample(x, from, to) {
  if (from === to) return Float32Array.from(x);
  const n = Math.floor((x.length * to) / from), out = new Float32Array(n), r = from / to;
  for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), f = p - k; out[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f; }
  return out;
}

// ---------------------------------------------------------------- Ton-Vorschau beim Ziehen
function beep(m) {
  const c = audioCtx(), t = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.type = 'triangle'; o.frequency.value = H.midiToHz(m);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.3);
}

// ---------------------------------------------------------------- Notenrolle
const GUT = 34;
const stepW = () => 56 / S.grid;
let range = null, drag = null;
function rollRange(notes) {
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { lo = Math.min(lo, n.m); hi = Math.max(hi, n.m); }
  if (!Number.isFinite(lo)) { lo = 55; hi = 67; }
  lo -= 3; hi += 3;
  while (hi - lo < 14) { lo--; hi++; }
  const rows = hi - lo + 1, rowH = Math.max(10, Math.min(20, Math.floor(330 / rows)));
  return { lo, hi, rows, rowH };
}
function rollNotes() { return rec ? rec.live : S.notes; }
function layoutRoll() {
  const box = $('#hmRoll');
  if (!box) return;
  if (!drag) range = rollRange(rollNotes());
  const steps = Math.max(rec ? Math.ceil(Math.max(0, (rec.c.currentTime - rec.bar1) / (60 / S.bpm / S.grid))) + spb() : 0, totalBars() * spb(), spb() * 2);
  $('#hmSp').style.width = (GUT + steps * stepW() + 40) + 'px';
  $('#hmCv').style.height = range.rows * range.rowH + 'px';
}
function drawRoll() {
  const cv = $('#hmCv'), box = $('#hmRoll');
  if (!cv || !box) return;
  layoutRoll();
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = box.clientWidth, Hh = range.rows * range.rowH;
  if (!W) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hh * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, Hh);
  const sw = stepW(), rh = range.rowH, x0 = box.scrollLeft, bs = spb();
  if (rec) { // beim Aufnehmen mitlaufen
    const now = (rec.c.currentTime - rec.bar1) / (60 / S.bpm / S.grid);
    const want = Math.max(0, GUT + now * sw - W * 0.75);
    if (want > box.scrollLeft) box.scrollLeft = want;
  }
  const X = (step) => GUT + step * sw - x0, Yr = (m) => (range.hi - m) * rh;
  // Zeilen (schwarze Tasten dunkler)
  for (let m = range.lo; m <= range.hi; m++) {
    const pc = ((m % 12) + 12) % 12, black = [1, 3, 6, 8, 10].includes(pc);
    const inK = S.detKey != null && S.key !== 'chrom' && H.inKey(m, S.detKey);
    g.fillStyle = black ? 'rgba(0,0,0,0.28)' : inK ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.02)';
    g.fillRect(GUT, Yr(m), W - GUT, rh);
    if (pc === 0) { g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(GUT, Yr(m) + rh - 1, W - GUT, 1); }
  }
  // Raster
  const s0 = Math.max(0, Math.floor((x0 - GUT) / sw) - 1), s1 = Math.ceil((x0 + W) / sw) + 1;
  for (let s = s0; s <= s1; s++) {
    const x = Math.round(X(s));
    if (x < GUT) continue;
    g.fillStyle = s % bs === 0 ? 'rgba(255,255,255,0.28)' : s % S.grid === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.035)';
    g.fillRect(x, 0, 1, Hh);
    if (s % bs === 0) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.font = '600 10px -apple-system, system-ui, sans-serif'; g.fillText(String(s / bs + 1), x + 3, 11); }
  }
  // Zuschnitt-Fenster
  if (!rec && hasNotes() && S.step >= 1) {
    const a = X(S.start * bs), b = X((S.start + S.bars) * bs);
    g.fillStyle = S.step >= 2 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.18)';
    if (a > GUT) g.fillRect(GUT, 0, a - GUT, Hh);
    if (b < W) g.fillRect(Math.max(GUT, b), 0, W - Math.max(GUT, b), Hh);
    if (S.step >= 2) { g.strokeStyle = '#ffd60a'; g.lineWidth = 2; g.strokeRect(a + 1, 1, b - a - 2, Hh - 2); }
  }
  // Tonhöhen-Spur beim Aufnehmen
  if (rec?.trace) {
    const dt = 60 / S.bpm / S.grid, off = rec.lat + S.lat / 1000;
    g.fillStyle = 'rgba(100,210,255,0.55)';
    for (const f of rec.trace) {
      if (f.c < 0.75 || f.rms < 0.004 || f.hz < H.F_MIN || f.hz > H.F_MAX) continue;
      const x = X((f.t - off) / dt); if (x < GUT || x > W) continue;
      g.fillRect(x, Yr(H.hzToMidi(f.hz)) + rh / 2 - 1, 2, 2);
    }
  }
  // Noten
  const notes = rollNotes();
  notes.forEach((n, i) => {
    const x = X(n.s), w = n.l * sw, y = Yr(n.m);
    if (x + w < GUT || x > W) return;
    const on = i === sel && !rec, out = S.detKey != null && S.key !== 'chrom' && !H.inKey(n.m, S.detKey);
    g.fillStyle = on ? '#ffd60a' : out ? '#ff9f0a' : rec ? '#64d2ff' : '#bf8cff';
    roundRect(g, Math.max(GUT, x + 1), y + 1, Math.max(3, w - 2 - Math.max(0, GUT - x)), rh - 2, Math.min(4, rh / 3));
    if (w > 26 && rh >= 12) { g.fillStyle = on ? '#000' : 'rgba(0,0,0,0.7)'; g.font = `600 ${Math.min(11, rh - 3)}px -apple-system, system-ui, sans-serif`; g.fillText(H.noteName(n.m), Math.max(GUT, x) + 4, y + rh / 2 + 4); }
  });
  // Abspielposition
  const pk = playingKey();
  if (pk === 'hm:full' || pk === 'hm:loop' || pk === 'hm:voice') {
    const pr = progress(pk);
    const st = pk === 'hm:loop' ? S.start * bs + pr * S.bars * bs : pr * (pk === 'hm:voice' ? voiceSteps() : totalBars() * bs);
    const x = X(st);
    if (x >= GUT && x <= W) { g.fillStyle = '#fff'; g.fillRect(x, 0, 1.5, Hh); }
  }
  // Notennamen links
  g.fillStyle = 'rgba(20,20,24,0.92)'; g.fillRect(0, 0, GUT, Hh);
  g.font = `600 ${Math.min(10, rh - 2)}px -apple-system, system-ui, sans-serif`;
  for (let m = range.lo; m <= range.hi; m++) {
    const pc = ((m % 12) + 12) % 12;
    if (pc === 0 || rh >= 14 || m === range.lo || m === range.hi) { g.fillStyle = pc === 0 ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.4)'; g.fillText(H.noteName(m), 3, Yr(m) + rh / 2 + 3.5); }
  }
}
const voiceSteps = () => (voice ? voice.length / Y.RATE / (60 / S.recBpm / S.grid) : 1);
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill();
}
function hit(e) {
  const cv = $('#hmCv'), box = $('#hmRoll'), r = cv.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const step = (x - GUT + box.scrollLeft) / stepW(), m = range.hi - Math.floor(y / range.rowH);
  let best = -1, bd = 9;
  S.notes.forEach((n, i) => { const d = Math.abs(n.m - m); if (step >= n.s - 0.3 && step < n.s + n.l + 0.3 && d <= 1 && d < bd) { bd = d; best = i; } });
  return { x, y, step, m, idx: best };
}
function onRollDown(e) {
  if (rec || !hasNotes() || e.button > 0) return;
  const h = hit(e);
  if (h.x < GUT) return;
  if (S.step === 2) { // Zuschnitt: Fenster an den getippten Takt setzen
    S.start = Math.max(0, Math.min(maxStart(), Math.floor(h.step / spb()))); save(); schedule(); view(); return;
  }
  if (h.idx < 0) { if (sel >= 0) { sel = -1; renderNoteBar(); drawRoll(); } return; }
  sel = h.idx;
  drag = { idx: h.idx, y0: h.y, m0: S.notes[h.idx].m, snap: JSON.stringify({ notes: S.notes, grid: S.grid, key: S.key, lat: S.lat, detKey: S.detKey }), moved: false, id: e.pointerId };
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
  beep(S.notes[h.idx].m);
  renderNoteBar(); drawRoll();
}
function onRollMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const r = $('#hmCv').getBoundingClientRect(), y = e.clientY - r.top;
  const m = Math.max(24, Math.min(108, drag.m0 + Math.round((drag.y0 - y) / range.rowH)));
  const n = S.notes[drag.idx];
  if (n.m !== m) { n.m = m; drag.moved = true; beep(m); renderNoteBar(); drawRoll(); }
}
function onRollUp() {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.moved) { undo.push(d.snap); if (undo.length > 50) undo.shift(); save(); schedule(); renderHead(); }
  drawRoll();
}

// ---------------------------------------------------------------- Seiten
const chips = (attr, list, cur, cls = '') => `<div class="fx-chips ${cls}">${list.map(([v, l]) => `<button class="fx-chip${v === cur ? ' on' : ''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
const card = (title, inner, cls = '') => `<section class="kb-card ${cls}"><h3>${title}</h3>${inner}</section>`;
const roll = () => `<div class="hm-roll" id="hmRoll"><canvas id="hmCv" aria-label="Notenrolle"></canvas><div class="hm-sp" id="hmSp"></div></div>`;
const latNorm = () => (S.lat + 150) / 400;

function pageRec() {
  const on = !!rec;
  return `<div class="hm-recbox${on ? ' on' : ''}">
      <div class="hm-recrow">
        <button class="hm-rec${on ? ' on' : ''}" data-act="${on ? 'stoprec' : 'rec'}" aria-label="${on ? 'Stopp' : 'Aufnehmen'}"><span></span></button>
        <div class="hm-recinfo">
          <div class="hm-beats" id="hmBeats">${'<i></i>'.repeat(4)}</div>
          <b id="hmRecState">${on ? 'Vorzählen …' : 'Bereit'}</b>
          <small id="hmRecSub">${on ? '' : `${S.bpm} BPM · ${S.countIn ? `${S.countIn} Takt${S.countIn > 1 ? 'e' : ''} vorzählen` : 'ohne Vorzählen'}`}</small>
        </div>
        <div class="hm-livenote"><small>Ton</small><b id="hmLiveNote">·</b></div>
      </div>
      ${on ? roll() : ''}
      ${on ? '<button class="btn small ghost" data-act="cancelrec">Verwerfen</button>' : ''}
    </div>
    ${on ? '' : card('Tempo', `
      <div class="kb-big lcd"><small>BPM</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><input type="number" id="hmBpm" inputmode="numeric" min="60" max="220" value="${S.bpm}" aria-label="Tempo"><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
      ${chips('data-bpm', [120, 130, 140, 150, 160, 170, 180].map((b) => [b, b]), S.bpm, 'kb-center')}`)
    + card('Metronom', `${chips('data-cin', [[0, 'Kein Vorzählen'], [1, '1 Takt vorzählen'], [2, '2 Takte']], S.countIn)}
      <div class="kb-row">${knob({ attr: 'data-hk="met"', value: S.met, def: 0.6, label: 'Lautstärke' })}<p class="fx-hint">Mit Kopfhörern landet das Klicken nicht im Mikrofon – geht aber auch ohne. Summe oder singe auf „da“, „du“ oder „na“: deutliche Anfänge werden besser getrennt.</p></div>`)
    + (hasNotes() ? card('Letzte Aufnahme', `<p class="fx-hint">${S.notes.length} Noten · ${totalBars()} Takte · ${esc(keyText())}. Eine neue Aufnahme ersetzt sie (↶ holt sie zurück).</p><button class="btn small" data-go="1">Zu den Noten${ic('chev-r')}</button>`) : '')}`;
}
function pageNotes() {
  if (!hasNotes()) return emptyHint();
  const tunCt = Math.round(S.tun * 100);
  const keyOpts = [['auto', `Automatisch${S.detKey != null ? ` (${H.keyName(S.detKey)})` : ''}`], ['chrom', 'Chromatisch (alle Töne)'], ...Array.from({ length: 24 }, (_, k) => [String(k), H.keyName(k)])];
  return `${roll()}<div class="hm-notebar" id="hmNoteBar"></div>`
    + card('Automatische Korrektur', `
      <div class="hm-set"><span>Raster</span>${chips('data-grid', H.GRIDS, S.grid)}</div>
      <div class="hm-set"><span>Tonart</span><select id="hmKey">${keyOpts.map(([v, l]) => `<option value="${v}"${String(S.key) === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <p class="fx-hint">${Math.abs(tunCt) >= 5 ? `Deine Stimme lag im Schnitt ${Math.abs(tunCt)} Cent zu ${tunCt > 0 ? 'hoch' : 'tief'} – ist ausgeglichen. ` : ''}Töne außerhalb der Tonart rücken auf den nächsten passenden Ton; Anfänge und Längen rasten im Raster ein. Orange = liegt außerhalb der Tonart (nach Hand verschoben).</p>
      <div class="kb-row">${knob({ attr: 'data-hk="lat"', value: latNorm(), def: 0.375, label: 'Versatz', fmt: 'hm:lat' })}<p class="fx-hint">Liegen alle Töne einen Tick zu spät oder zu früh im Raster? Mit dem Versatz verschieben. Ändern von Raster, Tonart oder Versatz rechnet die Noten neu – ↶ holt Handänderungen zurück.</p></div>`)
    + `<div class="hm-row2"><button class="btn small" data-act="rerec">${ic('undo')}Neu aufnehmen</button></div>`;
}
function renderNoteBar() {
  const el = $('#hmNoteBar');
  if (!el) return;
  const n = S.notes[sel];
  el.innerHTML = n
    ? `<div class="hm-nb-l"><b>${H.noteName(n.m)}</b><small>Takt ${Math.floor(n.s / spb()) + 1} · ${n.l} × ${H.GRIDS.find((g) => g[0] === S.grid)[1].replace(' T', '-Triole')}</small></div>
      <button class="btn small" data-nm="-12" aria-label="Oktave tiefer">−8va</button><button class="btn small" data-nm="-1" aria-label="Halbton tiefer">${ic('down')}</button><button class="btn small" data-nm="1" aria-label="Halbton höher">${ic('up')}</button><button class="btn small" data-nm="12" aria-label="Oktave höher">+8va</button><button class="btn small danger" data-act="del" aria-label="Note löschen">${ic('trash')}</button>`
    : `<div class="hm-nb-l"><b>Alles</b><small>Note antippen und ziehen</small></div>
      <button class="btn small" data-tr="-12">−8va</button><button class="btn small" data-tr="-1" aria-label="Alles Halbton tiefer">${ic('down')}</button><button class="btn small" data-tr="1" aria-label="Alles Halbton höher">${ic('up')}</button><button class="btn small" data-tr="12">+8va</button>`;
}
function pageCut() {
  if (!hasNotes()) return emptyHint();
  const tb = totalBars(), notes = H.crop(S.notes, S.start * spb(), S.bars * spb());
  return `${chips('data-bars', BARS.map((b) => [b, `${b} Takt${b > 1 ? 'e' : ''}`]), S.bars, 'kb-center')}
    <div class="hm-cutnav"><button class="btn small" data-shift="-1" aria-label="Einen Takt früher"${S.start > 0 ? '' : ' disabled'}>${ic('chev-l')}</button>
      <div><b>Takt ${S.start + 1}${S.bars > 1 ? `–${S.start + S.bars}` : ""}</b><small>von ${tb} · ${notes.length} Noten</small></div>
      <button class="btn small" data-shift="1" aria-label="Einen Takt später"${S.start < maxStart() ? '' : ' disabled'}>${ic('chev-r')}</button></div>
    ${roll()}
    <div class="hm-row2"><button class="btn small" data-act="best">${ic('target')}Beste Stelle finden</button></div>
    <p class="fx-hint">Der Ausschnitt wird als nahtloser Loop gerechnet: Ausklang, Echo und Hall laufen vom Ende in den Anfang über.</p>`;
}
function pageSound() {
  if (!hasNotes()) return emptyHint();
  const P = preset();
  return Y.CATS.map(([c, label]) => `<h3 class="kb-grp">${label}</h3><div class="hm-presets">${Y.PRESETS.filter((p) => p.cat === c).map((p) => `<button class="hm-pre${p.id === S.preset ? ' on' : ''}" data-pre="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('')}</div>`).join('')
    + card(`Feinschliff · ${esc(P.name)}`, `
      <div class="hm-set"><span>Oktave</span>${chips('data-oct', [-2, -1, 0, 1, 2].map((o) => [o, o > 0 ? `+${o}` : o < 0 ? `−${-o}` : '0']), S.tw.oct)}</div>
      <div class="fx-knobs">${Y.TWEAKS.map(([k, l]) => knob({ attr: `data-hk="tw.${k}"`, value: S.tw[k], def: 0.5, label: l, fmt: k === 'bright' ? 'pm' : '' })).join('')}</div>
      <div class="hm-set"><span>Tempo</span><div class="lcd hm-lcd"><button data-bpmstep="-1" aria-label="Langsamer">−</button><b>${S.bpm}</b><button data-bpmstep="1" aria-label="Schneller">+</button></div><small>${S.bpm !== S.recBpm ? `aufgenommen mit ${S.recBpm}` : 'BPM'}</small></div>`)
    + card('Export', `
      <input type="text" class="kb-name" id="hmName" maxlength="16" value="${esc(sampleName())}" autocomplete="off" aria-label="Name" placeholder="Name">
      <div class="hm-row2"><button class="btn primary" data-act="toall">${ic('arrow-in')}In die .all</button><button class="btn" data-act="wav">${ic('download')}Als WAV</button></div>
      <p class="fx-hint">${S.bars} Takt${S.bars > 1 ? 'e' : ''} bei ${S.bpm} BPM = ${de((S.bars * 4 * 60) / S.bpm, 2)} s, Mono 48 kHz. In der .all als Loop (Kategorie Phrase) – auf dem Electribe einfach im selben Tempo abspielen.</p>`);
}
const sampleName = () => S.name || `${preset().name.split(/[ -]/)[0]} ${S.bpm}`.slice(0, 16);
const emptyHint = () => `<div class="kb-card hm-empty"><p>Noch keine Melodie. Zuerst im Schritt „Aufnehmen“ etwas einsummen.</p><button class="btn primary" data-go="0">${ic('mic')}Zur Aufnahme</button></div>`;
const PAGES = { rec: pageRec, notes: pageNotes, cut: pageCut, sound: pageSound };

// ---------------------------------------------------------------- Kopf, Player, Ansicht
function renderHead() {
  const el = $('#hmHead');
  if (!el) return;
  el.innerHTML = `
    <div class="lcd"><small>Tempo</small><div><button data-bpmstep="-1" aria-label="Langsamer"${rec ? ' disabled' : ''}>−</button><b>${S.bpm}</b><button data-bpmstep="1" aria-label="Schneller"${rec ? ' disabled' : ''}>+</button></div></div>
    <button class="lcd lcd-btn" data-go="1"><small>Tonart</small><b>${esc(keyText())}</b></button>
    <button class="lcd lcd-btn" data-go="3"><small>Klang</small><b>${esc(preset().name)}</b></button>
    <button class="lcd lcd-btn kb-undo" data-act="undo" aria-label="Rückgängig"${undo.length && !rec ? '' : ' disabled'}><small>Zurück</small><b>↶</b></button>`;
}
function renderSteps() {
  $('#hmSteps').innerHTML = STEPS.map((s, i) => `<button class="kb-pill${i === S.step ? ' on' : i < S.step ? ' done' : ''}" data-go="${i}"${rec ? ' disabled' : ''}><span>${i + 1}</span>${esc(s.label)}</button>`).join('');
}
const playKey = () => (S.step === 1 ? (part === 'voice' && voice ? 'hm:voice' : 'hm:full') : 'hm:loop');
function renderPlayer() {
  const show = hasNotes() && S.step > 0 && !rec;
  $('#hmPlayer').hidden = !show;
  if (!show) return;
  $('#hmParts').hidden = S.step !== 1 || !voice;
  $('#hmParts').innerHTML = [['mel', 'Melodie'], ['voice', 'Deine Stimme']].map(([k, l]) => `<button class="${part === k ? 'on' : ''}" data-part="${k}">${l}</button>`).join('');
  const on = playingKey() === playKey();
  $('#hmPlay').classList.toggle('on', on);
  $('#hmPlay').innerHTML = ic(on ? 'stop' : 'play');
  renderInfo();
}
function renderInfo() {
  const el = $('#hmInfo');
  if (!el) return;
  const k = playKey();
  el.textContent = k === 'hm:voice' ? 'Original-Aufnahme ab Takt 1'
    : k === 'hm:full' ? `Ganze Melodie · ${totalBars()} Takte · ${preset().name}${R.full ? '' : ' · wird berechnet …'}`
      : `Loop · Takt ${S.start + 1}${S.bars > 1 ? `–${S.start + S.bars}` : ""} · ${preset().name}${R.loop ? '' : ' · wird berechnet …'}`;
}
function drawPlayer() {
  const cv = $('#hmWave');
  if (!cv || $('#hmPlayer').hidden) return;
  const k = playKey(), pcmKey = k.slice(3);
  const peaks = k === 'hm:voice' ? (voice ? (voice.peaks ||= peaksOf(voice, 400)) : null) : R[pcmKey]?.peaks;
  drawWave(cv, peaks, { grid: k === 'hm:loop' ? S.bars * 4 : 0, prog: progress(k), color: k === 'hm:voice' ? '#64d2ff' : '#bf8cff', played: '#fff' });
}
function tick() {
  cancelAnimationFrame(raf);
  const loop = () => {
    if (rec) updateBeats();
    const pk = playingKey();
    if (pk?.startsWith('hm:')) { drawPlayer(); drawRoll(); }
    if (rec || pk?.startsWith('hm:')) raf = requestAnimationFrame(loop);
    else { renderPlayer(); drawPlayer(); drawRoll(); }
  };
  raf = requestAnimationFrame(loop);
}
function updateBeats() {
  const now = rec.c.currentTime, b = Math.floor((now - rec.t0) / rec.beat), inBar = ((b % 4) + 4) % 4;
  $$('#hmBeats i').forEach((el, i) => el.classList.toggle('on', b >= 0 && i === inBar));
  const st = $('#hmRecState'), sub = $('#hmRecSub');
  if (!st) return;
  if (now < rec.bar1) { st.textContent = b < 0 ? 'Gleich geht’s los' : `Vorzählen ${4 - inBar}`; sub.textContent = 'Nach dem Vorzählen einsetzen'; } else {
    const sec = now - rec.bar1;
    st.textContent = `Aufnahme · Takt ${Math.floor(sec / (rec.beat * 4)) + 1}`;
    sub.textContent = `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')} · ${rec.live.length} Noten`;
  }
}
function view() {
  renderHead(); renderSteps();
  const s = STEPS[S.step];
  $('#hmPage').innerHTML = `<h2 class="kb-title"><span>${S.step + 1}</span>${esc(s.title)}</h2><p class="kb-lead">${esc(s.hint)}</p>${PAGES[s.id]()}`;
  $('#hmNav').innerHTML = rec ? '' : `<button class="btn" data-go="${S.step - 1}"${S.step ? '' : ' disabled'}>${ic('chev-l')}Zurück</button>
    <button class="btn primary" data-go="${S.step + 1}"${S.step < STEPS.length - 1 && hasNotes() ? '' : ' disabled'}>${S.step < STEPS.length - 1 ? esc(STEPS[S.step + 1].label) : 'Fertig'}${ic('chev-r')}</button>`;
  renderPlayer();
  renderNoteBar();
  const box = $('#hmRoll');
  if (box) {
    box.onscroll = () => drawRoll();
    const cv = $('#hmCv');
    cv.onpointerdown = onRollDown; cv.onpointermove = onRollMove; cv.onpointerup = onRollUp; cv.onpointercancel = onRollUp;
    layoutRoll();
    if (!rec && S.step >= 1) { // Fenster bzw. erste Note sichtbar machen
      const target = S.step >= 2 ? S.start * spb() : (S.notes[0]?.s ?? 0);
      box.scrollLeft = Math.max(0, target * stepW() - 8);
    }
    drawRoll();
  }
  drawPlayer();
}

// ---------------------------------------------------------------- Eingaben
function go(n) {
  if (rec) return;
  n = Math.max(0, Math.min(STEPS.length - 1, n));
  if (n > 0 && !hasNotes()) n = 0;
  const wasLoop = playingKey() === 'hm:loop', k = playKey();
  S.step = n; sel = -1; save();
  if (playingKey()?.startsWith('hm:') && playKey() !== k && !(wasLoop && playKey() === 'hm:loop')) stop();
  view(); schedule(0);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function setBpm(v) {
  const b = Math.round(Math.max(60, Math.min(220, +v || S.bpm)));
  if (b === S.bpm) return;
  S.bpm = b; save(); schedule(); view();
}
function togglePlay() {
  const k = playKey();
  if (playingKey() === k) { stop(); return; }
  const pcm = k === 'hm:voice' ? voice : R[k.slice(3)]?.pcm;
  if (!pcm) { toast('Wird noch berechnet …', 1000); schedule(0); return; }
  play(k, pcm, { loop: k !== 'hm:voice', onStop: () => { renderPlayer(); drawPlayer(); drawRoll(); } });
  renderPlayer(); tick();
}
function changeNotes(fn) {
  pushUndo(); fn(); save(); schedule(); renderHead(); renderNoteBar(); drawRoll();
}
async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.go != null) return go(+d.go);
  if (d.bpmstep) return setBpm(S.bpm + +d.bpmstep);
  if (d.bpm) return setBpm(+d.bpm);
  if (d.cin != null) { S.countIn = +d.cin; save(); return view(); }
  if (d.part) { part = d.part; if (playingKey()?.startsWith('hm:')) stop(); return renderPlayer(), drawPlayer(); }
  if (d.grid) { pushUndo(); S.grid = +d.grid; rebuild(); clampCrop(); save(); schedule(); return view(); }
  if (d.bars) { S.bars = +d.bars; clampCrop(); save(); schedule(); return view(); }
  if (d.shift) { S.start = Math.max(0, Math.min(maxStart(), S.start + +d.shift)); save(); schedule(); return view(); }
  if (d.nm && sel >= 0) return changeNotes(() => { const n = S.notes[sel]; n.m = Math.max(24, Math.min(108, n.m + +d.nm)); beep(n.m); });
  if (d.tr) return changeNotes(() => { for (const n of S.notes) n.m = Math.max(24, Math.min(108, n.m + +d.tr)); });
  if (d.pre) { S.preset = d.pre; save(); schedule(0); view(); if (playingKey() !== 'hm:loop') setTimeout(autoPlay, 0); return; }
  if (d.oct != null) { S.tw.oct = +d.oct; save(); schedule(); return view(); }
  if (b.id === 'hmPlay') return togglePlay();
  switch (d.act) {
    case 'rec': return startRec();
    case 'stoprec': return stopRec();
    case 'cancelrec': return stopRec(true);
    case 'rerec': return go(0);
    case 'undo': return doUndo();
    case 'del': if (sel >= 0) { changeNotes(() => { S.notes.splice(sel, 1); sel = -1; }); if (!hasNotes()) view(); } return;
    case 'best': S.start = H.bestStart(S.notes, spb(), S.bars); save(); schedule(); return view();
    case 'toall': {
      const pcm = await ensureLoop(); if (!pcm) return;
      const nm = await toAllDialog([{ name: sampleName(), pcm, loop: true }], switchTab, { cat: E.CAT.Phrase, what: 'Melodie', again: 'Weiter summen' });
      if (typeof nm === 'string') { S.name = nm; save(); }
      return;
    }
    case 'wav': { const pcm = await ensureLoop(); if (pcm) saveWav(pcm, sampleName()); return; }
    default:
  }
}
/** Nach Klangwahl automatisch den Loop spielen (wenn berechnet) */
async function autoPlay() {
  const pcm = await ensureLoop();
  if (pcm && S.step === 3 && playingKey() !== 'hm:loop') { play('hm:loop', pcm, { loop: true, onStop: () => { renderPlayer(); drawPlayer(); drawRoll(); } }); renderPlayer(); tick(); }
}
async function ensureLoop() {
  const J = jobs().loop, sig = JSON.stringify([J, S.preset]);
  if (R.loop?.sig === sig) return R.loop.pcm;
  const pcm = await renderAsync(J.notes, J.opts);
  if (!pcm) { toast('Berechnen fehlgeschlagen', 2000); return null; }
  R.loop = { sig, pcm, peaks: peaksOf(pcm, 400) };
  drawPlayer(); renderInfo();
  return pcm;
}
function onInput(e) {
  const t = e.target;
  const k = t.closest?.('[data-hk]')?.dataset.hk;
  if (k) {
    const v = +t.closest('[data-hk]').value;
    if (k === 'met') { S.met = v; save(); return; }
    if (k === 'lat') { if (e.type === 'change') { pushUndo(); S.lat = Math.round(v * 400 - 150); rebuild(); clampCrop(); save(); schedule(); renderHead(); renderNoteBar(); drawRoll(); } return; }
    if (k.startsWith('tw.')) { S.tw[k.slice(3)] = v; save(); if (e.type === 'change') schedule(0); return; }
  }
  if (t.id === 'hmBpm' && e.type === 'change') return setBpm(t.value);
  if (t.id === 'hmKey' && e.type === 'change') { pushUndo(); S.key = t.value === 'auto' || t.value === 'chrom' ? t.value : +t.value; rebuild(); save(); schedule(); return view(); }
  if (t.id === 'hmName') { S.name = t.value.slice(0, 16); save(); }
}

export function initHum(opts = {}) {
  switchTab = opts.switchTab || switchTab;
  addKnobFormat('hm:lat', (v) => { const ms = Math.round(v * 400 - 150); return (ms > 0 ? '+' : ms < 0 ? '−' : '') + Math.abs(ms) + ' ms'; });
  const el = $('#tab-hum');
  el.innerHTML = `
    <div class="fx-lcds kb-head" id="hmHead"></div>
    <div class="fx-player kb-player" id="hmPlayer" hidden>
      <button class="round-btn fx-bplay" id="hmPlay" aria-label="Abspielen"></button>
      <div class="fx-player-main">
        <div class="seg seg-full" id="hmParts"></div>
        <canvas class="fx-mix kb-wave" id="hmWave" aria-label="Wellenform"></canvas>
        <small id="hmInfo"></small>
      </div>
    </div>
    <div class="kb-steps" id="hmSteps"></div>
    <div class="kb-page" id="hmPage"></div>
    <div class="kb-nav" id="hmNav"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  initKnobs(el);
  window.addEventListener('resize', () => drawRoll());
  view();
}
export function onHumShown() { view(); if (hasNotes()) schedule(0); }
export function onHumHidden() { if (rec) stopRec(); if (playingKey()?.startsWith('hm:')) stop(); }

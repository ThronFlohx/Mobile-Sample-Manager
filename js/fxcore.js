// fxcore.js — Gemeinsames für den FX-Tab: Rendern im Worker, ein Player für alles, Wellenformen, Übernahme in die .all.
import * as E from './e2s.js';
import * as O from './ops.js';
import * as P from './pitch.js';
import { render, RATE } from './fxsynth.js';
import { renderProject, peaksOf } from './fxbuild.js';
import { floatChannelsToInt16, encodeWav } from './dsp.js';
import { audioCtx, stopSample } from './audio.js';
import { lib } from './state.js';
import { addSampleObjects } from './library.js';
import { saveFile } from './store.js';
import { $, esc, toast, modal, alertDialog, switchRow } from './ui.js';

export { peaksOf };
export const fmtS = (n) => (n / RATE).toFixed(n / RATE < 10 ? 2 : 1).replace('.', ',') + ' s';
export const fmtBpm = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

// ---------------------------------------------------------------- Rendern (im Worker, sonst direkt)
let worker = null, wid = 0;
const pending = new Map(), localCache = new Map();
function getWorker() {
  if (worker === false) return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./fx-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p.res(e.data); } };
      worker.onerror = () => { worker = false; for (const p of pending.values()) p.res(direct(p.msg)); pending.clear(); };
    } catch (e) { worker = false; return null; }
  }
  return worker;
}
const direct = (msg) => (msg.project ? renderProject(msg.project, localCache) : { pcm: render(msg.recipe) });
function send(msg) {
  const w = getWorker();
  if (!w) return new Promise((res) => setTimeout(() => res(direct(msg)), 0));
  return new Promise((res) => { const id = ++wid; pending.set(id, { res, msg }); w.postMessage({ id, ...msg }); });
}
/** Einzelnes Rezept → Float32Array */
export const renderAsync = async (recipe) => (await send({ recipe })).pcm;
/** Baukasten-Projekt → { pcm, lanes } */
export const renderProjectAsync = (project) => send({ project: JSON.parse(JSON.stringify(project)) });

// ---------------------------------------------------------------- Player (immer nur einer gleichzeitig)
let cur = null; // { key, src, t0, off, dur, loop, onStop }
export function play(key, pcm, { loop = false, from = 0, onStop } = {}) {
  stop(); stopSample();
  if (!pcm?.length) return;
  const c = audioCtx(), buf = c.createBuffer(1, pcm.length, RATE);
  buf.getChannelData(0).set(pcm);
  const src = c.createBufferSource();
  src.buffer = buf; src.loop = loop; src.connect(c.destination);
  const off = Math.max(0, Math.min(buf.duration - 0.001, from * buf.duration));
  cur = { key, src, t0: c.currentTime, off, dur: buf.duration, loop, onStop };
  src.onended = () => { if (cur?.src === src) stop(); };
  src.start(0, off);
}
export function stop() {
  if (!cur) return;
  const p = cur; cur = null;
  try { p.src.onended = null; p.src.stop(); } catch (e) { /* ignore */ }
  p.onStop?.();
}
export const playingKey = () => cur?.key ?? null;
/** Fortschritt 0…1 (−1 = spielt nicht) */
export function progress(key) {
  if (!cur || cur.key !== key) return -1;
  const t = (audioCtx().currentTime - cur.t0 + cur.off) / cur.dur;
  return cur.loop ? t % 1 : Math.min(1, t);
}
/** Neuer Klang während des Abspielens: an derselben Stelle weiterspielen */
export function swap(key, pcm, loop) {
  if (!cur || cur.key !== key) return;
  const pr = progress(key), onStop = cur.onStop;
  cur.onStop = null;
  play(key, pcm, { loop, from: pr >= 1 ? 0 : pr, onStop });
}

// ---------------------------------------------------------------- Wellenform
/** peaks: [min, max]-Paare · grid: Anzahl Takte für Taktstriche (0 = keine) · prog: Abspielposition */
export function drawWave(cv, peaks, { grid = 0, prog = -1, color = '#bf8cff', played = '#ffd60a' } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(10, Math.round(cv.clientWidth * dpr)), h = Math.max(10, Math.round(cv.clientHeight * dpr));
  if (!cv.clientWidth) return;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, w, h);
  if (grid) { // Taktstriche (grid = Anzahl Schläge im sichtbaren Bereich)
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let b = 1; b < grid; b++) g.fillRect(Math.round((b / grid) * w), b % 4 ? h * 0.35 : 0, 1, b % 4 ? h * 0.3 : h);
  }
  if (!peaks) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, h / 2 - 1, w, 2); return; }
  const n = peaks.length / 2, mid = h / 2;
  for (let x = 0; x < w; x++) {
    const i = Math.min(n - 1, Math.floor((x / w) * n));
    const mn = peaks[2 * i], mx = peaks[2 * i + 1];
    g.fillStyle = prog >= 0 && x / w <= prog ? played : color;
    g.fillRect(x, mid - mx * mid * 0.95, 1, Math.max(1, (mx - mn) * mid * 0.95));
  }
  if (prog >= 0) { g.fillStyle = '#fff'; g.fillRect(Math.round(prog * w), 0, Math.max(1, dpr), h); }
}

// ---------------------------------------------------------------- WAV, Hub, .all
export const makeSample = (pcm, name, osc, { cat = E.CAT.FX, loop = false, gain = false } = {}) =>
  E.createSample({ pcm: floatChannelsToInt16([pcm]), rate: RATE, channels: 1, name, osc, category: cat, loop, plus12db: gain });
export const saveWav = (pcm, name) => saveFile(encodeWav([pcm], RATE), `${name.replace(/[^\w\- ]+/g, '').trim() || 'FX'}.wav`, 'audio/wav');
export const shareHub = async (pcm, name) => (await import('./hub.js')).shareToHub([makeSample(pcm, name, 501, { cat: E.CAT.FX })], 'FX-Generator');

const catOptions = (sel) => E.SAMPLE_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${c.name}</option>`).join('');
const newLibWarn = () => (!lib.loaded ? '<div class="warn">Es ist noch keine e2sSample.all geöffnet – es wird eine neue, leere Bibliothek angelegt. Besser vorher im Tab „Bibliothek“ deine Datei öffnen.</div>' : '');
/**
 * items: [{ name, pcm, loop }] → Dialog (Slot, Kategorie, Loop, +12 dB) → in die Bibliothek.
 * Gibt bei einem Element den (evtl. geänderten) Namen zurück, sonst true; null bei Abbruch.
 */
export async function toAllDialog(items, switchTab, { cat = E.CAT.FX, what = 'FX', again = 'Weiter bauen' } = {}) {
  const startDef = O.firstFreeSlot(lib.samples) ?? 501;
  const need = items.reduce((a, r) => a + r.pcm.length * 2, 0), one = items.length === 1;
  const opts = await modal({
    title: one ? 'In e2sSample.all übernehmen' : `${items.length} ${what} in die .all`,
    html: `${newLibWarn()}
      ${one ? `<div class="form-row"><label>Name</label><input type="text" id="fxaName" maxlength="16" value="${esc(items[0].name)}" autocomplete="off"></div>` : ''}
      <div class="form-row"><label>${one ? 'Slot' : 'Ab Slot (nächste freie)'}</label><input type="number" id="fxaSlot" value="${startDef}" min="19" max="999"></div>
      <div class="muted small" id="fxaInfo" style="margin:-6px 4px 12px"></div>
      <div class="form-row"><label>Kategorie</label><select id="fxaCat">${catOptions(cat)}</select></div>
      <div class="form-row">${switchRow('fxaLoop', 'Als Loop abspielen', items.every((r) => r.loop))}</div>
      <div class="form-row">${switchRow('fxaGain', '+12 dB')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Übernehmen', cls: 'primary',
      validate: (b) => { if (!E.isUserSlot(+$('#fxaSlot', b).value)) { toast('Slot muss 19–421 oder 501–999 sein'); return false; } return true; },
      value: (b) => ({ slot: +$('#fxaSlot', b).value, name: $('#fxaName', b)?.value, cat: +$('#fxaCat', b).value, loop: $('#fxaLoop', b).checked, gain: $('#fxaGain', b).checked }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const v = +$('#fxaSlot', b).value;
        const slots = one ? [v] : O.freeSlots(lib.samples, v || 501, items.length);
        const occ = one && lib.samples.find((s) => s.osc === v);
        const free = P.freeBytes(lib.samples, one ? [v] : []);
        $('#fxaInfo', b).innerHTML = (!E.isUserSlot(v) ? 'Erlaubt: 19–421 und 501–999' : occ ? `Belegt mit „${esc(occ.name)}“ – wird ersetzt.` : !one ? `Slots ${slots[0] ?? '–'}–${slots[slots.length - 1] ?? '–'}` : 'Slot ist frei.')
          + ` · braucht ${P.fmtSec1(E.bytesToSec(need))}${need > free ? ' – <span style="color:var(--red)">zu wenig Speicher frei!</span>' : ''}`;
      };
      $('#fxaSlot', b).oninput = upd; upd();
    },
  });
  if (!opts) return null;
  const slots = one ? [opts.slot] : O.freeSlots(lib.samples, opts.slot || 501, items.length);
  if (slots.length < items.length) { await alertDialog('Nicht genug Platz', 'Ab diesem Slot gibt es nicht genug freie Slots.'); return null; }
  const free = P.freeBytes(lib.samples, one ? slots : []);
  if (need > free) { await alertDialog('Zu wenig Speicher', P.tooBigHtml({ need, free, names: items.map((r) => ({ name: r.name, bytes: r.pcm.length * 2 })), esc, hintPitch: false })); return null; }
  let name = true;
  if (one && opts.name && E.sanitizeName(opts.name)) name = E.sanitizeName(opts.name);
  const samples = items.map((r, i) => makeSample(r.pcm, one && name !== true ? name : E.sanitizeName(r.name) || what, slots[i], opts));
  addSampleObjects(samples);
  const go = await modal({
    title: 'Übernommen',
    html: `<p>${samples.length > 1 ? `${samples.length} ${what} auf Slot ${slots[0]}–${slots[slots.length - 1]}` : `„${esc(samples[0].name)}“ liegt jetzt auf Slot ${slots[0]}`}.</p><p class="small">Am Ende die Bibliothek exportieren, um sie aufs Gerät zu bringen.</p>`,
    buttons: [{ label: again, value: false, cls: 'ghost' }, { label: 'Zur Bibliothek', value: true, cls: 'primary' }],
  });
  if (go) switchTab('lib');
  return name;
}

// ---------------------------------------------------------------- Regler-Namen (kurz, für Drehregler)
const KNOB_NAMES = {
  bright: 'Hell', drive: 'Brutal', mel: 'Melodie', noise: 'Rauschen', tube: 'Röhre', press: 'Druck', space: 'Hall', echo: 'Echo', decay: 'Ausklang',
  res: 'Resonanz', slide: 'Slide', env: 'Hüllkurve', det: 'Breite', bend: 'Jaulen', dens: 'Dichte', speed: 'Tempo', range: 'Umfang',
  trill: 'Triller', rough: 'Brrr', body: 'Knurren', kick: 'Kick', click: 'Knack', rise: 'Steigt', ring: 'Klingen', chaos: 'Chaos', jump: 'Sprünge',
  curve: 'Kurve', sub: 'Sub', drop: 'Tiefe', q: 'Pfeifen', amt: 'Menge', tone: 'Ton', freq: 'Frequenz', rate: 'Rate', depth: 'Tiefe', len: 'Länge',
  smooth: 'Weich', rel: 'Release', mix: 'Mix', fb: 'Feedback', size: 'Größe', damp: 'Dämpfung', bits: 'Bits', in: 'Ein', out: 'Aus', vol: 'Vol', filt: 'Filter',
  form: 'Stimme', rasp: 'Heiser', rpm: 'Drehzahl', dist: 'Nähe', pass: 'Vorbei', arc: 'Funken', metal: 'Metall', wob: 'Eiern', gust: 'Böen', move: 'Bewegung',
  sym: 'Schiefe', pos: 'Vokal', dens2: 'Dichte', lo: 'Bass', mid: 'Mitten', hi: 'Höhen', att: 'Anschlag', sus: 'Halten', pitch: 'Tonhöhe', chance: 'Chance', swing: 'Swing',
};
export const knobName = (key, hi = '') => KNOB_NAMES[key] || hi || key;

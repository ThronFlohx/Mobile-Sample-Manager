// audio.js — AudioContext, Vorhören, Dekodieren, Metronom
import { parseWav, int16ToFloatChannels, resample, mixToMono, TARGET_RATE } from './dsp.js';

let ctx = null;
let unlocked = false;

export function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** iOS: Audio beim ersten Tippen freischalten (auch bei Stummschalter möglichst hörbar) */
export function installUnlock() {
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ }
    const c = audioCtx();
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
    // Stilles HTML-Audio aktiviert auf iOS die "Playback"-Session
    try {
      const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=');
      a.setAttribute('playsinline', '');
      a.play().catch(() => {});
    } catch (e) { /* ignore */ }
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, unlock, { capture: true, passive: true });
}

export function bufferFromChannels(chs, rate) {
  const c = audioCtx();
  const buf = c.createBuffer(chs.length, chs[0].length || 1, rate);
  chs.forEach((ch, i) => buf.copyToChannel ? buf.copyToChannel(ch, i) : buf.getChannelData(i).set(ch));
  return buf;
}

// ---------------------------------------------------------------- Sample-Vorschau
let current = null; // { src, uid, onEnd }

export function stopSample() {
  if (current) {
    const c = current; current = null;
    try { c.src.onended = null; c.src.stop(); } catch (e) { /* ignore */ }
    c.onEnd && c.onEnd();
  }
}

export function isPlaying(uid) { return current && current.uid === uid; }

/** Sample (Electribe-Objekt) abspielen. onEnd wird beim Ende/Stop aufgerufen. */
export function playSample(s, onEnd, { playbackRate = 1 } = {}) {
  stopSample();
  const c = audioCtx();
  const ba = s.channels * 2;
  const startF = Math.floor((s.startPoint || 0) / ba);
  const endF = Math.min(Math.floor(s.pcm.length / s.channels), Math.floor(((s.startPoint || 0) + s.endPoint) / ba) + 1);
  const chs = int16ToFloatChannels(s.pcm.subarray(startF * s.channels, endF * s.channels), s.channels);
  if (!chs[0].length) { onEnd && onEnd(); return; }
  const buf = bufferFromChannels(chs, s.rate);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = playbackRate;
  const g = c.createGain();
  g.gain.value = s.plus12db ? 3.98 : 1; // +12 dB
  src.connect(g).connect(c.destination);
  current = { src, uid: s.uid, onEnd };
  src.onended = () => { if (current && current.src === src) { current = null; onEnd && onEnd(); } };
  src.start();
}

// ---------------------------------------------------------------- Dekodieren
const OACtor = () => window.OfflineAudioContext || window.webkitOfflineAudioContext;

/** Resampling über die Audio-Engine des Browsers (schnell, hochwertig); Fallback: Sinc in JS. */
export async function resampleHQ(chs, from, to) {
  if (from === to) return chs;
  try {
    const OAC = OACtor();
    const len = Math.max(1, Math.round((chs[0].length * to) / from));
    const off = new OAC(chs.length, len, to);
    const buf = off.createBuffer(chs.length, chs[0].length, from);
    chs.forEach((ch, i) => buf.getChannelData(i).set(ch));
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start(0);
    const rendered = await new Promise((resolve, reject) => {
      off.oncomplete = (e) => resolve(e.renderedBuffer);
      const p = off.startRendering();
      if (p && p.then) p.then(resolve, reject);
    });
    return chs.map((_, i) => new Float32Array(rendered.getChannelData(i)));
  } catch (e) {
    return resample(chs, from, to);
  }
}

/**
 * Audiodatei → { rate, channels, info }.
 * Wird immer ins Electribe-Format gebracht: Mono · 48 kHz (16 Bit beim Speichern).
 * info = { format, origRate, origChannels, converted }
 */
export async function decodeAudioFile(file, { rate = TARGET_RATE, mono = true } = {}) {
  const ab = await file.arrayBuffer();
  let res = null;
  let format = 'WAV';
  try { res = parseWav(ab); } catch (e) { res = null; }
  if (!res) {
    format = (file.name.split('.').pop() || 'Audio').toUpperCase();
    // Komprimierte Formate direkt in 48 kHz dekodieren (der Browser resampelt dabei hochwertig)
    let audioBuf;
    try {
      const off = new (OACtor())(2, rate, rate);
      audioBuf = await new Promise((resolve, reject) => {
        const p = off.decodeAudioData(ab.slice(0), resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
    } catch (e) {
      const c = audioCtx();
      audioBuf = await new Promise((resolve, reject) => {
        const p = c.decodeAudioData(ab.slice(0), resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
    }
    const chs = [];
    for (let i = 0; i < audioBuf.numberOfChannels; i++) chs.push(new Float32Array(audioBuf.getChannelData(i)));
    res = { rate: audioBuf.sampleRate, channels: chs, origRate: null };
  }
  if (!res.channels.length || !res.channels[0].length) throw new Error('Leere Audiodatei');
  const origRate = res.origRate === null ? null : res.rate;
  const origChannels = res.channels.length;
  let chs = res.channels;
  if (mono && chs.length > 1) chs = [mixToMono(chs)];
  else if (chs.length > 2) chs = chs.slice(0, 2);
  if (res.rate !== rate) chs = await resampleHQ(chs, res.rate, rate);
  const converted = origChannels !== chs.length || (origRate !== null && origRate !== rate) || format !== 'WAV';
  return { rate, channels: chs, info: { format, origRate, origChannels, converted } };
}

/** Kurzbeschreibung der Umwandlung, z. B. "Stereo 44,1 kHz → Mono 48 kHz" */
export function conversionLabel(info) {
  const ch = info.origChannels === 1 ? 'Mono' : info.origChannels === 2 ? 'Stereo' : info.origChannels + ' Kanäle';
  const r = info.origRate ? ' ' + String(info.origRate / 1000).replace('.', ',') + ' kHz' : '';
  return `${info.format} ${ch}${r} → Mono 48 kHz`;
}

// ---------------------------------------------------------------- Loop-Player + Metronom
/**
 * Spielt eine oder mehrere Loops sample-genau synchron ab (gleiche Startzeit),
 * inkl. Metronom. onFrame(elapsedSec) für Playheads, onBeat(beatIndex) für Anzeige.
 */
export class LoopPlayer {
  constructor() {
    this.srcs = [];
    this.timer = null;
    this.metroOn = true;
    this.metroVol = 0.5;
    this.onBeat = null;
    this.onFrame = null;
    this.raf = null;
  }
  get playing() { return this.srcs.length > 0; }

  /** items: [{ buffer, loopStart, loopEnd }], beatDur in Sek., beatsPerBar für Akzent */
  play(items, { beatDur = 0.5, beatsPerLoop = 16 } = {}) {
    this.stop();
    const c = audioCtx();
    const t0 = c.currentTime + 0.08;
    const master = c.createGain();
    master.gain.value = items.length > 1 ? 1 / Math.sqrt(items.length) : 1;
    master.connect(c.destination);
    this.master = master;
    for (const it of items) {
      const src = c.createBufferSource();
      src.buffer = it.buffer;
      src.loop = true;
      src.loopStart = it.loopStart ?? 0;
      src.loopEnd = it.loopEnd ?? it.buffer.duration;
      src.connect(master);
      src.start(t0, src.loopStart);
      this.srcs.push(src);
    }
    this.t0 = t0;
    this.beatDur = beatDur;
    this.beatsPerLoop = beatsPerLoop;
    this.nextBeat = 0;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    const frame = () => {
      if (!this.srcs.length) return;
      const el = c.currentTime - this.t0;
      if (this.onFrame && el >= 0) this.onFrame(el);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  schedule() {
    const c = audioCtx();
    const ahead = c.currentTime + 0.12;
    while (this.t0 + this.nextBeat * this.beatDur < ahead) {
      const t = this.t0 + this.nextBeat * this.beatDur;
      const b = this.nextBeat % this.beatsPerLoop;
      if (this.metroOn && this.metroVol > 0) this.click(t, b % 4 === 0, b === 0);
      const delay = Math.max(0, (t - c.currentTime) * 1000);
      setTimeout(() => { if (this.srcs.length && this.onBeat) this.onBeat(b); }, delay);
      this.nextBeat++;
    }
  }

  click(t, accent, loopStart) {
    const c = audioCtx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = loopStart ? 1760 : accent ? 1320 : 990;
    const v = this.metroVol * (accent ? 0.8 : 0.45);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.06);
  }

  stop() {
    for (const s of this.srcs) { try { s.stop(); } catch (e) { /* ignore */ } s.disconnect(); }
    this.srcs = [];
    if (this.master) { this.master.disconnect(); this.master = null; }
    clearInterval(this.timer); this.timer = null;
    cancelAnimationFrame(this.raf);
    if (this.onFrame) this.onFrame(-1);
  }
}

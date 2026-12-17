// audio.js — AudioContext, Vorhören, Dekodieren, Metronom
import { parseWav, int16ToFloatChannels, resample } from './dsp.js';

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
export function playSample(s, onEnd) {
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
  const g = c.createGain();
  g.gain.value = s.plus12db ? 3.98 : 1; // +12 dB
  src.connect(g).connect(c.destination);
  current = { src, uid: s.uid, onEnd };
  src.onended = () => { if (current && current.src === src) { current = null; onEnd && onEnd(); } };
  src.start();
}

// ---------------------------------------------------------------- Dekodieren
/** Audiodatei → { rate, channels: Float32Array[] }. WAV wird nativ gelesen (Original-Samplerate). */
export async function decodeAudioFile(file, { maxRate = 48000 } = {}) {
  const ab = await file.arrayBuffer();
  let res = null;
  try { res = parseWav(ab); } catch (e) { res = null; }
  if (!res) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let audioBuf;
    try {
      const off = new OAC(2, 44100, 44100);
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
    for (let i = 0; i < Math.min(2, audioBuf.numberOfChannels); i++) chs.push(new Float32Array(audioBuf.getChannelData(i)));
    res = { rate: audioBuf.sampleRate, channels: chs };
  }
  if (res.channels.length > 2) res.channels = res.channels.slice(0, 2);
  if (!res.channels.length || !res.channels[0].length) throw new Error('Leere Audiodatei');
  if (res.rate > maxRate) {
    res.channels = resample(res.channels, res.rate, 44100);
    res.rate = 44100;
  }
  return res;
}

// ---------------------------------------------------------------- Loop-Player + Metronom
export class LoopPlayer {
  constructor() {
    this.src = null;
    this.timer = null;
    this.metroOn = true;
    this.metroVol = 0.5;
    this.onBeat = null;
    this.raf = null;
    this.onFrame = null;
  }
  get playing() { return !!this.src; }

  /** buffer abspielen, loopStart/loopEnd in Sek., bpm fürs Metronom */
  play(buffer, { loopStart = 0, loopEnd = buffer.duration, bpm = 120, beats = 16 }) {
    this.stop();
    const c = audioCtx();
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;
    src.connect(c.destination);
    const t0 = c.currentTime + 0.08;
    src.start(t0, loopStart);
    this.src = src;
    this.t0 = t0;
    this.loopLen = loopEnd - loopStart;
    this.beatDur = this.loopLen / beats;
    this.beats = beats;
    this.nextBeat = 0;
    this.bpm = bpm;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    const frame = () => {
      if (!this.src) return;
      const pos = (c.currentTime - this.t0) % this.loopLen;
      if (this.onFrame && pos >= 0) this.onFrame(pos / this.loopLen, pos);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  schedule() {
    const c = audioCtx();
    const ahead = c.currentTime + 0.12;
    while (this.t0 + this.nextBeat * this.beatDur < ahead) {
      const t = this.t0 + this.nextBeat * this.beatDur;
      const beatInLoop = this.nextBeat % this.beats;
      if (this.metroOn && this.metroVol > 0) this.click(t, beatInLoop % 4 === 0, beatInLoop === 0);
      const delay = Math.max(0, (t - c.currentTime) * 1000);
      const b = beatInLoop;
      setTimeout(() => { if (this.src && this.onBeat) this.onBeat(b); }, delay);
      this.nextBeat++;
    }
  }

  click(t, accent, loopStart) {
    const c = audioCtx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = loopStart ? 1760 : accent ? 1320 : 880;
    const v = this.metroVol * (accent ? 0.9 : 0.55);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.06);
  }

  stop() {
    if (this.src) { try { this.src.stop(); } catch (e) { /* ignore */ } this.src.disconnect(); }
    this.src = null;
    clearInterval(this.timer); this.timer = null;
    cancelAnimationFrame(this.raf);
    if (this.onFrame) this.onFrame(-1, -1);
  }
}

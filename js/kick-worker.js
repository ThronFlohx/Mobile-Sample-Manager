// kick-worker.js — rendert den Kick-Builder (Top, Kickbass, Bass-Note, Zusammen, Loop + Analyse) im Hintergrund.
import { renderKit } from './kicksynth.js';

self.onmessage = (e) => {
  const { id, d } = e.data;
  const r = renderKit(d);
  self.postMessage({ id, ...r }, [r.top.buffer, r.bass.buffer, r.note.buffer, r.mix.buffer, r.loop.buffer]);
};

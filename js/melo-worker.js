// melo-worker.js — rendert die Spuren des Melo-Builders (Lead, Stabs, Bass, Arp, Kick) und den Mix im Hintergrund.
// Jede Spur wird nur neu gerechnet, wenn sich ihre Eingaben geändert haben.
import { render, renderGuide, renderNote, mixLayers } from './melosynth.js';
import { stabNotes, bassNotes, arpNotes, kickHits, SPB, midiToDeg, degToMidi } from './melotheory.js';

const cache = new Map();
function cached(name, key, fn) {
  const hit = cache.get(name);
  if (hit && hit.k === key) return hit.pcm;
  const pcm = fn();
  cache.set(name, { k: key, pcm });
  return pcm;
}
const GAIN = { lead: 1, stab: 0.62, bass: 0.82, arp: 0.5, kick: 0.95 };

self.onmessage = (e) => {
  const { id, job } = e.data;
  if (job === 'note') {
    const { m, inst, tw, bpm, steps } = e.data;
    const pcm = renderNote(m, inst, { bpm, steps, tweaks: tw, tail: 2 });
    self.postMessage({ id, pcm }, [pcm.buffer]);
    return;
  }
  const { d, kick } = e.data, steps = d.bars * SPB, bpm = d.bpm;
  const out = {};
  const L = d.lead;
  // Triller: zum nächsten Ton der Tonleiter
  const notes = L.notes.map((n) => (n.fx === 3 ? { ...n, tr: Math.max(1, degToMidi(midiToDeg(n.m, d.root, d.scale).k + 1, d.root, d.scale) - n.m) } : n));
  const pb = L.pb && L.pb.length ? L.pb : null;
  out.lead = cached('lead', JSON.stringify([notes, L.inst, L.tw, bpm, steps, pb]), () => render(notes, L.inst, { bpm, steps, tweaks: L.tw, pb }));
  const harm = [d.chords, d.root, d.scale, bpm, steps];
  if (d.stab.on) { const S = d.stab; out.stab = cached('stab', JSON.stringify([S.inst, S.pat, S.shape, S.reg, S.tw, harm]), () => render(stabNotes(d), S.inst, { bpm, steps, tweaks: S.tw, mono: false })); }
  if (d.bass.on) { const B = d.bass; out.bass = cached('bass', JSON.stringify([B.inst, B.pat, B.tw, harm]), () => render(bassNotes(d), B.inst, { bpm, steps, tweaks: B.tw })); }
  if (d.arp.on) { const A = d.arp; out.arp = cached('arp', JSON.stringify([A.inst, A.pat, A.rate, A.span, A.reg, A.tw, harm]), () => render(arpNotes(d), A.inst, { bpm, steps, tweaks: A.tw, mono: false })); }
  const hits = kickHits(d);
  if (d.kick.on || d.kick.hat) out.kick = cached('kick', JSON.stringify([d.kick.on, d.kick.hat, d.kick.own ? kick : null, d.root, bpm, d.bars, hits]), () => renderGuide(d.kick.own ? kick : null, { bpm, bars: d.bars, root: d.root, hat: d.kick.hat, kickOn: d.kick.on, hits }));
  const vol = { lead: L.vol, stab: d.stab.vol, bass: d.bass.vol, arp: d.arp.vol, kick: d.kick.vol };
  const melo = mixLayers(['lead', 'stab', 'bass', 'arp'].filter((k) => out[k]).map((k) => ({ pcm: out[k], vol: vol[k] * GAIN[k] })));
  const mix = mixLayers(Object.keys(out).map((k) => ({ pcm: out[k], vol: vol[k] * GAIN[k] })));
  // Kopien schicken (der Cache behält die Originale)
  const res = { id, mix, melo };
  for (const k of Object.keys(out)) res[k] = out[k].slice();
  self.postMessage(res, Object.values(res).filter((v) => v && v.buffer).map((v) => v.buffer));
};

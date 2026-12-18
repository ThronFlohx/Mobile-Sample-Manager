// melorender.js — rendert ein Projekt des Tekk-Komponisten: Synth-Spuren, Sampler-Spuren (FX-Ton, Kick-Top, Sample),
// die Führungs-Kick und die Mixe. Läuft im Worker (melo-worker.js) und als Ausweichweg im Hauptthread.
// Jede Spur wird nur neu gerechnet, wenn sich ihre Eingaben geändert haben.
import { render, renderNote, renderSampler, renderGuide, mixLayers } from './melosynth.js';
import { render as fxRender, randomGenes, fxType } from './fxsynth.js';
import { renderTop, sanitize as kickSanitize } from './kicksynth.js';
import { kickHits, SPB, ROLE_IDS, audible } from './melotheory.js';

const cache = new Map();
function cached(name, key, fn) {
  const hit = cache.get(name);
  if (hit && hit.k === key) return hit.pcm;
  const pcm = fn();
  cache.set(name, { k: key, pcm });
  return pcm;
}
const libs = new Map(); // uid → Float32Array (mono, 48 kHz)
export const setLib = (uid, pcm) => libs.set(uid, pcm);
export const hasLib = (uid) => libs.has(uid);
export const GAIN = { lead: 1, konter: 0.8, stab: 0.62, bass: 0.82, fx: 0.7, perc: 0.6, kick: 0.95 };

/** Quell-Audio einer Sampler-Spur */
export function sourcePcm(src, bpm, kick) {
  if (src.type === 'fx') {
    const f = src.fx || {}, T = fxType(f.type);
    return cached('src:fx:' + JSON.stringify(f), JSON.stringify([f, bpm]), () => fxRender({ type: T.id, genes: randomGenes(f.seed || 1), params: { bpm, len: T.lens?.[0] ?? 1, key: 0, style: f.style || 0, c: {} } }));
  }
  if (src.type === 'kicktop') return cached('src:kick', JSON.stringify([kick, bpm]), () => renderTop(kickSanitize({ ...(kick || {}), bpm, note: 0 })).pcm);
  if (src.type === 'lib') return src.lib ? libs.get(src.lib.uid) || null : null;
  return null;
}
export function renderTrack(t, d, kick) {
  const steps = d.bars * SPB, bpm = d.bpm, pb = t.pb && t.pb.length ? t.pb : null;
  if (t.src.type === 'synth') return render(t.notes, t.src.inst, { bpm, steps, tweaks: t.tw, mono: !t.poly, pb });
  return renderSampler(t.notes, sourcePcm(t.src, bpm, kick), { bpm, steps, base: t.src.base, tweaks: t.tw, mono: !t.poly, pb, oneshot: t.src.oneshot });
}
/** Ein Ton einer Spur zum Vorhören */
export function previewNote(m, t, bpm, kick, steps = 2) {
  if (t.src.type === 'synth') return renderNote(m, t.src.inst, { bpm, steps, tweaks: t.tw, tail: 1 });
  return renderSampler([{ s: 0, l: steps, m, v: 0.9 }], sourcePcm(t.src, bpm, kick), { bpm, steps: steps + 8, base: t.src.base, tweaks: { ...t.tw, echo: 0, rev: 0.2 }, wrap: false, oneshot: t.src.oneshot });
}
/** Alle Spuren, Kick, Melo- und Gesamt-Mix */
export function renderAll(d, kick) {
  const steps = d.bars * SPB, bpm = d.bpm, out = {};
  for (const r of ROLE_IDS) {
    const t = d.tracks[r];
    if (!t.on || !t.notes.length) continue;
    const key = JSON.stringify([t.notes, t.src, t.tw, t.poly, t.pb, bpm, steps, t.src.type === 'kicktop' ? kick : 0, t.src.type === 'lib' ? hasLib(t.src.lib?.uid) : 0]);
    out[r] = cached('t:' + r, key, () => renderTrack(t, d, kick));
  }
  const hits = kickHits(d);
  if (d.kick.on || d.kick.hat) out.kick = cached('kick', JSON.stringify([d.kick.on, d.kick.hat, d.kick.own ? kick : null, d.root, bpm, d.bars, hits]), () => renderGuide(d.kick.own ? kick : null, { bpm, bars: d.bars, root: d.root, hat: d.kick.hat, kickOn: d.kick.on, hits }));
  const vol = (k) => (k === 'kick' ? d.kick.vol : d.tracks[k].vol) * GAIN[k];
  const solo = ROLE_IDS.some((r) => d.tracks[r].solo);
  const hear = (k) => (k === 'kick' ? !solo : audible(d, k));
  const res = { ...out };
  res.melo = mixLayers(ROLE_IDS.filter((k) => out[k] && hear(k)).map((k) => ({ pcm: out[k], vol: vol(k) })));
  res.mix = mixLayers(Object.keys(out).filter(hear).map((k) => ({ pcm: out[k], vol: vol(k) })));
  return res;
}

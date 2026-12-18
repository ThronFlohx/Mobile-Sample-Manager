// melo-worker.js — rendert die Spuren des Tekk-Komponisten im Hintergrund (Logik in melorender.js).
import { renderAll, previewNote, setLib } from './melorender.js';

self.onmessage = (e) => {
  const { id, job } = e.data;
  try {
    if (job === 'lib') { setLib(e.data.uid, e.data.pcm); self.postMessage({ id, ok: true }); return; }
    if (job === 'note') {
      const { m, t, bpm, kick, steps } = e.data;
      const pcm = previewNote(m, t, bpm, kick, steps);
      self.postMessage({ id, pcm }, [pcm.buffer]);
      return;
    }
    const out = renderAll(e.data.d, e.data.kick), res = { id };
    // Kopien schicken (der Cache behält die Originale)
    for (const k of Object.keys(out)) res[k] = k === 'melo' || k === 'mix' ? out[k] : out[k].slice();
    self.postMessage(res, Object.values(res).filter((v) => v && v.buffer).map((v) => v.buffer));
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};

// hum-worker.js — rendert gesummte Melodien mit humsynth.js, ohne die Oberfläche zu blockieren
import { render } from './humsynth.js';

self.onmessage = (e) => {
  const { id, notes, preset, opts } = e.data;
  const pcm = render(notes, preset, opts);
  self.postMessage({ id, pcm }, [pcm.buffer]);
};

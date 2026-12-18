// fx-worker.js — rendert FX-Rezepte im Hintergrund, damit die Oberfläche flüssig bleibt.
import { render } from './fxsynth.js';

self.onmessage = (e) => {
  const { id, recipe } = e.data;
  const pcm = render(recipe);
  self.postMessage({ id, pcm }, [pcm.buffer]);
};

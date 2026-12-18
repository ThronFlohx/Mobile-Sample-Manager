// fx-worker.js — rendert FX-Rezepte und Baukasten-Projekte im Hintergrund, damit die Oberfläche flüssig bleibt.
import { render } from './fxsynth.js';
import { renderProject } from './fxbuild.js';

const cache = new Map(); // Spuren-Cache: beim Drehen wird nur die geänderte Spur neu gerechnet
self.onmessage = (e) => {
  const { id, recipe, project } = e.data;
  if (project) {
    const { pcm, lanes } = renderProject(project, cache);
    self.postMessage({ id, pcm, lanes }, [pcm.buffer]);
    return;
  }
  const pcm = render(recipe);
  self.postMessage({ id, pcm }, [pcm.buffer]);
};

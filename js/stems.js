// stems.js — Stem-Splitter (Vocals / Music, Drums optional entfernen): Einstellungen + Steuerung des Workers.
// Die eigentliche Trennung läuft in stems-worker.js (SCNet über onnxruntime-web), komplett auf dem Gerät.

const KEY = 'msm.stems';
export const MODELS = {
  scnet: { label: 'Schnell', mb: 13, rtf: 2 },          // rtf: grobe Dauer × Songlänge (Mittelklasse-Handy, mehrere Kerne)
  'scnet-large': { label: 'Beste', mb: 45, rtf: 8 },
};
export const ENGINE_MB = 15; // Rechenkern (WebAssembly), einmalig

export function getOpts() {
  const d = { on: false, model: 'scnet', noDrums: true };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { return d; }
}
export function setOpts(o) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ }
}

let worker = null;
const getWorker = () => worker || (worker = new Worker(new URL('./stems-worker.js', import.meta.url), { type: 'module' }));

/** Sind Rechenkern und Modell schon auf dem Gerät? */
export function isCached(model) {
  return new Promise((res) => {
    const w = getWorker(), id = Math.random();
    const on = (e) => { if (e.data?.type === 'cached' && e.data.id === id) { w.removeEventListener('message', on); res(e.data.cached); } };
    w.addEventListener('message', on);
    w.postMessage({ type: 'cached', id, model });
    setTimeout(() => res(false), 4000);
  });
}

/**
 * Stereo-44,1-kHz-Kanäle trennen. onProgress({ phase: 'load'|'run', p, eta }).
 * → { promise: Promise<{ vocals, music, seconds, device }>, cancel() }
 */
export function split(channels, { model = 'scnet', drums = true, onProgress = () => {} } = {}) {
  const w = getWorker();
  let done = false;
  const promise = new Promise((resolve, reject) => {
    const on = (e) => {
      const d = e.data;
      if (d.type === 'progress') onProgress(d);
      else if (d.type === 'done') { finish(); resolve(d); }
      else if (d.type === 'error') { finish(); reject(Object.assign(new Error(d.message), { cancelled: d.message === 'abgebrochen', download: !!d.download })); }
    };
    const fail = (e) => { finish(); worker = null; reject(new Error(e.message || 'Der Stem-Splitter ist abgestürzt (zu wenig Speicher?)')); };
    const finish = () => { done = true; w.removeEventListener('message', on); w.removeEventListener('error', fail); };
    w.addEventListener('message', on);
    w.addEventListener('error', fail);
    // Kanäle kopieren und übertragen (der Aufrufer behält seine Daten)
    const chs = channels.map((c) => new Float32Array(c));
    w.postMessage({ type: 'run', channels: chs, model, drums, step: 0.5 }, chs.map((c) => c.buffer));
  });
  return { promise, cancel: () => { if (!done) w.postMessage({ type: 'cancel' }); } };
}

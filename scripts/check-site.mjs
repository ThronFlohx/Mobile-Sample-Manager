// Prüft vor dem Veröffentlichen, dass alle Dateien, die die App lädt, auch im Seiten-Ordner liegen
// (Service-Worker-Liste, KI-Modelle, Rechenkern, Downloads). Bricht sonst mit Fehler ab.
import fs from 'node:fs';
import path from 'node:path';

const site = process.argv[2] || '_site';
const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
const list = sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1)).filter((x) => x !== './');
const extra = [
  'models/scnet-t120.int8.onnx', 'models/scnet-large-t96.int8.onnx',
  'js/vendor/ort/ort-wasm-simd-threaded.wasm', 'js/vendor/ort/ort-wasm-simd-threaded.mjs',
];
const missing = [...list, ...extra].filter((f) => !fs.existsSync(path.join(site, f)));
if (missing.length) {
  console.error('Fehlende Dateien im Seiten-Ordner:\n  ' + missing.join('\n  '));
  process.exit(1);
}
console.log(`Seite vollständig: ${list.length + extra.length} Dateien geprüft`);

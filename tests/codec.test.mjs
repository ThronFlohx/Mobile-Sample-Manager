import assert from 'node:assert/strict';
import * as C from '../js/codec.js';
import * as E from '../js/e2s.js';

const same = (a, b) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) assert.fail(`Unterschied bei ${i}: ${a[i]} != ${b[i]}`); };
const rt = (pcm, ch = 1) => { const z = C.encodePcm(pcm, ch); const d = C.decodePcm(z); assert.equal(d.channels, ch); same(d.pcm, pcm); return z.length / (pcm.length * 2); };

// Randfälle
rt(new Int16Array(0));
rt(new Int16Array([5]));
rt(new Int16Array([-32768, 32767, -32768, 32767, 0, 1, -1]));
rt(new Int16Array(4097).fill(-32768));
// Rauschen (nicht komprimierbar) – muss trotzdem bitgenau sein
let seed = 1; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const noise = new Int16Array(20000).map(() => Math.round((rnd() * 2 - 1) * 32767));
const rNoise = rt(noise);
// Rechteck in voller Lautstärke (Extremwerte für die Vorhersage)
const sq = new Int16Array(30000).map((_, i) => ((i >> 5) & 1 ? 32767 : -32768));
const rSq = rt(sq);
// Musikähnlich: Akkord + Hüllkurve + leises Rauschen + Stille am Ende
const rate = 48000, n = rate * 3;
const mus = new Int16Array(n);
for (let i = 0; i < n; i++) {
  const t = i / rate, env = Math.exp(-((t % 0.5) * 6));
  const v = env * (0.4 * Math.sin(2 * Math.PI * 110 * t) + 0.25 * Math.sin(2 * Math.PI * 165 * t) + 0.15 * Math.sin(2 * Math.PI * 220.5 * t)) + (rnd() - 0.5) * 0.004;
  mus[i] = i > n * 0.85 ? 0 : Math.round(v * 32767);
}
const rMus = rt(mus);
// Stereo
const st = new Int16Array(40000);
for (let i = 0; i < 20000; i++) { st[2 * i] = Math.round(8000 * Math.sin(i / 20)); st[2 * i + 1] = Math.round(6000 * Math.sin(i / 31) + (rnd() - 0.5) * 50); }
const rSt = rt(st, 2);
console.log(`Kompression: Musik ${(100 * (1 - rMus)).toFixed(0)} % kleiner · Stereo ${(100 * (1 - rSt)).toFixed(0)} % · Rechteck ${(100 * (1 - rSq)).toFixed(0)} % · Rauschen ${(100 * (1 - rNoise)).toFixed(1)} %`);
assert.ok(rNoise < 1.02, 'Rauschen darf kaum größer werden');
assert.ok(rMus < 0.5, 'Musik sollte deutlich kleiner werden');

// Komplettes Sample mit Markern/Einstellungen
const s = E.createSample({ pcm: mus.slice(0, 50000), rate: 48000, channels: 1, name: 'Test Loop', osc: 600, category: E.CAT.Loop, loop: true, plus12db: true });
s.startPoint = 200; s.loopStart = 4000; s.endPoint = 90000;
const z = await C.packSample(s);
const back = await C.unpackSample(z, 777);
same(back.pcm, s.pcm);
assert.equal(back.name, 'Test Loop');
assert.equal(back.osc, 777);
assert.equal(back.category, E.CAT.Loop);
assert.equal(back.plus12db, true);
assert.equal(back.oneShot, false);
assert.equal(back.startPoint, 200);
assert.equal(back.loopStart, 4000);
assert.equal(back.endPoint, 90000);
assert.equal(back.rate, 48000);
console.log(`Sample-Datei: ${(z.length / 1024).toFixed(1)} KB statt ${((s.pcm.length * 2 + 1250) / 1024).toFixed(1)} KB`);

// Datei aus einer echten .all-Struktur (44,1 kHz, Stereo) bleibt identisch
const s2 = E.createSample({ pcm: st, rate: 44100, channels: 2, name: 'Stereo', osc: 501 });
const b2 = await C.unpackSample(await C.packSample(s2), 501);
same(b2.pcm, s2.pcm); assert.equal(b2.channels, 2); assert.equal(b2.rate, 44100);
await assert.rejects(() => C.unpackSample(new Uint8Array([1, 2, 3, 4, 5])), /Keine Sample-Datei/);
console.log('codec tests ok');

// Node-Test: node tests/pitch.test.mjs
import assert from 'node:assert/strict';
import * as E from '../js/e2s.js';
import * as P from '../js/pitch.js';
import { fft } from '../js/dsp.js';

const rate = 48000;
const sine = (n, hz) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000); return a; };

// Dominante Frequenz per FFT
function peakHz(pcm) {
  const N = 16384;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (pcm[i] / 32768) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im);
  let best = 0, bi = 0;
  for (let i = 1; i < N / 2; i++) { const m = re[i] * re[i] + im[i] * im[i]; if (m > best) { best = m; bi = i; } }
  return (bi * rate) / N;
}

// +12 HT: halbe Länge, doppelte Frequenz, Rate bleibt 48 kHz
const s = E.createSample({ pcm: sine(rate * 4, 440), rate, channels: 1, name: 'Piano Loop', osc: 501, loop: true });
const p = P.pitchUpSample(s, 12);
assert.equal(p.rate, 48000);
assert.ok(Math.abs(p.pcm.length - s.pcm.length / 2) <= 2, 'Länge halbiert');
assert.ok(Math.abs(peakHz(p.pcm) - 880) < 6, 'Frequenz verdoppelt: ' + peakHz(p.pcm));
assert.equal(p.name, 'Piano Loop -48');
assert.equal(P.pitchSemisOf(p), 12);
assert.equal(P.e2PitchFor(12), -48);
assert.equal(P.e2PitchFor(7), -28);
assert.equal(P.e2PitchFor(5), -20);
// Marker: volle Länge bleibt volle Länge, Loop bleibt Loop
assert.equal(p.startPoint, 0);
assert.equal(p.endPoint, p.pcm.length * 2 - 2);
assert.equal(p.loopStart, 0);
assert.equal(p.oneShot, false);
// Bytes-Schätzung stimmt
assert.ok(Math.abs(P.pitchedBytes(E.sampleBytes(s), 12) - E.sampleBytes(p)) <= 4);

// +7 HT → Faktor 1,498
const p7 = P.pitchUpSample(s, 7, { suffix: false });
assert.equal(p7.name, 'Piano Loop');
assert.ok(Math.abs(p7.pcm.length - s.pcm.length / Math.pow(2, 7 / 12)) <= 2);
assert.ok(Math.abs(peakHz(p7.pcm) - 440 * Math.pow(2, 7 / 12)) < 6);

// Name-Suffix bei langen Namen & erneutem Pitchen
assert.equal(P.suffixName('Very long sample name', 12), 'Very long sa -48');
assert.equal(P.suffixName('Piano -28', 12), 'Piano -48');
assert.equal(P.pitchSemisOf({ name: 'Vox -20' }), 5);
assert.equal(P.pitchSemisOf({ name: 'Snare 2' }), 0);

// Ergebnis lässt sich als .all bauen und wieder lesen
const all = E.buildAll([p]);
const back = E.parseAll(all).samples[0];
assert.equal(back.name, 'Piano Loop -48');
assert.equal(back.pcm.length, p.pcm.length);

// Skalierte Marker / Slices
const t = { ...s, startPoint: 2000, endPoint: 100000, loopStart: 40000 };
const tEsli = t.esliRaw ? t.esliRaw.slice() : E.buildEsli(t);
new DataView(tEsli.buffer).setInt32(0x50, 1000, true);
new DataView(tEsli.buffer).setUint32(0x54, 5000, true);
const sc = E.withScaledPcm({ ...t, esliRaw: tEsli }, new Int16Array(s.pcm.length / 2));
assert.equal(sc.startPoint, 1000);
assert.equal(sc.endPoint, 50000);
assert.equal(sc.loopStart, 20000);
assert.equal(new DataView(sc.esliRaw.buffer).getInt32(0x50, true), 500);
assert.equal(new DataView(sc.esliRaw.buffer).getUint32(0x54, true), 2500);

// Speicher-Prüfung
const big = E.createSample({ pcm: new Int16Array(rate * 150), rate, channels: 1, name: 'Big', osc: 19 });
const big2 = { ...big, osc: 20, uid: 'x' };
assert.equal(P.fitCheck([big], [big2]).ok, false, '2×150 s passt nicht in 273 s');
assert.equal(P.fitCheck([big], [{ ...big2, osc: 19 }]).ok, true, 'Ersetzen desselben Slots passt');
assert.equal(P.fitCheck([big], [P.pitchUpSample(big2, 12)]).ok, true, 'Eine Oktave höher passt (75 s)');

console.log('pitch tests ok');

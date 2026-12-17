// Node-Test: node tests/e2s.test.mjs
import assert from 'node:assert/strict';
import * as E from '../js/e2s.js';

const mk = (n, f) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i * f) * 10000); return a; };
const samples = [
  E.createSample({ pcm: mk(44100, 0.05), rate: 44100, channels: 1, name: 'Kick Ä', osc: 501, category: E.CAT.Kick }),
  E.createSample({ pcm: mk(48000 * 2, 0.02), rate: 48000, channels: 2, name: 'Loop stereo long name xx', osc: 19, loop: true, plus12db: true }),
];
const out = E.buildAll(samples);
const dv = new DataView(out.buffer);

// Header
assert.equal(String.fromCharCode(...out.subarray(0, 14)), 'e2s sample all');
assert.equal(out[14], 0x1a); assert.equal(out[15], 0);
// Zeiger
const p19 = dv.getUint32(16 + 18 * 4, true), p501 = dv.getUint32(16 + 500 * 4, true);
assert.equal(p19, 0x1000);
assert.ok(p501 > p19);
for (let i = 0; i < 1020; i++) if (i !== 18 && i !== 500) assert.equal(dv.getUint32(16 + i * 4, true), 0);

// RIFF-Struktur Sample 501
const str = (a, b) => String.fromCharCode(...out.subarray(a, b));
assert.equal(str(p501, p501 + 4), 'RIFF');
assert.equal(dv.getUint32(p501 + 4, true) + 8 + p501, out.length);
assert.equal(str(p501 + 8, p501 + 16), 'WAVEfmt ');
assert.equal(dv.getUint32(p501 + 16, true), 16);
const dataPos = p501 + 20 + 16;
assert.equal(str(dataPos, dataPos + 4), 'data');
assert.equal(dv.getUint32(dataPos + 4, true), 88200);
const korg = dataPos + 8 + 88200;
assert.equal(str(korg, korg + 4), 'korg');
assert.equal(str(korg + 8, korg + 12), 'esli');
const e = korg + 16;
assert.equal(dv.getUint16(e, true), 500);           // oscIndex
assert.equal(str(e + 2, e + 9), 'Kick Ae');
assert.equal(dv.getUint16(e + 0x12, true), 2);       // Kick
assert.equal(dv.getUint16(e + 0x14, true), 550);     // importNumber
assert.equal(out[e + 0x19], 0x7f);
assert.equal(dv.getUint16(e + 0x24, true), 65535);
assert.equal(dv.getUint32(e + 0x30, true), 88198);   // endPoint
assert.equal(dv.getUint32(e + 0x2c, true), 88198);   // loopStart = end (one shot)
assert.equal(out[e + 0x34], 1);
assert.equal(dv.getUint32(e + 0x3c, true), 88200);
assert.equal(out[e + 0x40], 1); assert.equal(out[e + 0x41], 0); assert.equal(out[e + 0x42], 0);
assert.equal(out[e + 0x43], 0x01); assert.equal(out[e + 0x44], 0xb0); assert.equal(out[e + 0x45], 0x04);
assert.equal(dv.getUint32(e + 0x48, true), 44100);
assert.equal(dv.getUint16(e + 0x4e, true), 500);
assert.equal(dv.getUint16(e + 0x22, true), E.playLogPeriodFor(44100));

// Roundtrip
const back = E.parseAll(out);
assert.equal(back.errors, 0);
assert.equal(back.samples.length, 2);
const [a, b] = back.samples;
assert.equal(a.osc, 19); assert.equal(a.channels, 2); assert.equal(a.rate, 48000); assert.equal(a.plus12db, true); assert.equal(a.oneShot, false);
assert.equal(a.name, 'Loop stereo long');
assert.equal(b.osc, 501); assert.equal(b.name, 'Kick Ae'); assert.equal(b.category, 2);
assert.deepEqual(Array.from(b.pcm.subarray(0, 50)), Array.from(samples[0].pcm.subarray(0, 50)));
const again = E.buildAll(back.samples);
assert.equal(Buffer.compare(Buffer.from(out), Buffer.from(again)), 0, 'Roundtrip byte-identisch');

// Verschieben + neue Länge
const moved = { ...b, osc: 600 };
const cut = E.withNewPcm(moved, moved.pcm.subarray(0, 1000).slice());
const out2 = E.buildAll([a, cut]);
const back2 = E.parseAll(out2);
assert.equal(back2.samples[1].osc, 600);
assert.equal(back2.samples[1].endPoint, 1998);
assert.equal(back2.samples[1].pcm.length, 1000);
console.log('e2s tests OK');

// Node-Buffer (mit Offset im Pool) muss korrekt gelesen werden
const nb = Buffer.concat([Buffer.alloc(7), Buffer.from(out)]).subarray(7);
const back3 = E.parseAll(nb);
assert.equal(back3.samples[1].pcm.length, 44100);
assert.equal(back3.samples[1].category, 2);
console.log('buffer test OK');

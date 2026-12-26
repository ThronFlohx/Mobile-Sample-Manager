// Node-Test: node tests/dsp.test.mjs
import assert from 'node:assert/strict';
import * as D from '../js/dsp.js';

const rate = 44100;
// 1) Time-Stretch: Länge stimmt, Tonhöhe bleibt
function tone(sec, f) { const a = new Float32Array(Math.round(sec * rate)); for (let i = 0; i < a.length; i++) a[i] = 0.5 * Math.sin(2 * Math.PI * f * i / rate); return a; }
function zeroCrossFreq(x) { let z = 0; for (let i = 1 + 5000; i < x.length - 5000; i++) if (x[i - 1] < 0 && x[i] >= 0) z++; return z / ((x.length - 10001) / rate); }
for (const mode of ['pv', 'wsola']) {
  const src = [tone(3, 440)];
  const t0 = Date.now();
  const y = D.timeStretch(src, 130 / 160, rate, mode);
  const ms = Date.now() - t0;
  assert.equal(y[0].length, Math.round(src[0].length * 130 / 160));
  const f = zeroCrossFreq(y[0]);
  console.log(mode, 'freq', f.toFixed(1), 'Hz, time', ms, 'ms, peak', D.peakOf(y).toFixed(2));
  assert.ok(Math.abs(f - 440) < 3, mode + ' pitch');
  assert.ok(D.peakOf(y) > 0.4 && D.peakOf(y) < 0.6, mode + ' level');
}

// 2) BPM-Erkennung auf Click-Track
for (const bpm of [90, 130, 150, 160, 174, 123.5]) {
  const x = new Float32Array(rate * 20);
  const period = 60 / bpm * rate;
  const off = Math.round(0.3 * rate);
  for (let b = 0; off + b * period < x.length - 2000; b++) {
    const p = Math.round(off + b * period);
    const amp = b % 4 === 0 ? 1 : 0.6;
    for (let i = 0; i < 1500; i++) x[p + i] += amp * Math.exp(-i / 200) * Math.sin(i * 0.3) + 0.2 * amp * (Math.random() - 0.5) * Math.exp(-i / 100);
  }
  const r = D.detectBpm(x, rate);
  console.log('bpm', bpm, '->', r.bpm, 'conf', r.confidence.toFixed(2), 'firstBeat', r.firstBeat.toFixed(3), 'cands', r.candidates.map((c) => c.bpm).join(','));
  assert.ok(Math.abs(r.bpm - bpm) < 0.1, `bpm ${bpm} → ${r.bpm}`);
  // Beat-Raster liegt auf den Schlägen (erster Klick bei 0,3 s)
  const per = 60 / bpm, d = (((r.firstBeat - 0.3) % per) + per) % per;
  assert.ok(Math.min(d, per - d) < 0.006, `Raster ${bpm}: ${(Math.min(d, per - d) * 1000).toFixed(1)} ms daneben`);
}

// 3) Loop rendern
const src = [tone(10, 220), tone(10, 330)];
const out = D.renderLoop(src, rate, { startSec: 1, bars: 4, srcBpm: 130, targetBpm: 160, mode: 'pv' });
assert.equal(out.length, 2);
assert.equal(out[0].length, Math.round(16 * 60 / 160 * rate));
const mono = D.renderLoop(src, rate, { startSec: 0, bars: 1, srcBpm: 130, targetBpm: 160, mono: true, mode: 'wsola' });
assert.equal(mono.length, 1);

// 3b) Tonhöhe ändern: Länge und Timing bleiben, Frequenz passt
for (const mode of ['pv', 'wsola']) {
  for (const p of [12, 3, 0.5, -5, -12]) {
    const [y] = D.renderLoop([tone(10, 440)], rate, { startSec: 1, bars: 4, srcBpm: 130, targetBpm: 160, mode, pitch: p });
    assert.equal(y.length, out[0].length, `${mode} ${p}: Länge`);
    const f = zeroCrossFreq(y), want = 440 * 2 ** (p / 12);
    assert.ok(Math.abs(1200 * Math.log2(f / want)) < 12, `${mode} ${p}: ${f.toFixed(1)} statt ${want.toFixed(1)} Hz`);
  }
}
{
  // Klicks auf jedem Schlag (130 BPM) müssen nach dem Rendern auf jedem Schlag bei 160 BPM liegen
  const x = new Float32Array(rate * 10);
  for (let b = 0; b < 21; b++) for (let i = 0; i < 400; i++) { const q = Math.round(b * 60 / 130 * rate) + i; if (q < x.length) x[q] = Math.exp(-i / 60) * Math.sin(i * 0.4); }
  for (const p of [7, 0, -7]) {
    const [y] = D.renderLoop([x], rate, { startSec: 4 * 60 / 130, bars: 2, srcBpm: 130, targetBpm: 160, mode: 'wsola', pitch: p });
    const per = 60 / 160 * rate; let worst = 0;
    for (let b = 1; b < 8; b++) {
      const c = Math.round(b * per), w = Math.round(per * 0.4); let at = 0, m = 0;
      for (let i = c - w; i < c + w; i++) if (Math.abs(y[i]) > m) { m = Math.abs(y[i]); at = i; }
      worst = Math.max(worst, Math.abs(at - c) / rate * 1000);
    }
    console.log('Tonhöhe', p, '· größte Abweichung vom Schlag', worst.toFixed(1), 'ms');
    assert.ok(worst < 15, `Timing bei ${p}: ${worst.toFixed(1)} ms`);
  }
}
const plain = D.renderLoop(src, rate, { startSec: 1, bars: 4, srcBpm: 130, targetBpm: 160, mode: 'pv', pitch: 0 });
assert.deepEqual(plain[0], out[0], 'ohne Pitch unverändert');

// 4) Stille-Erkennung
const pcm = new Int16Array(44100 * 2);
for (let i = 0; i < 44100; i++) pcm[i] = Math.round(Math.sin(i * 0.1) * 8000);
const cut = D.trailingSilenceCut(pcm, 1, rate);
assert.equal(cut.newFrames, 44100 + 441);
const c2 = D.cutInt16(pcm, 1, cut.newFrames, rate);
assert.equal(c2.length, cut.newFrames);
assert.equal(c2[c2.length - 1], 0);

// 5) WAV encode/parse
const wav = D.encodeWav([tone(0.1, 440), tone(0.1, 880)], 48000);
const back = D.parseWav(wav.buffer);
assert.equal(back.rate, 48000); assert.equal(back.channels.length, 2); assert.equal(back.channels[0].length, 4410);
console.log('dsp tests OK');

// 6) Resampling 44,1 kHz → 48 kHz: Länge, Frequenz und Pegel bleiben korrekt
{
  const src = new Float32Array(44100);
  for (let i = 0; i < src.length; i++) src[i] = 0.5 * Math.sin(2 * Math.PI * 1000 * i / 44100);
  const t0 = Date.now();
  const [y] = D.resample([src], 44100, 48000);
  assert.equal(y.length, 48000);
  let z = 0; for (let i = 1000; i < 47000; i++) if (y[i - 1] < 0 && y[i] >= 0) z++;
  const f = z / (46000 / 48000);
  let pk = 0; for (let i = 1000; i < 47000; i++) pk = Math.max(pk, Math.abs(y[i]));
  console.log('resample 44.1→48k', f.toFixed(1), 'Hz, peak', pk.toFixed(3), Date.now() - t0, 'ms');
  assert.ok(Math.abs(f - 1000) < 2);
  assert.ok(Math.abs(pk - 0.5) < 0.01);
  // Downsampling 96k → 48k: 30 kHz-Ton (über Nyquist) muss weggefiltert werden
  const hi = new Float32Array(96000);
  for (let i = 0; i < hi.length; i++) hi[i] = 0.5 * Math.sin(2 * Math.PI * 30000 * i / 96000);
  const [d] = D.resample([hi], 96000, 48000);
  let pk2 = 0; for (let i = 1000; i < 47000; i++) pk2 = Math.max(pk2, Math.abs(d[i]));
  console.log('alias residue', pk2.toFixed(4));
  assert.ok(pk2 < 0.01, 'kein Aliasing');
}
console.log('resample tests OK');

// codec.js — verlustfreie Kompression für 16-Bit-PCM (Prinzip wie FLAC: Vorhersage + Rice-Kodierung).
// Entpackt wird bitgenau dasselbe Audio – kein Qualitätsverlust.
//
// Aufbau pro Block (4096 Frames) und Kanal:
//   Prädiktor: fixed Ordnung 0–4 oder LPC (Ordnung, Präzision, Shift, Koeffizienten)
//   Warm-up-Samples roh (16 Bit), danach Residuen in Partitionen:
//   je Partition 5 Bit Parameter: 0–30 = Rice-k, 31 = roh (+5 Bit Breite)
import * as E from './e2s.js';

const BLOCK = 4096;
const LPC_ORDERS = [8, 16];
const LPC_PREC = 14;
const MAX_PORDER = 6;

// ---------------------------------------------------------------- Bits
class BitWriter {
  constructor(cap = 1 << 16) { this.buf = new Uint8Array(cap); this.pos = 0; this.acc = 0; this.n = 0; }
  grow() { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
  write(v, bits) { // bits ≤ 24 pro Aufruf
    while (bits > 0) {
      const take = Math.min(bits, 8 - this.n);
      const part = (v >>> (bits - take)) & ((1 << take) - 1);
      this.acc = (this.acc << take) | part; this.n += take; bits -= take;
      if (this.n === 8) { if (this.pos >= this.buf.length) this.grow(); this.buf[this.pos++] = this.acc; this.acc = 0; this.n = 0; }
    }
  }
  writeLong(v, bits) { if (bits > 24) { this.write(Math.floor(v / 2 ** 24), bits - 24); this.write(v % 2 ** 24, 24); } else this.write(v, bits); }
  unary(q) { while (q >= 24) { this.write(0, 24); q -= 24; } this.write(1, q + 1); }
  finish() { if (this.n) this.write(0, 8 - this.n); return this.buf.subarray(0, this.pos); }
}
class BitReader {
  constructor(u8, pos = 0) { this.u8 = u8; this.pos = pos; this.bit = 0; }
  read(bits) {
    let v = 0;
    while (bits > 0) {
      if (this.pos >= this.u8.length) throw new Error('Datei beschädigt (zu kurz)');
      const avail = 8 - this.bit;
      const take = Math.min(bits, avail);
      const cur = this.u8[this.pos];
      const part = (cur >>> (avail - take)) & ((1 << take) - 1);
      v = v * (1 << take) + part; bits -= take; this.bit += take;
      if (this.bit === 8) { this.bit = 0; this.pos++; }
    }
    return v;
  }
  unary() { let q = 0; while (this.read(1) === 0) q++; return q; }
  align() { if (this.bit) { this.bit = 0; this.pos++; } }
}
const zz = (r) => (r >= 0 ? 2 * r : -2 * r - 1);
const unzz = (u) => (u % 2 === 0 ? u / 2 : -(u + 1) / 2);
const signed = (v, bits) => (v >= 2 ** (bits - 1) ? v - 2 ** bits : v);

// ---------------------------------------------------------------- Prädiktoren
const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];
function residualFixed(x, order) {
  const c = FIXED[order], n = x.length, r = new Float64Array(n - order);
  for (let i = order; i < n; i++) { let p = 0; for (let j = 0; j < order; j++) p += c[j] * x[i - 1 - j]; r[i - order] = x[i] - p; }
  return r;
}
function lpcCoeffs(x, order) {
  const n = x.length;
  if (n <= order * 2) return null;
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)); // Hann
  const ac = new Float64Array(order + 1);
  for (let l = 0; l <= order; l++) { let s = 0; for (let i = l; i < n; i++) s += w[i] * w[i - l]; ac[l] = s; }
  if (ac[0] <= 0) return null;
  ac[0] *= 1 + 1e-9;
  // Levinson-Durbin
  let a = new Float64Array(order + 1), err = ac[0];
  for (let m = 1; m <= order; m++) {
    let acc = ac[m]; for (let j = 1; j < m; j++) acc -= a[j] * ac[m - j];
    const k = acc / err;
    const na = a.slice(); na[m] = k; for (let j = 1; j < m; j++) na[j] = a[j] - k * a[m - j];
    a = na; err *= 1 - k * k;
    if (err <= 0) return null;
  }
  const coefs = Array.from(a.subarray(1));
  const maxAbs = Math.max(...coefs.map(Math.abs));
  if (!isFinite(maxAbs) || maxAbs === 0) return null;
  // Quantisieren: Präzision LPC_PREC Bit (inkl. Vorzeichen)
  const lim = 2 ** (LPC_PREC - 1) - 1;
  let shift = Math.floor(Math.log2(lim / maxAbs));
  shift = Math.max(0, Math.min(15, shift));
  const q = []; let errAcc = 0;
  for (const c of coefs) { const v = c * 2 ** shift + errAcc; let qi = Math.round(v); qi = Math.max(-lim - 1, Math.min(lim, qi)); errAcc = v - qi; q.push(qi); }
  return { q, shift };
}
function residualLpc(x, q, shift) {
  const order = q.length, n = x.length, r = new Float64Array(n - order), d = 2 ** shift;
  for (let i = order; i < n; i++) { let p = 0; for (let j = 0; j < order; j++) p += q[j] * x[i - 1 - j]; r[i - order] = x[i] - Math.floor(p / d); }
  return r;
}

// ---------------------------------------------------------------- Rice
function partitionCost(u, a, b) {
  let sum = 0, max = 0;
  for (let i = a; i < b; i++) { sum += u[i]; if (u[i] > max) max = u[i]; }
  const len = b - a;
  if (!len) return { bits: 5, k: 0 };
  let best = { bits: Infinity, k: 0 };
  const mean = sum / len;
  const k0 = Math.max(0, Math.min(30, Math.floor(Math.log2(mean + 1))));
  for (let k = Math.max(0, k0 - 1); k <= Math.min(30, k0 + 1); k++) {
    const bits = 5 + len * (k + 1) + Math.floor(sum / 2 ** k) - (k ? 0 : 0);
    // genau: Σ floor(u/2^k) ≈ (sum - len*(2^k-1)/2) / 2^k → exakt nachrechnen, wenn günstig
    if (bits < best.bits) best = { bits, k };
  }
  // exakte Kosten für das gewählte k
  let exact = 5 + len * (best.k + 1);
  for (let i = a; i < b; i++) exact += Math.floor(u[i] / 2 ** best.k);
  const width = max ? Math.floor(Math.log2(max)) + 1 : 0;
  const raw = 10 + len * width;
  return raw < exact ? { bits: raw, raw: true, width } : { bits: exact, k: best.k };
}
function planResidual(r) {
  const u = new Float64Array(r.length);
  for (let i = 0; i < r.length; i++) u[i] = zz(r[i]);
  let best = null;
  for (let po = 0; po <= MAX_PORDER; po++) {
    const P = 1 << po;
    if (P > Math.max(1, r.length)) break;
    let bits = 3; const parts = [];
    for (let p = 0; p < P; p++) {
      const a = Math.floor((p * r.length) / P), b = Math.floor(((p + 1) * r.length) / P);
      const c = partitionCost(u, a, b); c.a = a; c.b = b; parts.push(c); bits += c.bits;
    }
    if (!best || bits < best.bits) best = { bits, po, parts, u };
  }
  return best;
}
function writeResidual(w, plan) {
  w.write(plan.po, 3);
  for (const c of plan.parts) {
    if (c.raw) { w.write(31, 5); w.write(c.width, 5); for (let i = c.a; i < c.b; i++) if (c.width) w.writeLong(plan.u[i], c.width); } else {
      w.write(c.k, 5);
      const d = 2 ** c.k;
      for (let i = c.a; i < c.b; i++) { const v = plan.u[i]; w.unary(Math.floor(v / d)); if (c.k) w.writeLong(v % d, c.k); }
    }
  }
}
function readResidual(rd, count) {
  const po = rd.read(3), P = 1 << po, out = new Float64Array(count);
  for (let p = 0; p < P; p++) {
    const a = Math.floor((p * count) / P), b = Math.floor(((p + 1) * count) / P);
    const k = rd.read(5);
    if (k === 31) { const width = rd.read(5); for (let i = a; i < b; i++) out[i] = unzz(width ? rd.read(width) : 0); } else {
      const d = 2 ** k;
      for (let i = a; i < b; i++) { const q = rd.unary(); out[i] = unzz(q * d + (k ? rd.read(k) : 0)); }
    }
  }
  return out;
}

// ---------------------------------------------------------------- Kanal-Block
function encodeSub(w, x) {
  // Kandidaten: fixed 0..4, LPC
  let best = null;
  for (let o = 0; o <= 4 && o < x.length; o++) {
    const plan = planResidual(residualFixed(x, o));
    const bits = 4 + 16 * o + plan.bits;
    if (!best || bits < best.bits) best = { bits, type: 'fixed', o, plan };
  }
  for (const order of LPC_ORDERS) {
    if (x.length <= order * 4) continue;
    const l = lpcCoeffs(x, order);
    if (!l) continue;
    const plan = planResidual(residualLpc(x, l.q, l.shift));
    const bits = 4 + 5 + 4 + 4 + LPC_PREC * order + 16 * order + plan.bits;
    if (bits < best.bits) best = { bits, type: 'lpc', o: order, l, plan };
  }
  if (best.type === 'fixed') { w.write(best.o, 4); } else {
    w.write(8, 4); w.write(best.o, 5); w.write(best.l.shift, 4); w.write(LPC_PREC - 1, 4);
    for (const c of best.l.q) w.write(c < 0 ? c + 2 ** LPC_PREC : c, LPC_PREC);
  }
  for (let i = 0; i < best.o; i++) w.write(x[i] < 0 ? x[i] + 65536 : x[i], 16);
  writeResidual(w, best.plan);
}
function decodeSub(rd, n, out) {
  const t = rd.read(4);
  let order, q = null, shift = 0;
  if (t <= 4) order = t;
  else if (t === 8) {
    order = rd.read(5); shift = rd.read(4); const prec = rd.read(4) + 1;
    q = []; for (let i = 0; i < order; i++) q.push(signed(rd.read(prec), prec));
  } else throw new Error('Datei beschädigt (Prädiktor)');
  for (let i = 0; i < order && i < n; i++) out[i] = signed(rd.read(16), 16);
  const r = readResidual(rd, Math.max(0, n - order));
  if (q) {
    const d = 2 ** shift;
    for (let i = order; i < n; i++) { let p = 0; for (let j = 0; j < order; j++) p += q[j] * out[i - 1 - j]; out[i] = r[i - order] + Math.floor(p / d); }
  } else {
    const c = FIXED[order];
    for (let i = order; i < n; i++) { let p = 0; for (let j = 0; j < order; j++) p += c[j] * out[i - 1 - j]; out[i] = r[i - order] + p; }
  }
}

/** Interleaved Int16-PCM → komprimierte Bytes */
export function encodePcm(pcm, channels = 1) {
  const frames = Math.floor(pcm.length / channels);
  const w = new BitWriter(Math.max(1024, pcm.length));
  w.write(channels, 4); w.writeLong(frames, 32);
  const x = new Float64Array(BLOCK);
  for (let f0 = 0; f0 < frames; f0 += BLOCK) {
    const n = Math.min(BLOCK, frames - f0);
    for (let ch = 0; ch < channels; ch++) {
      const xs = x.subarray(0, n);
      for (let i = 0; i < n; i++) xs[i] = pcm[(f0 + i) * channels + ch];
      encodeSub(w, xs);
    }
  }
  return w.finish().slice();
}
/** Komprimierte Bytes → { pcm (interleaved Int16), channels } */
export function decodePcm(u8, pos = 0) {
  const rd = new BitReader(u8, pos);
  const channels = rd.read(4), frames = rd.read(32);
  if (!channels || channels > 2) throw new Error('Datei beschädigt (Kanäle)');
  const pcm = new Int16Array(frames * channels);
  const x = new Float64Array(BLOCK);
  for (let f0 = 0; f0 < frames; f0 += BLOCK) {
    const n = Math.min(BLOCK, frames - f0);
    for (let ch = 0; ch < channels; ch++) {
      decodeSub(rd, n, x);
      for (let i = 0; i < n; i++) {
        const v = x[i];
        if (v < -32768 || v > 32767) throw new Error('Datei beschädigt (Wertebereich)');
        pcm[(f0 + i) * channels + ch] = v;
      }
    }
  }
  return { pcm, channels };
}

// ---------------------------------------------------------------- Sample-Datei (.msz)
// "MSZ1" · u32 Länge Kopf · Kopf (RIFF ohne Audiodaten, deflate) · komprimiertes Audio
async function deflate(u8, inflate = false) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = inflate ? new DecompressionStream('deflate-raw') : new CompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(s)).arrayBuffer());
}

/** Sample (mit allen Markern, Slices, Einstellungen) verlustfrei komprimiert verpacken */
export async function packSample(s, fmtTpl = null) {
  const riff = E.buildSampleRiff(s, fmtTpl);
  const dataLen = s.pcm.length * 2;
  // Position der Audiodaten im RIFF finden
  let pos = 12, dStart = -1;
  const dv = new DataView(riff.buffer);
  while (pos + 8 <= riff.length) {
    const id = String.fromCharCode(...riff.subarray(pos, pos + 4)); const size = dv.getUint32(pos + 4, true);
    if (id === 'data') { dStart = pos + 8; break; }
    pos += 8 + size + (size & 1);
  }
  if (dStart < 0) throw new Error('RIFF ohne Daten');
  const head = new Uint8Array(riff.length - dataLen);
  head.set(riff.subarray(0, dStart), 0);
  head.set(riff.subarray(dStart + dataLen), dStart);
  const z = (await deflate(head)) || head;
  const flag = z === head ? 0 : 1;
  const audio = encodePcm(s.pcm, s.channels);
  const out = new Uint8Array(4 + 1 + 4 + 4 + z.length + audio.length);
  const o = new DataView(out.buffer);
  out.set([77, 83, 90, 49], 0); // MSZ1
  out[4] = flag; o.setUint32(5, z.length, true); o.setUint32(9, dStart, true);
  out.set(z, 13); out.set(audio, 13 + z.length);
  return out;
}

/** .msz → Sample-Objekt (wie aus einer .all gelesen) */
export async function unpackSample(u8, osc = 501) {
  if (u8[0] !== 77 || u8[1] !== 83 || u8[2] !== 90 || u8[3] !== 49) throw new Error('Keine Sample-Datei');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const flag = u8[4], zl = dv.getUint32(5, true), dStart = dv.getUint32(9, true);
  let head = u8.subarray(13, 13 + zl);
  if (flag === 1) {
    const h = await deflate(head, true);
    if (!h) throw new Error('Browser kann die Datei nicht entpacken');
    head = h;
  }
  const { pcm } = decodePcm(u8, 13 + zl);
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.length * 2);
  const riff = new Uint8Array(head.length + bytes.length);
  riff.set(head.subarray(0, dStart), 0);
  riff.set(bytes, dStart);
  riff.set(head.subarray(dStart), dStart + bytes.length);
  const s = E.parseSampleRiff(riff, 0, osc);
  s.osc = osc;
  return s;
}

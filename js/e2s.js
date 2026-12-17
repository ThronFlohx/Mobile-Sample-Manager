// e2s.js — Lesen & Schreiben von Korg Electribe 2 Sampler "e2sSample.all" Dateien.
//
// Format (verifiziert gegen die MIT-lizenzierte Bibliothek "e2s-tools"):
//   0x0000  16 Byte Header  "e2s sample all" 0x1A 0x00
//   0x0010  1020 x uint32LE Zeiger (Index = OSC-Index, 0 = leer) auf RIFF-Daten
//   0x1000  RIFF/WAVE-Dateien hintereinander (fmt, data, korg{esli})
// Jede Sample-RIFF enthält einen Korg "korg"-Chunk mit einem 1172 Byte "esli"-Subchunk.
//
// Dieses Modul nutzt keine DOM-APIs und läuft daher auch in Node (Tests).

export const HEADER_TEXT = 'e2s sample all';
export const HEADER_SIZE = 16;
export const POINTER_COUNT = 1020;
export const DATA_OFFSET = 0x1000;
export const ESLI_SIZE = 1172;
/** Max. Gesamt-Audiodaten, die die Firmware akzeptiert (~25 MiB). */
export const MAX_DATA_SIZE = 26214396;
export const NAME_MAX = 16;
/** Korg gibt die Kapazität in Sekunden an (Mono, 48 kHz, 16 Bit ≈ 270 s). */
export const SEC_BYTES = 48000 * 2;
export const MAX_SECONDS = MAX_DATA_SIZE / SEC_BYTES;
export const bytesToSec = (b) => b / SEC_BYTES;
export const totalBytes = (samples) => samples.reduce((a, s) => a + s.pcm.length * 2, 0);

// OSC-Nummern (1-basiert, wie am Gerät angezeigt). Intern: index = osc - 1.
export const SLOT_RANGES = [
  [19, 421],
  [501, 999],
];

export const CATEGORIES = [
  'Analog', 'Audio In', 'Kick', 'Snare', 'Clap', 'HiHat', 'Cymbal', 'Hits',
  'Shots', 'Voice', 'SE', 'FX', 'Tom', 'Perc.', 'Phrase', 'Loop', 'PCM', 'User',
];
/** Kategorien, die für Samples sinnvoll wählbar sind (ohne Analog / Audio In). */
export const SAMPLE_CATEGORIES = CATEGORIES.map((n, i) => ({ id: i, name: n })).filter((c) => c.id >= 2);
export const CAT = Object.fromEntries(CATEGORIES.map((n, i) => [n, i]));

// Konstante Byte-Bereiche, die in allen Electribe-Samples so vorkommen.
const FIXED_16_22 = [0x00, 0x00, 0x00, 0x7f, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
const FIXED_43_48 = [0x01, 0xb0, 0x04, 0x00, 0x00];

function range(a, b) { const r = []; for (let i = a; i < b; i++) r.push(i); return r; }
const FACTORY_IMPORT_NUMS = [
  ...range(50, 86), ...range(87, 113), ...range(114, 126), ...range(127, 136),
  ...range(137, 182), ...range(183, 184), ...range(185, 186), ...range(187, 189),
  ...range(190, 461),
];

export function isUserSlot(osc) {
  return SLOT_RANGES.some(([a, b]) => osc >= a && osc <= b);
}
export function allUserSlots() {
  const out = [];
  for (const [a, b] of SLOT_RANGES) for (let i = a; i <= b; i++) out.push(i);
  return out;
}
export function nextUserSlot(osc) {
  for (let i = osc + 1; i <= SLOT_RANGES[SLOT_RANGES.length - 1][1]; i++) if (isUserSlot(i)) return i;
  return null;
}

function importNumberFor(osc) {
  const idx = osc - 1;
  if (idx < 500) {
    const k = idx - 18;
    if (k >= 0 && k < FACTORY_IMPORT_NUMS.length) return FACTORY_IMPORT_NUMS[k];
    return 0;
  }
  return 550 + idx - 500;
}

/** Korg speichert die Tonhöhe als logarithmische Periode. */
export function playLogPeriodFor(rate) {
  if (!rate) return 65535;
  return Math.max(0, Math.min(65535, Math.round(63132 - Math.log2(rate) * 3072)));
}

/** Namen auf 16 druckbare ASCII-Zeichen reduzieren (Umlaute werden umschrieben). */
export function sanitizeName(name) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
  let s = String(name || '').replace(/[äöüÄÖÜß]/g, (c) => map[c]);
  s = s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  return s.slice(0, NAME_MAX);
}

let uidCounter = 1;
export function newUid() { return 's' + (uidCounter++) + '_' + Math.random().toString(36).slice(2, 7); }

const ascii = (u8, a, b) => String.fromCharCode(...u8.subarray(a, b));

function readChunks(u8, dv, start, end) {
  const chunks = [];
  let pos = start;
  while (pos + 8 <= end) {
    const id = ascii(u8, pos, pos + 4);
    const size = dv.getUint32(pos + 4, true);
    const dStart = pos + 8;
    const dEnd = Math.min(dStart + size, end);
    chunks.push({ id, start: dStart, end: dEnd, size });
    pos = dStart + size + (size & 1);
  }
  return chunks;
}

/** PCM-Bytes beliebiger Bittiefe in interleaved Int16 wandeln. */
function toInt16(u8, start, end, bits, formatTag) {
  const len = end - start;
  if (bits === 16 && formatTag !== 3) {
    const copy = u8.slice(start, start + (len & ~1));
    return new Int16Array(copy.buffer);
  }
  const dv = new DataView(u8.buffer, u8.byteOffset + start, len);
  if (bits === 8) {
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) out[i] = (dv.getUint8(i) - 128) << 8;
    return out;
  }
  if (bits === 24) {
    const n = Math.floor(len / 3); const out = new Int16Array(n);
    for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 3 + 1, true);
    return out;
  }
  if (bits === 32) {
    const n = Math.floor(len / 4); const out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      if (formatTag === 3) out[i] = Math.max(-32768, Math.min(32767, Math.round(dv.getFloat32(i * 4, true) * 32767)));
      else out[i] = dv.getInt32(i * 4, true) >> 16;
    }
    return out;
  }
  throw new Error('Nicht unterstützte Bittiefe: ' + bits);
}

/** Einzelnes Sample (RIFF) an Offset parsen. */
export function parseSampleRiff(u8, offset, oscHint) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (ascii(u8, offset, offset + 4) !== 'RIFF') throw new Error('Kein RIFF bei ' + offset);
  const size = dv.getUint32(offset + 4, true);
  if (ascii(u8, offset + 8, offset + 12) !== 'WAVE') throw new Error('Kein WAVE');
  const end = Math.min(offset + 8 + size, u8.byteLength);
  const chunks = readChunks(u8, dv, offset + 12, end);
  let fmt = null, data = null, esli = null;
  for (const c of chunks) {
    if (c.id === 'fmt ') fmt = c;
    else if (c.id === 'data') data = c;
    else if (c.id === 'korg') {
      for (const sc of readChunks(u8, dv, c.start, c.end)) if (sc.id === 'esli') esli = sc;
    }
  }
  if (!fmt || !data) throw new Error('fmt/data fehlt');
  const formatTag = dv.getUint16(fmt.start, true);
  const channels = dv.getUint16(fmt.start + 2, true) || 1;
  const rate = dv.getUint32(fmt.start + 4, true);
  const blockAlign = dv.getUint16(fmt.start + 12, true);
  const bits = fmt.end - fmt.start >= 16 ? dv.getUint16(fmt.start + 14, true) : Math.round((blockAlign * 8) / channels);
  const pcm = toInt16(u8, data.start, data.end, bits, formatTag);
  const fmtRaw = u8.slice(fmt.start, fmt.end);

  const s = {
    uid: newUid(),
    osc: oscHint,
    name: '',
    category: CAT.User,
    plus12db: false,
    oneShot: true,
    rate,
    channels: Math.min(channels, 2),
    pcm,
    fmtRaw,
    esliRaw: null,
    startPoint: 0,
    loopStart: 0,
    endPoint: 0,
    playLogPeriod: playLogPeriodFor(rate),
    origRate: rate,
  };
  if (channels > 2) { // auf Stereo reduzieren (sollte nie vorkommen)
    const frames = Math.floor(pcm.length / channels);
    const out = new Int16Array(frames * 2);
    for (let i = 0; i < frames; i++) { out[i * 2] = pcm[i * channels]; out[i * 2 + 1] = pcm[i * channels + 1]; }
    s.pcm = out; s.fmtRaw = null;
  }
  const bytes = s.pcm.length * 2;
  const ba = s.channels * 2;
  if (esli && esli.end - esli.start >= ESLI_SIZE) {
    const e = u8.slice(esli.start, esli.start + ESLI_SIZE);
    const ev = new DataView(e.buffer);
    s.esliRaw = e;
    const oscIdx = ev.getUint16(0, true);
    if (s.osc == null) s.osc = oscIdx + 1;
    s.name = ascii(e, 2, 18).split('\0')[0].replace(/[^\x20-\x7e]/g, '');
    s.category = ev.getUint16(0x12, true);
    s.playLogPeriod = ev.getUint16(0x22, true);
    s.startPoint = ev.getUint32(0x28, true);
    s.loopStart = ev.getUint32(0x2c, true);
    s.endPoint = ev.getUint32(0x30, true);
    s.oneShot = e[0x34] !== 0;
    s.plus12db = e[0x42] !== 0;
    if (s.startPoint >= bytes) s.startPoint = 0;
    if (s.endPoint + s.startPoint > bytes - ba) s.endPoint = Math.max(0, bytes - ba - s.startPoint);
    if (s.loopStart > s.endPoint) s.loopStart = s.endPoint;
  } else {
    s.endPoint = Math.max(0, bytes - ba);
    s.loopStart = s.endPoint;
  }
  return s;
}

/** Komplette e2sSample.all parsen. Liefert { samples, errors }. */
export function parseAll(buffer) {
  // Immer ein "echtes" Uint8Array (Node-Buffer.slice liefert sonst Views statt Kopien)
  const u8 = ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength) : new Uint8Array(buffer);
  if (u8.byteLength < DATA_OFFSET || ascii(u8, 0, HEADER_TEXT.length) !== HEADER_TEXT) {
    throw new Error('Keine gültige e2sSample.all Datei (Header fehlt).');
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const samples = [];
  let errors = 0;
  const seen = new Set();
  for (let i = 0; i < POINTER_COUNT; i++) {
    const ptr = dv.getUint32(HEADER_SIZE + i * 4, true);
    if (!ptr) continue;
    try {
      const s = parseSampleRiff(u8, ptr, i + 1);
      if (seen.has(s.osc)) continue;
      seen.add(s.osc);
      samples.push(s);
    } catch (err) {
      errors++;
    }
  }
  samples.sort((a, b) => a.osc - b.osc);
  return { samples, errors };
}

/** Standard-Werte für einen neuen esli-Chunk. */
function defaultEsli() {
  const e = new Uint8Array(ESLI_SIZE);
  e.set(FIXED_16_22, 0x16);
  e.set(FIXED_43_48, 0x43);
  const dv = new DataView(e.buffer);
  dv.setUint16(0x24, 65535, true); // playVolume
  return e;
}

/** esli-Chunk für ein Sample bauen (unbekannte Bytes bleiben erhalten). */
export function buildEsli(s) {
  const e = s.esliRaw ? s.esliRaw.slice() : defaultEsli();
  const dv = new DataView(e.buffer);
  const idx = s.osc - 1;
  const ba = s.channels * 2;
  const bytes = s.pcm.length * 2;
  const frames = Math.floor(bytes / ba);

  dv.setUint16(0x00, idx, true);
  e.fill(0, 0x02, 0x12);
  const nm = sanitizeName(s.name);
  for (let i = 0; i < nm.length; i++) e[0x02 + i] = nm.charCodeAt(i);
  dv.setUint16(0x12, s.category, true);
  dv.setUint16(0x14, importNumberFor(s.osc), true);
  dv.setUint16(0x22, s.playLogPeriod, true);

  let start = s.startPoint || 0;
  if (start >= bytes) start = 0;
  let endP = Math.min(s.endPoint, Math.max(0, bytes - ba - start));
  let loopS = Math.min(s.loopStart, endP);
  dv.setUint32(0x28, start, true);
  dv.setUint32(0x2c, loopS, true);
  dv.setUint32(0x30, endP, true);
  e[0x34] = s.oneShot ? 1 : 0;
  dv.setUint32(0x3c, bytes, true);
  e[0x40] = 1;
  e[0x41] = s.channels === 2 ? 1 : 0;
  e[0x42] = s.plus12db ? 1 : 0;
  dv.setUint32(0x48, s.rate, true);
  dv.setUint16(0x4e, idx, true);
  // Slices an neue Länge anpassen
  for (let i = 0; i < 64; i++) {
    const b = 0x50 + i * 16;
    const st = dv.getInt32(b, true);
    const ln = dv.getUint32(b + 4, true);
    if (ln === 0) continue;
    if (st >= frames) { dv.setInt32(b, 0, true); dv.setUint32(b + 4, 0, true); }
    else if (st + ln > frames) dv.setUint32(b + 4, frames - Math.max(0, st), true);
  }
  return e;
}

function writeStr(u8, pos, str) { for (let i = 0; i < str.length; i++) u8[pos + i] = str.charCodeAt(i); }

/** fmt-Chunk bauen. Nutzt (falls vorhanden) die Original-Bytes bzw. eine Vorlage aus der Datei. */
function buildFmt(s, template) {
  const base = s.fmtRaw || template;
  const len = base ? Math.max(16, base.length) : 16;
  const f = new Uint8Array(len);
  if (base) f.set(base.subarray(0, len));
  const dv = new DataView(f.buffer);
  const ba = s.channels * 2;
  dv.setUint16(0, 1, true);
  dv.setUint16(2, s.channels, true);
  dv.setUint32(4, s.rate, true);
  dv.setUint32(8, s.rate * ba, true);
  dv.setUint16(12, ba, true);
  dv.setUint16(14, 16, true);
  if (len >= 18) dv.setUint16(16, 0, true);
  return f;
}

/** Ein Sample als Electribe-RIFF (fmt, data, korg/esli) serialisieren. */
export function buildSampleRiff(s, fmtTemplate) {
  const fmt = buildFmt(s, fmtTemplate);
  const data = new Uint8Array(s.pcm.buffer, s.pcm.byteOffset, s.pcm.length * 2);
  const esli = buildEsli(s);
  const pad = (n) => n + (n & 1);
  const korgLen = 8 + ESLI_SIZE;
  const riffLen = 4 + 8 + pad(fmt.length) + 8 + pad(data.length) + 8 + korgLen;
  const out = new Uint8Array(8 + riffLen);
  const dv = new DataView(out.buffer);
  let p = 0;
  writeStr(out, p, 'RIFF'); dv.setUint32(p + 4, riffLen, true); p += 8;
  writeStr(out, p, 'WAVE'); p += 4;
  writeStr(out, p, 'fmt '); dv.setUint32(p + 4, fmt.length, true); p += 8;
  out.set(fmt, p); p += pad(fmt.length);
  writeStr(out, p, 'data'); dv.setUint32(p + 4, data.length, true); p += 8;
  out.set(data, p); p += pad(data.length);
  writeStr(out, p, 'korg'); dv.setUint32(p + 4, korgLen, true); p += 8;
  writeStr(out, p, 'esli'); dv.setUint32(p + 4, ESLI_SIZE, true); p += 8;
  out.set(esli, p); p += ESLI_SIZE;
  return out;
}

/** Vorlage für fmt-Chunks aus vorhandenen Samples (damit neue Samples identisch aufgebaut sind). */
export function fmtTemplateFrom(samples) {
  const s = samples.find((x) => x.fmtRaw);
  return s ? s.fmtRaw.slice() : null;
}

/** Gesamte e2sSample.all bauen. */
export function buildAll(samples, fmtTemplate) {
  const tpl = fmtTemplate || fmtTemplateFrom(samples);
  const sorted = [...samples].sort((a, b) => a.osc - b.osc);
  const used = new Set();
  const entries = [];
  for (const s of sorted) {
    if (used.has(s.osc) || s.osc < 1 || s.osc > POINTER_COUNT) continue;
    used.add(s.osc);
    entries.push({ osc: s.osc, buf: buildSampleRiff(s, tpl) });
  }
  let total = DATA_OFFSET;
  for (const e of entries) total += e.buf.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  writeStr(out, 0, HEADER_TEXT);
  out[14] = 0x1a; out[15] = 0x00;
  let pos = DATA_OFFSET;
  for (const e of entries) {
    dv.setUint32(HEADER_SIZE + (e.osc - 1) * 4, pos, true);
    out.set(e.buf, pos);
    pos += e.buf.length;
  }
  return out;
}

/** Neues Sample-Objekt aus Int16-PCM erzeugen. */
export function createSample({ pcm, rate, channels, name, osc, category = CAT.User, loop = false, plus12db = false }) {
  const ba = channels * 2;
  const endPoint = Math.max(0, pcm.length * 2 - ba);
  return {
    uid: newUid(),
    osc,
    name: sanitizeName(name),
    category,
    plus12db,
    oneShot: !loop,
    rate,
    channels,
    pcm,
    fmtRaw: null,
    esliRaw: null,
    startPoint: 0,
    loopStart: loop ? 0 : endPoint,
    endPoint,
    playLogPeriod: playLogPeriodFor(rate),
    origRate: rate,
  };
}

/** Audio eines Samples ersetzen und Marker sinnvoll anpassen. */
export function withNewPcm(s, pcm) {
  const ba = s.channels * 2;
  const oldBytes = s.pcm.length * 2;
  const newBytes = pcm.length * 2;
  const wasFull = s.startPoint + s.endPoint >= oldBytes - ba;
  const n = { ...s, pcm };
  if (n.startPoint >= newBytes) n.startPoint = 0;
  const maxEnd = Math.max(0, newBytes - ba - n.startPoint);
  n.endPoint = wasFull ? maxEnd : Math.min(n.endPoint, maxEnd);
  if (n.oneShot) n.loopStart = n.endPoint;
  else n.loopStart = Math.min(n.loopStart, n.endPoint);
  return n;
}

/**
 * Neues (zeitlich gestauchtes/gestrecktes) Audio einsetzen und alle Marker
 * (Start, Loop, Ende, Slices) im Verhältnis newLen/oldLen mitskalieren.
 */
export function withScaledPcm(s, pcm) {
  const ba = s.channels * 2;
  const oldFrames = Math.max(1, Math.floor(s.pcm.length / s.channels));
  const newFrames = Math.floor(pcm.length / s.channels);
  const k = newFrames / oldFrames;
  const sc = (bytes) => Math.round((bytes / ba) * k) * ba;
  const wasFull = s.startPoint + s.endPoint >= s.pcm.length * 2 - ba;
  const n = { ...s, pcm, startPoint: sc(s.startPoint) };
  const maxEnd = Math.max(0, pcm.length * 2 - ba - n.startPoint);
  n.endPoint = wasFull ? maxEnd : Math.min(sc(s.endPoint), maxEnd);
  n.loopStart = s.oneShot ? n.endPoint : Math.min(sc(s.loopStart), n.endPoint);
  if (s.esliRaw) { // Slices (in Frames) mitskalieren
    const e = s.esliRaw.slice();
    const dv = new DataView(e.buffer);
    for (let i = 0; i < 64; i++) {
      const b = 0x50 + i * 16;
      if (!dv.getUint32(b + 4, true)) continue;
      dv.setInt32(b, Math.round(dv.getInt32(b, true) * k), true);
      dv.setUint32(b + 4, Math.max(1, Math.round(dv.getUint32(b + 4, true) * k)), true);
      dv.setUint32(b + 8, Math.round(dv.getUint32(b + 8, true) * k), true);
    }
    n.esliRaw = e;
  }
  return n;
}

export function setLoopMode(s, loop) {
  return { ...s, oneShot: !loop, loopStart: loop ? 0 : s.endPoint };
}

export function sampleBytes(s) { return s.pcm.length * 2; }
export function sampleFrames(s) { return Math.floor(s.pcm.length / s.channels); }
export function sampleDuration(s) { return sampleFrames(s) / s.rate; }

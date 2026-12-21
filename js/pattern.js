// pattern.js — Electribe-2-Sampler-Patterns lesen und Sample-Verweise „mitziehen“.
//
// Formate (abgeglichen mit der MIT-lizenzierten Bibliothek e2s-tools):
//   .e2sallpat  Pattern-Bank: 0x10100 Byte Header + 250 × 16384 Byte Pattern
//   .e2spat/.e2pat  einzelnes Pattern: 256 Byte KORG-Header + 16384 Byte (oder roh 16384)
// Pattern: ab 0x800 liegen 16 Parts à 0x330 Byte; Part+0x08 = Oszillator (uint16LE),
// Part+0x24 = Pitch (int8, −63…+63; an echten Sicherungen eines Electribe Samplers geprüft).
// Der Wert ist die OSC-Nummer (0-basiert = Anzeige − 1); das wird beim Laden zusätzlich
// anhand der Samples der .all plausibilisiert (detectOffset).

export const RAW_SIZE = 0x4000;
export const WRAP_HEADER = 0x100;
export const BANK_HEADER = 0x10100;
export const BANK_COUNT = 250;
export const PARTS_OFFSET = 0x800;
export const PART_SIZE = 0x330;
export const PART_COUNT = 16;
export const OSC_OFFSET = 0x08;
export const PITCH_OFFSET = 0x24;
const NAME_OFFSET = 0x10;

const u16 = (u8, o) => u8[o] | (u8[o + 1] << 8);
const s8 = (v) => (v > 127 ? v - 256 : v);
const setU16 = (u8, o, v) => { u8[o] = v & 0xff; u8[o + 1] = (v >> 8) & 0xff; };

/** Pattern-Datei einlesen → { kind, count, bytes, refs: [{off, val, pitch, p, part}], names } */
export function parsePatternFile(buffer, fileName = '') {
  const u8 = buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer.slice ? buffer.slice(0) : buffer);
  let bases, kind;
  if (u8.length >= BANK_HEADER + BANK_COUNT * RAW_SIZE) {
    kind = 'bank'; bases = Array.from({ length: BANK_COUNT }, (_, i) => BANK_HEADER + i * RAW_SIZE);
  } else if (u8.length === WRAP_HEADER + RAW_SIZE) {
    kind = 'single'; bases = [WRAP_HEADER];
  } else if (u8.length === RAW_SIZE) {
    kind = 'single'; bases = [0];
  } else {
    throw new Error(`Unbekanntes Pattern-Format (${u8.length} Byte). Erwartet: e2sSample-Pattern-Sicherung (.e2sallpat) oder ein einzelnes Pattern.`);
  }
  const refs = [], names = [];
  bases.forEach((base, p) => {
    let name = '';
    for (let i = 0; i < 16; i++) { const c = u8[base + NAME_OFFSET + i]; if (!c) break; name += String.fromCharCode(c); }
    names.push(name.trim());
    for (let part = 0; part < PART_COUNT; part++) {
      const off = base + PARTS_OFFSET + part * PART_SIZE + OSC_OFFSET;
      refs.push({ off, val: u16(u8, off), pitch: s8(u8[off - OSC_OFFSET + PITCH_OFFSET]), p, part });
    }
  });
  return { name: fileName, kind, count: bases.length, bytes: u8, refs, names };
}

/**
 * Prüft, ob die Oszillator-Werte 0-basiert (OSC = Wert + 1) oder 1-basiert (OSC = Wert) sind:
 * Verweise in den User-Bereich 501–999 sollten auf vorhandene Samples zeigen.
 */
export function detectOffset(pat, samples) {
  const have = new Set(samples.map((s) => s.osc));
  const score = (off) => {
    let hits = 0, misses = 0;
    for (const r of pat.refs) {
      const osc = r.val + off;
      if (osc >= 501 && osc <= 999) { if (have.has(osc)) hits++; else misses++; }
    }
    return { off, hits, misses };
  };
  const a = score(1), b = score(0);
  const best = (b.hits - b.misses) > (a.hits - a.misses) ? b : a;
  return { offset: best.off, hits: best.hits, misses: best.misses };
}

/** Verknüpfung OSC (wie in der Datei) → uid des Samples, das gerade dort liegt */
export function linkRefs(pat, offset, samples) {
  const byOsc = new Map(samples.map((s) => [s.osc, s.uid]));
  const links = {};
  for (const r of pat.refs) {
    const osc = r.val + offset;
    if (byOsc.has(osc)) links[osc] = byOsc.get(osc);
  }
  return links;
}

/** Aktuelle Ziel-OSC jedes Verweises (folgt dem verknüpften Sample) */
function resolver(offset, links, samples) {
  const uidOsc = new Map(samples.map((s) => [s.uid, s.osc]));
  return (r) => {
    const orig = r.val + offset;
    const uid = links[orig];
    if (!uid) return { osc: orig, state: 'static' };
    if (!uidOsc.has(uid)) return { osc: orig, state: 'missing' };
    return { osc: uidOsc.get(uid), state: 'linked' };
  };
}

/**
 * Parts, die eines der Samples `uids` spielen, nach Pitch sortiert:
 * zero = steht auf 0 (Standard), own = hat schon einen eigenen Pitch. pitch: bereits vorgemerkte Werte.
 */
export function partsByPitch(pat, offset, links, samples, uids, pitch = {}) {
  const res = resolver(offset, links, samples), zero = [], own = [];
  for (const r of pat.refs) {
    if (!uids.has(links[r.val + offset]) || res(r).state !== 'linked') continue;
    ((pitch[r.off] ?? r.pitch) === 0 ? zero : own).push(r);
  }
  return { zero, own, patterns: new Set(zero.map((r) => r.p)).size };
}

/** Pitch-Werte für Parts vormerken → neues Objekt { Verweis-Position: Pitch } */
export function withPitch(pitch, refs, value) {
  const out = { ...pitch };
  for (const r of refs) out[r.off] = value;
  return out;
}

/** Pattern-Datei mit angepassten Verweisen erzeugen; pitch = vorgemerkte Pitch-Werte (nur solange der Part seinem Sample folgt) */
export function buildPatternFile(pat, offset, links, samples, pitch = {}) {
  const out = new Uint8Array(pat.bytes);
  const res = resolver(offset, links, samples);
  let changed = 0, missing = 0, pitched = 0;
  for (const r of pat.refs) {
    const { osc, state } = res(r);
    if (state === 'missing') missing++;
    const pv = pitch[r.off];
    if (state === 'linked' && pv !== undefined && pv !== r.pitch) { out[r.off - OSC_OFFSET + PITCH_OFFSET] = pv & 0xff; pitched++; }
    const v = osc - offset;
    if (v !== r.val) { setU16(out, r.off, v); changed++; }
  }
  return { bytes: out, changed, missing, pitched };
}

/** Statistik: wie oft wird jedes Sample (uid) verwendet, wie viele Verweise sind verwaist/geändert */
export function patternStats(pat, offset, links, samples) {
  const res = resolver(offset, links, samples);
  const uses = new Map();
  let changed = 0, missing = 0, linked = 0;
  for (const r of pat.refs) {
    const orig = r.val + offset;
    const { osc, state } = res(r);
    if (state === 'missing') { missing++; continue; }
    if (state === 'linked') {
      linked++;
      const uid = links[orig];
      if (!uses.has(uid)) uses.set(uid, new Set());
      uses.get(uid).add(r.p);
    }
    if (osc !== orig) changed++;
  }
  return { uses, changed, missing, linked, total: pat.refs.length };
}

/** Verweise von gelöschten Duplikaten auf das behaltene Sample umleiten */
export function relink(links, fromUids, toUid) {
  const from = new Set(fromUids);
  const out = {};
  for (const [k, v] of Object.entries(links)) out[k] = from.has(v) ? toUid : v;
  return out;
}

// ---------------------------------------------------------------- Einzelnes Pattern teilen (Sample Hub)
// Header einer einzelnen Pattern-Datei (.e2spat, 256 Byte): „KORG“, Gerätename ab 0x10, 01 00 00 00 ab 0x20,
// Rest 0xFF – Aufbau wie in der MIT-lizenzierten Bibliothek e2s-tools (buildPatternFileHeader).
export function patternFileHeader(device = 'e2sampler') {
  const h = new Uint8Array(WRAP_HEADER).fill(0);
  'KORG'.split('').forEach((c, i) => { h[i] = c.charCodeAt(0); });
  device.slice(0, 16).split('').forEach((c, i) => { h[16 + i] = c.charCodeAt(0); });
  h.set([1, 0, 0, 0], 32);
  h.fill(0xff, 36);
  return h;
}

/** Ein Pattern aus einer geladenen Datei herauslösen → { raw (16384 Byte), header (256 Byte oder null) } */
export function extractPattern(pat, index = 0) {
  const u8 = pat.bytes;
  if (pat.kind === 'bank') return { raw: u8.slice(BANK_HEADER + index * RAW_SIZE, BANK_HEADER + (index + 1) * RAW_SIZE), header: null };
  if (u8.length === WRAP_HEADER + RAW_SIZE) return { raw: u8.slice(WRAP_HEADER), header: u8.slice(0, WRAP_HEADER) };
  return { raw: u8.slice(0, RAW_SIZE), header: null };
}

/** Einzelne Pattern-Datei zusammensetzen (Header + Daten) */
export function wrapPattern(raw, header = null) {
  const out = new Uint8Array(WRAP_HEADER + RAW_SIZE);
  out.set(header && header.length === WRAP_HEADER ? header : patternFileHeader(), 0);
  out.set(raw.subarray(0, RAW_SIZE), WRAP_HEADER);
  return out;
}

const STEP_OFFSET = 0x30, STEP_SIZE = 12, STEP_COUNT = 64;
/** Eckdaten eines rohen Patterns: Name, Tempo, Länge, pro Part OSC-Wert und Anzahl gesetzter Steps */
export function rawPatternInfo(raw) {
  let name = '';
  for (let i = 0; i < 16; i++) { const c = raw[NAME_OFFSET + i]; if (!c) break; name += String.fromCharCode(c); }
  const parts = [];
  for (let part = 0; part < PART_COUNT; part++) {
    const b = PARTS_OFFSET + part * PART_SIZE;
    let steps = 0;
    for (let s = 0; s < STEP_COUNT; s++) if (raw[b + STEP_OFFSET + s * STEP_SIZE]) steps++;
    parts.push({ part, val: u16(raw, b + OSC_OFFSET), steps });
  }
  const tempo = u16(raw, 0x22) / 10;
  return { name: name.trim(), bpm: tempo >= 20 && tempo <= 300 ? tempo : null, bars: (raw[0x25] & 3) + 1, parts };
}

/** Part-Verweise umschreiben: map = Map(alte OSC → neue OSC), offset wie in detectOffset */
export function remapRawPattern(raw, offset, map) {
  const out = new Uint8Array(raw);
  let changed = 0;
  for (let part = 0; part < PART_COUNT; part++) {
    const o = PARTS_OFFSET + part * PART_SIZE + OSC_OFFSET;
    const osc = u16(out, o) + offset;
    if (map.has(osc) && map.get(osc) !== osc) { setU16(out, o, map.get(osc) - offset); changed++; }
  }
  return { bytes: out, changed };
}

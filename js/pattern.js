// pattern.js — Electribe-2-Sampler-Patterns lesen und Sample-Verweise „mitziehen“.
//
// Formate (abgeglichen mit der MIT-lizenzierten Bibliothek e2s-tools):
//   .e2sallpat  Pattern-Bank: 0x10100 Byte Header + 250 × 16384 Byte Pattern
//   .e2spat/.e2pat  einzelnes Pattern: 256 Byte KORG-Header + 16384 Byte (oder roh 16384)
// Pattern: ab 0x800 liegen 16 Parts à 0x330 Byte; Part+0x08 = Oszillator (uint16LE).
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
const NAME_OFFSET = 0x10;

const u16 = (u8, o) => u8[o] | (u8[o + 1] << 8);
const setU16 = (u8, o, v) => { u8[o] = v & 0xff; u8[o + 1] = (v >> 8) & 0xff; };

/** Pattern-Datei einlesen → { kind, count, bytes, refs: [{off, val, p, part}], names } */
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
      refs.push({ off, val: u16(u8, off), p, part });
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

/** Pattern-Datei mit angepassten Verweisen erzeugen */
export function buildPatternFile(pat, offset, links, samples) {
  const out = new Uint8Array(pat.bytes);
  const res = resolver(offset, links, samples);
  let changed = 0, missing = 0;
  for (const r of pat.refs) {
    const { osc, state } = res(r);
    if (state === 'missing') missing++;
    const v = osc - offset;
    if (v !== r.val) { setU16(out, r.off, v); changed++; }
  }
  return { bytes: out, changed, missing };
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

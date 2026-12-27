// ops.js — reine Funktionen für Slot-Operationen (ohne DOM, testbar)
import { isUserSlot, nextUserSlot, allUserSlots, sanitizeName, NAME_MAX, SLOT_RANGES } from './e2s.js';

const byOsc = (a, b) => a.osc - b.osc;
const withOsc = (s, osc) => (s.osc === osc ? s : { ...s, osc });

export function firstUserSlotFrom(osc) {
  if (isUserSlot(osc)) return osc;
  return nextUserSlot(osc);
}

/**
 * "Einfügen": ausgewählte Samples ab Ziel-Slot platzieren (in ihrer Reihenfolge).
 * Belegte Slots werden nach hinten geschoben, bis eine Lücke sie aufnimmt.
 */
export function rippleMove(samples, selUids, targetOsc) {
  const sel = samples.filter((s) => selUids.has(s.uid)).sort(byOsc);
  if (!sel.length) return samples;
  const others = new Map(samples.filter((s) => !selUids.has(s.uid)).map((s) => [s.osc, s]));
  const assign = new Map();
  const queue = [...sel];
  let pos = firstUserSlotFrom(targetOsc);
  while (queue.length) {
    if (pos == null) throw new Error('Nicht genug freie Slots hinter dem Ziel.');
    const occ = others.get(pos);
    if (occ) { others.delete(pos); queue.push(occ); }
    assign.set(queue.shift().uid, pos);
    pos = nextUserSlot(pos);
  }
  return samples.map((s) => (assign.has(s.uid) ? withOsc(s, assign.get(s.uid)) : s)).sort(byOsc);
}

const USER_SLOTS = allUserSlots();
const SLOT_IDX = new Map(USER_SLOTS.map((o, i) => [o, i]));
export function prevUserSlot(osc) {
  for (let i = osc - 1; i >= USER_SLOTS[0]; i--) if (SLOT_IDX.has(i)) return i;
  return null;
}

/**
 * Verdrängte Samples (in Reihenfolge) in eine Richtung „ausweichen“ lassen: Sie rücken direkt
 * vor bzw. hinter den Block; dort liegende Samples rutschen weiter, bis eine Lücke sie aufnimmt.
 * Gibt Map uid → Slot zurück (oder null, wenn in dieser Richtung kein Platz ist).
 */
function rippleDir(queueIn, occupied, startPos, step) {
  const assign = new Map();
  const occ = new Map(occupied);
  const queue = [...queueIn];
  let pos = startPos;
  while (queue.length) {
    if (pos == null) return null;
    const o = occ.get(pos);
    if (o) { occ.delete(pos); queue.push(o); }
    assign.set(queue.shift().uid, pos);
    pos = step(pos);
  }
  return assign;
}

/**
 * "Intelligent einfügen": Auswahl ab Ziel-Slot als Block platzieren. Samples, die dort liegen,
 * weichen nach vorn und/oder hinten zur jeweils nächsten Lücke aus – so, dass möglichst wenige
 * andere Samples bewegt werden. Die Reihenfolge aller Samples bleibt erhalten.
 */
export function smartMove(samples, selUids, targetOsc) {
  const sel = samples.filter((s) => selUids.has(s.uid)).sort(byOsc);
  if (!sel.length) return samples;
  const block = [];
  let pos = firstUserSlotFrom(targetOsc);
  for (let i = 0; i < sel.length; i++) {
    if (pos == null) throw new Error('Ab diesem Slot gibt es nicht genug Slots für die Auswahl.');
    block.push(pos);
    pos = nextUserSlot(pos);
  }
  const blockSet = new Set(block);
  const assign = new Map(sel.map((s, i) => [s.uid, block[i]]));
  const others = samples.filter((s) => !selUids.has(s.uid));
  const displaced = others.filter((s) => blockSet.has(s.osc)).sort(byOsc);
  const occupied = new Map(others.filter((s) => !blockSet.has(s.osc)).map((s) => [s.osc, s]));
  if (displaced.length) {
    const before = prevUserSlot(block[0]), after = nextUserSlot(block[block.length - 1]);
    let best = null;
    for (let k = 0; k <= displaced.length; k++) {
      // die ersten k weichen nach vorn aus (der höchste zuerst), der Rest nach hinten
      const fwd = rippleDir(displaced.slice(0, k).reverse(), occupied, before, prevUserSlot);
      if (!fwd) continue;
      const bwd = rippleDir(displaced.slice(k), occupied, after, nextUserSlot);
      if (!bwd) continue;
      const moves = new Map([...fwd, ...bwd]);
      let moved = 0, dist = 0;
      for (const s of others) {
        const n = moves.get(s.uid);
        if (n != null && n !== s.osc) { moved++; dist += Math.abs(SLOT_IDX.get(n) - SLOT_IDX.get(s.osc)); }
      }
      if (!best || moved < best.moved || (moved === best.moved && dist < best.dist)) best = { moves, moved, dist };
    }
    if (!best) throw new Error('Nicht genug freie Slots, um Platz zu machen.');
    for (const [u, o] of best.moves) assign.set(u, o);
  }
  return samples.map((s) => (assign.has(s.uid) ? withOsc(s, assign.get(s.uid)) : s)).sort(byOsc);
}

/** Welche Samples haben durch eine Operation ihren Slot gewechselt? */
export function slotChanges(before, after) {
  const old = new Map(before.map((s) => [s.uid, s.osc]));
  return after.filter((s) => old.get(s.uid) !== s.osc).map((s) => ({ s, from: old.get(s.uid), to: s.osc }));
}

/**
 * "Tauschen": Auswahl auf Ziel-Slots legen; dortige Samples wandern auf die frei gewordenen Slots.
 */
export function swapMove(samples, selUids, targetOsc) {
  const sel = samples.filter((s) => selUids.has(s.uid)).sort(byOsc);
  if (!sel.length) return samples;
  const targets = [];
  let pos = firstUserSlotFrom(targetOsc);
  for (let i = 0; i < sel.length; i++) {
    if (pos == null) throw new Error('Nicht genug Slots ab dem Ziel.');
    targets.push(pos);
    pos = nextUserSlot(pos);
  }
  const targetSet = new Set(targets);
  const freed = sel.map((s) => s.osc).filter((o) => !targetSet.has(o));
  const assign = new Map(sel.map((s, i) => [s.uid, targets[i]]));
  const displaced = samples.filter((s) => !selUids.has(s.uid) && targetSet.has(s.osc)).sort(byOsc);
  displaced.forEach((s, i) => assign.set(s.uid, freed[i]));
  return samples.map((s) => (assign.has(s.uid) ? withOsc(s, assign.get(s.uid)) : s)).sort(byOsc);
}

/**
 * Listen-Umordnung: Auswahl vor/hinter ein Ziel-Sample verschieben.
 * Die Menge der belegten Slots bleibt gleich (Lücken bleiben erhalten).
 */
export function reorderTo(samples, selUids, targetUid, after = false) {
  const sorted = [...samples].sort(byOsc);
  const slots = sorted.map((s) => s.osc);
  const moving = sorted.filter((s) => selUids.has(s.uid));
  if (!moving.length || selUids.has(targetUid)) return sorted;
  const rest = sorted.filter((s) => !selUids.has(s.uid));
  let idx = rest.findIndex((s) => s.uid === targetUid);
  if (idx < 0) return sorted;
  if (after) idx++;
  const order = [...rest.slice(0, idx), ...moving, ...rest.slice(idx)];
  return order.map((s, i) => withOsc(s, slots[i]));
}

/** Auswahl um eine Position nach oben (-1) oder unten (+1) schieben (Slot-Menge bleibt). */
export function shiftSelection(samples, selUids, dir) {
  const order = [...samples].sort(byOsc);
  const slots = order.map((s) => s.osc);
  if (dir < 0) {
    for (let i = 1; i < order.length; i++) {
      if (selUids.has(order[i].uid) && !selUids.has(order[i - 1].uid)) { [order[i - 1], order[i]] = [order[i], order[i - 1]]; }
    }
  } else {
    for (let i = order.length - 2; i >= 0; i--) {
      if (selUids.has(order[i].uid) && !selUids.has(order[i + 1].uid)) { [order[i + 1], order[i]] = [order[i], order[i + 1]]; }
    }
  }
  return order.map((s, i) => withOsc(s, slots[i]));
}

/** Natürlicher Vergleich ("Snare 2" < "Snare 10") */
export const natCmp = (a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });

export const SORT_KEYS = {
  name: { label: 'Name A–Z', cmp: (a, b) => natCmp(a.name, b.name) },
  nameDesc: { label: 'Name Z–A', cmp: (a, b) => natCmp(b.name, a.name) },
  category: { label: 'Kategorie, dann Name', cmp: (a, b) => a.category - b.category || natCmp(a.name, b.name) },
  length: { label: 'Länge (kurz → lang)', cmp: (a, b) => a.pcm.length / a.channels / a.rate - b.pcm.length / b.channels / b.rate },
  none: { label: 'Reihenfolge beibehalten', cmp: () => 0 },
};

/**
 * Teilmenge sortieren. compact = Lücken schließen (ab erstem Slot der Teilmenge auffüllen).
 */
export function sortSamples(samples, uids, key, compact = false) {
  const subset = samples.filter((s) => uids.has(s.uid)).sort(byOsc);
  if (!subset.length) return samples;
  const cmp = SORT_KEYS[key]?.cmp || SORT_KEYS.none.cmp;
  const ordered = [...subset].sort((a, b) => cmp(a, b) || a.osc - b.osc);
  let slots = subset.map((s) => s.osc);
  if (compact) {
    const occupiedByOthers = new Set(samples.filter((s) => !uids.has(s.uid)).map((s) => s.osc));
    slots = [];
    let pos = firstUserSlotFrom(subset[0].osc);
    while (slots.length < subset.length && pos != null) {
      if (!occupiedByOthers.has(pos)) slots.push(pos);
      pos = nextUserSlot(pos);
    }
    if (slots.length < subset.length) throw new Error('Nicht genug Slots.');
  }
  const assign = new Map(ordered.map((s, i) => [s.uid, slots[i]]));
  return samples.map((s) => (assign.has(s.uid) ? withOsc(s, assign.get(s.uid)) : s)).sort(byOsc);
}

/** Namen für Mehrfach-Umbenennung: "Snare" → "Snare 1", "Snare 2", … (Reihenfolge = Slot) */
export function batchNames(base, count, start = 1, sep = ' ') {
  const clean = sanitizeName(base).trim() || 'Sample';
  if (count === 1) return [clean.slice(0, NAME_MAX)];
  const names = [];
  for (let i = 0; i < count; i++) {
    const suffix = sep + (start + i);
    names.push(clean.slice(0, NAME_MAX - suffix.length).trimEnd() + suffix);
  }
  return names;
}

export function renameMany(samples, uids, base, start = 1, sep = ' ') {
  const subset = samples.filter((s) => uids.has(s.uid)).sort(byOsc);
  const names = batchNames(base, subset.length, start, sep);
  const map = new Map(subset.map((s, i) => [s.uid, names[i]]));
  return samples.map((s) => (map.has(s.uid) ? { ...s, name: map.get(s.uid) } : s));
}

/** Freie User-Slots ab startOsc (inkl.) */
export function freeSlots(samples, startOsc, count) {
  const used = new Set(samples.map((s) => s.osc));
  const out = [];
  let pos = firstUserSlotFrom(startOsc);
  while (pos != null && out.length < count) {
    if (!used.has(pos)) out.push(pos);
    pos = nextUserSlot(pos);
  }
  return out;
}

/** Erster Slot ab startOsc, ab dem `count` Slots lückenlos frei sind → Slot oder null */
export function freeBlock(samples, startOsc, count) {
  const used = new Set(samples.map((s) => s.osc));
  let start = null, n = 0, prev = null;
  for (let pos = firstUserSlotFrom(startOsc); pos != null; prev = pos, pos = nextUserSlot(pos)) {
    if (used.has(pos)) { n = 0; continue; }
    if (!n || pos !== prev + 1) { start = pos; n = 0; }
    if (++n >= count) return start;
  }
  return null;
}

export function firstFreeSlot(samples, preferFrom = 501) {
  return freeSlots(samples, preferFrom, 1)[0] ?? freeSlots(samples, SLOT_RANGES[0][0], 1)[0] ?? null;
}

export function countFreeSlots(samples) {
  const used = new Set(samples.map((s) => s.osc));
  return allUserSlots().filter((o) => !used.has(o)).length;
}

/** Kategorie aus Dateinamen raten */
export function guessCategory(name, CAT) {
  const n = name.toLowerCase();
  const rules = [
    [/kick|bd\b|bassdrum|kik/, 'Kick'], [/snare|sd\b|snr/, 'Snare'], [/clap|cp\b|clp/, 'Clap'],
    [/hat|hh|oh\b|ch\b/, 'HiHat'], [/cymbal|crash|ride|cym/, 'Cymbal'], [/tom/, 'Tom'],
    [/perc|conga|bongo|shaker|rim|cowbell|clave|tamb/, 'Perc.'], [/vox|voice|vocal|chant/, 'Voice'],
    [/fx|sweep|riser|noise|impact/, 'FX'], [/loop|break/, 'Loop'], [/phrase|melod|chord|piano|key/, 'Phrase'],
    [/hit|stab|shot/, 'Hits'],
  ];
  for (const [re, cat] of rules) if (re.test(n)) return CAT[cat];
  return CAT.User;
}

/**
 * Doppelte Samples finden: gleiche Audiodaten (Kanäle, Rate, PCM). Mit `endFrames(s)` kann
 * Stille am Ende ignoriert werden (sonst volle Länge). Gibt Gruppen (je ≥ 2 Samples, nach Slot) zurück.
 */
export function findDuplicates(samples, endFrames = null) {
  const view = (s) => {
    const n = endFrames ? Math.max(1, endFrames(s)) * s.channels : s.pcm.length;
    return s.pcm.subarray(0, Math.min(n, s.pcm.length));
  };
  const hash = (a) => {
    let h = 0x811c9dc5 ^ a.length;
    for (let i = 0; i < a.length; i++) { h ^= a[i] & 0xffff; h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  };
  const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  const buckets = new Map();
  for (const s of [...samples].sort(byOsc)) {
    const v = view(s);
    const key = `${s.channels}|${s.rate}|${hash(v)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ s, v });
  }
  const groups = [];
  for (const list of buckets.values()) {
    const rest = [...list];
    while (rest.length > 1) {
      const head = rest.shift();
      const grp = [head.s];
      for (let i = rest.length - 1; i >= 0; i--) if (same(head.v, rest[i].v)) { grp.push(rest[i].s); rest.splice(i, 1); }
      if (grp.length > 1) groups.push(grp.sort(byOsc));
    }
  }
  return groups.sort((a, b) => a[0].osc - b[0].osc);
}

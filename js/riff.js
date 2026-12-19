// riff.js — Hardtekk-Riff-Baukasten. Kein Zufallsgenerator: Jedes Riff entsteht aus einer Akkordfolge,
// einem Rhythmus auf dem 16tel-Raster und einer Riff-Form mit festen Regeln
// (Akkordtöne auf den Schlägen, Wiederholung, Frage/Antwort, Variation nur am Phrasenende).
// Reine Logik ohne DOM – wird von UI, Worker und Tests geteilt.
import * as T from './melotheory.js';

const { mod, rng, SPB } = T;
const pick = (R, a) => a[Math.floor(R() * a.length) % a.length];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- Harmonie
export const QUAL = { m: [0, 3, 7], M: [0, 4, 7], d: [0, 3, 6] };
/** Tonarten für den Baukasten – nur dunkle */
export const KEY_SCALES = ['phryg', 'moll', 'harm', 'phrdom', 'dor'];
/** Akkordfolgen relativ zum Grundton (Halbtöne, Art). Dunkle und stehende zuerst – im Tekk trägt oft ein einziger Akkord das ganze Riff. */
export const PROGS = [
  { id: 'stehend', name: 'Ein Akkord', desc: 'Nur der Grundakkord – das Riff trägt alles, hypnotisch', ch: [[0, 'm'], [0, 'm'], [0, 'm'], [0, 'm']] },
  { id: 'boese', name: 'Böse Sekunde', desc: 'i – bII im Wechsel: die kleine Sekunde drückt', ch: [[0, 'm'], [0, 'm'], [1, 'M'], [0, 'm']] },
  { id: 'pendel', name: 'Pendel', desc: 'i – VI – i – VI: düster und kreisend', ch: [[0, 'm'], [8, 'M'], [0, 'm'], [8, 'M']] },
  { id: 'abgrund', name: 'Abgrund', desc: 'i – VII – VI – V: fällt Stufe für Stufe', ch: [[0, 'm'], [10, 'M'], [8, 'M'], [7, 'M']] },
  { id: 'hoelle', name: 'Hölle', desc: 'i – bII – VII – i: finster und schräg', ch: [[0, 'm'], [1, 'M'], [10, 'M'], [0, 'm']] },
  { id: 'drama', name: 'Drama', desc: 'i – iv – V – i: zieht hart zurück zum Grundton', ch: [[0, 'm'], [5, 'm'], [7, 'M'], [0, 'm']] },
  { id: 'teufel', name: 'Teufelskreis', desc: 'i – iv – bII – V: dreht sich ins Dunkle', ch: [[0, 'm'], [5, 'm'], [1, 'M'], [7, 'M']] },
  { id: 'nacht', name: 'Nacht', desc: 'i – v – VI – iv: dunkel, ohne Auflösung', ch: [[0, 'm'], [7, 'm'], [8, 'M'], [5, 'm']] },
  { id: 'treiber', name: 'Treiber', desc: 'i – i – VI – VII: lange Spannung, dann Druck', ch: [[0, 'm'], [0, 'm'], [8, 'M'], [10, 'M']] },
  { id: 'klassik', name: 'Rave-Klassiker', desc: 'i – VI – III – VII: groß und episch', ch: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']] },
];
export const progById = (id) => PROGS.find((p) => p.id === id) || PROGS[0];
const GER = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'B', 'H'];
export const chordName = (root, [r, q]) => GER[mod(root + r, 12)] + (q === 'm' ? 'm' : q === 'd' ? '°' : '');
export const progLabel = (root, id) => { const ch = progById(id).ch, out = []; ch.forEach((c, i) => { if (!i || c[0] !== ch[i - 1][0] || c[1] !== ch[i - 1][1]) out.push(chordName(root, c)); }); return out.join(' – '); };

/** Tonart eines Takts: Skala der Tonart, Akkordtöne erzwungen (V-Dur in Moll bekommt den Leitton usw.). Liefert Intervalle ab dem Akkordgrundton. */
export function barScale(root, scale, chord) {
  const pcs = T.scaleById(scale).iv.map((i) => mod(root + i, 12)), cr = mod(root + chord[0], 12);
  const tones = QUAL[chord[1]].map((i) => mod(cr + i, 12));
  for (const t of tones) {
    if (pcs.includes(t)) continue;
    const key0 = mod(root, 12), key5 = mod(root + 7, 12);
    const cand = [mod(t - 1, 12), mod(t + 1, 12)].filter((p) => pcs.includes(p) && !tones.includes(p));
    cand.sort((a, b) => (a === key0) - (b === key0) || (a === key5) - (b === key5));
    if (cand.length) pcs[pcs.indexOf(cand[0])] = t; else pcs.push(t);
  }
  return [...new Set(pcs.map((p) => mod(p - cr, 12)))].sort((a, b) => a - b);
}
/** Grundakkord passend zur Skala (Phrygisch-Dominant hat eine große Terz) */
function fixChord(scale, c) {
  if (c[0] !== 0) return c;
  const iv = T.scaleById(scale).iv;
  return [0, iv.includes(4) && !iv.includes(3) ? 'M' : 'm'];
}
export function contexts(root, scale, progId) {
  return progById(progId).ch.map((c0) => {
    const c = fixChord(scale, c0), L = barScale(root, scale, c);
    return { chord: c, cr: mod(root + c[0], 12), L, pcs: L.map((i) => mod(root + c[0] + i, 12)) };
  });
}
/** Stufe k (0 = Akkordgrundton, 2 = Terz, 4 = Quinte, 7 = Oktave) → Halbtöne über dem Akkordgrundton */
export const kSemi = (L, k) => 12 * Math.floor(k / L.length) + L[mod(k, L.length)];
const isCT = (k) => [0, 2, 4].includes(mod(k, 7));
function nearestCT(k, R) {
  if (isCT(k)) return k;
  const dn = isCT(k - 1), up = isCT(k + 1);
  return dn && up ? (R() < 0.5 ? k - 1 : k + 1) : dn ? k - 1 : up ? k + 1 : k;
}
/** Tonleiterschritt auf absoluten Tonhöhen innerhalb einer Tonmenge */
function stepAbs(m, steps, pcs) {
  let x = m, n = Math.abs(steps);
  const dir = Math.sign(steps);
  while (n > 0) { x += dir; if (pcs.includes(mod(x, 12))) n--; if (Math.abs(x - m) > 24) break; }
  return x;
}

// ---------------------------------------------------------------- Rhythmen (x = Anschlag, - = halten, . = Pause)
export const RHYTHMS = [
  { id: 'dreier', name: 'Dreier', p: 'x--x--x-x--x--x-' },
  { id: 'dreierkurz', name: 'Dreier kurz', p: 'x..x..x.x..x..x.' },
  { id: 'synkope', name: 'Synkope', p: 'x-.x-.x-.x-.x-x-' },
  { id: 'offbeat', name: 'Offbeat', p: '..x-..x-..x-..x-' },
  { id: 'zwischen', name: 'Zwischen den Kicks', p: '.xxx.xxx.xxx.xxx' },
  { id: 'achtel', name: 'Achtel', p: 'x-x-x-x-x-x-x-x-' },
  { id: 'roll', name: '16tel', p: 'xxxxxxxxxxxxxxxx' },
  { id: 'galopp', name: 'Galopp', p: 'x-xxx-xxx-xxx-xx' },
  { id: 'hupf', name: 'Hüpfer', p: 'xx-xxx-xxx-xxx-x' },
  { id: 'stoss', name: 'Stöße', p: 'x.x.x..x.x.x..x.' },
  { id: 'acid', name: 'Acid', p: 'xx.xx.xxx.xx.xxx' },
  { id: 'langkurz', name: 'Lang-Kurz', p: 'x---x.x-x---x.x-' },
  { id: 'lang', name: 'Lang', p: 'x-------x---x---' },
];
export const rhythmById = (id) => RHYTHMS.find((r) => r.id === id) || RHYTHMS[0];
export function onsets(id) {
  const p = rhythmById(id).p, out = [];
  for (let i = 0; i < SPB; i++) {
    if (p[i] !== 'x') continue;
    let l = 1; while (i + l < SPB && p[i + l] === '-') l++;
    out.push({ o: i, l });
  }
  return out;
}

// ---------------------------------------------------------------- Riff-Formen
export const FORMS = [
  { id: 'ostinato', name: 'Ostinato', desc: 'Ein Takt, stur wiederholt – die Akkorde wechseln darunter. Hypnotisch.', rh: ['dreier', 'stoss', 'synkope', 'dreierkurz', 'galopp'], len: 1 },
  { id: 'acid', name: 'Acid-Linie', desc: '16tel mit Pausen, Oktavsprüngen, Akzenten und Slides – dunkel und treibend.', rh: ['acid', 'roll', 'galopp', 'hupf'], len: 1, snd: 'acid' },
  { id: 'pedal', name: 'Orgelpunkt', desc: 'Ein tiefer Ton hämmert, darüber kreisen zwei, drei Töne.', rh: ['roll', 'galopp', 'hupf', 'zwischen'], len: 1 },
  { id: 'stab', name: 'Stab-Riff', desc: 'Rave-Stabs als Akkord-Stöße im Rhythmus – das Riff ist der Akkord.', rh: ['dreierkurz', 'stoss', 'synkope', 'offbeat'], len: 1, snd: 'ravestabdreck', poly: true },
  { id: 'hook', name: 'Hookline', desc: 'Zwei Takte Frage und Antwort: die Antwort beginnt wie die Frage und landet auf dem Grundton.', rh: ['dreier', 'synkope', 'stoss', 'galopp', 'langkurz', 'dreierkurz'], len: 2 },
  { id: 'halb', name: 'Halbes Pattern', desc: 'Vorne nur Kick, hinten die Melo – Kick und Melo wechseln sich ab.', rh: ['dreier', 'roll', 'stoss', 'galopp', 'achtel'], len: 2 },
  { id: 'oktav', name: 'Oktav-Hüpfer', desc: 'Springt zwischen tiefer und hoher Oktave, sitzt zwischen den Kicks.', rh: ['offbeat', 'zwischen', 'achtel', 'hupf', 'synkope'], len: 1 },
  { id: 'sequenz', name: 'Sequenz', desc: 'Eine Zelle aus drei Tönen wandert Stufe für Stufe nach unten.', rh: ['dreier', 'roll', 'dreierkurz', 'synkope'], len: 1 },
  { id: 'schrei', name: 'Hoover-Schrei', desc: 'Lange, hohe Töne mit Slides – für Hoover und Screech.', rh: ['lang', 'langkurz', 'synkope'], len: 2, snd: 'hoover' },
  { id: 'arp', name: 'Arpeggio', desc: 'Akkordtöne in festem Muster, rollt durch die Akkorde.', rh: ['roll', 'achtel', 'galopp', 'dreier'], len: 1, snd: 'arpsaw' },
];
export const formById = (id) => FORMS.find((f) => f.id === id) || FORMS[0];

export const SPICE = [[0, 'Sauber', 'Nur Töne aus Tonart und Akkord'], [1, 'Spannung', 'Chromatische Anläufe in die Schläge'], [2, 'Böse', 'Halbton-Reibungen von oben und unten, die sich auflösen']];
export const PFX = [[0, 'Aus'], [1, 'Slides'], [2, 'Viel Pitch']];
export const ARRS = [['loop', 'Loop', 'Riff durchgehend, Variation am Ende jeder Phrase'], ['steigern', 'Steigern', 'Zweite Hälfte mit Layer und Stabs'], ['break', 'Break', 'Im letzten Takt setzt die Kick aus, das Riff läuft allein']];
export const BASS = [['aus', 'Aus'], ['offbeat', 'Offbeat'], ['rollend', 'Rollend'], ['doppel', 'Doppel']];
export const STABS = [['aus', 'Aus'], ['offbeat', 'Offbeat'], ['dreier', 'Dreier'], ['riff', 'Mit Riff'], ['liegend', 'Liegend']];
export const LAYERS = [['aus', 'Aus'], ['okt', 'Oktave hoch'], ['tief', 'Oktave tief'], ['terz', 'Terz drüber']];

export function defaultRiff() {
  return { prog: 'stehend', form: 'ostinato', rhythm: 'dreier', spice: 1, pfx: 1, arr: 'loop', bass: 'aus', stab: 'aus', layer: 'aus', seed: 1, fill: 1 };
}
export function cleanRiff(r0) {
  const r = { ...defaultRiff(), ...(r0 && typeof r0 === 'object' ? r0 : {}) };
  const ok = (v, list, d) => (list.some((x) => (x.id ?? x[0]) === v) ? v : d);
  r.prog = ok(r.prog, PROGS, 'stehend'); r.form = ok(r.form, FORMS, 'ostinato'); r.rhythm = ok(r.rhythm, RHYTHMS, 'dreier');
  r.spice = ok(+r.spice, SPICE, 1); r.pfx = ok(+r.pfx, PFX, 1); r.arr = ok(r.arr, ARRS, 'loop');
  r.bass = ok(r.bass, BASS, 'aus'); r.stab = ok(r.stab, STABS, 'aus'); r.layer = ok(r.layer, LAYERS, 'aus');
  r.seed = Math.max(1, Math.round(+r.seed) || 1); r.fill = Math.max(1, Math.round(+r.fill) || 1);
  return r;
}

// ---------------------------------------------------------------- Motiv (eine Einheit von 1 oder 2 Takten)
/** Melodischer Gang: viel Wiederholung, Schritte, gezielte Sprünge auf Akkordtöne; auf den Schlägen immer ein Akkordton */
function walk(R, os, lo, hi, start, allCT = false) {
  const ks = [];
  let k = start, d1 = 0, d2 = 0;
  for (let i = 0; i < os.length; i++) {
    if (i > 0) {
      const r = R(), prev = k;
      // nie drei Tonleiterschritte in dieselbe Richtung (kein Kinderlied-Gedudel)
      const runDir = d1 && d1 === d2 ? d1 : 0;
      if (r < 0.26) { /* gleicher Ton */ } else if (r < 0.6) k += runDir ? -runDir : R() < 0.5 ? 1 : -1;
      else if (r < 0.76) k += R() < 0.5 ? 2 : -2;
      else if (r < 0.93) { const c = [k - 4, k - 3, k + 3, k + 4].filter((x) => isCT(x) && x >= lo && x <= hi); k = c.length ? pick(R, c) : k - 2; } else k += k > (lo + hi) / 2 ? -7 : 7;
      while (k < lo) k += k + 7 <= hi ? 7 : 2;
      while (k > hi) k -= k - 7 >= lo ? 7 : 2;
      const mv = k - prev;
      d2 = d1; d1 = Math.abs(mv) === 1 || Math.abs(mv) === 2 ? Math.sign(mv) : 0;
    }
    if (allCT || os[i] % 4 === 0) k = nearestCT(k, R);
    ks.push(k);
  }
  return ks;
}
const vel = (o) => (o % 4 === 0 ? 0.95 : o % 2 === 0 ? 0.82 : 0.7);
const ev = (o, l, k, extra = {}) => ({ o, l, k, v: vel(o % SPB), ...extra });
const ARP = [[0, 2, 4, 7], [0, 4, 7, 4], [7, 4, 2, 0], [0, 2, 4, 2], [0, 7, 4, 7], [4, 7, 9, 7], [0, 4, 2, 7], [7, 9, 7, 4], [0, 0, 7, 4], [2, 4, 7, 4]];
const CELLS = [[0, -1, -2], [0, 1, -1], [0, -2, -1], [0, 2, 1], [0, -1, 1]];
const ACID_K = [0, 0, 0, 0, 7, 7, 1, 2, 4, 6, -1, 0];

/** Erzeugt die Einheit: { len, rel: 'chord'|'key', poly, ev: [{o (0…len*16), l, k | ks (Akkord), v, ped, acc, sl}] } */
export function makeUnit(rf, seed) {
  const R = rng(seed * 7919 + 13), F = formById(rf.form), os = onsets(rf.rhythm);
  const len = F.len, out = { len, rel: 'chord', poly: !!F.poly, ev: [] };
  const push = (e) => out.ev.push(e);
  switch (F.id) {
    case 'ostinato': {
      out.rel = 'key';
      const ks = walk(R, os.map((x) => x.o), -2, 8, pick(R, [0, 0, 4, 7]));
      os.forEach((x, i) => push(ev(x.o, x.l, ks[i])));
      break;
    }
    case 'acid': {
      // ein Takt 16tel, Grundton dominiert, Oktave, kleine Sekunde/Terz/Septime als Farbe; Akzente und Slides fest im Muster
      let prev = 0;
      os.forEach((x, i) => {
        let k = x.o % 4 === 0 ? pick(R, [0, 0, 0, 7]) : pick(R, ACID_K);
        if (i && k === prev && R() < 0.3) k = prev === 0 ? 7 : 0;
        push(ev(x.o, x.l, k, { acc: x.o % 4 === 2 || R() < 0.22, sl: R() < 0.2 }));
        prev = k;
      });
      break;
    }
    case 'pedal': {
      // Töne über dem Orgelpunkt: Oktave, Terz, Quinte – dazu die dunklen Reibungen b9 und Septime
      const pool = [9, 8, 6, 4, 9, 10], tops = [pick(R, [7, 7, 9])];
      const nTop = pick(R, [2, 3, 4]);
      while (tops.length < nTop) { const x = pick(R, pool); if (x !== tops[tops.length - 1]) tops.push(x); }
      if (nTop === 4 && R() < 0.5) tops[2] = tops[0];
      let t = 0;
      os.forEach((x, i) => { if (i % 2 === 0) push(ev(x.o, x.l, 0, { ped: true, v: 0.72 })); else push(ev(x.o, x.l, tops[t++ % tops.length])); });
      break;
    }
    case 'stab': {
      const shapes = [[0, 2, 4], [0, 4, 7], [0, 2, 4, 7], [0, 4, 9], [2, 4, 7]];
      const a = pick(R, shapes), b = R() < 0.5 ? a : pick(R, shapes);
      os.forEach((x, i) => push({ o: x.o, l: Math.min(x.l, 2), ks: i === os.length - 1 ? b : a, v: vel(x.o) }));
      break;
    }
    case 'hook':
    case 'halb': {
      let o1 = os.map((x) => x.o);
      let base = os;
      if (F.id === 'halb') { base = os.filter((x) => x.o >= 8); if (base.length < 2) base = onsets('dreier').filter((x) => x.o >= 8); o1 = base.map((x) => x.o); }
      const call = walk(R, o1, -2, 9, pick(R, [0, 2, 4, 4, 7]));
      const last = call.length - 1;
      if (last > 0 && mod(call[last], 7) === 0) call[last] += R() < 0.5 ? 4 : 2;
      base.forEach((x, i) => push(ev(x.o, x.l, call[i])));
      // Antwort: erste Hälfte wie die Frage, dann eigener Weg zum Grundton
      const h = Math.max(1, Math.ceil(call.length / 2)), ans = call.slice(0, h);
      const rest = walk(R, o1.slice(h - 1), -2, 9, call[h - 1]).slice(1);
      ans.push(...rest);
      const a = ans.length - 1;
      if (a > 0) ans[a] = Math.round(ans[a] / 7) * 7;
      const drop = base.length >= 5 && R() < 0.4 ? 1 : 0;
      const used = base.slice(0, base.length - drop), end = base[base.length - 1].o + base[base.length - 1].l;
      used.forEach((x, i) => push(ev(x.o + SPB, i === used.length - 1 ? end - x.o : x.l, ans[i])));
      break;
    }
    case 'oktav': {
      const line = walk(R, Array.from({ length: Math.ceil(os.length / 2) }, (_, i) => i * 4), 0, 4, pick(R, [0, 0, 2, 4]), true);
      if (line.every((x) => x === line[0])) for (let i = 1; i < line.length; i += 2) line[i] = line[0] + (line[0] >= 2 ? -2 : 2);
      const hiFirst = R() < 0.35;
      os.forEach((x, i) => push(ev(x.o, x.l, line[i >> 1] + ((i % 2 === 1) !== hiFirst ? 7 : 0))));
      break;
    }
    case 'sequenz': {
      const cell = pick(R, CELLS), up = R() < 0.25, start = up ? pick(R, [0, 2]) : pick(R, [7, 9, 4]);
      os.forEach((x, i) => push(ev(x.o, x.l, start + (up ? 1 : -1) * Math.floor(i / cell.length) + cell[i % cell.length])));
      break;
    }
    case 'schrei': {
      const ks = walk(R, os.map((x) => x.o), 2, 11, pick(R, [7, 9]), true);
      os.forEach((x, i) => push(ev(x.o, x.l, ks[i])));
      const ks2 = ks.slice(); ks2[ks2.length - 1] = R() < 0.5 ? 7 : 4;
      if (ks2.length > 2) ks2[1] = nearestCT(ks2[1] + pick(R, [2, -2, 3]), R);
      os.forEach((x, i) => push(ev(x.o + SPB, x.l, ks2[i])));
      break;
    }
    case 'arp': default: {
      const p = pick(R, ARP), jump = Math.max(...p) - Math.min(...p) <= 4 && R() < 0.5;
      os.forEach((x, i) => push(ev(x.o, x.l, p[i % p.length] + (jump && i >= os.length / 2 ? 7 : 0))));
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Umsetzen in Töne
const LEAD_LO = 50, LEAD_HI = 86;
function placeBar(evs, c, rel, root, target) {
  const semis = evs.flatMap((e) => (e.ks ? e.ks : [e.k]).map((k) => kSemi(c.L, k)));
  if (!semis.length) return { base: null };
  const avg = semis.reduce((a, b) => a + b, 0) / semis.length;
  const pc = rel === 'key' ? mod(root, 12) : c.cr;
  let best = null;
  for (let o = 2; o <= 7; o++) {
    const base = pc + 12 * o, lo = base + Math.min(...semis), hi = base + Math.max(...semis);
    const pen = Math.abs(base + avg - target) + (lo < LEAD_LO ? 20 + (LEAD_LO - lo) : 0) + (hi > LEAD_HI ? 20 + (hi - LEAD_HI) : 0);
    if (!best || pen < best.pen) best = { base, pen };
  }
  return best;
}
function realize(d, rf, unit, unitB, ctxs, keyCtx) {
  const n = d.bars, bars = [], center = T.tonicOf(d.root) + 5;
  const reg = { schrei: 9, oktav: -2, acid: -3, pedal: -2, stab: -2 }[rf.form] || 0;
  const center0 = center + reg;
  let target = center0, keyBase = null, tonicRef = null;
  for (let b = 0; b < n; b++) {
    const U = unitB && b >= n / 2 ? unitB : unit;
    const ub = U.len === 2 ? b % 2 : 0;
    const evs = U.ev.filter((e) => Math.floor(e.o / SPB) === ub);
    const c = ctxs[b % ctxs.length], L = U.rel === 'key' ? keyCtx.L : c.L;
    let base;
    if (U.rel === 'key') { if (keyBase === null) keyBase = placeBar(evs, keyCtx, 'key', d.root, center0).base; base = keyBase; } else {
      // Grundton der Tonart einmal festlegen, jeder Akkord liegt dann höchstens eine Quinte darunter oder darüber
      if (tonicRef === null) { const p = placeBar(evs, c, 'chord', d.root, target); tonicRef = p.base - mod(c.cr - d.root, 12); if (p.base - tonicRef > 6) tonicRef += 12; }
      base = tonicRef + mod(c.cr - d.root, 12); if (base - tonicRef > 6) base -= 12;
      const ms = evs.flatMap((e) => (e.ks || [e.k]).map((k) => base + kSemi(c.L, k)));
      if (ms.length && Math.max(...ms) > LEAD_HI) base -= 12; else if (ms.length && Math.min(...ms) < LEAD_LO - 4) base += 12;
    }
    const ns = [];
    for (const e of evs) {
      const s = b * SPB + (e.o % SPB);
      for (const k of e.ks || [e.k]) ns.push({ s, l: e.l, m: base + kSemi(L, k), v: e.v, sl: !!e.sl, fx: 0, ped: !!e.ped, acc: !!e.acc });
    }
    if (ns.length) { const avg = ns.reduce((a, x) => a + x.m, 0) / ns.length; target = (avg + center0) / 2; }
    bars.push(ns);
  }
  return bars;
}

// ---------------------------------------------------------------- Phrasen-Enden (Variation nur hier)
const FILLS_S = ['echo', 'stotter', 'hoch', 'stopp', 'echo'];
const FILLS_B = ['lauf_auf', 'lauf_ab', 'stopp', 'stotter', 'fall'];
export function fillPlan(n) {
  const out = {};
  if (n < 4) return out;
  for (let b = 3; b < n; b += 4) out[b] = b === n - 1 ? 'big' : 'small';
  return out;
}
function applyFill(type, ns, b, tgt, pcs, rf) {
  const s0 = b * SPB, rel = (x) => x.s - s0;
  const keep = (from) => ns.filter((x) => rel(x) < from);
  const lastBefore = (from) => { const a = ns.filter((x) => rel(x) < from); return a[a.length - 1] || ns[0]; };
  if (!ns.length) return ns;
  switch (type) {
    case 'echo': {
      const first = ns.filter((x) => rel(x) < 8);
      if (first.length < 2) return ns;
      return first.map((x) => ({ ...x, l: Math.min(x.l, 8 - rel(x)) })).concat(first.map((x) => ({ ...x, s: x.s + 8, l: Math.min(x.l, 8 - rel(x)) })));
    }
    case 'stotter': {
      const p = lastBefore(10), out = keep(8).map((x) => ({ ...x, l: Math.min(x.l, 8 - rel(x)) }));
      for (let i = 8; i < 16; i++) out.push({ ...p, s: s0 + i, l: 1, v: Math.round((0.55 + 0.45 * (i - 8) / 7) * 100) / 100, sl: false, fx: 0, ped: false });
      return out;
    }
    case 'hoch': { const lo = Math.min(...ns.map((x) => x.m)); return ns.map((x) => (rel(x) >= 8 && x.m + 12 <= LEAD_HI + 4 && x.m + 12 - lo <= 19 ? { ...x, m: x.m + 12 } : x)); }
    case 'stopp': {
      const out = keep(8).map((x) => ({ ...x, l: Math.min(x.l, 8 - rel(x)) }));
      out.push({ ...ns[0], s: s0 + 14, l: 1, m: stepAbs(tgt, -2, pcs), v: 0.8, sl: false, fx: 0, ped: false }, { ...ns[0], s: s0 + 15, l: 1, m: stepAbs(tgt, -1, pcs), v: 0.9, sl: false, fx: 0, ped: false });
      return out;
    }
    case 'lauf_auf':
    case 'lauf_ab': {
      const dir = type === 'lauf_auf' ? -1 : 1, out = keep(12).map((x) => ({ ...x, l: Math.min(x.l, 12 - rel(x)) }));
      for (let i = 0; i < 4; i++) out.push({ ...ns[0], s: s0 + 12 + i, l: 1, m: stepAbs(tgt, dir * (4 - i), pcs), v: 0.75 + i * 0.07, sl: false, fx: 0, ped: false });
      return out;
    }
    case 'fall': {
      if (rf.pfx < 1) return applyFill('stopp', ns, b, tgt, pcs, rf);
      const out = keep(8).map((x) => ({ ...x, l: Math.min(x.l, 8 - rel(x)) })), top = Math.max(...ns.map((x) => x.m));
      out.push({ ...ns[0], s: s0 + 8, l: 8, m: top, v: 1, sl: false, fx: 5, ped: false });
      return out;
    }
    default: return ns;
  }
}

// ---------------------------------------------------------------- Würze: Reibung, die sich auflöst
function applySpice(bars, ctxs, rf, R) {
  if (!rf.spice) return;
  bars.forEach((ns, b) => {
    let used = 0;
    const max = rf.spice === 1 ? 1 : 2, p = rf.spice === 1 ? 0.55 : 0.85;
    for (let i = 0; i < ns.length - 1 && used < max; i++) {
      const a = ns[i], nx = ns[i + 1], o = a.s % SPB, on = nx.s % SPB;
      if (a.ped || nx.ped || o % 4 === 0 || nx.s - a.s > 2 || on % 4 !== 0 || nx.m === a.m || nx.s === a.s) continue;
      if (R() > p) continue;
      a.m = rf.spice === 2 && R() < 0.5 ? nx.m + 1 : nx.m - 1;
      a.chrom = true;
      used++;
    }
    void ctxs;
  });
}
function applyPitchFx(bars, rf, R, form) {
  if (!rf.pfx) return;
  const all = bars.flat();
  for (let i = 0; i < all.length - 1; i++) {
    const a = all[i], b = all[i + 1];
    const legato = a.s + a.l >= b.s && b.s > a.s;
    const jump = Math.abs(b.m - a.m);
    if (a.ped || b.ped) continue;
    if (legato && (form === 'schrei' ? R() < 0.55 : jump >= 5 && a.l >= 2 && R() < 0.6)) a.sl = true;
  }
  if (rf.pfx < 2) return;
  bars.forEach((ns, b) => {
    if (!ns.length) return;
    if (b % 4 === 0 && ns[0].l >= 2 && !ns[0].fx) ns[0].fx = 1;
    const last = ns[ns.length - 1];
    if (last.l >= 3 && !last.fx && R() < 0.45) last.fx = 2;
    const long = ns.filter((x) => x.l >= 4 && !x.fx);
    if (long.length && R() < 0.35) pick(R, long).fx = pick(R, [8, 9, 4]);
  });
}

// ---------------------------------------------------------------- Begleitung
function bassFor(d, rf, ctxs) {
  if (rf.bass === 'aus') return [];
  const st = { offbeat: [[2, 2]], rollend: [[1, 1], [2, 1], [3, 1]], doppel: [[2, 1], [3, 1]] }[rf.bass];
  const out = [], ref = T.tonicOf(d.root) - 24;
  for (let b = 0; b < d.bars; b++) {
    const c = ctxs[b % ctxs.length];
    let m = c.cr + 12 * Math.round((ref - c.cr) / 12);
    if (m - ref > 6) m -= 12; if (ref - m > 6) m += 12;
    for (let q = 0; q < 4; q++) for (const [o, l] of st) out.push({ s: b * SPB + q * 4 + o, l, m, v: o === 2 ? 0.9 : 0.74, sl: false, fx: 0 });
  }
  return out;
}
function voicing(c, prev) {
  const tones = QUAL[c.chord[1]].map((i) => mod(c.cr + i, 12)), cands = [];
  for (let low = 52; low <= 64; low++) {
    if (!tones.includes(mod(low, 12))) continue;
    const v = [low];
    while (v.length < 3) { let x = v[v.length - 1] + 1; while (!tones.includes(mod(x, 12)) || v.some((y) => mod(y, 12) === mod(x, 12))) x++; v.push(x); }
    cands.push(v);
  }
  const ref = prev || [57, 61, 64];
  cands.sort((a, b) => a.reduce((s, x, i) => s + Math.abs(x - ref[i]), 0) - b.reduce((s, x, i) => s + Math.abs(x - ref[i]), 0));
  return cands[0];
}
function stabsFor(d, rf, ctxs, lead) {
  if (rf.stab === 'aus') return [];
  const out = [];
  let prev = null;
  for (let b = 0; b < d.bars; b++) {
    if (rf.arr === 'steigern' && b < d.bars / 2) continue;
    const v = voicing(ctxs[b % ctxs.length], prev); prev = v;
    let hits;
    if (rf.stab === 'offbeat') hits = [[2, 1], [6, 1], [10, 1], [14, 1]];
    else if (rf.stab === 'dreier') hits = [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]];
    else if (rf.stab === 'liegend') hits = [[0, 16]];
    else hits = [...new Set(T.barNotes({ notes: lead }, b).filter((n) => n.s % 2 === 0).map((n) => n.s % SPB))].map((o) => [o, 2]);
    for (const [o, l] of hits) for (const m of v) out.push({ s: b * SPB + o, l, m, v: 0.85, sl: false, fx: 0 });
  }
  return out;
}
function layerFor(d, rf, ctxs, lead) {
  if (rf.layer === 'aus') return [];
  const from = rf.arr === 'steigern' ? (d.bars / 2) * SPB : 0;
  return lead.filter((n) => n.s >= from).map((n) => {
    const c = ctxs[Math.floor(n.s / SPB) % ctxs.length];
    const m = rf.layer === 'okt' ? n.m + 12 : rf.layer === 'tief' ? n.m - 12 : stepAbs(n.m, 2, c.pcs);
    return { ...n, m, v: Math.round(n.v * 0.85 * 100) / 100 };
  });
}

// ---------------------------------------------------------------- Bewertung (nur zur Auswahl unter Varianten)
const REP_OK = new Set(['ostinato', 'acid', 'pedal', 'stab', 'arp']);
export function score(notes, form = '') {
  const ns = notes.filter((n) => !n.ped).sort((a, b) => a.s - b.s);
  if (ns.length < 2) return -5;
  let s = 0;
  const ms = ns.map((n) => n.m), range = Math.max(...ms) - Math.min(...ms);
  s -= Math.max(0, range - 17) * 0.3;
  let run = 0, dir = 0, maxRun = 0, same = 0, maxSame = 0, leaps = 0;
  for (let i = 1; i < ns.length; i++) {
    const dm = ms[i] - ms[i - 1], a = Math.abs(dm);
    if (a > 12) s -= 1.5; else if (a > 7 && a !== 12) s -= 0.4;
    if (a >= 4) leaps++;
    if (a >= 1 && a <= 2 && Math.sign(dm) === dir) run++; else { run = a >= 1 && a <= 2 ? 1 : 0; dir = Math.sign(dm); }
    maxRun = Math.max(maxRun, run);
    same = a === 0 ? same + 1 : 0; maxSame = Math.max(maxSame, same);
  }
  if (maxRun >= 3) s -= (maxRun - 2) * 1.2;
  if (maxSame >= 6) s -= 1;
  if (!REP_OK.has(form) && maxSame >= 2) s -= (maxSame - 1) * 0.7;
  s += leaps ? 0.5 : -0.5;
  const pcs = new Set(ns.filter((n) => n.s < SPB * 2).map((n) => mod(n.m, 12))).size;
  s += pcs >= 3 && pcs <= 6 ? 1 : pcs === 2 ? 0 : -1;
  return s;
}

// ---------------------------------------------------------------- Bauen
/** Baut Lead, Layer, Stabs und Bass aus den Riff-Einstellungen. Klänge, Lautstärken und Quellen bleiben. */
export function build(d0, rf0) {
  const rf = cleanRiff(rf0), d = T.sanitize(JSON.parse(JSON.stringify(d0)));
  const ctxs = contexts(d.root, d.scale, rf.prog);
  const keyCtx = contexts(d.root, d.scale, 'stehend')[0];
  const unit = makeUnit(rf, rf.seed);
  const unitB = d.bars >= 16 ? varyUnit(unit, rf) : null;
  const bars = realize(d, rf, unit, unitB, ctxs, keyCtx);
  // Phrasen-Enden
  const FR = rng(rf.fill * 4099 + 7), plan = fillPlan(d.bars);
  if (!formById(rf.form).poly) {
    for (const [bs, kind] of Object.entries(plan)) {
      const b = +bs, nxt = bars[(b + 1) % d.bars][0] || bars[0][0];
      if (!nxt) continue;
      const type = pick(FR, kind === 'big' ? FILLS_B : FILLS_S);
      bars[b] = applyFill(type, bars[b], b, nxt.m, ctxs[b % ctxs.length].pcs, rf).sort((x, y) => x.s - y.s);
    }
    applySpice(bars, ctxs, rf, rng(rf.seed * 31 + 7));
    applyPitchFx(bars, rf, rng(rf.seed * 17 + 3), rf.form);
  }
  // Akzente der Acid-Linie
  const lead = bars.flat().map((n) => ({ s: n.s, l: n.l, m: clamp(n.m, 24, 108), v: n.acc ? 1 : n.v, sl: n.sl, fx: n.fx }));
  const L = d.tracks.lead;
  L.poly = !!formById(rf.form).poly;
  L.notes = T.fixOverlaps(lead, L.poly); L.pb = []; L.on = true;
  const K = d.tracks.konter; K.notes = T.fixOverlaps(layerFor(d, rf, ctxs, L.poly ? [] : L.notes), false); K.on = K.notes.length > 0; K.pb = [];
  const S = d.tracks.stab; S.notes = T.fixOverlaps(stabsFor(d, rf, ctxs, L.notes), true); S.on = S.notes.length > 0;
  const B = d.tracks.bass; B.notes = T.fixOverlaps(bassFor(d, rf, ctxs), false); B.on = B.notes.length > 0;
  // Kick
  const halb = rf.form === 'halb';
  const wasHalb = d.kick.steps.every((s) => s.join() === '0,4');
  if (halb) T.setKickPat(d, 'halb'); else if (wasHalb) T.setKickPat(d, 'durch');
  if (rf.arr === 'break' && d.bars >= 2) { const last = d.bars - 1; d.kick.steps[last] = halb ? [] : [0]; } else if (!halb && d.kick.steps[d.bars - 1].join() === '0' && d.kick.steps[0].length > 1) d.kick.steps[d.bars - 1] = d.kick.steps[0].slice();
  d.riff = rf;
  d.name = label(d, rf).slice(0, 11);
  return d;
}
/** Zweite Hälfte (16 Takte): gleicher Rhythmus, zweite Hälfte des Motivs neu */
function varyUnit(unit, rf) {
  const R = rng(rf.seed * 131 + 5), u = JSON.parse(JSON.stringify(unit));
  if (formById(rf.form).poly || rf.form === 'pedal' || rf.form === 'arp') { u.ev.forEach((e) => { if (!e.ped && e.k !== undefined) e.k += 2; }); return u; }
  const half = u.ev.length >> 1;
  const nk = walk(R, u.ev.slice(half).map((e) => e.o % SPB), -2, 9, u.ev[half]?.k ?? 0);
  u.ev.slice(half).forEach((e, i) => { if (e.k !== undefined) e.k = nk[i]; });
  return u;
}
export const label = (d, rf) => `${GER[d.root]} ${formById(rf.form).name}`;
export const describe = (d) => {
  const rf = cleanRiff(d.riff);
  return `${formById(rf.form).name} · ${rhythmById(rf.rhythm).name} · ${progLabel(d.root, rf.prog)}`;
};

/** Beste von mehreren Varianten mit denselben Einstellungen */
export function buildBest(d0, rf0, tries = 10) {
  let best = null;
  for (let i = 0; i < tries; i++) {
    const rf = { ...rf0, seed: (rf0.seed || 1) + i * 977 };
    const d = build(d0, rf), sc = score(d.tracks.lead.notes, rf.form);
    if (!best || sc > best.sc) best = { d, sc };
  }
  return best.d;
}

/** Vorschläge: want-Felder 'auto' werden pro Vorschlag unterschiedlich gewählt */
export function suggest(d0, want, seed, count = 4) {
  const R = rng(seed * 2654435 + 1), out = [], usedForm = new Set(), usedProg = new Set();
  for (let i = 0; i < count; i++) {
    let form = want.form;
    if (!form || form === 'auto') { const free = FORMS.filter((f) => !usedForm.has(f.id)); form = pick(R, free.length ? free : FORMS).id; }
    usedForm.add(form);
    let prog = want.prog;
    if (!prog || prog === 'auto') {
      const dark = ['stehend', 'boese', 'pendel', 'abgrund', 'hoelle', 'stehend', 'boese', 'drama', 'teufel', 'nacht', 'treiber', 'klassik'];
      const free = dark.filter((p) => !usedProg.has(p));
      prog = pick(R, free.length ? free : dark);
      if (form === 'ostinato' || form === 'pedal' || form === 'acid') prog = pick(R, ['stehend', 'boese', 'pendel', 'stehend']);
    }
    usedProg.add(prog);
    let rhythm = want.rhythm;
    if (!rhythm || rhythm === 'auto') rhythm = pick(R, formById(form).rh);
    const rf = cleanRiff({ ...want, form, prog, rhythm, seed: Math.floor(R() * 1e6) + 1, fill: Math.floor(R() * 1e6) + 1 });
    out.push({ d: buildBest(d0, rf), rf });
  }
  return out;
}

/** Variieren: nur ein Aspekt ändert sich, der Rest bleibt */
export const VARY = [['toene', 'Neue Töne', 'Gleicher Rhythmus, neue Tonfolge'], ['rhythmus', 'Neuer Rhythmus', 'Gleiche Form, anderer Rhythmus'], ['ende', 'Neue Enden', 'Andere Variationen am Phrasenende'], ['akkorde', 'Andere Akkorde', 'Gleiches Riff über eine andere Folge']];
export function vary(d0, what, seed) {
  const rf = cleanRiff(d0.riff), R = rng(seed * 92821 + 11);
  if (what === 'toene') return buildBest(d0, { ...rf, seed: Math.floor(R() * 1e6) + 1 });
  if (what === 'rhythmus') { const list = formById(rf.form).rh.filter((r) => r !== rf.rhythm); return buildBest(d0, { ...rf, rhythm: pick(R, list.length ? list : RHYTHMS.map((r) => r.id)) }, 3); }
  if (what === 'ende') return build(d0, { ...rf, fill: Math.floor(R() * 1e6) + 1 });
  if (what === 'akkorde') { const list = PROGS.filter((p) => p.id !== rf.prog); return build(d0, { ...rf, prog: pick(R, list).id }); }
  return build(d0, rf);
}

/** Einen Takt neu: Rhythmus und Form bleiben, nur die Töne dieses Takts ändern sich */
export function rebar(d0, b, seed) {
  const rf = cleanRiff(d0.riff);
  const nd = build(d0, { ...rf, seed: rf.seed + seed * 101 + b * 7 });
  const d = JSON.parse(JSON.stringify(d0));
  for (const r of ['lead', 'konter', 'stab']) T.replaceBars(d.tracks[r], [b], T.barNotes(nd.tracks[r], b));
  return d;
}

/** Nur die Begleitung neu (Layer, Stabs, Bass) – der Lead bleibt, auch wenn er von Hand bearbeitet wurde */
export function accomp(d0, rf0) {
  const rf = cleanRiff(rf0), d = T.sanitize(JSON.parse(JSON.stringify(d0)));
  const ctxs = contexts(d.root, d.scale, rf.prog), L = d.tracks.lead;
  const K = d.tracks.konter; K.notes = T.fixOverlaps(layerFor(d, rf, ctxs, L.poly ? [] : L.notes), false); K.on = K.notes.length > 0;
  const S = d.tracks.stab; S.notes = T.fixOverlaps(stabsFor(d, rf, ctxs, L.notes), true); S.on = S.notes.length > 0;
  const B = d.tracks.bass; B.notes = T.fixOverlaps(bassFor(d, rf, ctxs), false); B.on = B.notes.length > 0;
  d.riff = rf;
  return d;
}

// melogen.js — Melodie-Generator nach Stimmungen.
// Eine Melodie entsteht wie bei einem Komponisten: Akkordfolge → Form (A A′ B A …) → Motiv-Rhythmus →
// Tonhöhen. Die Tonhöhen werden nicht Ton für Ton gewürfelt, sondern als Ganzes gesucht: jede mögliche
// Linie hat Kosten (Akkordtöne auf den Schlägen, Stufen-Vorliebe der Stimmung, Verlauf, Sprünge, die
// aufgefangen werden, Wiederholungen, Leitton, Motiv-Form) und eine Strahlsuche findet die günstigste.
// Gesperrte Takte bleiben als feste Punkte stehen, die neue Linie schließt sauber an sie an.
// Reine Logik ohne DOM – wird von UI, Worker und Tests geteilt.
import * as T from './melotheory.js';
import { barScale, QUAL, chordName } from './riff.js';

const { mod, rng, SPB } = T;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
const pick = (R, a) => a[Math.floor(R() * a.length) % a.length];
/** Gewichtete Auswahl aus [[Wert, Gewicht], …] */
function wpick(R, items) {
  let tot = 0;
  for (const it of items) tot += Math.max(0, it[1]);
  if (tot <= 0) return items[0][0];
  let x = R() * tot;
  for (const it of items) { x -= Math.max(0, it[1]); if (x <= 0) return it[0]; }
  return items[items.length - 1][0];
}
const entries = (o) => Object.entries(o);
const newSeed = (R) => 1 + Math.floor(R() * 999983);

// ---------------------------------------------------------------- Harmonie
const fixChord = (scale, c) => {
  if (c[0] !== 0) return c;
  const iv = T.scaleById(scale).iv;
  return [0, iv.includes(4) && !iv.includes(3) ? 'M' : c[1]];
};
/** Takt-Kontext: Akkord, Akkordtöne und Tonleiter des Takts (Akkordtöne erzwungen) als Tonklassen */
export function ctxOf(root, scale, ch) {
  const c = fixChord(scale, ch), cr = mod(root + c[0], 12);
  const L = barScale(root, scale, c);
  return { chord: c, cr, pcs: L.map((i) => mod(cr + i, 12)), ct: QUAL[c[1]].map((i) => mod(cr + i, 12)) };
}
const inSet = (m, set) => set.includes(mod(m, 12));
/** k Tonleiterschritte innerhalb einer Tonmenge */
function stepIn(m, k, pcs) {
  if (!k) return m;
  let x = m, n = Math.abs(k);
  const dir = Math.sign(k);
  while (n > 0) { x += dir; if (inSet(x, pcs)) n--; if (Math.abs(x - m) > 30) break; }
  return x;
}
/** Nächster Ton aus einer Tonmenge; bei Gleichstand in Richtung pref */
function nearestIn(m, set, pref = 0) {
  if (inSet(m, set)) return m;
  for (let k = 1; k < 12; k++) {
    const dn = inSet(m - k, set), up = inSet(m + k, set);
    if (dn && up) return pref > 0 ? m + k : m - k;
    if (up) return m + k;
    if (dn) return m - k;
  }
  return m;
}
/** Gewicht eines Schritts im Takt: 1 → 3, 3 → 2, 2/4 → 1.5, Achtel → 1, 16tel → 0.5 */
const strength = (s) => { const p = mod(s, SPB); return p === 0 ? 3 : p === 8 ? 2 : p % 4 === 0 ? 1.5 : p % 2 === 0 ? 1 : 0.5; };

// ---------------------------------------------------------------- Rhythmus (x = Anschlag, - = halten, . = Pause)
const CELL = {
  q: 'x---', t: '----', r: '....', q2: 'x-..', e: 'x-x-', es: 'x.x.', o: '..x-', os: '..x.', d: 'x--x', d2: 'x-.x',
  s4: 'xxxx', s3a: 'x-xx', s3b: 'xx-x', s3c: 'xxx-', sx: 'x.xx', xs: 'xx.x', lx: '.xxx', ox: '.x-x', so: '.xx.',
};
/** Ganze Takt-Rhythmen – typische Figuren für Tekk bei 180–200 BPM */
const TPL = {
  dreier: 'x--x--x-x--x--x-', dreier2: 'x--x--x-x-x-x-x-', synk: 'x--x--x---x--x--', hymne: 'x-----x-x---x---', hymne2: 'x---x---x-x-x---',
  lang: 'x-------x-------', offbeat: '..x-..x-..x-..x-', offs: '..x...x...x.x.x.', ruf: 'x-x-x---..x-x---', stoss: 'x.x..x.x..x.x.x.',
  sechzehntel: 'xxxxxxxxxxxxxxxx', pedal8: 'x.x.x.x.x.x.x.x.', acid1: 'x.xxx.x.xx.xx.x.', acid2: 'xx.x.xx.x.xxx.x.', galopp: 'x.xxx.xxx.xxx.xx',
};
const onsetsIn = (s) => [...s].filter((c) => c === 'x').length;
/** Rhythmus-String → Töne {s, l} (Haltestriche nach einer Pause sind Pause) */
function slotsOf(str, off = 0) {
  const out = [];
  let cur = null;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === 'x') { cur = { s: off + i, l: 1 }; out.push(cur); } else if (c === '-' && cur) cur.l++; else cur = null;
  }
  return out;
}
const OPEN_HALF = ['x-x-x---', 'x---x---', 'x-x-x-x-', 'x--x--x-', '..x-x-x-', 'x.x.x.x.'];
const FINAL_HALF = ['x-------', 'x---x---', 'x-x-x---', 'x--x----', '..x-----'];
const BUSY_HALF = ['xxxxx---', 'x.xxx---', 'x.x.xxx-'];
function genBar(R, P, dens, end = false, gd = 0) {
  const dW = (s) => Math.exp((onsetsIn(s) - 2) * dens * 0.55);
  let s;
  if (R() < P.tplP * (1 - Math.min(0.9, Math.abs(gd) * 0.4))) s = TPL[wpick(R, P.tpl)];
  else {
    s = '';
    for (let c = 0; c < 4; c++) {
      let cell = wpick(R, entries(P.cells).map(([id, w]) => [CELL[id], w * dW(CELL[id])]));
      if (cell[0] === '-' && (c === 0 || s[s.length - 1] === '.')) cell = 'x' + cell.slice(1);
      s += cell;
    }
  }
  if (end && P.type !== 'ostinato' && P.type !== 'acid') {
    const half = wpick(R, [[FINAL_HALF[0], 3], [FINAL_HALF[1], 2], [FINAL_HALF[3], 1.5], ['x---' + '....', 1], [s.slice(8, 12) + 'x---', 2], [s.slice(8, 12) + '----', 1.5]]);
    s = s.slice(0, 8) + half;
  }
  return fixBar(s, P);
}
/** Ein Takt braucht genug Anschläge: Haltestriche nach Pausen werden Anschläge, zu leere Hälften bekommen einen Ton */
function fixBar(s0, P) {
  const a = [...s0];
  for (let i = 0; i < a.length; i++) if (a[i] === '-' && (i === 0 || a[i - 1] === '.')) a[i] = 'x';
  const min = P.d0 <= 0.3 ? 1 : 2;
  for (const h of [0, 8]) if (min > 1 && !a.slice(h, h + 8).includes('x')) { a[h] = 'x'; for (let k = 1; k < 4; k++) if (a[h + k] === '.') a[h + k] = '-'; }
  if (!a.includes('x')) a[0] = 'x';
  return a.join('');
}
/** Rhythmus leicht abwandeln (Zelle für Zelle), damit ein Kontrast-Motiv verwandt bleibt */
function mutateRh(R, P, rh, amt, dens) {
  let out = '';
  for (let c = 0; c < rh.length / 4; c++) {
    const cell = rh.slice(c * 4, c * 4 + 4);
    if (R() < amt) {
      const want = onsetsIn(cell);
      const cands = entries(P.cells).map(([id, w]) => [CELL[id], w * (Math.abs(onsetsIn(CELL[id]) - want) <= 1 ? 1 : 0.2) * Math.exp((onsetsIn(CELL[id]) - 2) * dens * 0.4)]);
      let nc = wpick(R, cands);
      if (c % 4 === 0 && nc[0] === '-') nc = 'x' + nc.slice(1);
      out += nc;
    } else out += cell;
  }
  let res = '';
  for (let b = 0; b < out.length / SPB; b++) res += fixBar(out.slice(b * SPB, b * SPB + SPB), P);
  return res;
}

// ---------------------------------------------------------------- Tonhöhen-Verläufe (Halbtöne um die Mitte)
const CONTOURS = {
  arch: (u) => -3 + 9 * Math.sin(Math.PI * u),
  fall: (u) => 6 - 11 * u,
  rise: (u) => -5 + 11 * u,
  wave: (u) => 5 * Math.sin(2 * Math.PI * u),
  valley: (u) => 4 - 8 * Math.sin(Math.PI * u),
  flat: () => 0,
  zigzag: (u, i) => (i % 2 ? 4 : -3) + 2 * Math.sin(2 * Math.PI * u),
  arpup: (u, i) => -5 + (i % 4) * 4,
  arpdown: (u, i) => 7 - (i % 4) * 4,
  pendel: (u) => -2 - 6 * u,
};

// ---------------------------------------------------------------- Stimmungen
const IV_SONG = [0.6, 3.8, 1.7, 0.8, 0.55, 0.12, 0.12, 0.3];
const IV_RIFF = [1.6, 2.4, 1.6, 0.9, 0.9, 0.1, 0.1, 0.9];
const IV_WILD = [0.6, 1.6, 1.4, 1.1, 1.1, 0.5, 0.4, 1.4];
const IV_ARP = [0.4, 0.6, 3, 1.5, 1.6, 0.3, 0.3, 1.2];
const m_ = (r) => [r, 'm'], M_ = (r) => [r, 'M'], d_ = (r) => [r, 'd'];
/** Wie gern eine Stufe (Halbtöne über dem Grundton) gespielt wird – Stimmungen verschieben das */
const BASE_DEG = { 0: 1.25, 1: 0.6, 2: 0.75, 3: 0.95, 4: 0.9, 5: 0.75, 6: 0.35, 7: 1.05, 8: 0.75, 9: 0.6, 10: 0.75, 11: 0.65 };
const BASE = { type: 'song', unit: [[2, 3], [1, 1]], hr: [[1, 1]], d0: 0.5, tplP: 0.3, tpl: [['dreier', 1]], iv: IV_SONG, ct: 0.9, span: 12, reg: 3, bLift: 3,
  adapt: 'keep', gate: 1, slide: 0.1, chrom: 0.1, app: 0, grace: 0, trill: 0, acc: 0, maxRep: 2, maxRun: 4, stepT: 0.6, tritone: false, aug2: false, fx: [], deg: null, temp: 0.8, oscC: 0.9, cw: 0.3,
  layer: { style: 'okt', on: false, inst: null }, stab: { style: 'offbeat', on: false, inst: 'ravestab' }, bass: { style: 'offbeat', on: false, inst: 'offbeatbass' } };
const mood = (o) => ({ ...BASE, ...o, layer: { ...BASE.layer, ...(o.layer || {}) }, stab: { ...BASE.stab, ...(o.stab || {}) }, bass: { ...BASE.bass, ...(o.bass || {}) } });
export const MOODS = [
  mood({ id: 'duester', name: 'Düster', color: '#8e6cff', desc: 'Schwer, fallend, Moll im Keller',
    deg: { 1: 0.95, 8: 0.95, 7: 1.1 },
    scales: [['phryg', 2], ['moll', 2]], progs: [[m_(0), m_(0), M_(8), M_(7)], [m_(0), M_(1), m_(0), M_(10)], [m_(0), M_(8), M_(1), m_(0)], [m_(0), M_(10), M_(8), M_(10)], [m_(0), m_(5), M_(1), m_(0)]],
    hr: [[1, 1], [2, 1]], forms: [['aaba', 2], ['abab', 1.5], ['abac', 1]], d0: 0.45,
    cells: { q: 2, e: 3, d: 2, o: 1.5, es: 1, t: 1.2, s3a: 0.8, q2: 1 }, tpl: [['dreier', 1], ['synk', 1], ['hymne2', 0.6]], tplP: 0.25,
    contours: { fall: 3, arch: 1.5, valley: 1.5, wave: 1 }, reg: 1, gate: 0.9, slide: 0.15, chrom: 0.15, app: 0.1, fx: [[2, 0.35, 'end'], [9, 0.12, 'long']],
    lead: ['hardlead', 'tiefhoover', 'fett', 'sehnsucht', 'hardbreit', 'schneid'], layer: { style: 'tief' }, stab: { style: 'halbe', inst: 'detunestab', on: true } }),
  mood({ id: 'boese', name: 'Böse', color: '#ff375f', desc: 'Kleine Sekunde, harte Stöße, giftig',
    deg: { 0: 1.35, 1: 1.3, 6: 0.65, 7: 0.8 }, oscC: 0.3, temp: 0.9,
    scales: [['phrdom', 2], ['harm', 1.5], ['phryg', 1.5]], progs: [[m_(0), M_(1), m_(0), M_(1)], [m_(0), M_(1), M_(10), m_(0)], [m_(0), m_(0), M_(1), m_(0)], [m_(0), m_(5), M_(1), M_(7)]],
    type: 'riff', unit: [[1, 3], [2, 1]], forms: [['aaab', 2], ['abab', 1.5], ['aaba', 1]], d0: 0.6,
    cells: { es: 3, e: 2, s3a: 2, sx: 2, xs: 1.5, os: 2, o: 1, s4: 0.7, q2: 1 }, tpl: [['stoss', 1], ['dreier', 1], ['offs', 0.7]], tplP: 0.35,
    iv: IV_RIFF, ct: 0.8, contours: { pendel: 2.5, fall: 1.5, flat: 1.5, zigzag: 1 }, span: 10, reg: -1, bLift: 0, gate: 0.55, chrom: 0.4, aug2: true, maxRep: 3, stepT: 0.45,
    fx: [[2, 0.25, 'end'], [4, 0.04, 'any'], [7, 0.02, 'any']],
    lead: ['screech', 'kreischer', 'gabba', 'terror', 'kettensaege', 'quaeker'], stab: { style: 'offbeat', inst: 'ravestabdreck', on: true } }),
  mood({ id: 'hymne', name: 'Hymne', color: '#ffd60a', desc: 'Groß, singbar, Hände hoch',
    deg: { 3: 1.05, 7: 1.15, 10: 0.85 }, cw: 0.42,
    scales: [['moll', 1]], progs: [[m_(0), M_(8), M_(3), M_(10)], [m_(0), M_(10), M_(8), M_(10)], [M_(8), M_(10), m_(0), m_(0)], [m_(0), M_(8), M_(10), m_(0)], [m_(0), m_(5), M_(8), M_(10)]],
    hr: [[1, 3], [2, 1]], unit: [[2, 4], [1, 1]], forms: [['aaba', 2], ['abac', 1.5], ['abab', 1]], d0: 0.35,
    cells: { q: 3, t: 2.5, e: 2.5, d: 2.5, o: 1, q2: 1, es: 0.5 }, tpl: [['hymne', 2], ['hymne2', 1.5], ['synk', 1], ['lang', 0.6]], tplP: 0.4,
    iv: [0.5, 3, 2, 1.1, 0.9, 0.2, 0.2, 0.5], ct: 0.95, contours: { arch: 3, rise: 2, wave: 1 }, span: 14, reg: 6, bLift: 4, slide: 0.2, chrom: 0.05, app: 0.12, fx: [[1, 0.25, 'start']],
    lead: ['hardbreit', 'hymnenwand', 'hardlead', 'rave91', 'tranceled', 'fett'], layer: { style: 'okt', on: true }, stab: { style: 'liegend', inst: 'streicher', on: true } }),
  mood({ id: 'melancholie', name: 'Melancholie', color: '#64d2ff', desc: 'Traurig, Vorhalte, die wehtun',
    deg: { 2: 0.95, 3: 1.05, 8: 0.95, 5: 0.85 }, cw: 0.36,
    scales: [['moll', 3], ['harm', 0.5]], progs: [[m_(0), m_(5), M_(8), M_(7)], [m_(0), M_(8), m_(5), M_(7)], [m_(0), m_(7), M_(8), m_(5)], [m_(0), M_(3), M_(10), M_(8)], [M_(8), m_(5), m_(0), M_(7)]],
    hr: [[1, 3], [2, 2]], unit: [[2, 4], [1, 1]], forms: [['aaba', 2], ['abac', 1.5], ['abab', 1]], d0: 0.4,
    cells: { q: 3, t: 2, e: 2.5, d: 2, q2: 1.5, o: 1, es: 0.5, s3a: 0.5 }, tpl: [['dreier', 1.5], ['synk', 1], ['hymne2', 1], ['lang', 1]], tplP: 0.35,
    iv: [0.4, 3.4, 1.6, 0.7, 0.5, 0.25, 0.15, 0.3], contours: { fall: 2.5, arch: 2, valley: 1, wave: 1 }, reg: 4, slide: 0.25, chrom: 0.1, app: 0.3, fx: [[2, 0.2, 'end']],
    lead: ['sehnsucht', 'traenen', 'klavier', 'tranceled', 'sinus', 'glocke'], layer: { style: 'terz' }, stab: { style: 'liegend', inst: 'streicher', on: true } }),
  mood({ id: 'hypnose', name: 'Hypnose', color: '#bf8cff', desc: 'Kreisendes Muster, das nicht loslässt',
    deg: { 0: 1.4, 7: 1.15, 1: 0.85 }, oscC: 0.08, temp: 0.6,
    scales: [['phryg', 2], ['moll', 1.5], ['dor', 1]], progs: [[m_(0), m_(0), m_(0), m_(0)], [m_(0), m_(0), M_(8), M_(8)], [m_(0), M_(1), m_(0), M_(1)], [m_(0), m_(0), M_(10), M_(10)]],
    type: 'ostinato', hr: [[1, 1], [2, 2]], unit: [[1, 4], [2, 1]], forms: [['aaaa', 2], ['aaab', 1.5]], d0: 0.75,
    cells: { s4: 2, sx: 2, xs: 2, e: 1.5, es: 1.5, s3a: 1.5, lx: 1 }, tpl: [['sechzehntel', 1], ['pedal8', 1.2], ['acid1', 0.6], ['dreier2', 1]], tplP: 0.45,
    iv: IV_ARP, ct: 0.85, contours: { pendel: 3, arpup: 2, arpdown: 1.5, zigzag: 1.5 }, reg: 2, bLift: 0, adapt: 'seq', gate: 0.6, slide: 0.05, chrom: 0.05, maxRep: 4, stepT: 0.3,
    lead: ['arpsaw', 'tekkpluck', 'synthpluck', 'blubber', 'laserarp', 'pulslead'], stab: { style: 'liegend', inst: 'dunkelpad', on: true } }),
  mood({ id: 'wahnsinn', name: 'Wahnsinn', color: '#ff9f0a', desc: 'Sprünge, Quietschen, keine Gnade',
    deg: { 1: 1.0, 6: 0.9, 11: 0.8 }, oscC: 0.4, temp: 1.4, cw: 0.15,
    scales: [['phryg', 2], ['phrdom', 1.5], ['harm', 1]], progs: [[m_(0), M_(1), m_(0), M_(1)], [m_(0), m_(0), M_(1), M_(10)], [m_(0), M_(8), M_(1), M_(7)]],
    type: 'wild', unit: [[1, 3], [2, 1]], forms: [['aaab', 2], ['abab', 1.5], ['abac', 1]], d0: 0.8,
    cells: { s4: 2.5, sx: 2, xs: 2, s3a: 1.5, s3b: 1.5, lx: 1.5, es: 1 }, tpl: [['sechzehntel', 1], ['acid2', 1], ['galopp', 1]], tplP: 0.3,
    iv: IV_WILD, ct: 0.7, contours: { zigzag: 3, pendel: 2, rise: 1, fall: 1 }, span: 16, reg: 5, bLift: 2, adapt: 'seq', gate: 0.5, slide: 0.15, chrom: 0.3, tritone: true, maxRep: 3, stepT: 0.3,
    fx: [[6, 0.3, 'end'], [5, 0.2, 'end'], [4, 0.06, 'any'], [7, 0.04, 'any']],
    lead: ['irre', 'quaeker', 'maschine', 'mausfiep', 'schreihals', 'spiralquietsch'], stab: { style: 'offbeat', inst: 'hooverstab' } }),
  mood({ id: 'horror', name: 'Horror', color: '#30d158', desc: 'Tritonus, Spieluhr, kalter Keller',
    deg: { 1: 1.0, 6: 1.0, 11: 0.85 }, temp: 1.0,
    scales: [['harm', 2], ['phryg', 1.5], ['dim', 1]], progs: [[m_(0), M_(1), m_(0), d_(6)], [m_(0), m_(0), M_(1), M_(1)], [m_(0), d_(6), m_(0), d_(6)], [m_(0), M_(8), d_(6), M_(7)]],
    hr: [[2, 3], [1, 1]], unit: [[2, 2], [1, 1]], forms: [['aaba', 2], ['abab', 1]], d0: 0.25,
    cells: { q: 3, t: 3, r: 1.5, o: 1, e: 1, q2: 2, os: 1 }, tpl: [['lang', 1.5], ['hymne', 1]], tplP: 0.3,
    iv: [0.8, 3, 1.2, 0.6, 0.4, 0.6, 0.5, 0.4], ct: 0.85, tritone: true, contours: { valley: 2, fall: 2, wave: 1.5, flat: 1 }, span: 13, reg: 8, gate: 0.95, slide: 0.35, chrom: 0.35, maxRep: 3,
    fx: [[9, 0.2, 'long'], [8, 0.08, 'long']],
    lead: ['glocke', 'kaputtorgel', 'theremin', 'orgel', 'klavier', 'sirene'], stab: { style: 'liegend', inst: 'dunkelpad', on: true } }),
  mood({ id: 'treibend', name: 'Treibend', color: '#ff6b35', desc: 'Offbeats, die nach vorne schieben',
    deg: { 0: 1.35, 7: 1.15, 10: 0.9 }, oscC: 0.15,
    scales: [['moll', 2], ['dor', 1.5], ['phryg', 1]], progs: [[m_(0), m_(0), M_(8), M_(10)], [m_(0), M_(10), M_(8), M_(10)], [m_(0), m_(5), m_(0), M_(10)], [m_(0), M_(8), M_(10), m_(0)]],
    type: 'riff', unit: [[1, 2], [2, 2]], forms: [['abab', 2], ['aaab', 1.5], ['abac', 1]], d0: 0.6,
    cells: { o: 3, os: 2.5, e: 2, es: 2, ox: 1.5, so: 1, d2: 1 }, tpl: [['offbeat', 2], ['offs', 1.5], ['ruf', 1]], tplP: 0.4,
    iv: IV_RIFF, ct: 0.85, contours: { pendel: 2, wave: 2, arch: 1, flat: 1 }, span: 10, reg: 3, bLift: 2, gate: 0.6, chrom: 0.15, maxRep: 3, stepT: 0.45, fx: [[1, 0.1, 'start']],
    lead: ['pulslead', 'hoover', 'hooverhoch', 'hardlead', 'square', 'rave91'], stab: { style: 'puls', inst: 'orgelstab' }, bass: { style: 'offbeat', on: true } }),
  mood({ id: 'euphorie', name: 'Euphorie', color: '#ff2d92', desc: 'Moll, das trotzdem abhebt',
    deg: { 7: 1.15, 9: 0.85, 2: 0.9, 3: 1.05 }, cw: 0.4,
    scales: [['dor', 2], ['moll', 1.5]], progs: [[M_(8), M_(10), m_(0), m_(0)], [m_(0), M_(10), M_(8), M_(10)], [m_(5), M_(8), M_(10), m_(0)], [m_(0), M_(3), M_(10), M_(5)]],
    hr: [[1, 3], [2, 1]], forms: [['abab', 2], ['aaba', 1.5], ['abac', 1]], d0: 0.55,
    cells: { e: 3, d: 2, q: 2, o: 1.5, s3a: 1, s3b: 1, es: 1, t: 1 }, tpl: [['synk', 1.5], ['dreier', 1.5], ['ruf', 1]], tplP: 0.35,
    contours: { rise: 2.5, arch: 2.5, wave: 1 }, span: 14, reg: 6, bLift: 4, gate: 0.9, slide: 0.15, chrom: 0.05, app: 0.1, fx: [[1, 0.2, 'start']],
    lead: ['tranceled', 'hardbreit', 'hardlead', 'fett', 'tekkpfeife', 'rave91'], layer: { style: 'terz', on: true }, stab: { style: 'offbeat', inst: 'supersawstab', on: true } }),
  mood({ id: 'acid', name: 'Acid', color: '#b4ff00', desc: 'Quietschende Linie mit Slides',
    deg: { 0: 1.5, 1: 1.0, 10: 0.95, 3: 1.0 }, oscC: 0.05, temp: 1.0, cw: 0.15,
    scales: [['phryg', 2], ['moll', 1.5]], progs: [[m_(0), m_(0), m_(0), m_(0)], [m_(0), m_(0), M_(1), m_(0)], [m_(0), m_(0), M_(10), m_(0)]],
    type: 'acid', hr: [[1, 1], [2, 2]], unit: [[1, 2], [2, 2]], forms: [['aaab', 2], ['aaaa', 1.5], ['abab', 1]], d0: 0.7,
    cells: { s4: 1.5, sx: 2.5, xs: 2.5, lx: 1.5, es: 1.5, s3a: 1.5, ox: 1 }, tpl: [['acid1', 2], ['acid2', 2]], tplP: 0.45,
    iv: [1.8, 1.6, 1, 0.7, 0.9, 0.2, 0.2, 1.6], ct: 0.6, contours: { flat: 2, pendel: 2, zigzag: 1.5 }, span: 15, reg: -4, bLift: 0, adapt: 'seq', gate: 0.7, slide: 0.3, acc: 0.35, chrom: 0.3, maxRep: 4, stepT: 0.35,
    lead: ['acid', 'acidquietsch', 'acidbass', 'gummilead', 'blubber', 'quietsch'] }),
  mood({ id: 'mystisch', name: 'Mystisch', color: '#5ac8fa', desc: 'Verzierungen, schleichend, fremd',
    deg: { 1: 1.05, 4: 1.0, 8: 0.95, 11: 0.85 }, cw: 0.36,
    scales: [['harm', 2], ['phrdom', 2]], progs: [[m_(0), M_(1), m_(0), M_(1)], [m_(0), m_(5), M_(7), m_(0)], [m_(0), M_(1), M_(10), m_(0)], [m_(0), M_(8), M_(7), m_(0)]],
    hr: [[1, 2], [2, 2]], forms: [['aaba', 2], ['abab', 1]], d0: 0.45,
    cells: { q: 2, e: 2.5, d: 2, s3b: 1.5, s3a: 1, t: 1.5, q2: 1 }, tpl: [['synk', 1], ['dreier', 1]], tplP: 0.25,
    iv: [0.5, 3.4, 1.2, 0.6, 0.5, 0.15, 0.1, 0.25], aug2: true, contours: { wave: 2.5, arch: 2, valley: 1.5 }, reg: 5, gate: 0.95, slide: 0.3, chrom: 0.05, grace: 0.3, trill: 0.2,
    lead: ['theremin', 'gleit', 'tekkpfeife', 'sehnsucht', 'sinus', 'hoover'], stab: { style: 'liegend', inst: 'dunkelpad', on: true } }),
  mood({ id: 'ritual', name: 'Ritual', color: '#c7683a', desc: 'Stampfende Beschwörung im Kreis',
    deg: { 0: 1.45, 1: 1.15, 7: 1.1, 3: 0.9 }, oscC: 0.1, temp: 0.7,
    scales: [['phrdom', 2], ['phryg', 2], ['ungar', 0.7]], progs: [[m_(0), m_(0), m_(0), M_(1)], [m_(0), M_(1), m_(0), m_(0)], [m_(0), m_(0), M_(10), M_(1)]],
    type: 'ostinato', hr: [[2, 2], [1, 1]], unit: [[1, 3], [2, 1]], forms: [['aaab', 2], ['aaaa', 1.5]], d0: 0.6,
    cells: { es: 2.5, s3a: 2, os: 1.5, sx: 1.5, q2: 1.5, e: 1, d2: 1 }, tpl: [['stoss', 1.5], ['galopp', 1], ['dreier', 1]], tplP: 0.4,
    iv: [1.4, 2.6, 1.4, 0.8, 1.1, 0.15, 0.1, 1.2], ct: 0.8, contours: { pendel: 1.5, flat: 2, valley: 1.5 }, span: 9, reg: -2, bLift: 0, adapt: 'seq', gate: 0.55, chrom: 0.2, aug2: true, maxRep: 4, stepT: 0.4,
    fx: [[2, 0.2, 'end'], [4, 0.05, 'any']],
    lead: ['zerrsaite', 'knarz', 'fmhammer', 'tekktom', 'roboquaek', 'amboss'], stab: { style: 'halbe', inst: 'dunkelpad', on: true }, bass: { style: 'offbeat', inst: 'bunkerbass' } }),
  mood({ id: 'nachtfahrt', name: 'Nachtfahrt', color: '#3a7bff', desc: 'Kalte Arps, leere Autobahn, vier Uhr früh',
    deg: { 0: 1.3, 3: 1.1, 7: 1.15, 10: 0.9 }, oscC: 0.1, temp: 0.65,
    scales: [['moll', 2], ['dor', 1.5], ['harm', 0.6]], progs: [[m_(0), M_(8), M_(3), M_(10)], [m_(0), m_(5), M_(8), M_(10)], [m_(0), M_(10), M_(8), M_(7)], [m_(0), m_(0), M_(8), M_(10)]],
    type: 'ostinato', hr: [[1, 2], [2, 2]], unit: [[1, 2], [2, 2]], forms: [['aaab', 2], ['abab', 1.5], ['aaaa', 1]], d0: 0.8,
    cells: { s4: 2.5, sx: 2, xs: 2, s3a: 1.5, e: 1, es: 1 }, tpl: [['sechzehntel', 1.5], ['pedal8', 1.5], ['dreier2', 1]], tplP: 0.45,
    iv: IV_ARP, ct: 0.9, contours: { arpup: 3, arpdown: 2, pendel: 1.5, wave: 1 }, span: 14, reg: 5, bLift: 0, adapt: 'seq', gate: 0.55, slide: 0.03, chrom: 0.02, maxRep: 3, stepT: 0.3,
    lead: ['kristall', 'nadel', 'arpsaw', 'tekkpluck', 'synthpluck', 'pulslead'], stab: { style: 'liegend', inst: 'aether', on: true }, bass: { style: 'rollend', inst: 'rollingbass', on: true } }),
  mood({ id: 'gaensehaut', name: 'Gänsehaut', color: '#ff8fb1', desc: 'Lange Töne, großes Gefühl, Arme hoch',
    deg: { 3: 1.1, 7: 1.15, 2: 0.95, 10: 0.9 }, cw: 0.45, temp: 0.7,
    scales: [['moll', 3], ['dor', 1]], progs: [[M_(8), M_(10), m_(0), m_(0)], [m_(0), M_(8), M_(3), M_(10)], [m_(5), M_(8), M_(10), m_(0)], [m_(0), M_(10), M_(8), M_(7)]],
    hr: [[2, 3], [1, 1]], unit: [[2, 4], [1, 1]], forms: [['aaba', 2], ['abac', 1.5]], d0: 0.25,
    cells: { t: 3, q: 3, d: 2, q2: 1.5, e: 1.5, o: 1 }, tpl: [['lang', 2], ['hymne', 2], ['hymne2', 1]], tplP: 0.45,
    iv: [0.3, 3, 2.2, 1.2, 1, 0.3, 0.2, 0.6], ct: 0.97, contours: { arch: 3, rise: 2.5, wave: 1 }, span: 15, reg: 7, bLift: 5, gate: 1, slide: 0.3, chrom: 0.02, app: 0.25, fx: [[1, 0.15, 'start'], [9, 0.25, 'long']],
    lead: ['nebelfloete', 'harfe', 'choreeh', 'traenen', 'sehnsucht', 'hymnenwand'], layer: { style: 'okt', on: true }, stab: { style: 'liegend', inst: 'choraah', on: true } }),
  mood({ id: 'alarm', name: 'Alarm', color: '#ff3b30', desc: 'Signal-Riff, Halbton-Reibung, Sirene',
    deg: { 0: 1.5, 1: 1.35, 11: 0.9, 6: 0.7 }, oscC: 0.05, temp: 0.75, cw: 0.15,
    scales: [['phryg', 2], ['lokr', 1], ['phrdom', 1]], progs: [[m_(0), m_(0), M_(1), m_(0)], [m_(0), M_(1), m_(0), M_(1)], [m_(0), m_(0), m_(0), M_(1)]],
    type: 'riff', hr: [[1, 1], [2, 2]], unit: [[1, 3], [2, 1]], forms: [['aaab', 2], ['aaaa', 1.5], ['abab', 1]], d0: 0.65,
    cells: { es: 3, s4: 2, os: 2, sx: 1.5, o: 1.5, q2: 1 }, tpl: [['stoss', 2], ['offs', 1.5], ['pedal8', 1]], tplP: 0.4,
    iv: [2, 2.8, 1.2, 0.6, 0.8, 0.2, 0.3, 1.4], ct: 0.7, contours: { pendel: 3, flat: 2, zigzag: 1 }, span: 8, reg: 4, bLift: 0, adapt: 'seq', gate: 0.5, chrom: 0.45, tritone: true, maxRep: 5, maxRun: 3, stepT: 0.35,
    fx: [[6, 0.2, 'end'], [9, 0.15, 'long']],
    lead: ['alarm', 'heuler', 'sirene', 'hooverwand', 'signalhorn', 'kreischer'], stab: { style: 'offbeat', inst: 'sirenstab', on: true } }),
  mood({ id: 'endzeit', name: 'Endzeit', color: '#6e6e73', desc: 'Halbe Kraft, alles bricht zusammen',
    deg: { 0: 1.35, 1: 1.1, 6: 0.85, 8: 1.0 }, temp: 0.8,
    scales: [['phryg', 2], ['lokr', 1.2], ['moll', 1]], progs: [[m_(0), m_(0), M_(8), M_(8)], [m_(0), M_(1), m_(0), M_(8)], [m_(0), m_(0), M_(1), M_(1)]],
    hr: [[2, 2], [4, 1]], unit: [[2, 3], [4, 1]], forms: [['aaba', 2], ['aaab', 1.5]], d0: 0.15,
    cells: { t: 3, q: 2.5, q2: 2, r: 1, d: 1.5, o: 1 }, tpl: [['lang', 2], ['hymne', 1]], tplP: 0.4,
    iv: [1.2, 3, 1.4, 0.6, 0.5, 0.4, 0.3, 0.8], ct: 0.9, contours: { fall: 3, valley: 2, flat: 1 }, span: 10, reg: -3, bLift: 0, gate: 1, slide: 0.4, chrom: 0.2, maxRep: 3,
    fx: [[2, 0.5, 'end'], [5, 0.15, 'end'], [9, 0.15, 'long']],
    lead: ['tiefhoover', 'gruftorgel', 'hooverwand', 'glocke', 'kettensaege', 'dunkelpad'], stab: { style: 'halbe', inst: 'detunestab', on: true }, bass: { style: 'offbeat', inst: 'bunkerbass', on: true } }),
  mood({ id: 'rave', name: 'Oldschool', color: '#34c759', desc: 'Orgel-Hooks, Hoover, Rave-Pianos',
    deg: { 0: 1.3, 7: 1.15, 3: 1.0, 10: 0.95 }, oscC: 0.3,
    scales: [['moll', 2], ['dor', 1.5], ['mixo', 0.6]], progs: [[m_(0), M_(10), M_(8), M_(10)], [m_(0), m_(0), M_(10), M_(10)], [m_(0), M_(8), M_(10), m_(0)], [m_(0), m_(5), M_(10), m_(0)]],
    type: 'riff', hr: [[1, 2], [2, 2]], unit: [[1, 2], [2, 2]], forms: [['abab', 2], ['aaab', 1.5], ['aaba', 1]], d0: 0.55,
    cells: { e: 2.5, o: 2, os: 2, d: 1.5, es: 1.5, ox: 1, s3b: 1 }, tpl: [['ruf', 2], ['synk', 1.5], ['offbeat', 1]], tplP: 0.45,
    iv: [1, 2.4, 1.8, 1, 1.2, 0.15, 0.1, 1.1], ct: 0.9, contours: { pendel: 2, wave: 2, arch: 1.5 }, span: 12, reg: 4, bLift: 2, gate: 0.65, chrom: 0.05, maxRep: 3, stepT: 0.45, fx: [[1, 0.1, 'start']],
    lead: ['rave91', 'ravehorn', 'hoover', 'orgel', 'klavier', 'hooverwand'], stab: { style: 'puls', inst: 'orgelstab', on: true }, bass: { style: 'offbeat', on: true } }),
  mood({ id: 'hammer', name: 'Hammer', color: '#d1d1d6', desc: 'Ein Ton, voller Druck, keine Gnade',
    deg: { 0: 1.8, 7: 1.0, 1: 1.0, 3: 0.7 }, oscC: 0.05, temp: 0.6, cw: 0.1,
    scales: [['phryg', 2], ['moll', 1]], progs: [[m_(0), m_(0), m_(0), m_(0)], [m_(0), m_(0), M_(1), m_(0)], [m_(0), m_(0), M_(8), m_(0)]],
    type: 'riff', hr: [[1, 1], [2, 2]], unit: [[1, 3], [2, 1]], forms: [['aaaa', 2], ['aaab', 2]], d0: 0.7,
    cells: { es: 3, s3a: 2, sx: 2, os: 1.5, e: 1.5, s4: 1 }, tpl: [['stoss', 2], ['acid1', 1], ['pedal8', 1.5]], tplP: 0.5,
    iv: [3.2, 1.6, 0.8, 0.5, 0.8, 0.1, 0.1, 2.2], ct: 0.6, contours: { flat: 3, pendel: 2 }, span: 7, reg: -2, bLift: 0, adapt: 'seq', gate: 0.45, chrom: 0.15, maxRep: 7, maxRun: 3, stepT: 0.5,
    fx: [[4, 0.08, 'any'], [2, 0.2, 'end']],
    lead: ['gabba', 'kettensaege', 'ravestabdreck', 'hackbass', 'fmhammer', 'hardbass'], stab: { style: 'offbeat', inst: 'ravestabdreck' }, bass: { style: 'doppel', inst: 'hackbass' } }),
];
export const moodById = (id) => MOODS.find((m) => m.id === id) || MOODS[0];
const FORMS = { aaba: ['A', 'A~', 'B', 'A$'], abab: ['A', 'B~', 'A', 'B$'], abac: ['A', 'B~', 'A', 'C$'], aaab: ['A', 'A', 'A~', 'B$'], aaaa: ['A', 'A', 'A', 'A$'] };
export const FORM_NAMES = { aaba: 'A A′ B A', abab: 'Frage – Antwort', abac: 'A B A C', aaab: 'A A A B', aaaa: 'Durchlaufend' };
function formTokens(id, nU, U) {
  const base = FORMS[id] || FORMS.aaba, open = (a) => a.map((t) => t.replace('$', '~'));
  if (nU <= 1) return ['A$'];
  if (nU === 2) return [base[0], base[3]];
  if (nU === 4) return base.slice();
  if (nU === 8) return U === 2 ? [...open(base), ...base.map((t) => t.replace('B', 'C'))] : [...open(base), ...base];
  return [...open(base), ...open(base), ...open(base.map((t) => t.replace('B', 'C'))), ...base];
}

// ---------------------------------------------------------------- Einstellungen einer Melodie
export function defaultGen(moodId = 'duester', seed = 1) {
  const R = rng(seed * 7717 + 3), P = moodById(moodId);
  return { v: 1, mood: P.id, rs: newSeed(R), ps: newSeed(R), cs: newSeed(R), fs: newSeed(R), es: newSeed(R), dens: 0, reg: 0, flip: false, locks: [], chords: null, layer: P.layer.on, stab: P.stab.on, bass: P.bass.on };
}
const seedOk = (v, d) => (Number.isFinite(+v) && +v >= 1 ? Math.round(+v) % 1000000007 : d);
export function cleanGen(g0, bars = 8) {
  const g = g0 && typeof g0 === 'object' ? g0 : {}, P = moodById(g.mood), D = defaultGen(P.id);
  const out = { v: 1, mood: P.id };
  for (const k of ['rs', 'ps', 'cs', 'fs', 'es']) out[k] = seedOk(g[k], D[k]);
  out.dens = clamp(Math.round(+g.dens || 0), -2, 2);
  out.reg = clamp(Math.round(+g.reg || 0), -2, 2);
  out.flip = !!g.flip;
  out.locks = [...new Set((Array.isArray(g.locks) ? g.locks : []).map((b) => Math.round(+b)).filter((b) => b >= 0 && b < bars))].sort((a, b) => a - b);
  out.chords = Array.isArray(g.chords) ? g.chords.slice(0, 16).map((c) => (Array.isArray(c) && QUAL[c[1]] ? [mod(Math.round(+c[0] || 0), 12), c[1]] : [0, 'm'])) : null;
  for (const k of ['layer', 'stab', 'bass']) out[k] = g[k] === undefined ? D[k] : !!g[k];
  return out;
}

// ---------------------------------------------------------------- Akkordplan
function chordPlan(P, g, bars) {
  const R = rng(g.cs * 92821 + 17), prog = pick(R, P.progs), hr = wpick(R, P.hr);
  return Array.from({ length: bars }, (_, b) => prog[Math.floor(b / hr) % prog.length].slice());
}
export const chordNames = (d) => (d.gen?.chords || []).slice(0, d.bars).map((c) => chordName(d.root, fixChord(d.scale, c)));

// ---------------------------------------------------------------- Tonhöhen: Kosten + Strahlsuche
// Jeder Anschlag bekommt alle passenden Tonhöhen als Kandidaten, jede mit Kosten: Akkordton auf betonter
// Zeit, Vorliebe der Stimmung für bestimmte Stufen, Verlauf der Phrase, Lage, Schlusston. Auch jeder
// Übergang kostet: Intervallgröße, Tonwiederholung, ein Sprung muss aufgefangen werden, kein endloses
// Pendeln, der Leitton will nach oben, ein wiederkehrendes Motiv behält seine Form. Eine Strahlsuche
// verfolgt die besten Teil-Linien gleichzeitig und findet so die günstigste Linie über die ganze Phrase –
// statt Ton für Ton zu würfeln. Gesperrte Töne sind feste Punkte, an die sich die Linie anschmiegt.

/** Tonleiter-Index (diatonisch) einer Tonhöhe; leiterfremde Töne liegen dazwischen */
function scaleIndexer(root, scale) {
  const iv = T.scaleById(scale).iv, n = iv.length;
  return (m) => {
    const rel = m - root, o = Math.floor(rel / 12), pc = mod(rel, 12);
    let k = iv.indexOf(pc);
    if (k >= 0) return o * n + k;
    k = iv.findIndex((x) => x > pc);
    return k < 0 ? o * n + n - 0.5 : o * n + k - 0.5;
  };
}
/** Feste Größen einer Stimmung in einer Tonart: Stufen-Kosten, Intervall-Kosten, Index-Funktion */
function theory(d, P) {
  const ivMax = Math.max(...P.iv);
  const deg = { ...BASE_DEG, ...(P.deg || {}) };
  return {
    root: mod(d.root, 12), SI: scaleIndexer(mod(d.root, 12), d.scale),
    degC: Array.from({ length: 12 }, (_, i) => -Math.log(Math.max(0.05, deg[i] ?? 0.5)) * 0.9),
    ivC: P.iv.map((w) => -Math.log(Math.max(0.02, w) / ivMax) * 0.9),
  };
}
/** Gewicht einer Position: wie sehr muss hier ein Akkordton liegen (0 … ~1.1) */
const metricW = (str, l) => clamp((str - 0.5) / 2.5, 0, 1) * 0.75 + Math.min(l, 8) / 8 * 0.35;

/** Günstigste Tonfolge für slots (Strahlsuche). R liefert das Rauschen, das jede Lösung einzigartig macht. */
function solveLine(slots, P, o, R, W = 22) {
  const n = slots.length;
  if (!n) return [];
  const { SI, degC, ivC } = o;
  const cands = slots.map((sl) => {
    if (sl.fixed != null) return [[sl.fixed, 0]];
    const c = sl.ctx, out = [];
    for (let m = o.lo - 2; m <= o.hi + 2; m++) {
      if (!inSet(m, c.pcs)) continue;
      const ct = inSet(m, c.ct);
      let u = degC[mod(m - o.root, 12)];
      if (ct) u -= 0.6 * sl.mw;
      else {
        u += (0.3 + 3 * P.ct) * sl.mw + (o.allCT ? 2.5 : 0);
        if (inSet(m - 1, c.ct)) u += 0.3 + 2 * sl.mw + (sl.l >= 2 || sl.str >= 1.5 ? 1.2 : 0); // halber Ton über einem Akkordton reibt
      }
      if (sl.tgt != null) u += P.cw * ((m - sl.tgt) / 3) ** 2;
      if (m < o.lo) u += 1.2 * (o.lo - m); else if (m > o.hi) u += 1.2 * (m - o.hi);
      if (sl.endSet) u += inSet(m, sl.endSet) ? -1.5 : 3.5;
      if (sl.near != null) u += sl.nearW * Math.abs(m - sl.near);
      u += R() * P.temp;
      out.push([m, u]);
    }
    return out.length ? out : [[nearestIn(o.center, c.ct), 0]];
  });
  let beam = [{ m: o.start ?? null, p2: null, int: 0, rep: 0, run: 0, osc: 0, c: 0, par: null }];
  for (let i = 0; i < n; i++) {
    const sl = slots[i], pedPrev = i > 0 && slots[i - 1].ped, best = new Map();
    for (const st of beam) {
      for (const [m, u] of cands[i]) {
        let ns;
        if (sl.ped) ns = { m, p2: st.m, int: st.int, rep: st.rep, run: st.run, osc: 0, c: st.c + u, par: st };
        else {
          const ref = pedPrev ? st.p2 : st.m;
          let t = 0, int = 0, rep = 0, run = 0, osc = 0;
          if (ref != null) {
            int = m - ref;
            const a = Math.abs(int), k = Math.round(Math.abs(SI(m) - SI(ref)));
            t = k <= 7 ? ivC[k] : ivC[7] + 1.5 * (k - 7);
            if (a > 12) t += 4; else if (a >= 8 && a !== 12) t += 1.2;
            if (a === 6 && !P.tritone) t += 1.6;
            if (a === 3 && k === 1 && !P.aug2) t += 1.2;
            if (int === 0) { rep = st.rep + 1; t += rep > P.maxRep ? 3 * (rep - P.maxRep) : 0.15 * rep; }
            const pa = Math.abs(st.int);
            if (pa >= 5 && int) t += Math.sign(int) === Math.sign(st.int) ? (a >= 5 ? 2.2 : 0.9) : (a <= 3 ? -0.5 : 0);
            const step = a >= 1 && a <= 2;
            run = step && Math.sign(int) === Math.sign(st.int) && Math.abs(st.int) <= 2 ? st.run + 1 : step ? 1 : 0;
            if (run > P.maxRun) t += 0.8 * (run - P.maxRun);
            osc = !pedPrev && st.p2 != null && m === st.p2 && int ? st.osc + 1 : 0;
            if (osc >= 2) t += P.oscC * (osc - 1) ** 2;
            if (mod(ref - o.root, 12) === 11 && a > 2) t += 1;
            if (sl.mk != null) {
              const dk = SI(m) - SI(ref);
              t += sl.mw2 * Math.abs(dk - sl.mk);
              if (sl.mk && dk * sl.mk <= 0) t += sl.mw2 * 1.5;
            }
          }
          ns = { m, p2: st.m, int, rep, run, osc, c: st.c + u + t, par: st };
        }
        const key = ns.m * 512 + (ns.p2 ?? 0) + (ns.p2 == null ? 300 : 0);
        const ex = best.get(key);
        if (!ex || ns.c < ex.c) best.set(key, ns);
      }
    }
    beam = [...best.values()].sort((a, b) => a.c - b.c).slice(0, W);
  }
  const out = [];
  for (let s = beam[0]; s && out.length < n; s = s.par) out.push(s.m);
  return out.reverse();
}
function corr(a, b) {
  const n = a.length;
  if (n < 3) return 0;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}
/** Gesamteindruck einer fertigen Linie (Höhepunkt, Vielfalt, Verlauf) – wählt unter mehreren guten Lösungen. Höher = besser. */
export function scoreLine(ms0, slots0, P, o = {}) {
  let ms = ms0, slots = slots0, tg = o.targets || null;
  if (o.contour === 'pendel') { const ix = ms.map((_, i) => i).filter((i) => i % 2 === 1); ms = ix.map((i) => ms0[i]); slots = ix.map((i) => slots0[i]); tg = tg ? ix.map((i) => o.targets[i]) : null; }
  const n = ms.length;
  if (n < 2) return 0;
  let s = 0, sn = 0, sc = 0;
  for (let i = 0; i < n; i++) if (slots[i].str >= 2 || slots[i].l >= 4) { sn++; if (inSet(ms[i], slots[i].ctx.ct)) sc++; }
  if (sn) s += 3 * (sc / sn);
  for (let i = 0; i < n; i++) { const c = slots[i].ctx; if (!inSet(ms[i], c.ct) && inSet(ms[i] - 1, c.ct) && (slots[i].l >= 2 || slots[i].str >= 1.5)) s -= 0.8; }
  const iv = []; for (let i = 1; i < n; i++) iv.push(ms[i] - ms[i - 1]);
  const stepF = iv.filter((x) => Math.abs(x) >= 1 && Math.abs(x) <= 2).length / iv.length;
  s -= 2.5 * Math.abs(stepF - P.stepT);
  let run = 0, maxRun = 0, dir = 0, same = 0, maxSame = 0;
  iv.forEach((x, i) => {
    const a = Math.abs(x);
    if (a >= 7) { const nx = iv[i + 1]; s += nx !== undefined && Math.sign(nx) === -Math.sign(x) && Math.abs(nx) <= 4 ? 0.4 : -0.6; }
    if (a > 12) s -= 2;
    if (a >= 8 && a !== 12) s -= 0.7;
    if (a === 6 && !P.tritone) s -= 0.6;
    if (a >= 1 && a <= 2 && Math.sign(x) === dir) run++; else { run = a >= 1 && a <= 2 ? 1 : 0; dir = Math.sign(x); }
    maxRun = Math.max(maxRun, run);
    same = a === 0 ? same + 1 : 0; maxSame = Math.max(maxSame, same);
  });
  if (maxRun > P.maxRun) s -= (maxRun - P.maxRun) * 0.8;
  if (maxSame > P.maxRep) s -= (maxSame - P.maxRep) * 1.2;
  const lo = Math.min(...ms), hi = Math.max(...ms), span = hi - lo;
  if (o.span && span > o.span) s -= 0.35 * (span - o.span);
  if (span < 4 && P.type !== 'acid' && P.type !== 'ostinato' && n >= 4) s -= 1;
  if (tg) s += 1.5 * corr(ms, tg);
  if (P.type === 'song' && n >= 4) s += ms.filter((m) => m === hi).length === 1 ? 0.6 : 0;
  if (n >= 5) { const pcs = new Set(ms.map((m) => mod(m, 12))).size; s += pcs >= 3 && pcs <= 6 ? 0.6 : -0.6; }
  if (new Set(iv.map(Math.abs)).size >= 3) s += 0.4;
  return s;
}
/** Phrase lösen: Verlauf als Ziel, Pendel-Töne fest, mehrere Lösungen mit anderem Rauschen, die beste gewinnt */
function solvePhrase(R, slots, P, o, tries = 4) {
  if (!slots.length) return [];
  const cf = CONTOURS[o.contour] || CONTOURS.arch, amp = o.span / 12, ped = o.contour === 'pendel';
  slots.forEach((sl, i) => {
    sl.tgt = o.center + (o.flip ? -1 : 1) * cf(sl.u, i) * amp;
    if (ped && i % 2 === 0 && sl.fixed == null && !sl.endSet) { sl.fixed = nearestIn(o.pedal, sl.ctx.ct, 1); sl.ped = true; }
  });
  const oo = { ...o, allCT: P.type === 'ostinato' && String(o.contour).startsWith('arp') };
  const targets = slots.map((s) => s.tgt);
  let best = null, bs = -1e9;
  for (let t = 0; t < tries; t++) {
    const ms = solveLine(slots, P, oo, R);
    const sc = scoreLine(ms, slots, P, { ...o, targets }) + R() * 0.05;
    if (sc > bs) { bs = sc; best = ms; }
  }
  return best;
}

// ---------------------------------------------------------------- Melodie bauen
function mkSlots(rh, b0, ctxs, U) {
  return slotsOf(rh, b0 * SPB).map((x) => {
    const str = strength(x.s);
    return { ...x, str, mw: metricW(str, x.l), ctx: ctxs[Math.min(ctxs.length - 1, Math.floor(x.s / SPB) - b0)], u: (x.s - b0 * SPB) / (U * SPB) };
  });
}
const sameChords = (a, b) => a.length === b.length && a.every((c, i) => c.chord[0] === b[i].chord[0] && c.chord[1] === b[i].chord[1]);
/** Ende einer Phrase rhythmisch neu: offen (~) oder Schluss ($) – nur die letzte halbe Taktlänge */
function endRhythm(rh, mode, U, P, R) {
  if (P.type === 'ostinato' && mode === 'open') return rh;
  const cut = (U - 1) * SPB + 8;
  if (R() < (mode === 'final' ? 0.45 : 0.5)) {
    const list = mode === 'final' ? FINAL_HALF : P.d0 >= 0.6 ? OPEN_HALF.concat(BUSY_HALF) : OPEN_HALF;
    rh = rh.slice(0, cut) + pick(R, list);
  }
  if (!rh.includes('x')) rh = 'x' + rh.slice(1);
  return rh;
}
function buildLead(d, g, P, ctxs, lockNotes = null) {
  const Rr = rng(g.rs * 7919 + 1), Rp = rng(g.ps * 104729 + 3), Rf = rng(g.fs * 31337 + 5), Re = rng(g.es * 613 + 11), Rep = rng(g.es * 7 + g.ps * 13 + 29);
  const U = Math.min(d.bars, wpick(Rf, P.unit)), nU = Math.max(1, d.bars / U);
  const formId = wpick(Rf, P.forms), toks = formTokens(formId, nU, U);
  const dens = (P.d0 - 0.5) * 2 + g.dens * 1.1;
  const center = T.tonicOf(d.root) + P.reg + g.reg * 4;
  const th = theory(d, P), tonic = mod(d.root, 12);
  const base = { ...th, span: P.span, lo: center - Math.round(P.span / 2) - 2, hi: center + Math.round(P.span / 2) + 2, flip: g.flip };
  const contourList = entries(P.contours);
  const motifs = {}, out = [];
  const locked = new Set(lockNotes ? Object.keys(lockNotes).map(Number) : []);
  let prevLast = null;
  toks.forEach((tok, j) => {
    const L = tok[0], b0 = j * U, cx = Array.from({ length: U }, (_, k) => ctxs[b0 + k]);
    const first = !motifs[L], M = motifs[L];
    const mode = tok.includes('$') ? 'final' : tok.includes('~') ? 'open' : null;
    // 1) Rhythmus: neues Motiv, verwandtes Kontrast-Motiv oder Wiederholung; Phrasen-Ende eigens
    let rh;
    if (!first) rh = M.rh;
    else if (L === 'A' || P.type === 'wild' || !motifs.A) { rh = ''; for (let k = 0; k < U; k++) rh += genBar(Rr, P, dens, P.type === 'song' && k === U - 1 && (U === 2 || Rr() < 0.4), g.dens); }
    else rh = mutateRh(Rr, P, motifs.A.rh, P.type === 'song' ? 0.4 : 0.55, dens);
    const motRh = rh;
    if (mode) rh = endRhythm(rh, mode, U, P, Re);
    // 2) Verlauf und Lage der Phrase
    let o;
    if (first) {
      const notA = contourList.filter(([c]) => !motifs.A || c !== motifs.A.contour);
      const contour = wpick(Rp, L === 'A' || !notA.length ? contourList : notA);
      const lift = L === 'A' ? 0 : L === 'B' ? P.bLift : P.bLift + 2;
      o = { ...base, center: center + lift, lo: base.lo + Math.min(lift, 2), hi: base.hi + Math.min(lift, 3), contour, pedal: center + lift + (g.flip ? -7 : 5) };
    } else o = M.o;
    // 3) Anschläge; gesperrte Takte werden feste Punkte
    let slots = mkSlots(rh, b0, cx, U).filter((sl) => !locked.has(Math.floor(sl.s / SPB)));
    for (let k = 0; k < U; k++) {
      if (!locked.has(b0 + k)) continue;
      for (const n of lockNotes[b0 + k]) { const str = strength(n.s); slots.push({ s: n.s, l: n.l, str, mw: metricW(str, n.l), ctx: cx[k], u: (n.s - b0 * SPB) / (U * SPB), fixed: n.m, lock: true }); }
    }
    slots.sort((a, b) => a.s - b.s);
    // 4) Wiederholung: gleiche Akkorde → Motiv-Kopf exakt; sonst behält das Motiv seine Form (weich)
    if (!first) {
      const same = sameChords(M.cx, cx), cut = b0 * SPB + (U - 1) * SPB + 8, pedC = o.contour === 'pendel';
      let prevRi = -9;
      slots.forEach((sl) => {
        if (sl.fixed != null) { prevRi = -9; return; }
        const ri = M.rel.findIndex((x) => x.s === sl.s - b0 * SPB);
        if (ri < 0) { prevRi = -9; return; }
        if (same && sl.s < cut) sl.fixed = M.rel[ri].m;
        else {
          if (P.adapt !== 'seq') { sl.near = M.rel[ri].m; sl.nearW = 0.3; }
          if (!pedC && ri > 0 && prevRi === ri - 1) { sl.mk = th.SI(M.rel[ri].m) - th.SI(M.rel[ri - 1].m); sl.mw2 = P.adapt === 'seq' ? 1.2 : 0.7; }
        }
        prevRi = ri;
      });
    }
    // 5) Schluss: offenes Ende auf einem Akkordton ≠ Grundton, Schluss auf dem Grundton
    const last = slots[slots.length - 1], c = cx[U - 1];
    if (mode && last && last.fixed == null) {
      last.endSet = mode === 'final' ? (c.ct.includes(tonic) ? [tonic] : [c.cr]) : (c.ct.filter((p) => p !== tonic).length ? c.ct.filter((p) => p !== tonic) : c.ct);
      if (mode === 'final' && !last.lock) last.l = Math.max(last.l, (b0 + U) * SPB - last.s - (P.type === 'song' ? 0 : 1));
    }
    const ms = solvePhrase(mode ? Rep : Rp, slots, P, { ...o, start: prevLast }, first ? 5 : 4);
    const ns = slots.map((sl, i) => ({ s: sl.s, l: sl.l, m: ms[i], v: 0.8, sl: false, fx: 0, first: i === 0, end: !!mode && i === slots.length - 1 }));
    if (first) motifs[L] = { rh: motRh, rel: ns.map((x) => ({ s: x.s - b0 * SPB, l: x.l, m: x.m })), cx, contour: o.contour, o };
    if (ns.length) prevLast = ns[ns.length - 1].m;
    out.push(...ns);
  });
  return { notes: out, form: formId, unit: U };
}
/** Verzierungen, Artikulation, Dynamik, Effekte */
function polish(notes, ctxs, P, R) {
  notes.sort((a, b) => a.s - b.s);
  const ctxAt = (s) => ctxs[Math.min(ctxs.length - 1, Math.floor(s / SPB))];
  // Chromatische Anläufe in einen Schlag
  for (let i = 0; i + 1 < notes.length; i++) {
    const a = notes[i], b = notes[i + 1];
    if (a.s + a.l === b.s && strength(b.s) >= 1.5 && strength(a.s) < 1 && a.l <= 2 && Math.abs(b.m - a.m) >= 2 && R() < P.chrom) a.m = b.m + (a.m > b.m ? 1 : -1);
  }
  const out = [];
  for (const n of notes) {
    const c = ctxAt(n.s);
    // Vorhalt: Nachbarton oben, löst sich in den Akkordton auf
    if (P.app && strength(n.s) >= 2 && n.l >= 4 && inSet(n.m, c.ct) && R() < P.app) {
      const h = Math.floor(n.l / 2);
      out.push({ ...n, l: h, m: stepIn(n.m, 1, c.pcs) }, { ...n, s: n.s + h, l: n.l - h, first: false, start: false });
      continue;
    }
    // Vorschlag: 16tel von unten
    if (P.grace && n.l >= 4 && R() < P.grace) { out.push({ ...n, l: 1, m: stepIn(n.m, -1, c.pcs), v: 0.7 }, { ...n, s: n.s + 1, l: n.l - 1, first: false }); continue; }
    out.push(n);
  }
  let peak = -1, peakI = -1;
  const fxBars = new Set(out.filter((n) => n.fx).map((n) => Math.floor(n.s / SPB)));
  out.forEach((n, i) => { if (n.m > peak) { peak = n.m; peakI = i; } });
  out.forEach((n, i) => {
    if (P.trill && n.l >= 6 && R() < P.trill) n.fx = 3;
    if (P.gate < 1 && n.l >= 2) n.l = Math.max(1, Math.round(n.l * P.gate));
    const nx = out[i + 1];
    if (nx && n.s + n.l >= nx.s && Math.abs(nx.m - n.m) >= 3 && R() < P.slide) n.sl = true;
    const st = strength(n.s);
    n.v = st >= 2 ? 0.92 : st >= 1.5 ? 0.86 : st >= 1 ? 0.8 : 0.72;
    if (P.type === 'riff' && n.s % 4 === 2) n.v = 0.95;
    if (P.acc && R() < P.acc) n.v = 1;
    if (i === peakI && P.type === 'song') n.v = 1;
    const bar = Math.floor(n.s / SPB);
    if (!n.fx && !fxBars.has(bar)) for (const [fx, p, where] of P.fx) {
      const ok = where === 'any' || (where === 'end' && n.end) || (where === 'long' && n.l >= 4) || (where === 'start' && n.first);
      if (ok && R() < p) { n.fx = fx; fxBars.add(bar); break; }
    }
  });
  return out.map((n) => ({ s: n.s, l: n.l, m: clamp(n.m, 24, 108), v: Math.round(n.v * 100) / 100, sl: !!n.sl, fx: n.fx || 0 }));
}

// ---------------------------------------------------------------- Begleitung
const STAB_PAT = {
  offbeat: [[2, 1], [6, 1], [10, 1], [14, 1]], puls: [[0, 1], [2, 1], [4, 1], [6, 1], [8, 1], [10, 1], [12, 1], [14, 1]],
  dreier: [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]], halbe: [[0, 8], [8, 8]], liegend: [[0, 16]],
};
function voice(c, prev) {
  const tones = c.ct, cands = [];
  for (let low = 52; low <= 64; low++) {
    if (!tones.includes(mod(low, 12))) continue;
    const v = [low];
    while (v.length < 3) { let x = v[v.length - 1] + 1; while (!tones.includes(mod(x, 12)) || v.some((y) => mod(y, 12) === mod(x, 12))) x++; v.push(x); }
    cands.push(v);
  }
  const ref = prev || [57, 61, 64], dist = (v) => v.reduce((s, x, i) => s + Math.abs(x - ref[i]), 0);
  cands.sort((a, b) => dist(a) - dist(b));
  return cands[0];
}
function stabNotes(d, ctxs, style) {
  const out = [];
  let prev = null;
  for (let b = 0; b < d.bars; b++) {
    const c = ctxs[b], v = voice(c, prev); prev = v;
    if (style === 'liegend') {
      if (b && ctxs[b - 1].chord.join() === c.chord.join() && b % 4) { for (const n of out.filter((x) => x.s + x.l === b * SPB)) n.l += SPB; continue; }
      for (const m of v) out.push({ s: b * SPB, l: SPB, m, v: 0.72, sl: false, fx: 0 });
      continue;
    }
    for (const [o, l] of STAB_PAT[style] || STAB_PAT.offbeat) for (const m of v) out.push({ s: b * SPB + o, l, m, v: o % 4 === 2 ? 0.86 : 0.62, sl: false, fx: 0 });
  }
  return out;
}
function bassNotes(d, ctxs, style) {
  const st = { offbeat: [[2, 2]], rollend: [[1, 1], [2, 1], [3, 1]], doppel: [[2, 1], [3, 1]] }[style] || [[2, 2]];
  const out = [], ref = T.tonicOf(d.root) - 24;
  for (let b = 0; b < d.bars; b++) {
    const c = ctxs[b];
    let m = c.cr + 12 * Math.round((ref - c.cr) / 12);
    if (m - ref > 6) m -= 12; if (ref - m > 6) m += 12;
    for (let q = 0; q < 4; q++) for (const [o, l] of st) out.push({ s: b * SPB + q * 4 + o, l, m, v: o === 2 ? 0.9 : 0.74, sl: false, fx: 0 });
  }
  return out;
}
function layerNotes(lead, ctxs, style) {
  return lead.map((n) => {
    const c = ctxs[Math.min(ctxs.length - 1, Math.floor(n.s / SPB))];
    const m = style === 'okt' ? n.m + 12 : style === 'tief' ? n.m - 12 : style === 'terz' ? stepIn(n.m, 2, c.pcs) : stepIn(n.m, -2, c.pcs);
    return { ...n, m: clamp(m, 24, 108), v: Math.round(n.v * 0.85 * 100) / 100, fx: 0 };
  });
}
function setAccomp(d, g, P, ctxs, force = false) {
  const lead = d.tracks.lead.notes;
  const K = d.tracks.konter, S = d.tracks.stab, B = d.tracks.bass;
  const lay = g.layer || force, stb = g.stab || force;
  K.notes = lay ? T.fixOverlaps(layerNotes(lead, ctxs, P.layer.style), false) : []; K.pb = []; K.on = K.notes.length > 0;
  S.notes = stb ? T.fixOverlaps(stabNotes(d, ctxs, P.stab.style), true) : []; S.on = S.notes.length > 0;
  B.notes = g.bass ? T.fixOverlaps(bassNotes(d, ctxs, P.bass.style), false) : []; B.on = B.notes.length > 0;
}

// ---------------------------------------------------------------- Öffentliche Funktionen
const ctxsFor = (d, chords) => chords.map((c) => ctxOf(d.root, d.scale, c));
/** Baut Melodie und Begleitung aus den Einstellungen g. Gesperrte Takte bleiben, wie sie in d0 sind. */
export function generate(d0, g0) {
  const d = T.sanitize(clone(d0)), g = cleanGen(g0, d.bars), P = moodById(g.mood);
  const chords = chordPlan(P, g, d.bars), old = d0.gen?.chords;
  for (const b of g.locks) if (old?.[b]) chords[b] = old[b].slice();
  const ctxs = ctxsFor(d, chords);
  let lockNotes = null;
  if (g.locks.length && d0.tracks?.lead) { lockNotes = {}; for (const b of g.locks) lockNotes[b] = T.barNotes(d0.tracks.lead, b); }
  const L = d.tracks.lead, built = buildLead(d, g, P, ctxs, lockNotes);
  L.poly = false; L.pb = []; L.on = true;
  L.notes = T.fixOverlaps(polish(built.notes, ctxs, P, rng(g.ps * 3 + g.rs * 5 + 1)).filter((n) => n.s < d.bars * SPB).map((n) => T.cleanNote(n, d.bars * SPB)), false);
  setAccomp(d, g, P, ctxs);
  if (g.locks.length && d0.tracks) {
    for (const r of T.ROLE_IDS) {
      const src = d0.tracks[r];
      if (!src) continue;
      const keep = g.locks.flatMap((b) => T.barNotes(src, b));
      T.replaceBars(d.tracks[r], g.locks, keep);
      if (keep.length && !d.tracks[r].on && src.on) d.tracks[r].on = true;
    }
  }
  g.chords = chords;
  g.form = built.form;
  d.gen = g; d.riff = null;
  d.name = `${T.NOTE_NAMES[d.root]} ${P.name}`.slice(0, 11);
  return d;
}
/** Stimmung wählen: Tonart, Klänge und Begleitung passend, dann bauen */
export function applyMood(d0, id, seed = 1) {
  const P = moodById(id), R = rng(seed * 4241 + 9), d = clone(d0);
  d.scale = wpick(R, P.scales);
  const set = (r, inst) => { const t = d.tracks[r]; if (!t) return; t.src = { ...t.src, type: 'synth', inst }; };
  set('lead', P.lead[0]); set('konter', P.layer.inst || P.lead[0]); set('stab', P.stab.inst); set('bass', P.bass.inst);
  if (!d.kick.steps.some((s) => s.length)) T.setKickPat(d, 'durch');
  return generate(d, { ...defaultGen(id, newSeed(R)), dens: 0, reg: 0, locks: [] });
}
export const MODS = [
  ['toene', 'Neue Töne', 'Gleicher Rhythmus, andere Tonfolge'], ['rhythmus', 'Neuer Rhythmus', 'Andere Figur, ähnlicher Verlauf'],
  ['akkorde', 'Andere Akkorde', 'Neue Folge, Melodie passt sich an'], ['ende', 'Neues Ende', 'Nur die Phrasen-Enden'],
  ['dichter', 'Dichter', 'Mehr Töne'], ['luftiger', 'Luftiger', 'Weniger Töne, mehr Luft'],
  ['form', 'Neue Form', 'Andere Abfolge der Teile'], ['umkehren', 'Umkehren', 'Verlauf auf den Kopf: steigt statt fällt'], ['skala', 'Andere Skala', 'Gleiche Stimmung, andere Tonleiter'],
];
const SKALA_ALT = ['moll', 'phryg', 'harm', 'dor', 'phrdom'];
/** Ändern mit einem Tipp. what: neu | toene | rhythmus | akkorde | ende | dichter | luftiger | form | umkehren | skala | hoeher | tiefer */
export function modify(d0, what, seed = 1) {
  const g = cleanGen(d0.gen || defaultGen(), d0.bars), R = rng(seed * 6007 + 13);
  let d = d0;
  switch (what) {
    case 'neu': for (const k of ['rs', 'ps', 'cs', 'fs', 'es']) g[k] = newSeed(R); break;
    case 'toene': g.ps = newSeed(R); break;
    case 'rhythmus': g.rs = newSeed(R); g.es = newSeed(R); break;
    case 'akkorde': {
      const P = moodById(g.mood), cur = JSON.stringify(chordPlan(P, g, d0.bars));
      for (let i = 0; i < 12; i++) { g.cs = newSeed(R); if (JSON.stringify(chordPlan(P, g, d0.bars)) !== cur) break; }
      break;
    }
    case 'ende': g.es = newSeed(R); break;
    case 'dichter': g.dens = Math.min(2, g.dens + 1); break;
    case 'luftiger': g.dens = Math.max(-2, g.dens - 1); break;
    case 'hoeher': g.reg = Math.min(2, g.reg + 1); break;
    case 'tiefer': g.reg = Math.max(-2, g.reg - 1); break;
    case 'form': g.fs = newSeed(R); break;
    case 'umkehren': g.flip = !g.flip; break;
    case 'skala': {
      const P = moodById(g.mood), own = P.scales.map(([id]) => id).filter((id) => id !== d0.scale);
      const alt = own.length ? own : SKALA_ALT.filter((id) => id !== d0.scale);
      d = { ...clone(d0), scale: pick(R, alt) };
      break;
    }
    default:
  }
  return generate(d, g);
}
/** Begleitung an/aus (Layer, Akkorde, Bass) – die Melodie bleibt */
export function setPart(d0, part, on) {
  const d = T.sanitize(clone(d0)), g = cleanGen(d0.gen || defaultGen(), d.bars), P = moodById(g.mood);
  g[part] = !!on;
  const chords = g.chords || chordPlan(P, g, d.bars);
  setAccomp(d, g, P, ctxsFor(d, chords));
  g.chords = chords; d.gen = g;
  return d;
}
/** Volle Begleitung für das Live-Set (Layer und Akkorde immer dabei), Melodie bleibt */
export function fullAccomp(d0) {
  const d = T.sanitize(clone(d0)), g = cleanGen(d0.gen, d.bars), P = moodById(g.mood);
  const chords = g.chords || chordPlan(P, g, d.bars);
  setAccomp(d, { ...g, layer: true, stab: true }, P, ctxsFor(d, chords), true);
  d.gen = { ...g, chords };
  return d;
}
/** Takt sperren / entsperren */
export function toggleLock(d0, b) {
  const d = clone(d0), g = cleanGen(d.gen || defaultGen(), d.bars);
  g.locks = g.locks.includes(b) ? g.locks.filter((x) => x !== b) : [...g.locks, b].sort((x, y) => x - y);
  if (!g.chords) g.chords = chordPlan(moodById(g.mood), g, d.bars);
  d.gen = g;
  return d;
}
/** Einen Takt neu würfeln: passt an den Takt davor und danach an. Der Takt wird danach gesperrt. */
export function rerollBar(d0, b, seed = 1) {
  const d = T.sanitize(clone(d0)), g = cleanGen(d0.gen || defaultGen(), d.bars), P = moodById(g.mood), R = rng(seed * 3571 + b * 101 + 7);
  const chords = g.chords || chordPlan(P, g, d.bars), ctxs = ctxsFor(d, chords), L = d.tracks.lead;
  const before = L.notes.filter((n) => n.s < b * SPB), after = L.notes.filter((n) => n.s >= (b + 1) * SPB);
  const cur = T.barNotes(L, b);
  const dens = (P.d0 - 0.5) * 2 + g.dens * 1.1;
  let rh;
  if (!cur.length || R() < 0.5) rh = genBar(R, P, dens, false, g.dens);
  else { const a = Array(SPB).fill('.'); for (const n of cur) { const o = n.s - b * SPB; a[o] = 'x'; for (let k = 1; k < n.l && o + k < SPB; k++) a[o + k] = '-'; } rh = a.join(''); }
  const slots = mkSlots(rh, b, [ctxs[b]], 1);
  const center = T.tonicOf(d.root) + P.reg + g.reg * 4, prev = before.length ? before[before.length - 1].m : null;
  const nxt = after.length ? after[0].m : (L.notes[0]?.m ?? null);
  if (nxt != null && slots.length) { slots[slots.length - 1].near = nxt; slots[slots.length - 1].nearW = 0.35; }
  const o = { ...theory(d, P), span: P.span, center, lo: center - Math.round(P.span / 2) - 2, hi: center + Math.round(P.span / 2) + 2, contour: wpick(R, entries(P.contours)), pedal: center + (g.flip ? -7 : 5), start: prev, flip: g.flip };
  const ms = solvePhrase(R, slots, P, o, 5);
  const ns = polish(slots.map((x, i) => ({ s: x.s, l: x.l, m: ms[i], v: 0.8, sl: false, fx: 0, first: i === 0 })), ctxs, P, R);
  T.replaceBars(L, [b], ns.map((n) => T.cleanNote(n, d.bars * SPB)));
  if (g.layer) T.replaceBars(d.tracks.konter, [b], T.fixOverlaps(layerNotes(T.barNotes(L, b), ctxs, P.layer.style), false));
  if (!g.locks.includes(b)) g.locks = [...g.locks, b].sort((x, y) => x - y);
  g.chords = chords; d.gen = g;
  return d;
}
/** Kurzbeschreibung für die Anzeige */
export function describe(d) {
  if (!d.gen) return '';
  const P = moodById(d.gen.mood), ch = chordNames(d), uniq = ch.filter((c, i) => !i || c !== ch[i - 1]);
  return `${P.name} · ${uniq.slice(0, 6).join(' – ')}${uniq.length > 6 ? ' …' : ''}`;
}

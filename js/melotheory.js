// melotheory.js — Musiktheorie für den Melo-Builder, damit man ohne Theorie bauen kann:
// Tonleitern mit Stimmung, Akkordfolgen nach Mood, Hardtekk-Richtungen (Fasching, Emotional, Hart & Rave),
// Rhythmus-Vorlagen, Motiv-Werkzeuge, Kontur → Noten, Ideen, Begleitung (Stabs, Bass, Arp), Prüfung, MIDI.
// Reine Logik ohne DOM.

export const SPB = 16; // Schritte (16tel) pro Takt
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
export const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const pcName = (m) => NOTE_NAMES[((m % 12) + 12) % 12];
const mod = (a, n) => ((a % n) + n) % n;
export const BARS = [1, 2, 4, 8];

// ---------------------------------------------------------------- Tonleitern
export const SCALES = [
  { id: 'dur', short: 'Dur', name: 'Dur', mood: 'fröhlich, Party, Fasching', iv: [0, 2, 4, 5, 7, 9, 11], minor: false },
  { id: 'mixo', short: 'Mixo', name: 'Mixolydisch', mood: 'frech, ausgelassen', iv: [0, 2, 4, 5, 7, 9, 10], minor: false },
  { id: 'moll', short: 'Moll', name: 'Moll', mood: 'traurig, emotional, Tekk', iv: [0, 2, 3, 5, 7, 8, 10], minor: true },
  { id: 'harm', short: 'Harm. Moll', name: 'Harmonisch Moll', mood: 'dramatisch, Gänsehaut', iv: [0, 2, 3, 5, 7, 8, 11], minor: true },
  { id: 'dor', short: 'Dorisch', name: 'Dorisch', mood: 'cool, treibend', iv: [0, 2, 3, 5, 7, 9, 10], minor: true },
  { id: 'phryg', short: 'Phryg.', name: 'Phrygisch', mood: 'düster, böse', iv: [0, 1, 3, 5, 7, 8, 10], minor: true },
  { id: 'hexe', short: 'Hexe', name: 'Hexenkessel', mood: 'schräg, orientalisch', iv: [0, 1, 4, 5, 7, 8, 10], minor: true },
  { id: 'pdur', short: 'Penta Dur', name: 'Pentatonik Dur', mood: 'simpel, passt immer', iv: [0, 2, 4, 7, 9], minor: false, parent: 'dur' },
  { id: 'pmoll', short: 'Penta Moll', name: 'Pentatonik Moll', mood: 'simpel, hart', iv: [0, 3, 5, 7, 10], minor: true, parent: 'moll' },
];
export const scaleById = (id) => SCALES.find((s) => s.id === id) || SCALES[0];
/** Tonleiter, aus der die Akkorde kommen (Pentatonik → Dur/Moll) */
const harmScale = (sc) => (sc.parent ? scaleById(sc.parent) : sc);
/** Grundton-Lage der Melodie: zwischen A3 und G#4 */
export const baseOf = (root) => 57 + mod(root - 9, 12);
/** Skalenstufe k (beliebig, auch negativ) → MIDI */
export function degToMidi(k, root, scale, base = baseOf(root)) {
  const iv = scaleById(scale).iv, n = iv.length;
  return base + iv[mod(k, n)] + 12 * Math.floor(k / n);
}
/** MIDI → nächste Skalenstufe { k, off (chromatische Abweichung) } */
export function midiToDeg(m, root, scale, base = baseOf(root)) {
  const iv = scaleById(scale).iv, n = iv.length, rel = m - base, o = Math.floor(rel / 12), pc = mod(rel, 12);
  let best = 0, bd = 99;
  for (let i = 0; i <= n; i++) { const v = i < n ? iv[i] : 12, dd = Math.abs(pc - v); if (dd < bd) { bd = dd; best = i; } }
  const k = o * n + best;
  return { k, off: m - degToMidi(k, root, scale, base) };
}
export const inScale = (m, root, scale) => scaleById(scale).iv.includes(mod(m - root, 12));
/** Alle Töne der Tonleiter (oder alle Halbtöne) im Bereich, von hoch nach tief */
export function rowsFor(root, scale, lo, hi, chromatic = false) {
  const out = [];
  for (let m = hi; m >= lo; m--) if (chromatic || inScale(m, root, scale)) out.push(m);
  return out;
}

// ---------------------------------------------------------------- Akkorde
/** Dreiklang auf Stufe deg (0–6) der Harmonie-Tonleiter: MIDI-Töne ab Grundton der Melodie-Lage */
export function chordMidi(deg, root, scale) {
  const hs = harmScale(scaleById(scale)), base = baseOf(root);
  return [0, 2, 4].map((x) => degToMidi(deg + x, root, hs.id, base));
}
export function chordName(deg, root, scale) {
  const [a, b, c] = chordMidi(deg, root, scale), t = b - a, f = c - a;
  const q = t === 4 && f === 7 ? '' : t === 3 && f === 7 ? 'm' : t === 3 && f === 6 ? '°' : t === 4 && f === 8 ? '+' : 'sus';
  return pcName(a) + q;
}
export const chordPcs = (deg, root, scale) => new Set(chordMidi(deg, root, scale).map((m) => mod(m, 12)));
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
export function chordRoman(deg, root, scale) { const n = chordName(deg, root, scale); const r = ROMAN[mod(deg, 7)]; return /m|°/.test(n.slice(1)) ? r.toLowerCase() : r; }
/** Farben für Akkordstufen (gleiche Stufe = gleiche Farbe) */
export const CHORD_COLORS = ['#ff9f0a', '#64d2ff', '#bf5af2', '#30d158', '#ff375f', '#ffd60a', '#5e5ce6'];

export const PROGS = [
  // Dur
  { id: 'kirmes', name: 'Kirmes', desc: 'Hin und her wie auf dem Rummel', deg: [0, 4, 0, 4], major: true },
  { id: 'schlager', name: 'Schlager', desc: 'Der Mitklatsch-Klassiker', deg: [0, 3, 4, 0], major: true },
  { id: 'mitsing', name: 'Mitsing-Hymne', desc: 'Alle Hände hoch', deg: [0, 4, 5, 3], major: true },
  { id: 'party', name: 'Party-Anlauf', desc: 'Läuft auf die Eins zu', deg: [3, 4, 0, 0], major: true },
  { id: 'traum', name: 'Traumschiff', desc: 'Weich und groß', deg: [0, 5, 3, 4], major: true },
  { id: 'euphorie', name: 'Euphorie', desc: 'Gänsehaut in Dur', deg: [5, 3, 0, 4], major: true },
  { id: 'frech', name: 'Frech', desc: 'Mit einem Schuss Schräg', deg: [0, 6, 3, 0], major: true },
  // Moll
  { id: 'klassiker', name: 'Tekk-Klassiker', desc: 'Die Folge für Tekk-Melos', deg: [0, 5, 2, 6], major: false },
  { id: 'emo', name: 'Emotional', desc: 'Traurig schön', deg: [0, 6, 5, 6], major: false },
  { id: 'drama', name: 'Drama', desc: 'Spannung und Auflösung', deg: [0, 3, 4, 0], major: false },
  { id: 'duester', name: 'Düster', desc: 'Dunkel und schwer', deg: [0, 5, 3, 4], major: false },
  { id: 'epos', name: 'Epos', desc: 'Groß und erhaben', deg: [5, 6, 0, 0], major: false },
  { id: 'pendel', name: 'Pendel', desc: 'Zwei Akkorde im Wechsel', deg: [0, 6, 0, 6], major: false },
  { id: 'boese', name: 'Böse', desc: 'Halbton-Reibung', deg: [0, 1, 0, 1], major: false },
  // beide
  { id: 'ein', name: 'Ein Akkord', desc: 'Stur auf dem Grundton – Melodie macht alles', deg: [0, 0, 0, 0] },
];
export const progById = (id) => PROGS.find((p) => p.id === id) || PROGS[0];
export const progsFor = (scale) => { const mn = scaleById(scale).minor; return PROGS.filter((p) => p.major === undefined || p.major === !mn); };
/** Akkordfolge (4 Akkorde) auf n Takte verteilen */
export function spreadProg(deg, bars) {
  if (bars >= deg.length) return Array.from({ length: bars }, (_, b) => deg[Math.floor((b * deg.length) / bars)]);
  return deg.slice(0, bars);
}

// ---------------------------------------------------------------- Rhythmus-Vorlagen (16tel-Raster, pro Takt)
const every = (d, l) => Array.from({ length: SPB / d }, (_, i) => [i * d, l]);
export const RHYTHMS = [
  { id: 'huepfer', name: 'Hüpfer 3-3-2', desc: 'Der Tekk-Klassiker', p: [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]] },
  { id: 'achtel', name: 'Achtel', desc: 'Gleichmäßig durch', p: every(2, 2) },
  { id: 'offbeat', name: 'Offbeat', desc: 'Zwischen die Kicks', p: [[2, 2], [6, 2], [10, 2], [14, 2]] },
  { id: 'viertel', name: 'Viertel', desc: 'Mit der Kick', p: every(4, 3) },
  { id: 'galopp', name: 'Galopp', desc: 'Ta-ta-taa', p: [[0, 1], [1, 1], [2, 2], [4, 1], [5, 1], [6, 2], [8, 1], [9, 1], [10, 2], [12, 1], [13, 1], [14, 2]] },
  { id: 'humpta', name: 'Humpta', desc: 'Kirmes-Polka', p: [[0, 2], [2, 1], [4, 2], [6, 1], [8, 2], [10, 1], [12, 2], [14, 1]] },
  { id: 'marsch', name: 'Marsch', desc: 'Tamm ta-tamm', p: [[0, 3], [3, 1], [4, 4], [8, 3], [11, 1], [12, 4]] },
  { id: 'stab', name: 'Stöße', desc: 'Kurz und hart', p: [[0, 1], [3, 1], [6, 1], [10, 1], [12, 1]] },
  { id: 'synkope', name: 'Synkope', desc: 'Gegen den Takt', p: [[0, 2], [3, 3], [6, 2], [10, 3], [13, 3]] },
  { id: 'lauf', name: '16tel-Lauf', desc: 'Schnell durchgehend', p: every(1, 1) },
  { id: 'ruf', name: 'Ruf', desc: 'Vorne Melodie, hinten Luft', p: [[0, 2], [2, 2], [4, 2], [6, 4]] },
  { id: 'auftakt', name: 'Anlauf', desc: 'Läuft auf die nächste Eins zu', p: [[8, 3], [11, 1], [12, 1], [13, 1], [14, 1], [15, 1]] },
  { id: 'lang', name: 'Lange Töne', desc: 'Zwei halbe Noten', p: [[0, 8], [8, 8]] },
  { id: 'ganz', name: 'Ein Ton', desc: 'Ganzer Takt', p: [[0, 16]] },
];
export const rhythmById = (id) => RHYTHMS.find((r) => r.id === id) || RHYTHMS[0];

// ---------------------------------------------------------------- Begleit-Muster
export const STAB_PATS = [
  { id: 'offbeat', name: 'Offbeat', p: [[2, 2], [6, 2], [10, 2], [14, 2]] },
  { id: 'huepfer', name: 'Hüpfer', p: [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]] },
  { id: 'humpta', name: 'Humpta', p: [[2, 1], [6, 1], [10, 1], [14, 1]] },
  { id: 'stoss', name: 'Stöße', p: [[0, 1], [3, 1], [6, 1], [10, 1], [12, 1]] },
  { id: 'achtel', name: 'Pumpen', p: every(2, 1) },
  { id: 'halbe', name: 'Halbe', p: [[0, 8], [8, 8]] },
  { id: 'liegend', name: 'Liegend', p: [[0, 16]] },
];
export const BASS_PATS = [
  { id: 'offbeat', name: 'Offbeat', p: [[2, 2, 0], [6, 2, 0], [10, 2, 0], [14, 2, 0]] },
  { id: 'rolling', name: 'Rollend', p: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15].map((s) => [s, 1, 0]) },
  { id: 'galopp', name: 'Galopp', p: [2, 3, 6, 7, 10, 11, 14, 15].map((s) => [s, 1, 0]) },
  { id: 'oktave', name: 'Oktav-Hüpfer', p: [[2, 2, 0], [6, 2, 12], [10, 2, 0], [14, 2, 12]] },
  { id: 'humpta', name: 'Humpta (Tuba)', p: [[0, 2, 0], [4, 2, 7], [8, 2, 0], [12, 2, 7]] },
  { id: 'treibend', name: 'Treibend', p: every(2, 2).map(([s, l]) => [s, l, 0]) },
  { id: 'lang', name: 'Liegend', p: [[0, 16, 0]] },
];
export const ARP_PATS = [
  { id: 'hoch', name: 'Hoch' }, { id: 'runter', name: 'Runter' }, { id: 'hochrunter', name: 'Hoch & runter' },
  { id: 'pendel', name: 'Pendel' }, { id: 'zufall', name: 'Zufall' },
];
export const REG = [['tief', 'Tief', -12], ['mittel', 'Mittel', 0], ['hoch', 'Hoch', 12]];
export const STAB_SHAPES = [['drei', 'Dreiklang'], ['power', 'Power (Quinte)'], ['voll', 'Voll (mit Oktave)']];

// ---------------------------------------------------------------- Richtungen & Moods
// idea: Parameter für Ideen (Sprünge, Wiederholung, Akkordtöne, Umfang, Triller, Slides, Bends)
const ST = (id, grp, name, desc, o) => ({ id, grp, name, desc, ...o });
export const STYLES = [
  // Fasching
  ST('fasching', 'fasching', 'Fasching', 'Das volle Programm: Dur, hüpfende Sprünge, Quietsch-Lead – ausgelassen bis zum Anschlag', { bpm: 172, scale: 'dur', prog: 'kirmes', rhythms: ['huepfer', 'galopp', 'achtel'], lead: 'quietsch', stab: { on: true, inst: 'kirmesorgel', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: false, inst: 'arpchip', pat: 'hoch', rate: 1 }, idea: { jump: 0.45, rep: 0.35, chord: 0.7, range: 14, trill: 0.1, slide: 0.08, bend: 0.12, oct: 0.15 } }),
  ST('eskalation', 'fasching', 'Fasching-Eskalation', 'Völlig drüber: schnelle Läufe, Triller, Sirenen-Lead, alles hüpft', { bpm: 185, scale: 'mixo', prog: 'party', rhythms: ['lauf', 'galopp', 'huepfer'], lead: 'sirene', stab: { on: true, inst: 'ravestabdreck', pat: 'stoss', shape: 'power' }, bass: { on: true, inst: 'tekkbass', pat: 'rolling' }, arp: { on: true, inst: 'arpchip', pat: 'hochrunter', rate: 1 }, idea: { jump: 0.5, rep: 0.2, chord: 0.55, range: 17, trill: 0.25, slide: 0.15, bend: 0.2, oct: 0.25 } }),
  ST('polka', 'fasching', 'Kirmes-Polka', 'Humpta auf dem Rummel: Akkordeon, Tuba und Blech-Stabs', { bpm: 165, scale: 'dur', prog: 'schlager', rhythms: ['humpta', 'marsch', 'achtel'], lead: 'akkordeon', stab: { on: true, inst: 'blechstab', pat: 'humpta', shape: 'drei' }, bass: { on: true, inst: 'tuba', pat: 'humpta' }, arp: { on: false, inst: 'glockenspiel', pat: 'hoch', rate: 2 }, idea: { jump: 0.3, rep: 0.4, chord: 0.8, range: 12, trill: 0.05, slide: 0, bend: 0, oct: 0 } }),
  ST('mitsing', 'fasching', 'Schlager-Fasching', 'Zum Mitgrölen: einfache Hook, große Dur-Akkorde, Kirmes-Orgel', { bpm: 170, scale: 'dur', prog: 'mitsing', rhythms: ['marsch', 'achtel', 'ruf'], lead: 'kirmesorgel', stab: { on: true, inst: 'supersawstab', pat: 'offbeat', shape: 'voll' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: false, inst: 'arppluck', pat: 'hoch', rate: 1 }, idea: { jump: 0.25, rep: 0.5, chord: 0.85, range: 10, trill: 0, slide: 0.05, bend: 0.05, oct: 0 } }),
  ST('troete', 'fasching', 'Tröten-Fasching', 'Partytröten und Hupen – frech in Mixolydisch', { bpm: 175, scale: 'mixo', prog: 'frech', rhythms: ['stab', 'huepfer', 'synkope'], lead: 'troete', stab: { on: false, inst: 'blechstab', pat: 'stoss', shape: 'drei' }, bass: { on: true, inst: 'gummibass', pat: 'offbeat' }, arp: { on: false, inst: 'arpchip', pat: 'hoch', rate: 1 }, idea: { jump: 0.35, rep: 0.45, chord: 0.7, range: 12, trill: 0.05, slide: 0.1, bend: 0.25, oct: 0.1 } }),
  ST('mickey', 'fasching', 'Quietsch-Stimmen', 'Hohe Mickey-Stimmen, Galopp und viele Sprünge', { bpm: 178, scale: 'dur', prog: 'party', rhythms: ['galopp', 'huepfer', 'lauf'], lead: 'mickey', stab: { on: true, inst: 'orgelstab', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'offbeatbass', pat: 'oktave' }, arp: { on: false, inst: 'arpglas', pat: 'hoch', rate: 1 }, idea: { jump: 0.55, rep: 0.3, chord: 0.65, range: 15, trill: 0.1, slide: 0.1, bend: 0.2, oct: 0.3 } }),
  ST('hexen', 'fasching', 'Hexenkessel', 'Schräg und orientalisch, Kazoo und Halbton-Reibung', { bpm: 180, scale: 'hexe', prog: 'boese', rhythms: ['synkope', 'lauf', 'huepfer'], lead: 'kazoo', stab: { on: false, inst: 'ravestab', pat: 'stoss', shape: 'power' }, bass: { on: true, inst: 'brummbass', pat: 'rolling' }, arp: { on: true, inst: 'arpsaw', pat: 'zufall', rate: 1 }, idea: { jump: 0.3, rep: 0.3, chord: 0.5, range: 12, trill: 0.2, slide: 0.2, bend: 0.15, oct: 0.05 } }),
  ST('blaskapelle', 'fasching', 'Blaskapellen-Tekk', 'Trompete, Posaune und Marsch – Festzelt auf 160', { bpm: 160, scale: 'dur', prog: 'schlager', rhythms: ['marsch', 'humpta', 'viertel'], lead: 'blaskap', stab: { on: true, inst: 'blechstab', pat: 'humpta', shape: 'drei' }, bass: { on: true, inst: 'tuba', pat: 'humpta' }, arp: { on: false, inst: 'glockenspiel', pat: 'hoch', rate: 2 }, idea: { jump: 0.3, rep: 0.4, chord: 0.85, range: 12, trill: 0.05, slide: 0.05, bend: 0.05, oct: 0 } }),
  ST('chip', 'fasching', '8-Bit-Kirmes', 'Spielkonsole auf dem Rummel: Chip-Lead und schnelle Arps', { bpm: 176, scale: 'dur', prog: 'euphorie', rhythms: ['lauf', 'galopp', 'achtel'], lead: 'kirmeschip', stab: { on: false, inst: 'synthstab', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'synthbass', pat: 'oktave' }, arp: { on: true, inst: 'arpchip', pat: 'hoch', rate: 1 }, idea: { jump: 0.4, rep: 0.3, chord: 0.7, range: 15, trill: 0.15, slide: 0, bend: 0, oct: 0.2 } }),
  // Emotional
  ST('emotional', 'emo', 'Emotional', 'Moll, getragen, Gänsehaut-Pluck über Streichern', { bpm: 160, scale: 'moll', prog: 'emo', rhythms: ['achtel', 'lang', 'synkope'], lead: 'emopluck', stab: { on: true, inst: 'streicher', pat: 'liegend', shape: 'drei' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: true, inst: 'arpglas', pat: 'hoch', rate: 1 }, idea: { jump: 0.25, rep: 0.35, chord: 0.8, range: 12, trill: 0, slide: 0.05, bend: 0, oct: 0 } }),
  ST('melancholie', 'emo', 'Melancholie', 'Langsame Klaviertöne, viel Raum, traurig schön', { bpm: 150, scale: 'moll', prog: 'klassiker', rhythms: ['lang', 'ruf', 'achtel'], lead: 'klavier', stab: { on: true, inst: 'warmpad', pat: 'liegend', shape: 'drei' }, bass: { on: true, inst: 'sub', pat: 'offbeat' }, arp: { on: false, inst: 'spieluhr', pat: 'hoch', rate: 2 }, idea: { jump: 0.2, rep: 0.3, chord: 0.85, range: 12, trill: 0, slide: 0, bend: 0, oct: 0 } }),
  ST('gaensehaut', 'emo', 'Gänsehaut', 'Harmonisch Moll: dramatische Supersaw-Hymne', { bpm: 165, scale: 'harm', prog: 'drama', rhythms: ['achtel', 'marsch', 'lang'], lead: 'hardbreit', stab: { on: true, inst: 'supersawstab', pat: 'halbe', shape: 'voll' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: true, inst: 'arppluck', pat: 'hochrunter', rate: 1 }, idea: { jump: 0.3, rep: 0.35, chord: 0.8, range: 14, trill: 0.05, slide: 0.05, bend: 0, oct: 0.05 } }),
  ST('hymne', 'emo', 'Hymne', 'Euphorisch in Dur: Hände hoch, große Supersaw', { bpm: 170, scale: 'dur', prog: 'euphorie', rhythms: ['achtel', 'huepfer', 'lang'], lead: 'hardlead', stab: { on: true, inst: 'supersawstab', pat: 'offbeat', shape: 'voll' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: true, inst: 'arppluck', pat: 'hoch', rate: 1 }, idea: { jump: 0.3, rep: 0.4, chord: 0.8, range: 14, trill: 0, slide: 0.05, bend: 0, oct: 0.05 } }),
  ST('sehnsucht', 'emo', 'Sehnsucht', 'Dorisch, Flöte und Pfeife – wehmütig, aber tanzbar', { bpm: 168, scale: 'dor', prog: 'pendel', rhythms: ['synkope', 'achtel', 'lang'], lead: 'floete', stab: { on: true, inst: 'glaspad', pat: 'liegend', shape: 'drei' }, bass: { on: true, inst: 'offbeatbass', pat: 'offbeat' }, arp: { on: false, inst: 'kalimba', pat: 'hoch', rate: 2 }, idea: { jump: 0.25, rep: 0.3, chord: 0.75, range: 12, trill: 0.1, slide: 0.1, bend: 0.05, oct: 0 } }),
  // Hart & Rave
  ST('oldschool', 'hart', 'Oldschool-Tekk', 'Moll, Rave-Stabs, wenige harte Töne – wie früher', { bpm: 175, scale: 'moll', prog: 'klassiker', rhythms: ['stab', 'huepfer', 'offbeat'], lead: 'ravestab', stab: { on: false, inst: 'ravestab', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'tekkbass', pat: 'offbeat' }, arp: { on: false, inst: 'arpsaw', pat: 'hoch', rate: 1 }, idea: { jump: 0.2, rep: 0.55, chord: 0.85, range: 8, trill: 0, slide: 0, bend: 0, oct: 0.05 } }),
  ST('acid', 'hart', 'Acid-Tekk', 'Quietschender Acid-Lauf mit Slides auf einem Akkord', { bpm: 170, scale: 'moll', prog: 'ein', rhythms: ['lauf', 'galopp', 'synkope'], lead: 'acid', stab: { on: false, inst: 'ravestab', pat: 'offbeat', shape: 'power' }, bass: { on: true, inst: 'sub', pat: 'offbeat' }, arp: { on: false, inst: 'arpsaw', pat: 'hoch', rate: 1 }, idea: { jump: 0.35, rep: 0.35, chord: 0.5, range: 12, trill: 0, slide: 0.35, bend: 0, oct: 0.2 } }),
  ST('hoover', 'hart', 'Hoover-Wahn', 'Jaulende Hoover, harmonisch Moll, lange Töne', { bpm: 180, scale: 'harm', prog: 'duester', rhythms: ['lang', 'marsch', 'ruf'], lead: 'hoover', stab: { on: false, inst: 'hooverstab', pat: 'offbeat', shape: 'power' }, bass: { on: true, inst: 'reese', pat: 'offbeat' }, arp: { on: false, inst: 'arpsaw', pat: 'hoch', rate: 1 }, idea: { jump: 0.25, rep: 0.4, chord: 0.8, range: 10, trill: 0, slide: 0.25, bend: 0.05, oct: 0 } }),
  ST('boese', 'hart', 'Düster & Böse', 'Phrygisch, Screech-Lead, Halbton-Reibung', { bpm: 185, scale: 'phryg', prog: 'boese', rhythms: ['synkope', 'stab', 'lauf'], lead: 'screech', stab: { on: true, inst: 'detunestab', pat: 'stoss', shape: 'power' }, bass: { on: true, inst: 'brummbass', pat: 'rolling' }, arp: { on: false, inst: 'arpsaw', pat: 'zufall', rate: 1 }, idea: { jump: 0.3, rep: 0.45, chord: 0.6, range: 10, trill: 0.05, slide: 0.15, bend: 0.1, oct: 0.1 } }),
  ST('pfeife', 'hart', 'Pfeif-Tekk', 'Die Tekk-Pfeife im Hüpfer-Rhythmus', { bpm: 178, scale: 'moll', prog: 'klassiker', rhythms: ['huepfer', 'galopp', 'offbeat'], lead: 'tekkpfeife', stab: { on: false, inst: 'ravestab', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'tekkbass', pat: 'offbeat' }, arp: { on: false, inst: 'arppluck', pat: 'hoch', rate: 1 }, idea: { jump: 0.35, rep: 0.45, chord: 0.75, range: 12, trill: 0.1, slide: 0.15, bend: 0.05, oct: 0.15 } }),
  ST('gabba', 'hart', 'Gabba-Wand', 'Brutal verzerrt, schnell, Power-Akkorde', { bpm: 195, scale: 'moll', prog: 'pendel', rhythms: ['achtel', 'stab', 'lauf'], lead: 'gabba', stab: { on: true, inst: 'ravestabdreck', pat: 'achtel', shape: 'power' }, bass: { on: false, inst: 'brummbass', pat: 'offbeat' }, arp: { on: false, inst: 'arpsaw', pat: 'hoch', rate: 1 }, idea: { jump: 0.2, rep: 0.55, chord: 0.8, range: 8, trill: 0, slide: 0, bend: 0, oct: 0.1 } }),
  ST('rollend', 'hart', 'Rollender Tekk', 'Dorisch, rollender Bass, Galopp-Melo', { bpm: 172, scale: 'dor', prog: 'pendel', rhythms: ['galopp', 'synkope', 'huepfer'], lead: 'pulslead', stab: { on: false, inst: 'synthstab', pat: 'offbeat', shape: 'drei' }, bass: { on: true, inst: 'rollingbass', pat: 'rolling' }, arp: { on: true, inst: 'arpsaw', pat: 'pendel', rate: 1 }, idea: { jump: 0.3, rep: 0.4, chord: 0.7, range: 12, trill: 0.05, slide: 0.1, bend: 0.05, oct: 0.1 } }),
];
export const STYLE_GROUPS = [['fasching', 'Fasching', 'Ausgelassen, schrill, Kirmes – der Ausnahmezustand'], ['emo', 'Emotional', 'Gänsehaut, traurig schön, Hymnen'], ['hart', 'Hart & Rave', 'Oldschool, Acid, Hoover, Gabba']];
export const styleById = (id) => STYLES.find((s) => s.id === id) || STYLES[0];

// ---------------------------------------------------------------- Entwurf
export const defaultTweaks = () => ({ oct: 0, bright: 0.5, len: 0.5, drive: 0.5, echo: 0.5, rev: 0.5 });
export function defaultDesign() {
  const d = {
    v: 1, name: '', style: 'fasching', bpm: 172, root: 0, scale: 'dur', bars: 4, prog: 'kirmes', chords: [0, 4, 0, 4],
    chromatic: false, kick: { on: true, own: true, hat: true, vol: 0.7 },
    lead: { inst: 'quietsch', vol: 0.9, tw: defaultTweaks(), notes: [] },
    stab: { on: true, inst: 'kirmesorgel', pat: 'offbeat', shape: 'drei', reg: 'mittel', vol: 0.55, tw: defaultTweaks() },
    bass: { on: true, inst: 'offbeatbass', pat: 'offbeat', vol: 0.7, tw: defaultTweaks() },
    arp: { on: false, inst: 'arpchip', pat: 'hoch', rate: 1, span: 1, reg: 'mittel', vol: 0.45, tw: defaultTweaks() },
  };
  return d;
}
const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
function cleanTw(t) { const D = defaultTweaks(), o = {}; for (const k of Object.keys(D)) o[k] = k === 'oct' ? Math.round(num(t?.[k], -2, 2, 0)) : num(t?.[k], 0, 1, D[k]); return o; }
export function sanitize(d0, instIds = null) {
  const D = defaultDesign(), d = { ...D, ...(d0 && typeof d0 === 'object' ? d0 : {}) };
  const ok = (id, def) => (typeof id === 'string' && (!instIds || instIds.includes(id)) ? id : def);
  d.style = styleById(d.style).id; d.bpm = Math.round(num(d.bpm, 100, 220, 172)); d.root = mod(Math.round(num(d.root, 0, 11, 0)), 12);
  d.scale = scaleById(d.scale).id; d.bars = pick(+d.bars, BARS, 4); d.prog = typeof d.prog === 'string' ? d.prog : 'kirmes';
  d.name = String(d.name || '').slice(0, 16); d.chromatic = !!d.chromatic;
  const ch = Array.isArray(d.chords) ? d.chords : [];
  d.chords = Array.from({ length: d.bars }, (_, i) => mod(Math.round(num(ch[i], 0, 6, 0)), 7));
  d.kick = { ...D.kick, ...(d.kick || {}) }; d.kick.on = !!d.kick.on; d.kick.own = !!d.kick.own; d.kick.hat = !!d.kick.hat; d.kick.vol = num(d.kick.vol, 0, 1, 0.7);
  const L = { ...D.lead, ...(d.lead || {}) };
  L.inst = ok(L.inst, D.lead.inst); L.vol = num(L.vol, 0, 1, 0.9); L.tw = cleanTw(L.tw);
  const max = d.bars * SPB;
  L.notes = (Array.isArray(L.notes) ? L.notes : []).filter((n) => n && Number.isFinite(+n.s) && Number.isFinite(+n.m)).map(cleanNote).filter((n) => n.s < max).map((n) => ({ ...n, l: Math.min(n.l, max - n.s) }));
  L.notes.sort((a, b) => a.s - b.s || b.m - a.m);
  d.lead = L;
  const S = { ...D.stab, ...(d.stab || {}) }; S.on = !!S.on; S.inst = ok(S.inst, D.stab.inst); S.pat = pick(S.pat, STAB_PATS.map((p) => p.id), 'offbeat'); S.shape = pick(S.shape, STAB_SHAPES.map((p) => p[0]), 'drei'); S.reg = pick(S.reg, REG.map((r) => r[0]), 'mittel'); S.vol = num(S.vol, 0, 1, 0.55); S.tw = cleanTw(S.tw); d.stab = S;
  const B = { ...D.bass, ...(d.bass || {}) }; B.on = !!B.on; B.inst = ok(B.inst, D.bass.inst); B.pat = pick(B.pat, BASS_PATS.map((p) => p.id), 'offbeat'); B.vol = num(B.vol, 0, 1, 0.7); B.tw = cleanTw(B.tw); d.bass = B;
  const A = { ...D.arp, ...(d.arp || {}) }; A.on = !!A.on; A.inst = ok(A.inst, D.arp.inst); A.pat = pick(A.pat, ARP_PATS.map((p) => p.id), 'hoch'); A.rate = pick(+A.rate, [1, 2], 1); A.span = pick(+A.span, [1, 2], 1); A.reg = pick(A.reg, REG.map((r) => r[0]), 'mittel'); A.vol = num(A.vol, 0, 1, 0.45); A.tw = cleanTw(A.tw); d.arp = A;
  return d;
}
/** Note: s Start (16tel), l Länge, m MIDI, v Anschlag 0,3–1, sl Slide in die nächste, fx 0 – / 1 Hochziehen / 2 Abfallen / 3 Triller / 4 Hüpfer */
export function cleanNote(n) {
  return { s: Math.max(0, Math.round(+n.s)), l: Math.max(1, Math.round(num(n.l, 1, 128, 1))), m: Math.round(num(n.m, 24, 108, 60)), v: num(n.v, 0.3, 1, 0.8), sl: !!n.sl, fx: Math.round(num(n.fx, 0, 4, 0)) };
}
export const FX = [[0, 'Normal'], [1, 'Hochziehen'], [2, 'Abfallen'], [3, 'Triller'], [4, 'Hüpfer']];

/** Stil anwenden: Tempo, Tonleiter, Akkorde, Klänge, Begleitung. Die Melodie bleibt und wird in die neue Tonleiter übertragen. */
export function applyStyle(d0, id) {
  const st = styleById(id), d = sanitize(JSON.parse(JSON.stringify(d0)));
  const notes = remapScale(d.lead.notes, d.root, d.scale, d.root, st.scale);
  d.style = st.id; d.bpm = st.bpm; d.scale = st.scale; d.prog = st.prog; d.chords = spreadProg(progById(st.prog).deg, d.bars);
  d.lead = { ...d.lead, inst: st.lead, notes, tw: defaultTweaks() };
  d.stab = { ...d.stab, ...st.stab, tw: defaultTweaks() }; d.bass = { ...d.bass, ...st.bass, tw: defaultTweaks() }; d.arp = { ...d.arp, ...st.arp, tw: defaultTweaks() };
  return sanitize(d);
}
/** Melodie in eine andere Tonart/Tonleiter übertragen (Stufen bleiben) */
export function remapScale(notes, root0, scale0, root1, scale1) {
  if (root0 === root1 && scale0 === scale1) return notes.map((n) => ({ ...n }));
  const b0 = baseOf(root0), b1 = baseOf(root1);
  const n0 = scaleById(scale0).iv.length, n1 = scaleById(scale1).iv.length;
  return notes.map((n) => {
    const { k, off } = midiToDeg(n.m, root0, scale0, b0);
    const oct = Math.floor(k / n0), deg = mod(k, n0), k1 = oct * n1 + Math.round((deg * n1) / n0);
    return { ...n, m: Math.max(24, Math.min(108, degToMidi(k1, root1, scale1, b1) + off)) };
  });
}
export function setProg(d, id) { d.prog = id; d.chords = spreadProg(progById(id).deg, d.bars); return d; }
export function setBars(d, bars) {
  const old = d.bars;
  d.bars = bars;
  if (bars > old) { // Melodie und Akkorde wiederholen
    const add = [];
    for (let b = old; b < bars; b++) for (const n of d.lead.notes) if (Math.floor(n.s / SPB) === b % old) add.push({ ...n, s: n.s + (b - (b % old)) * SPB });
    d.lead.notes = d.lead.notes.concat(add);
    d.chords = Array.from({ length: bars }, (_, b) => d.chords[b % old]);
  } else {
    d.lead.notes = d.lead.notes.filter((n) => n.s < bars * SPB).map((n) => ({ ...n, l: Math.min(n.l, bars * SPB - n.s) }));
    d.chords = d.chords.slice(0, bars);
  }
  return d;
}

// ---------------------------------------------------------------- Zufall (reproduzierbar)
export function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

// ---------------------------------------------------------------- Werkzeuge auf Takten
const inBar = (n, b) => n.s >= b * SPB && n.s < (b + 1) * SPB;
export const barNotes = (d, b) => d.lead.notes.filter((n) => inBar(n, b));
function replaceBar(d, b, notes) {
  d.lead.notes = d.lead.notes.filter((n) => !inBar(n, b)).concat(notes.map((n) => ({ ...cleanNote(n), l: Math.min(Math.max(1, n.l), (b + 1) * SPB - n.s) })));
  fixOverlaps(d);
  return d;
}
/** Überlappungen in der Melodie kürzen (einstimmig) */
export function fixOverlaps(d) {
  const ns = d.lead.notes.sort((a, b) => a.s - b.s || b.m - a.m), out = [];
  for (const n of ns) {
    const p = out[out.length - 1];
    if (p && p.s === n.s) continue;
    if (p && p.s + p.l > n.s) p.l = n.s - p.s;
    out.push(n);
  }
  d.lead.notes = out;
  return d;
}
export function transposeDia(notes, steps, d) {
  return notes.map((n) => { const { k, off } = midiToDeg(n.m, d.root, d.scale); return { ...n, m: Math.max(24, Math.min(108, degToMidi(k + steps, d.root, d.scale) + off)) }; });
}
/** Takt b (oder alles bei b < 0) umbauen */
export function tool(d0, name, b = -1, arg = 0) {
  const d = JSON.parse(JSON.stringify(d0)), all = b < 0, bars = all ? [...Array(d.bars).keys()] : [b];
  const each = (fn) => { for (const x of bars) replaceBar(d, x, fn(barNotes(d, x), x)); };
  switch (name) {
    case 'up': case 'down': each((ns) => transposeDia(ns, name === 'up' ? 1 : -1, d)); break;
    case 'octup': case 'octdown': each((ns) => ns.map((n) => ({ ...n, m: n.m + (name === 'octup' ? 12 : -12) }))); break;
    case 'mirror': each((ns) => { if (!ns.length) return ns; const k0 = midiToDeg(ns[0].m, d.root, d.scale).k; return ns.map((n) => { const { k, off } = midiToDeg(n.m, d.root, d.scale); return { ...n, m: degToMidi(2 * k0 - k, d.root, d.scale) - off }; }); }); break;
    case 'reverse': each((ns) => { const ps = ns.map((n) => n.m).reverse(); return ns.map((n, i) => ({ ...n, m: ps[i] })); }); break;
    case 'double': each((ns, x) => { const o = x * SPB, half = ns.filter((n) => n.s - o < SPB).map((n) => ({ ...n, s: o + Math.floor((n.s - o) / 2), l: Math.max(1, Math.round(n.l / 2)) })); return half.concat(half.map((n) => ({ ...n, s: n.s + 8 }))); }); break;
    case 'half': each((ns, x) => { const o = x * SPB; return ns.filter((n) => n.s - o < 8).map((n) => ({ ...n, s: o + (n.s - o) * 2, l: n.l * 2 })); }); break;
    case 'clear': each(() => []); break;
    case 'chords': each((ns, x) => ns.map((n) => (n.s % 4 === 0 || n.l >= 4 ? { ...n, m: nearestChordTone(n.m, d, x) } : n))); break;
    case 'end': { // Schluss: letzter Ton auf den Grundton des Akkords
      const x = all ? d.bars - 1 : b, ns = barNotes(d, x);
      if (ns.length) { const last = ns[ns.length - 1]; last.m = nearestChordTone(last.m, d, x, true); replaceBar(d, x, ns); }
      break;
    }
    case 'trill': each((ns) => ns.map((n) => (n.l >= 3 ? { ...n, fx: 3 } : n))); break;
    case 'accent': each((ns) => ns.map((n) => ({ ...n, v: n.s % 4 === 0 ? 1 : 0.7 }))); break;
    case 'rhythm': each((ns, x) => applyRhythm(ns, arg, d, x)); break;
    default:
  }
  return fixOverlaps(d);
}
/** Nächster Akkordton (rootOnly: nur Grundton des Akkords) */
export function nearestChordTone(m, d, bar, rootOnly = false) {
  const deg = d.chords[bar] ?? 0, pcs = rootOnly ? new Set([mod(chordMidi(deg, d.root, d.scale)[0], 12)]) : chordPcs(deg, d.root, d.scale);
  for (let r = 0; r <= 6; r++) { if (pcs.has(mod(m - r, 12))) return m - r; if (pcs.has(mod(m + r, 12))) return m + r; }
  return m;
}
/** Rhythmus auf einen Takt legen – die Tonfolge bleibt (oder Akkordtöne, wenn der Takt leer ist) */
export function applyRhythm(ns, rid, d, bar) {
  const r = rhythmById(rid), o = bar * SPB;
  let ps = ns.map((n) => n.m);
  if (!ps.length) { const c = chordMidi(d.chords[bar] ?? 0, d.root, d.scale); ps = [c[0], c[1], c[2], c[1] + 12 > c[2] + 4 ? c[0] + 12 : c[2]]; }
  return r.p.map(([s, l], i) => ({ s: o + s, l, m: ps[Math.min(ps.length - 1, Math.floor((i * ps.length) / r.p.length))], v: s % 4 === 0 ? 0.9 : 0.75, sl: false, fx: 0 }));
}
/** Takt kopieren – optional den Akkorden folgend (Motiv wandert mit) */
export function copyBar(d0, from, to, follow = true) {
  const d = JSON.parse(JSON.stringify(d0));
  const src = barNotes(d, from), sh = follow ? chordShift(d, from, to) : 0;
  const ns = transposeDia(src, sh, d).map((n) => ({ ...n, s: n.s - from * SPB + to * SPB }));
  return fixOverlaps(replaceBar(d, to, ns));
}
/** Um wie viele Tonleiterstufen sich der Akkord zwischen zwei Takten bewegt (kleinster Weg) */
function chordShift(d, a, b) {
  const n = 7, s = mod((d.chords[b] ?? 0) - (d.chords[a] ?? 0), n);
  const k = s > 3 ? s - n : s;
  const len = scaleById(d.scale).iv.length;
  return Math.round((k * len) / 7);
}
export function fillFrom(d0, from, follow = true) {
  let d = d0;
  for (let b = 0; b < d0.bars; b++) if (b !== from) d = copyBar(d, from, b, follow);
  return d;
}
/** Antwort: Motiv aus Takt „from“ in Takt „to“, Ende verändert (Frage → Antwort) */
export function answer(d0, from, to) {
  const d = copyBar(d0, from, to, true), ns = barNotes(d, to);
  if (ns.length) {
    const last = ns[ns.length - 1], final = to === d.bars - 1;
    last.m = final ? nearestChordTone(last.m, d, to, true) : transposeDia([last], ns.length > 1 ? -1 : 1, d)[0].m;
    if (ns.length > 2) { const pre = ns[ns.length - 2]; pre.m = transposeDia([pre], 1, d)[0].m; }
    replaceBar(d, to, ns);
  }
  return d;
}

// ---------------------------------------------------------------- Kontur → Noten
/** pts: [{ x (Schritt, Kommazahl), y (MIDI, Kommazahl) }] → Noten im Rhythmus, auf Tonleiter (und Akkordtöne auf der Eins) */
export function contourToNotes(d0, pts, rid) {
  const d = JSON.parse(JSON.stringify(d0));
  if (pts.length < 2) return d;
  const xs = pts.map((p) => p.x), x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(d.bars * SPB, Math.max(...xs));
  const yAt = (x) => {
    let a = pts[0], b = pts[pts.length - 1];
    const sorted = pts.slice().sort((p, q) => p.x - q.x);
    for (let i = 0; i < sorted.length - 1; i++) if (sorted[i].x <= x && sorted[i + 1].x >= x) { a = sorted[i]; b = sorted[i + 1]; break; }
    if (x <= sorted[0].x) return sorted[0].y;
    if (x >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;
    return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  };
  const r = rhythmById(rid), fresh = [];
  for (let bar = Math.floor(x0 / SPB); bar <= Math.min(d.bars - 1, Math.floor((x1 - 1e-6) / SPB)); bar++) {
    for (const [s, l] of r.p) {
      const st = bar * SPB + s;
      if (st + l * 0.5 < x0 || st > x1) continue;
      const y = yAt(st + l * 0.3);
      let m = snapScale(y, d);
      if (s % 4 === 0) { const c = nearestChordTone(m, d, bar); if (Math.abs(c - y) <= 2.6) m = c; }
      fresh.push({ s: st, l, m, v: s % 4 === 0 ? 0.9 : 0.75, sl: false, fx: 0 });
    }
  }
  const lo = Math.min(...fresh.map((n) => n.s), Infinity), hi = Math.max(...fresh.map((n) => n.s + n.l), -Infinity);
  d.lead.notes = d.lead.notes.filter((n) => n.s + n.l <= lo || n.s >= hi).concat(fresh);
  return fixOverlaps(d);
}
export function snapScale(y, d) {
  if (d.chromatic) return Math.round(y);
  let best = Math.round(y), bd = 99;
  for (let m = Math.floor(y) - 2; m <= Math.ceil(y) + 2; m++) if (inScale(m, d.root, d.scale) && Math.abs(m - y) < bd) { bd = Math.abs(m - y); best = m; }
  return best;
}

// ---------------------------------------------------------------- Ideen
/** Einen Takt im Sinn des Stils erzeugen */
export function genBar(d, bar, R, o = {}) {
  const st = styleById(d.style), id = st.idea, base = baseOf(d.root);
  const rid = o.rhythm || st.rhythms[Math.floor(R() * st.rhythms.length)];
  const r = rhythmById(rid), deg = d.chords[bar] ?? 0, chord = chordMidi(deg, d.root, d.scale);
  const prev = d.lead.notes.filter((n) => n.s < bar * SPB).pop();
  let cur = prev ? prev.m : chord[Math.floor(R() * 3)] + (R() < 0.3 ? 12 : 0);
  const lo = base - 3, hi = base + id.range + 2, out = [];
  r.p.forEach(([s, l], i) => {
    const strong = s % 4 === 0;
    if (i > 0) {
      if (R() < id.rep) { /* Ton wiederholen */ } else if (R() < id.jump) { cur = transposeDia([{ m: cur }], (R() < 0.5 ? -1 : 1) * (2 + Math.floor(R() * 3)), d)[0].m; } else cur = transposeDia([{ m: cur }], R() < 0.5 ? -1 : 1, d)[0].m;
    }
    if (strong && R() < id.chord) cur = nearestChordTone(cur, d, bar);
    while (cur > hi) cur -= 12;
    while (cur < lo) cur += 12;
    cur = snapScale(cur, { ...d, chromatic: false });
    let m = cur;
    if (!strong && R() < id.oct) m += 12;
    const fx = l >= 3 && R() < id.trill ? 3 : R() < id.bend ? (R() < 0.6 ? 1 : 4) : 0;
    out.push({ s: bar * SPB + s, l, m, v: strong ? 0.9 : 0.72 + R() * 0.12, sl: R() < id.slide, fx });
  });
  if (bar === d.bars - 1 && out.length) out[out.length - 1].m = nearestChordTone(out[out.length - 1].m, d, bar, true);
  return out;
}
/** Drei Vorschläge für einen Takt */
export function ideas(d, bar, seed = 1) {
  const R = rng(seed * 7919 + bar * 31 + 1), out = [];
  const src = [...Array(d.bars).keys()].find((b) => b !== bar && barNotes(d, b).length);
  if (src != null && bar > src) {
    out.push({ name: `Wie Takt ${src + 1}`, desc: 'Motiv wandert mit den Akkorden', d: copyBar(d, src, bar, true) });
    out.push({ name: 'Antwort', desc: `Auf Takt ${src + 1}, anderes Ende`, d: answer(d, src, bar) });
  }
  const st = styleById(d.style);
  let k = 0;
  while (out.length < 3) {
    const rid = st.rhythms[(k + Math.floor(seed)) % st.rhythms.length];
    const dd = JSON.parse(JSON.stringify(d));
    replaceBar(dd, bar, genBar(dd, bar, R, { rhythm: rid }));
    out.push({ name: `Idee: ${rhythmById(rid).name}`, desc: rhythmById(rid).desc, d: fixOverlaps(dd) });
    k++;
  }
  return out.slice(0, 3);
}
/** Startidee für die ganze Melodie: Takt 1 neu, dann Antwort / Wiederholung im Stil */
export function startIdea(d0, seed = 1) {
  let d = JSON.parse(JSON.stringify(d0));
  const R = rng(seed * 104729 + 7);
  d.lead.notes = [];
  replaceBar(d, 0, genBar(d, 0, R));
  if (d.bars >= 2) d = answer(d, 0, 1);
  if (d.bars >= 4) { d = copyBar(d, 0, 2, true); replaceBar(d, 3, genBar(d, 3, R)); d = tool(d, 'end', 3); }
  if (d.bars >= 8) for (let b = 4; b < 8; b++) d = copyBar(d, b - 4, b, false);
  return fixOverlaps(d);
}

// ---------------------------------------------------------------- Begleitung
const regOff = (reg) => (REG.find((r) => r[0] === reg) || REG[1])[2];
/** Akkord-Stabs: Stimmführung möglichst ruhig (Umkehrung nahe am vorigen Akkord) */
export function stabNotes(d) {
  const S = d.stab, pat = (STAB_PATS.find((p) => p.id === S.pat) || STAB_PATS[0]).p, out = [];
  let prevAvg = baseOf(d.root) + 4 + regOff(S.reg);
  for (let b = 0; b < d.bars; b++) {
    const tri = chordMidi(d.chords[b] ?? 0, d.root, d.scale);
    let best = null, bd = 1e9;
    for (let inv = -3; inv <= 3; inv++) {
      const v = tri.map((m, i) => m + 12 * Math.floor((i + inv) / 3)).map((m, i) => (i < mod(inv, 3) ? m + 12 : m)).sort((a, c) => a - c);
      const avg = v.reduce((a, c) => a + c, 0) / 3, dd = Math.abs(avg - prevAvg);
      if (dd < bd) { bd = dd; best = v; }
    }
    prevAvg = best.reduce((a, c) => a + c, 0) / 3;
    let tones = best;
    if (S.shape === 'power') tones = [tri[0], tri[0] + 7, tri[0] + 12].map((m) => m + 12 * Math.round((prevAvg - tri[0] - 7) / 12));
    if (S.shape === 'voll') tones = best.concat([best[0] + 12]);
    for (const [s, l] of pat) for (const m of tones) out.push({ s: b * SPB + s, l, m, v: s % 4 === 0 ? 0.85 : 0.8, sl: false, fx: 0 });
  }
  return out;
}
export function bassNotes(d) {
  const pat = (BASS_PATS.find((p) => p.id === d.bass.pat) || BASS_PATS[0]).p, out = [];
  for (let b = 0; b < d.bars; b++) {
    const r0 = chordMidi(d.chords[b] ?? 0, d.root, d.scale)[0], root = 36 + mod(r0 - 36, 12);
    for (const [s, l, iv] of pat) out.push({ s: b * SPB + s, l, m: root + iv, v: 0.85, sl: false, fx: 0 });
  }
  return out;
}
export function arpNotes(d) {
  const A = d.arp, out = [], R = rng(17);
  for (let b = 0; b < d.bars; b++) {
    const tri = chordMidi(d.chords[b] ?? 0, d.root, d.scale).map((m) => m + 12 + regOff(A.reg));
    let seq = tri.slice();
    for (let o = 1; o < A.span; o++) seq = seq.concat(tri.map((m) => m + 12 * o));
    seq.push(tri[0] + 12 * A.span);
    if (A.pat === 'runter') seq.reverse();
    if (A.pat === 'hochrunter') seq = seq.concat(seq.slice(1, -1).reverse());
    if (A.pat === 'pendel') seq = [tri[0], tri[2], tri[1] + 12 > tri[2] ? tri[0] + 12 : tri[1], tri[2]];
    const step = A.rate;
    for (let s = 0, i = 0; s < SPB; s += step, i++) {
      const m = A.pat === 'zufall' ? seq[Math.floor(R() * seq.length)] : seq[i % seq.length];
      out.push({ s: b * SPB + s, l: step, m, v: s % 4 === 0 ? 0.9 : 0.7, sl: false, fx: 0 });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Prüfung
export function checks(d) {
  const out = [], ns = d.lead.notes;
  if (!ns.length) return [['info', 'Noch keine Töne – tippe ins Raster, male eine Kontur oder hol dir eine Idee.']];
  for (let b = 0; b < d.bars; b++) if (!barNotes(d, b).length) out.push(['warn', `Takt ${b + 1} ist leer – „Wie Takt …“ oder eine Idee füllt ihn.`]);
  let rub = 0;
  for (const n of ns) {
    const b = Math.floor(n.s / SPB);
    if ((n.s % 4 === 0 && n.l >= 2) || n.l >= 6) if (!chordPcs(d.chords[b] ?? 0, d.root, d.scale).has(mod(n.m, 12))) {
      if (rub++ < 2) out.push(['info', `Takt ${b + 1}, Schlag ${Math.floor((n.s % SPB) / 4) + 1}: ${pcName(n.m)} reibt am Akkord ${chordName(d.chords[b], d.root, d.scale)} – gewollt? „Auf Akkorde“ glättet das.`]);
    }
  }
  if (!rub) out.push(['ok', 'Lange Töne und Töne auf der Eins passen zu den Akkorden.']);
  const off = ns.filter((n) => !inScale(n.m, d.root, d.scale)).length;
  if (off) out.push(['info', `${off} Ton${off > 1 ? 'e' : ''} außerhalb der Tonleiter – klingt schräg (für Fasching oft genau richtig).`]);
  const last = ns[ns.length - 1], lb = Math.floor(last.s / SPB);
  const rootPc = mod(chordMidi(d.chords[lb] ?? 0, d.root, d.scale)[0], 12);
  out.push(mod(last.m, 12) === mod(d.root, 12) ? ['ok', 'Endet auf dem Grundton – klingt abgeschlossen, perfekt für den Loop.'] : mod(last.m, 12) === rootPc ? ['ok', 'Endet auf dem Akkord-Grundton – rund.'] : ['info', 'Endet offen (nicht auf dem Grundton) – zieht in die Wiederholung. „Schluss“ macht es rund.']);
  const lo = Math.min(...ns.map((n) => n.m)), hi = Math.max(...ns.map((n) => n.m));
  if (hi - lo > 19) out.push(['warn', `Großer Tonumfang (${hi - lo} Halbtöne) – schwer zu merken. Hook-Melodien bleiben meist in einer Oktave.`]);
  else out.push(['ok', `Tonumfang ${noteName(lo)}–${noteName(hi)} – gut zu merken.`]);
  const reps = barNotes(d, 0).map((n) => `${n.s % SPB}:${n.m}`).join();
  const sameBars = [...Array(d.bars).keys()].filter((b) => barNotes(d, b).map((n) => `${n.s % SPB}:${n.m}`).join() === reps).length;
  if (d.bars >= 4 && sameBars === d.bars) out.push(['info', 'Alle Takte gleich – eine „Antwort“ oder ein anderes Ende macht die Melo spannender.']);
  if (d.bars >= 2 && sameBars < 2 && !ns.some((n) => n.fx || n.sl)) out.push(['info', 'Tipp: Wiederholung macht eine Hook. Takt 1 in Takt 3 kopieren („Wie Takt 1“) wirkt oft Wunder.']);
  return out;
}

// ---------------------------------------------------------------- MIDI
function vlq(n) { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; }
/** tracks: [{ name, notes, ch }] → Standard-MIDI-Datei (Typ 1, 96 Ticks pro Viertel) */
export function toMidi(tracks, bpm) {
  const TPQ = 96, tick = TPQ / 4, chunks = [];
  const hdr = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length + 1, 0, TPQ];
  const us = Math.round(60000000 / bpm);
  const t0 = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x2f, 0];
  chunks.push(t0);
  for (const t of tracks) {
    const ev = [];
    for (const n of t.notes) { ev.push([n.s * tick, 0x90 | t.ch, n.m, Math.round(30 + 97 * (n.v ?? 0.8))]); ev.push([(n.s + n.l) * tick - 1, 0x80 | t.ch, n.m, 0]); }
    ev.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const name = [...new TextEncoder().encode(t.name)];
    const bytes = [0, 0xff, 0x03, ...vlq(name.length), ...name];
    let last = 0;
    for (const [tt, st, a, b] of ev) { bytes.push(...vlq(tt - last), st, a, b); last = tt; }
    bytes.push(0, 0xff, 0x2f, 0);
    chunks.push(bytes);
  }
  const out = [...hdr];
  for (const c of chunks) out.push(0x4d, 0x54, 0x72, 0x6b, (c.length >>> 24) & 255, (c.length >>> 16) & 255, (c.length >>> 8) & 255, c.length & 255, ...c);
  return new Uint8Array(out);
}

// fxbuild.js — Baukasten: mehrere Spuren (je ein FX-Sound aus fxsynth.js mit eigenem Klangweg) im Takt anordnen,
// mischen und durch eine frei zusammengesteckte Effektkette schicken. Reines JS, läuft im Worker oder direkt.
//
// Projekt = { name, bpm, key, bars (1|2|4|8), end (0 Loop · 1 Einmal · 2 Mit Nachklang), layers: [Spur], chain: [Modul] }
// Spur    = { id, type, style, genes, len, c: {eigene Regler}, v: Klangweg (fxvoice.js),
//             mode ('once' | 'loop' | 'pat'), start (16tel), steps [16 × 0 aus/1 an/2 Akzent/3 Ratsche], chance, swing,
//             choke, vol, filt, rev, mute, solo }
// Modul   = { id, fx, on, v: {Regler 0…1}, o: {Auswahl-Index}, steps? }
import { RATE, render, fxType, styleOf, randomGenes, rng, ctlDefaults, FX_TYPES, SVF, Reverb, Delay, tubeSat, sat, applyEra, finish } from './fxsynth.js';
import { voiceOf, randomSection, sectionDefaults } from './fxvoice.js';

export const MAX_LAYERS = 6, STEPS = 16, BARS = [1, 2, 4, 8], MAX_MODS = 16;
export const ENDS = ['Loop', 'Einmal', 'Mit Nachklang'];
export const MODES = [['once', 'Einmal'], ['loop', 'Schleife'], ['pat', 'Muster']];
export const CAT_COLORS = { rave: '#ff9f0a', drums: '#ff375f', krach: '#64d2ff', trans: '#bf8cff', atmo: '#30d158' };

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const expi = (a, b, t) => a * Math.pow(b / a, t);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (v, d, a = 0, b = 1) => clamp(Number.isFinite(+v) && v !== null && v !== '' ? +v : d, a, b);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const uid = () => Math.random().toString(36).slice(2, 9);

// ---------------------------------------------------------------- Muster (16 Schritte, 0 aus · 1 an · 2 Akzent · 3 Ratsche)
export const PATTERNS = [
  { id: 'four', label: '4/4', steps: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0] },
  { id: 'off', label: 'Offbeat', steps: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0] },
  { id: 'gal', label: 'Galopp', steps: [2, 0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1] },
  { id: 'all', label: '16tel', steps: [2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1] },
  { id: 'brk', label: 'Break', steps: [2, 0, 0, 1, 0, 0, 2, 0, 0, 1, 0, 0, 2, 0, 3, 0] },
  { id: 'roll', label: 'Wirbel', steps: [2, 0, 1, 0, 2, 0, 1, 0, 2, 1, 1, 1, 3, 3, 3, 3] },
  { id: 'one', label: 'Nur die Eins', steps: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
];
export function randomSteps(R = Math.random) {
  const s = Array.from({ length: STEPS }, (_, i) => (i % 4 === 0 ? (R() < 0.85 ? 2 : 0) : R() < (i % 2 ? 0.25 : 0.4) ? (R() < 0.12 ? 3 : 1) : 0));
  if (!s.some(Boolean)) s[0] = 2;
  return s;
}

// ---------------------------------------------------------------- Effektkette
// g: Gruppe · p: Regler [Schlüssel, links, rechts, Standard] · o: Auswahl [Schlüssel, [Optionen], Standard]
export const MOD_GROUPS = [['dreck', 'Dreck'], ['ton', 'Filter & Ton'], ['raum', 'Zeit & Raum'], ['dyn', 'Dynamik'], ['wild', 'Verrückt']];
const SYNC = ['4 Takte', '2 Takte', '1 Takt', '1/2', '1/4', '1/8', '1/16'];
const SYNC_B = [16, 8, 4, 2, 1, 0.5, 0.25];
export const MODS = [
  // Dreck
  { id: 'tube', g: 'dreck', label: 'Röhre', desc: 'Warm sättigen – Druck statt Kratzen', p: [['amt', 'Wenig', 'Viel', 0.5], ['tone', 'Offen', 'Dumpf', 0.35]] },
  { id: 'fuzz', g: 'dreck', label: 'Fuzz', desc: 'Harte Verzerrung bis zur Rechteckwelle', p: [['amt', 'Wenig', 'Viel', 0.5], ['tone', 'Dumpf', 'Scharf', 0.5]] },
  { id: 'fold', g: 'dreck', label: 'Wavefolder', desc: 'Faltet die Welle – metallische Obertöne', p: [['amt', 'Wenig', 'Viel', 0.4], ['sym', 'Symm.', 'Schief', 0.5]] },
  { id: 'crush', g: 'dreck', label: 'Bitcrusher', desc: 'Weniger Bits, weniger Abtastrate', p: [['bits', 'Fein', 'Grob', 0.5], ['rate', 'Fein', 'Grob', 0.3]] },
  { id: 'era', g: 'dreck', label: 'Gerät', desc: 'Der Dreck von damals', o: [['era', ['Akai 12-Bit', 'Kassette', 'Platte', 'Anlage am Limit'], 0]] },
  { id: 'lofi', g: 'dreck', label: 'Lo-Fi-Box', desc: 'Durchs Telefon, Megafon, Radio oder Funkgerät', o: [['kind', ['Telefon', 'Megafon', 'Radio', 'Funkgerät'], 1]], p: [['amt', 'Wenig', 'Viel', 0.8]] },
  { id: 'ring', g: 'dreck', label: 'Ringmodulator', desc: 'Multipliziert mit einem Sinus – Glocken, Roboter, Dalek', o: [['mode', ['Fest', 'Im Ton', 'Wandert'], 1]], p: [['freq', 'Tief', 'Hoch', 0.5], ['mix', 'Wenig', 'Voll', 0.6]] },
  { id: 'noise', g: 'dreck', label: 'Rauschen', desc: 'Töne zerfasern zu Rauschen', p: [['amt', 'Wenig', 'Viel', 0.4]] },
  // Filter & Ton
  { id: 'filter', g: 'ton', label: 'Filter', desc: 'Tief- oder Hochpass, fest oder in Bewegung', o: [['kind', ['Tiefpass', 'Hochpass', 'Bandpass'], 0], ['move', ['Fest', 'Öffnet', 'Schließt', 'Wabert'], 0]],
    p: [['freq', 'Tief', 'Hoch', 0.6], ['res', 'Weich', 'Pfeift', 0.3], ['rate', 'Langsam', 'Schnell', 0.5]] },
  { id: 'vowel', g: 'ton', label: 'Vokalfilter', desc: 'Lässt alles sprechen: a – e – i – o – u', o: [['move', ['Fest', 'Wabert', 'A → U', 'Zufall'], 1]], p: [['pos', 'A', 'U', 0.3], ['res', 'Weich', 'Scharf', 0.6], ['rate', 'Langsam', 'Schnell', 0.4]] },
  { id: 'comb', g: 'ton', label: 'Resonator', desc: 'Kammfilter im Grundton – alles singt mit', o: [['note', ['Grundton', 'Quinte', 'Oktave', 'Zwei Okt.'], 0]], p: [['fb', 'Kurz', 'Singt', 0.7], ['mix', 'Wenig', 'Viel', 0.5]] },
  { id: 'eq', g: 'ton', label: 'EQ', desc: 'Bässe, Mitten, Höhen', p: [['lo', '−', '+', 0.5], ['mid', '−', '+', 0.5], ['hi', '−', '+', 0.5]] },
  { id: 'phaser', g: 'ton', label: 'Phaser', desc: 'Kreisende Kerben – Düsen-Rauschen', o: [['rate', SYNC, 2]], p: [['depth', 'Wenig', 'Viel', 0.7], ['fb', 'Weich', 'Pfeift', 0.5], ['mix', 'Wenig', 'Voll', 0.6]] },
  { id: 'flanger', g: 'ton', label: 'Flanger', desc: 'Jet-Effekt durch ganz kurze, wandernde Verzögerung', o: [['rate', SYNC, 1]], p: [['depth', 'Wenig', 'Viel', 0.7], ['fb', 'Weich', 'Metall', 0.6], ['mix', 'Wenig', 'Voll', 0.5]] },
  { id: 'chorus', g: 'ton', label: 'Chorus', desc: 'Macht breit und schwammig', p: [['depth', 'Wenig', 'Viel', 0.5], ['rate', 'Langsam', 'Schnell', 0.3], ['mix', 'Wenig', 'Voll', 0.5]] },
  // Zeit & Raum
  { id: 'echo', g: 'raum', label: 'Echo', desc: 'Im Takt, mit Band-Rückweg', o: [['time', ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2'], 2]],
    p: [['mix', 'Leise', 'Laut', 0.4], ['fb', 'Kurz', 'Lange', 0.45], ['tone', 'Dumpf', 'Hell', 0.4]] },
  { id: 'dub', g: 'raum', label: 'Dub-Echo', desc: 'Rückkopplung mit Sättigung – dreh auf und es eskaliert', o: [['time', ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2', '1/8 T'], 1]],
    p: [['mix', 'Leise', 'Laut', 0.45], ['fb', 'Kurz', 'Eskaliert', 0.7], ['tone', 'Dumpf', 'Hell', 0.4]] },
  { id: 'verb', g: 'raum', label: 'Hall', desc: 'Vom Kellerraum bis zur Lagerhalle', p: [['mix', 'Wenig', 'Viel', 0.35], ['size', 'Klein', 'Riesig', 0.6], ['damp', 'Hell', 'Dumpf', 0.4]] },
  { id: 'revverb', g: 'raum', label: 'Vorhall', desc: 'Rückwärts-Hall: schwillt vor jedem Ton an', p: [['mix', 'Wenig', 'Viel', 0.5], ['size', 'Kurz', 'Lang', 0.6]] },
  { id: 'grain', g: 'raum', label: 'Körner', desc: 'Zerlegt in winzige Stücke und streut sie neu – Wolke', p: [['size', 'Winzig', 'Groß', 0.4], ['dens', 'Spärlich', 'Dicht', 0.6], ['pitch', 'Gerade', 'Wild', 0.3], ['mix', 'Wenig', 'Voll', 0.5]] },
  { id: 'doppler', g: 'raum', label: 'Vorbeiflug', desc: 'Alles rauscht an dir vorbei: lauter, höher, dann weg', p: [['pass', 'Früh', 'Spät', 0.5], ['amt', 'Wenig', 'Viel', 0.6]] },
  // Dynamik
  { id: 'press', g: 'dyn', label: 'Druck', desc: 'Tiefen anheben und verdichten', p: [['amt', 'Wenig', 'Viel', 0.5]] },
  { id: 'comp', g: 'dyn', label: 'Kompressor', desc: 'Leises lauter, Lautes leiser', p: [['amt', 'Wenig', 'Viel', 0.6], ['speed', 'Langsam', 'Schnell', 0.5]] },
  { id: 'limit', g: 'dyn', label: 'Lautmacher', desc: 'Limiter – macht alles so laut wie möglich', p: [['amt', 'Wenig', 'Wand', 0.5]] },
  { id: 'pump', g: 'dyn', label: 'Pumpen', desc: 'Duckt auf jeder Zählzeit weg, wie Sidechain', p: [['amt', 'Wenig', 'Viel', 0.6], ['rel', 'Kurz', 'Lang', 0.4]] },
  { id: 'trem', g: 'dyn', label: 'Tremolo', desc: 'Lautstärke wackelt im Takt', o: [['rate', ['1/4', '1/8', '1/16', '1/8 T', '1/32'], 2], ['shape', ['Sinus', 'Rechteck', 'Säge'], 0]], p: [['depth', 'Wenig', 'Voll', 0.7]] },
  { id: 'trans', g: 'dyn', label: 'Anschlag', desc: 'Schärfere oder weichere Einsätze, längeres oder kürzeres Halten', p: [['att', 'Weich', 'Knallt', 0.7], ['sus', 'Kurz', 'Lang', 0.5]] },
  { id: 'gate', g: 'dyn', label: 'Zerhacker', desc: '16 Schritte – du bestimmst, wo es durchkommt', steps: true, p: [['depth', 'Sanft', 'Hart', 1], ['len', 'Kurz', 'Voll', 0.8], ['smooth', 'Knackig', 'Weich', 0.2]] },
  // Verrückt
  { id: 'pitch', g: 'wild', label: 'Tonhöhen-Fahrt', desc: 'Alles fährt runter oder rauf', o: [['dir', ['Runter', 'Rauf'], 0]], p: [['amt', 'Wenig', 'Viel', 0.4], ['curve', 'Früh', 'Spät', 0.5]] },
  { id: 'stutter', g: 'wild', label: 'Stotter', desc: 'Wiederholt das Ende, immer schneller', o: [['area', ['Letzter Schlag', 'Letzter halber Takt', 'Letzter Takt'], 1]], p: [['speed', 'Gleich', 'Steigt', 0.6]] },
  { id: 'glitch', g: 'wild', label: 'Glitch', desc: 'Zufällige Wiederholer, Rückwärts-Stücke, Oktavsprünge', o: [['grid', ['1/8', '1/16', '1/32'], 1]], p: [['amt', 'Selten', 'Ständig', 0.4]] },
  { id: 'shuffle', g: 'wild', label: 'Zerstückeln', desc: 'Würfelt die 16tel durcheinander', o: [['grid', ['1/8', '1/16'], 1]], p: [['amt', 'Wenig', 'Alles', 0.4]] },
  { id: 'wobble', g: 'wild', label: 'Leiern', desc: 'Kaputtes Band: die Tonhöhe schwankt', p: [['amt', 'Wenig', 'Seekrank', 0.4], ['rate', 'Langsam', 'Schnell', 0.4]] },
  { id: 'stop', g: 'wild', label: 'Tape-Stopp', desc: 'Am Ende langsamer bis zum Stillstand', o: [['area', ['1 Schlag', '2 Schläge', '1 Takt'], 1]] },
  { id: 'start', g: 'wild', label: 'Tape-Start', desc: 'Läuft am Anfang erst an', o: [['area', ['1 Schlag', '2 Schläge', '1 Takt'], 0]] },
  { id: 'env', g: 'wild', label: 'Hüllkurve', desc: 'Ein- und ausblenden', p: [['in', 'Sofort', 'Langsam', 0], ['out', 'Hart', 'Langsam', 0.25]] },
  { id: 'rev', g: 'wild', label: 'Rückwärts', desc: 'Alles rückwärts abspielen' },
];
export const modDef = (id) => MODS.find((m) => m.id === id) || MODS[0];
export function newMod(fx, over = {}) {
  const d = modDef(fx);
  const m = { id: uid(), fx: d.id, on: true, v: Object.fromEntries((d.p || []).map(([k, , , v]) => [k, v])), o: Object.fromEntries((d.o || []).map(([k, , v]) => [k, v])) };
  if (d.steps) m.steps = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0];
  if (over.v) Object.assign(m.v, over.v);
  if (over.o) Object.assign(m.o, over.o);
  if (over.steps) m.steps = over.steps.slice();
  if (over.on === false) m.on = false;
  return m;
}
/** Modul zufällig einstellen (für „Würfeln“ am Modul und Zufalls-Projekte) */
export function randomizeMod(m, R = Math.random) {
  const d = modDef(m.fx);
  for (const [k] of d.p || []) m.v[k] = Math.round(lerp(0.15, 0.85, R()) * 100) / 100;
  for (const [k, opts] of d.o || []) m.o[k] = Math.floor(R() * opts.length);
  if (d.steps) m.steps = randomSteps(R).map((v) => (v ? 1 : 0));
  if (m.fx === 'filter') { m.o.move = [0, 1, 3, 3][Math.floor(R() * 4)]; m.o.kind = [0, 0, 2][Math.floor(R() * 3)]; m.v.freq = Math.round(lerp(0.5, 0.85, R()) * 100) / 100; }
  if (m.fx === 'dub') m.v.fb = Math.min(m.v.fb, 0.8);
  return m;
}

// ---------------------------------------------------------------- Spuren
const lensFor = (T, bars) => (T.mode === 'bars' ? (T.lens.filter((l) => l <= bars).pop() ?? T.lens[0]) : T.len);
export function defaultMode(T) {
  if (T.id === 'kick') return 'pat';
  if (T.mode === 'sec' || T.cat === 'trans') return 'once';
  return 'loop';
}
/** Neue Spur. style −1 → aus den Genen bestimmen (und festhalten). over.tone (alte Projekte) wird in den Klangweg übernommen */
export function newLayer(type, proj, over = {}) {
  const T = fxType(type), genes = over.genes || randomGenes();
  const style = over.style >= 0 && over.style < T.styles.length ? over.style : styleOf({ type, genes, params: { style: -1 } });
  const v = over.v ? voiceOf({ v: over.v }) : voiceOf({ ...(over.tone || {}), era: 0 });
  const L = {
    id: uid(), type: T.id, style, genes, len: T.lens.includes(over.len) ? over.len : T.cat === 'trans' && T.lens.includes(proj.bars) ? proj.bars : lensFor(T, proj.bars),
    c: { ...ctlDefaults(T), ...(over.c || {}) }, v,
    mode: MODES.some(([m]) => m === over.mode) ? over.mode : defaultMode(T), start: over.start || 0,
    steps: (over.steps?.length === STEPS ? over.steps : T.id === 'kick' ? PATTERNS[0].steps : PATTERNS[6].steps).slice(),
    chance: num(over.chance, 1), swing: num(over.swing, 0),
    choke: over.choke ?? true, vol: over.vol ?? 0.75, filt: over.filt ?? 0.5, rev: !!over.rev, mute: false, solo: false,
  };
  return L;
}
/** Spur aus einer gewürfelten Variante (Rezept) */
export function layerFromRecipe(recipe, proj) {
  const p = recipe.params || {}, T = fxType(recipe.type), v = voiceOf(p), style = styleOf(recipe);
  const rev = v.amp.dir === 1;
  if (rev) v.amp.dir = 0; // Rückwärts wird in der Spur geschaltet
  return newLayer(T.id, proj, { genes: recipe.genes.slice(), style, len: p.len, c: p.c, v, rev, mode: (T.loop || []).includes(style) ? 'loop' : undefined });
}
export const layerName = (L) => { const T = fxType(L.type); return `${T.label.replace('\u00ad', '')} · ${T.styles[L.style] ?? ''}`; };
export function layerRecipe(L, proj) {
  return { type: L.type, genes: L.genes, params: { bpm: proj.bpm, key: proj.key, len: L.len, style: L.style, c: L.c, v: L.v } };
}

// ---------------------------------------------------------------- Projekte
export function newProject(over = {}) {
  return { v: 2, id: uid(), name: over.name || 'Mein FX', bpm: over.bpm || 150, key: over.key ?? 9, bars: BARS.includes(over.bars) ? over.bars : 1, end: over.end ?? 0, layers: [], chain: over.chain || [newMod('tube', { v: { amt: 0.35 } }), newMod('press', { v: { amt: 0.4 } })] };
}
const L = (type, proj, over) => newLayer(type, proj, over);
/** Klangweg mit Abweichungen vom Standard */
const V = (o) => { const v = voiceOf({}); for (const k of Object.keys(o)) Object.assign(v[k], o[k]); return v; };
export const TEMPLATES = [
  { id: 'alarm', label: 'Free-Party-Alarm', desc: 'Dub-Sirene, Trillerpfeife und Air Horn, wie von Kassette', make: (o) => {
    const p = newProject({ ...o, name: 'Alarm', bars: 2 });
    p.layers = [L('siren', p, { style: 0, len: 2, vol: 0.75 }), L('whistle', p, { style: 1, vol: 0.5 }), L('horn', p, { style: 0, vol: 0.55, filt: 0.56 })];
    p.chain = [newMod('echo', { o: { time: 1 }, v: { mix: 0.35 } }), newMod('verb', { v: { mix: 0.25 } }), newMod('era', { o: { era: 1 } })];
    return p;
  } },
  { id: 'crowd', label: 'Oi! Oi! Oi!', desc: 'Rave-Rufe über Sirene, mit Dub-Echo, das sich aufschaukelt', make: (o) => {
    const p = newProject({ ...o, name: 'Oi Oi', bars: 2 });
    p.layers = [L('vox', p, { style: 1, vol: 0.8 }), L('siren', p, { style: 0, len: 2, vol: 0.5, v: V({ filter: { type: 2, freq: 0.4 } }) })];
    p.chain = [newMod('dub', { o: { time: 2 }, v: { mix: 0.4, fb: 0.82 } }), newMod('tube', { v: { amt: 0.45 } })];
    return p;
  } },
  { id: 'build', label: 'Build-up', desc: 'Riser, Snare-Roll und Reverse-Crash bis zum Drop', make: (o) => {
    const p = newProject({ ...o, name: 'Build-up', bars: 4, end: 1 });
    p.layers = [L('riser', p, { style: 0, len: 4 }), L('roll', p, { style: 0, len: 4, vol: 0.7 }), L('revcrash', p, { len: 1, start: 48, vol: 0.7 })];
    p.chain = [newMod('verb', { v: { mix: 0.25 } }), newMod('press', { v: { amt: 0.3 } })];
    return p;
  } },
  { id: 'drop', label: 'Drop-Einschlag', desc: 'Impact, Sub-Drop und Downlifter mit Nachklang', make: (o) => {
    const p = newProject({ ...o, name: 'Einschlag', bars: 2, end: 2 });
    p.layers = [L('impact', p, { style: 0 }), L('subdrop', p, { vol: 0.7 }), L('down', p, { style: 0, len: 2, vol: 0.55 })];
    p.chain = [newMod('tube', { v: { amt: 0.3 } }), newMod('verb', { v: { mix: 0.3, size: 0.85 } })];
    return p;
  } },
  { id: 'ufo', label: 'Ufo-Landung', desc: 'Ufo, Sternentor und Sonar im Weltraum-Hall', make: (o) => {
    const p = newProject({ ...o, name: 'Ufo', bars: 4 });
    p.layers = [L('ufo', p, { style: 0, len: 4, vol: 0.7 }), L('ufo', p, { style: 2, len: 4, vol: 0.45 }), L('ufo', p, { style: 3, len: 2, vol: 0.5 })];
    p.chain = [newMod('phaser', { o: { rate: 1 } }), newMod('revverb', { v: { mix: 0.35 } }), newMod('verb', { v: { mix: 0.35, size: 0.9 } })];
    return p;
  } },
  { id: 'laser', label: 'Laser-Gewitter', desc: 'Laser-Salven und Screech, durch wabernden Filter und Echo', make: (o) => {
    const p = newProject({ ...o, name: 'Laser', bars: 2 });
    p.layers = [L('laser', p, { style: 1, vol: 0.75 }), L('screech', p, { style: 0, vol: 0.45, filt: 0.58 })];
    p.chain = [newMod('filter', { o: { move: 3 }, v: { freq: 0.8, res: 0.5, rate: 0.6 } }), newMod('echo', { o: { time: 2 }, v: { mix: 0.45, fb: 0.55 } }), newMod('verb', { v: { mix: 0.2 } })];
    return p;
  } },
  { id: 'heli', label: 'Einsatz', desc: 'Hubschrauber im Takt, Funkspruch und Martinshorn', make: (o) => {
    const p = newProject({ ...o, name: 'Einsatz', bars: 2 });
    p.layers = [L('heli', p, { style: 2, len: 2, vol: 0.7 }), L('radio', p, { style: 1, len: 2, vol: 0.5 }), L('siren', p, { style: 1, len: 2, vol: 0.45, filt: 0.6 })];
    p.chain = [newMod('lofi', { o: { kind: 3 }, v: { amt: 0.35 } }), newMod('verb', { v: { mix: 0.2 } })];
    return p;
  } },
  { id: 'funk', label: 'Funkspruch', desc: 'Kurzwelle mit Morse im Takt, zerknuspert', make: (o) => {
    const p = newProject({ ...o, name: 'Funkspruch', bars: 2 });
    p.layers = [L('radio', p, { style: 0, len: 2, vol: 0.6 }), L('radio', p, { style: 3, len: 2, vol: 0.7 })];
    p.chain = [newMod('crush', { v: { bits: 0.45, rate: 0.35 } }), newMod('filter', { o: { kind: 2 }, v: { freq: 0.62, res: 0.35 } }), newMod('echo', { o: { time: 3 }, v: { mix: 0.3 } })];
    return p;
  } },
  { id: 'fabrik', label: 'Fabrikhalle', desc: 'Metall-Takt, Hochspannung und Glitch, zerhackt', make: (o) => {
    const p = newProject({ ...o, name: 'Fabrik', bars: 1 });
    p.layers = [L('metal', p, { style: 2, vol: 0.75 }), L('strom', p, { style: 2, len: 1, vol: 0.45 }), L('glitch', p, { style: 0, len: 1, vol: 0.4, filt: 0.62 })];
    p.chain = [newMod('tube', { v: { amt: 0.5 } }), newMod('gate', { steps: [1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0], v: { depth: 0.7 } }), newMod('comb', { v: { fb: 0.6, mix: 0.3 } }), newMod('verb', { v: { mix: 0.25, size: 0.8 } })];
    return p;
  } },
  { id: 'storm', label: 'Unwetter', desc: 'Sturm, Gewitter und ein dröhnender Abgrund darunter', make: (o) => {
    const p = newProject({ ...o, name: 'Unwetter', bars: 4 });
    p.layers = [L('storm', p, { style: 3, len: 4, vol: 0.65 }), L('storm', p, { style: 1, len: 4, vol: 0.7 }), L('drone', p, { style: 0, len: 4, vol: 0.5 })];
    p.chain = [newMod('press', { v: { amt: 0.5 } }), newMod('verb', { v: { mix: 0.25, size: 0.9 } })];
    return p;
  } },
  { id: 'break', label: 'Stotter-Break', desc: 'Acid und Hoover, die am Ende stottern und stehen bleiben', make: (o) => {
    const p = newProject({ ...o, name: 'Break', bars: 2, end: 1 });
    p.layers = [L('acid', p, { style: 0, len: 2, vol: 0.75 }), L('hoover', p, { style: 2, vol: 0.5 })];
    p.chain = [newMod('tube', { v: { amt: 0.4 } }), newMod('stutter', { o: { area: 1 }, v: { speed: 0.8 } }), newMod('stop', { o: { area: 0 } })];
    return p;
  } },
  { id: 'chaos', label: 'Datenchaos', desc: 'Glitch, Bleeps und Roboter – zerstückelt und gekörnt', make: (o) => {
    const p = newProject({ ...o, name: 'Datenchaos', bars: 2 });
    p.layers = [L('glitch', p, { style: 1, vol: 0.7 }), L('glitch', p, { style: 2, vol: 0.5 }), L('vox', p, { style: 3, vol: 0.55 })];
    p.chain = [newMod('shuffle', { v: { amt: 0.35 } }), newMod('grain', { v: { mix: 0.3 } }), newMod('dub', { o: { time: 2 }, v: { mix: 0.3, fb: 0.6 } })];
    return p;
  } },
  { id: 'base', label: 'Mit Kick & Bass', desc: 'Kick im 4/4 + Rollbass – zum Drüberlegen deiner FX', make: (o) => {
    const p = newProject({ ...o, name: 'Tekk-Grund', bars: 1 });
    p.layers = [L('kick', p, { style: 0, mode: 'pat', steps: PATTERNS[0].steps, vol: 0.85 }), L('bass', p, { style: 1, c: { kick: 0 }, vol: 0.8 })];
    p.chain = [newMod('tube', { v: { amt: 0.45 } }), newMod('press', { v: { amt: 0.5 } })];
    return p;
  } },
];
/** Zufälliges Grundgerüst: 2–3 FX-Schichten mit eigenem Klangweg + 2–5 Effekte, nur selten eine Kick drunter */
export function randomProject(o = {}, R = Math.random) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const p = newProject({ ...o, name: 'Zufall', bars: pick([1, 2, 2, 4]) });
  const pool = FX_TYPES.filter((t) => t.cat !== 'drums').map((t) => t.id);
  const n = R() < 0.5 ? 2 : 3;
  while (p.layers.length < n) {
    const t = pick(pool), T = fxType(t);
    if (p.layers.some((l) => l.type === t) && R() < 0.7) continue;
    const mode = T.cat === 'trans' || T.mode === 'sec' ? 'once' : R() < 0.2 ? 'pat' : 'loop';
    const v = voiceOf({});
    v.src.mel = Math.round(R() * 60) / 100;
    for (const sec of ['filter', 'mod', 'dreck', 'amp']) if (R() < 0.3) v[sec] = randomSection(sec, R);
    p.layers.push(L(t, p, { mode, steps: mode === 'pat' ? randomSteps(R) : undefined, vol: Math.round(lerp(0.5, 0.8, R()) * 100) / 100,
      filt: R() < 0.3 ? Math.round(lerp(0.55, 0.68, R()) * 100) / 100 : 0.5, v }));
  }
  if (R() < 0.2) p.layers.push(L('kick', p, { style: pick([0, 1, 4]), mode: 'pat', steps: PATTERNS[0].steps, vol: 0.7 }));
  const fxPool = ['tube', 'fuzz', 'fold', 'echo', 'dub', 'dub', 'verb', 'verb', 'revverb', 'gate', 'pump', 'era', 'lofi', 'filter', 'filter', 'vowel', 'phaser', 'flanger', 'crush', 'noise', 'comb', 'grain', 'glitch', 'stutter', 'trem'];
  const k = 2 + Math.floor(R() * 4), chain = [];
  while (chain.length < k) {
    const fx = pick(fxPool);
    if (chain.some((m) => m.fx === fx)) continue;
    chain.push(randomizeMod(newMod(fx), R));
  }
  const order = MODS.map((d) => d.id);
  p.chain = chain.sort((a, b) => order.indexOf(a.fx) - order.indexOf(b.fx));
  if (p.chain.some((m) => m.fx === 'stutter')) p.end = 1;
  return p;
}
/** Projekt reparieren/auffüllen (aus localStorage oder älteren Versionen) */
export function sanitizeProject(p) {
  const q = newProject(p || {});
  if (p?.id) q.id = p.id;
  q.bpm = num(p?.bpm, 150, 60, 250); q.key = Math.round(num(p?.key, 9, 0, 11)); q.end = Math.round(num(p?.end, 0, 0, 2));
  q.layers = (Array.isArray(p?.layers) ? p.layers : []).filter((l) => l && FX_TYPES.some((t) => t.id === l.type) && Array.isArray(l.genes)).slice(0, MAX_LAYERS).map((l) => {
    const n = newLayer(l.type, q, l);
    return { ...n, id: l.id || n.id, mute: !!l.mute, solo: !!l.solo, steps: Array.isArray(l.steps) && l.steps.length === STEPS ? l.steps.map((v) => Math.round(num(v, 0, 0, 3))) : n.steps,
      start: Math.round(num(l.start, 0, 0, q.bars * STEPS - 1)), mode: MODES.some(([m]) => m === l.mode) ? l.mode : n.mode };
  });
  q.chain = (Array.isArray(p?.chain) ? p.chain : q.chain).filter((m) => m && MODS.some((d) => d.id === m.fx)).slice(0, MAX_MODS).map((m) => ({ ...newMod(m.fx, m), id: m.id || uid() }));
  return q;
}
export const projectSamples = (proj) => {
  const N = Math.round(((proj.bars * 4 * 60) / proj.bpm) * RATE);
  return proj.end === 2 ? N + Math.round(((4 * 60) / proj.bpm) * RATE) : N;
};
export { sectionDefaults };

// ---------------------------------------------------------------- Rendern
/**
 * Projekt rendern → { pcm (Float32, Mono, 48 kHz, Spitze −1 dB), lanes: [{ id, peaks }] }.
 * cache: Map Rezept-JSON → PCM, damit beim Drehen nur die geänderte Spur neu gerechnet wird.
 */
export function renderProject(proj, cache = new Map()) {
  const bpm = num(proj.bpm, 150, 60, 250), bars = BARS.includes(proj.bars) ? proj.bars : 1, end = Math.round(num(proj.end, 0, 0, 2));
  const N = Math.round(((bars * 4 * 60) / bpm) * RATE), step = N / (bars * STEPS);
  const layers = proj.layers || [], anySolo = layers.some((l) => l.solo);
  const mix = new Float32Array(N), lanes = [];
  layers.forEach((Ly, li) => {
    const src = layerPcm(Ly, { ...proj, bpm }, cache);
    const buf = placeLayer(Ly, src, N, step, bars, li);
    lanes.push({ id: Ly.id, peaks: peaksOf(buf, 160) });
    if (anySolo ? !Ly.solo : Ly.mute) return;
    const v = num(Ly.vol, 0.75), gain = v * v * 1.8;
    for (let i = 0; i < N; i++) mix[i] += buf[i] * gain;
  });
  const tailN = end === 2 ? Math.round(((4 * 60) / bpm) * RATE) : 0;
  // Loop: zweimal hintereinander durch die Kette, die zweite Hälfte nehmen – so klingen Echo und Hall über die Naht weiter
  const segs = end === 0 ? 2 : 1, x = new Float32Array(end === 0 ? 2 * N : N + tailN);
  x.set(mix); if (end === 0) x.set(mix, N);
  normalize(x, 0.9);
  runChain(x, proj.chain || [], { N, segs, bpm, step, key: Math.round(num(proj.key, 9, 0, 11)) });
  const out = end === 0 ? x.slice(N) : x;
  finish(out, true, end !== 0);
  return { pcm: out, lanes };
}
function layerPcm(Ly, proj, cache) {
  const recipe = layerRecipe(Ly, proj), key = JSON.stringify(recipe);
  let pcm = cache.get(key);
  if (pcm) { cache.delete(key); cache.set(key, pcm); return pcm; }
  pcm = render(recipe);
  cache.set(key, pcm);
  while (cache.size > 40) cache.delete(cache.keys().next().value);
  return pcm;
}
function placeLayer(Ly, src0, N, step, bars, li = 0) {
  const buf = new Float32Array(N), src = Ly.rev ? src0.slice().reverse() : src0, S = src.length;
  const fade = Math.round(RATE * 0.003);
  const put = (t, vel, until) => { // Quelle ab t einfügen, bei „until“ (nächster Schlag) kurz ausblenden
    const n = Math.min(S, until - t, N - t);
    for (let j = 0; j < n; j++) {
      const f = until - t - j < fade && until < N + S ? (until - t - j) / fade : 1;
      buf[t + j] += src[j] * vel * f;
    }
  };
  if (Ly.mode === 'pat') {
    const trig = [], chance = num(Ly.chance, 1), swing = num(Ly.swing, 0) * 0.45 * step;
    const R = rng(((Ly.genes?.[0] || 0.5) * 1e6 + li * 7919) >>> 0);
    for (let b = 0; b < bars; b++) for (let k = 0; k < STEPS; k++) {
      const s = Ly.steps?.[k];
      if (!s) continue;
      const roll = R();
      if (chance < 1 && roll > chance) continue;
      const t = Math.round((b * STEPS + k) * step + (k % 2 ? swing : 0)), vel = s === 2 ? 1 : s === 3 ? 0.85 : 0.6;
      if (t >= N) continue;
      trig.push([t, vel]);
      if (s === 3) trig.push([Math.round(t + step / 2), 0.7]); // Ratsche: zweimal pro 16tel
    }
    trig.forEach(([t, vel], j) => put(t, vel, Ly.choke !== false && trig[j + 1] ? trig[j + 1][0] : N + S));
  } else {
    const t = Math.round(clamp(Ly.start || 0, 0, bars * STEPS - 1) * step);
    const period = Math.max(1, Math.ceil(S / step - 1e-6)) * step;
    if (Ly.mode === 'loop') for (let k = 0; t + Math.round(k * period) < N; k++) { const tk = t + Math.round(k * period); put(tk, 1, t + Math.round((k + 1) * period)); }
    else put(t, 1, N + S);
  }
  const f = num(Ly.filt, 0.5);
  if (Math.abs(f - 0.5) > 0.02) { // DJ-Filter: links Tiefpass, rechts Hochpass
    const sv = new SVF(), hp = f > 0.5, fc = hp ? expi(30, 6000, (f - 0.52) / 0.48) : expi(120, 20000, f / 0.48);
    for (let i = 0; i < N; i++) { sv.run(buf[i], fc, 0.9); buf[i] = hp ? sv.hp : sv.lp; }
  }
  return buf;
}
function normalize(x, to) {
  let pk = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > pk) pk = v; }
  if (pk > 1e-6) { const k = to / pk; for (let i = 0; i < x.length; i++) x[i] *= k; }
}
export function peaksOf(pcm, w = 300) {
  const out = new Float32Array(w * 2), step = pcm.length / w;
  for (let x = 0; x < w; x++) {
    let mn = 0, mx = 0;
    for (let i = Math.floor(x * step), e = Math.min(pcm.length, Math.floor((x + 1) * step)); i < e; i++) { const v = pcm[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    out[2 * x] = mn; out[2 * x + 1] = mx;
  }
  return out;
}

// ---------------------------------------------------------------- Module
const VOWELS = [[800, 1150, 2900], [500, 1750, 2600], [300, 2250, 3000], [450, 800, 2830], [325, 700, 2530]];
function runChain(x, chain, ctx) {
  const beat = (60 / ctx.bpm) * RATE;
  // Abschnitte, auf die zeitabhängige Module (Stotter, Stopp, Hüllkurve …) einzeln wirken
  const segsOf = () => (ctx.segs === 2 ? [[0, ctx.N], [ctx.N, ctx.N]] : [[0, ctx.N]]);
  const posOf = (i) => (i < ctx.N ? i : ctx.segs === 2 ? i - ctx.N : ctx.N - 1); // Position im Takt-Raster
  const tailOff = () => { if (ctx.segs === 1) x.fill(0, ctx.N); };
  let seed = 7;
  for (const m of chain) {
    seed = (seed * 31 + 17) >>> 0;
    if (!m || m.on === false) continue;
    const d = modDef(m.fx), v = {}, o = {};
    for (const [k, , , def] of d.p || []) v[k] = num(m.v?.[k], def);
    for (const [k, opts, def] of d.o || []) o[k] = Math.round(num(m.o?.[k], def, 0, opts.length - 1));
    const L = x.length;
    switch (m.fx) {
      case 'tube': {
        const lp = new SVF(), a = v.amt, fc = expi(16000, 2500, v.tone);
        let env = 0;
        for (let i = 0; i < L; i++) {
          const e = Math.abs(x[i]); env += (e - env) * (e > env ? 0.003 : 0.0002);
          x[i] = lp.run(tubeSat((x[i] * (0.4 + a * 1.6)) / (1 + env * Math.max(0, a - 0.4) * 2), a * 0.85 + 0.05), fc, 0.6);
        }
        break;
      }
      case 'fuzz': {
        const lp = new SVF(), k = 1 + v.amt * v.amt * 40, fc = expi(1800, 16000, v.tone);
        for (let i = 0; i < L; i++) x[i] = lp.run(clamp(sat(x[i] * k, 1) * 1.4, -1, 1), fc, 0.7);
        break;
      }
      case 'fold': {
        const k = (1 + v.amt * 9) * 1.5707963, off = (v.sym - 0.5) * 1.2;
        let dc = 0;
        for (let i = 0; i < L; i++) { const y = Math.sin((x[i] + off * Math.abs(x[i])) * k); dc += (y - dc) * 0.001; x[i] = y - dc; }
        break;
      }
      case 'lofi': {
        const P = [[300, 3400, 0.6, 0], [500, 4000, 0.85, 1], [200, 5000, 0.3, 2], [400, 2800, 0.9, 3]][o.kind];
        const hp = new SVF(), lp = new SVF(), pk = new SVF(), r = rng(seed), a = v.amt;
        let hold = 0, ph = 1;
        for (let i = 0; i < L; i++) {
          hp.run(x[i], P[0], 0.7); lp.run(hp.hp, P[1], 0.9);
          let y = lp.lp;
          if (P[3] === 1) { pk.run(y, 1500, 3); y += pk.bp * 0.8; y = Math.sin(y * (1 + P[2] * 3)); }
          else y = clamp(sat(y * (1 + P[2] * 6), P[2]) * 1.1, -1, 1);
          if (P[3] === 2) y = y * (0.85 + 0.15 * Math.sin((TAU * 7 * i) / RATE)) + (r() - 0.5) * 0.04;
          if (P[3] === 3) { ph += 8000 / RATE; if (ph >= 1) { ph -= 1; hold = Math.round(y * 32) / 32; } y = hold + (r() - 0.5) * 0.06; }
          x[i] = x[i] * (1 - a) + y * a;
        }
        break;
      }
      case 'ring': {
        const base = o.mode === 1 ? mtof(48 + ctx.key + Math.round(lerp(-12, 24, v.freq))) : expi(25, 3000, v.freq);
        let ph = 0;
        for (let i = 0; i < L; i++) {
          const f = o.mode === 2 ? base * Math.pow(2, 1.5 * Math.sin((TAU * posOf(i)) / (4 * beat))) : base;
          ph += f / RATE;
          x[i] = x[i] * (1 - v.mix) + x[i] * Math.sin(TAU * ph) * v.mix * 1.4;
        }
        break;
      }
      case 'crush': {
        normalize(x, 0.95);
        const lv = Math.pow(2, Math.round(lerp(12, 3, v.bits)) - 1), inc = expi(24000, 1800, v.rate) / RATE;
        let ph = 1, hold = 0;
        for (let i = 0; i < L; i++) { ph += inc; if (ph >= 1) { ph -= 1; hold = Math.round(x[i] * lv) / lv; } x[i] = hold; }
        break;
      }
      case 'noise': {
        const f = new SVF(), r = rng(seed), a = v.amt, fc = lerp(250, 1400, a);
        for (let i = 0; i < L; i++) { f.run(r() * 2 - 1, fc, 0.6); x[i] = x[i] * (1 - a) + x[i] * f.lp * 7 * a; }
        break;
      }
      case 'era': applyEra(x, o.era + 1, () => 0.5, rng(seed)); break;
      case 'filter': {
        const sv = new SVF(), base = expi(60, 16000, v.freq), q = lerp(0.6, 14, v.res * v.res), k = 1 / q;
        const per = [ctx.N, 4 * beat, 2 * beat, beat, beat / 2, beat / 4][Math.min(5, Math.floor(v.rate * 6))];
        const curve = expi(0.35, 3, 1 - v.rate);
        for (let i = 0; i < L; i++) {
          const ps = posOf(i), f = ps / ctx.N;
          let fc = base;
          if (o.move === 1) fc = expi(40, base, Math.pow(f, curve));
          else if (o.move === 2) fc = expi(base, 40, Math.pow(f, 1 / curve));
          else if (o.move === 3) fc = base * Math.pow(2, -5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * ps) / per)));
          sv.run(x[i], fc, q);
          x[i] = o.kind === 0 ? sv.lp : o.kind === 1 ? sv.hp : sv.bp * k * 1.5;
        }
        break;
      }
      case 'vowel': {
        const f = [new SVF(), new SVF(), new SVF()], qq = lerp(3, 16, v.res), r = rng(seed);
        const per = [8, 4, 2, 1, 0.5, 0.25][Math.min(5, Math.floor(v.rate * 6))] * beat;
        let tgt = v.pos, cur = v.pos;
        for (let i = 0; i < L; i++) {
          const ps = posOf(i);
          let pos = v.pos;
          if (o.move === 1) pos = clamp(v.pos + 0.35 * Math.sin((TAU * ps) / per), 0, 1);
          else if (o.move === 2) pos = clamp(v.pos * (1 - ps / ctx.N) + ps / ctx.N, 0, 1);
          else if (o.move === 3) { if (ps % Math.round(per / 2) === 0) tgt = r(); cur += (tgt - cur) * 0.002; pos = cur; }
          const p4 = pos * 4, k = Math.min(3, Math.floor(p4)), t = p4 - k, A = VOWELS[k], B = VOWELS[k + 1];
          let y = 0;
          for (let j = 0; j < 3; j++) { f[j].run(x[i], lerp(A[j], B[j], t), qq); y += (f[j].bp / qq) * [1, 0.6, 0.3][j]; }
          x[i] = y * 3;
        }
        break;
      }
      case 'comb': {
        const f = mtof(36 + ctx.key + [0, 7, 12, 24][o.note]), n = Math.max(2, Math.round(RATE / f)), buf = new Float32Array(n), fb = lerp(0.7, 0.995, v.fb), lp = new SVF();
        let j = 0;
        for (let i = 0; i < L; i++) { const y = buf[j]; buf[j] = x[i] * 0.4 + lp.run(y, 7000, 0.6) * fb; if (++j >= n) j = 0; x[i] = x[i] * (1 - v.mix) + y * v.mix * 1.5; }
        break;
      }
      case 'eq': {
        const lo = new SVF(), mid = new SVF(), hi = new SVF(), bl = (v.lo - 0.5) * 2, bm = (v.mid - 0.5) * 2, bh = (v.hi - 0.5) * 2;
        for (let i = 0; i < L; i++) {
          const s = x[i];
          lo.run(s, 150, 0.7); mid.run(s, 1000, 0.8); hi.run(s, 4000, 0.7);
          x[i] = s + lo.lp * (bl > 0 ? bl * 2 : bl * 0.95) + (mid.bp / 0.8) * (bm > 0 ? bm * 1.5 : bm * 0.9) + hi.hp * (bh > 0 ? bh * 1.8 : bh * 0.95);
        }
        break;
      }
      case 'phaser': {
        const per = SYNC_B[o.rate] * beat, st = [0, 0, 0, 0, 0, 0];
        let last = 0;
        for (let i = 0; i < L; i++) {
          const ph = posOf(i) / per, f = expi(200, 200 * Math.pow(2, 1 + v.depth * 5), 0.5 - 0.5 * Math.cos(TAU * ph));
          const t = Math.tan((Math.PI * f) / RATE), a = (t - 1) / (t + 1);
          let y = x[i] + last * v.fb * 0.85;
          for (let k = 0; k < 6; k++) { const o2 = a * y + st[k]; st[k] = y - a * o2; y = o2; }
          last = y;
          x[i] = x[i] * (1 - v.mix * 0.5) + y * v.mix * 0.5 * 1.6;
        }
        break;
      }
      case 'flanger': case 'chorus': {
        const fl = m.fx === 'flanger', B = Math.round(RATE * 0.05), buf = new Float32Array(B), per = fl ? SYNC_B[o.rate] * beat : RATE / expi(0.15, 3, v.rate);
        const fb = fl ? v.fb * 0.9 : 0;
        let w = 0, last = 0;
        for (let i = 0; i < L; i++) {
          buf[w] = x[i] + last * fb;
          const ph = posOf(i) / per;
          let y = 0;
          for (let k = 0; k < (fl ? 1 : 3); k++) {
            const dms = fl ? 0.3 + v.depth * 6 * (0.5 - 0.5 * Math.cos(TAU * ph)) : 8 + k * 5 + v.depth * 6 * Math.sin(TAU * (ph + k / 3));
            let p = w - (dms * RATE) / 1000; while (p < 0) p += B;
            const j = Math.floor(p), fr = p - j;
            y += buf[j % B] * (1 - fr) + buf[(j + 1) % B] * fr;
          }
          if (!fl) y /= 2;
          last = y;
          if (++w >= B) w = 0;
          x[i] = x[i] * (1 - v.mix * 0.5) + y * v.mix;
        }
        break;
      }
      case 'echo': {
        const dl = new Delay(beat * [0.25, 0.5, 0.75, 1, 1.5, 2][o.time], lerp(0.1, 0.85, v.fb), expi(700, 12000, v.tone)), mx = v.mix * 1.3;
        for (let i = 0; i < L; i++) x[i] += dl.run(x[i]) * mx;
        break;
      }
      case 'dub': {
        const n = Math.max(1, Math.round(beat * [0.25, 0.5, 0.75, 1, 1.5, 2, 1 / 3][o.time])), buf = new Float32Array(n), lp = new SVF(), hp = new SVF();
        const fb = lerp(0.2, 1.08, v.fb), mx = v.mix * 1.4, tone = expi(1200, 9000, v.tone);
        let j = 0;
        for (let i = 0; i < L; i++) {
          const y = buf[j];
          lp.run(y, tone, 0.7); hp.run(lp.lp, 180, 0.7);
          buf[j] = x[i] + Math.tanh(hp.hp * fb * 1.15) * 0.92;
          if (++j >= n) j = 0;
          x[i] += y * mx;
        }
        break;
      }
      case 'verb': {
        const rv = new Reverb(lerp(0.72, 0.95, v.size), lerp(0.05, 0.75, v.damp)), wet = v.mix * 1.1, dry = 1 - v.mix * 0.45;
        for (let i = 0; i < L; i++) x[i] = x[i] * dry + rv.run(x[i]) * wet;
        break;
      }
      case 'revverb': {
        const rv = new Reverb(lerp(0.8, 0.95, v.size), 0.35), w = new Float32Array(L);
        for (let i = L - 1; i >= 0; i--) w[i] = rv.run(x[i]);
        for (let i = 0; i < L; i++) x[i] = x[i] * (1 - v.mix * 0.4) + w[i] * v.mix * 1.8;
        break;
      }
      case 'grain': {
        const r = rng(seed), src = x.slice(), gl = Math.round(expi(RATE * 0.015, RATE * 0.25, v.size)), rate = expi(8, 160, v.dens), wet = new Float32Array(L);
        for (let t = 0; t < L; t += Math.max(1, Math.round((RATE / rate) * lerp(0.5, 1.5, r())))) {
          const from = Math.max(0, Math.min(L - 1, t - Math.round(r() * RATE * 0.3 * (0.3 + v.size)))), semi = v.pitch > 0.05 ? (r() < 0.5 ? 0 : [-12, 12, 7, -5][Math.floor(r() * 4)]) * v.pitch : 0;
          const sp = Math.pow(2, semi / 12), amp = lerp(0.4, 1, r());
          for (let j = 0; j < gl && t + j < L; j++) {
            const p = from + j * sp, k = Math.floor(p);
            if (k + 1 >= L) break;
            const w = 0.5 - 0.5 * Math.cos((TAU * j) / gl);
            wet[t + j] += (src[k] * (1 - (p - k)) + src[k + 1] * (p - k)) * w * amp;
          }
        }
        normalize(wet, 0.9);
        for (let i = 0; i < L; i++) x[i] = x[i] * (1 - v.mix) + wet[i] * v.mix;
        break;
      }
      case 'doppler': for (const [a, n] of segsOf()) {
        const src = x.slice(a, a + n), tp = lerp(0.2, 0.8, v.pass), lp = new SVF(), vD = 0.03 + v.amt * 0.12;
        let pos = 0;
        for (let j = 0; j < n; j++) {
          const t = j / n, dx = (t - tp) * 2.5, dd = Math.sqrt(0.01 + dx * dx), close = 0.1 / dd;
          const k = Math.floor(pos), f = pos - k;
          const y = k + 1 < n ? src[k] * (1 - f) + src[k + 1] * f : 0;
          x[a + j] = lp.run(y, expi(800, 18000, Math.min(1, close)), 0.6) * lerp(1, Math.min(1, close * 1.2), v.amt);
          pos += 1 - vD * (dx / dd);
        }
      } break;
      case 'press': {
        const lp = new SVF(), a = v.amt;
        let env = 0;
        for (let i = 0; i < L; i++) {
          const y = x[i] + lp.run(x[i], 110, 0.7) * a * 2.5, e = Math.abs(y);
          env += (e - env) * (e > env ? 0.01 : 0.0004);
          x[i] = y / (1 + a * 1.8 * env);
        }
        break;
      }
      case 'comp': {
        const at = 1 - Math.exp(-1 / (RATE * expi(0.02, 0.001, v.speed))), rl = 1 - Math.exp(-1 / (RATE * expi(0.4, 0.04, v.speed))), th = expi(0.6, 0.05, v.amt), ratio = lerp(2, 12, v.amt);
        let env = 0;
        for (let i = 0; i < L; i++) {
          const e = Math.abs(x[i]); env += (e - env) * (e > env ? at : rl);
          const gr = env > th ? Math.pow(env / th, 1 / ratio - 1) : 1;
          x[i] *= gr;
        }
        break;
      }
      case 'limit': {
        const gIn = 1 + v.amt * 6, look = 48, at = 1 - Math.exp(-1 / 24), rl = 1 - Math.exp(-1 / (RATE * 0.08)), src = x.slice();
        let gr = 1;
        for (let i = 0; i < L; i++) {
          let pk = 0;
          for (let k = 0; k < look; k += 4) { const s = Math.abs(src[Math.min(L - 1, i + k)]) * gIn; if (s > pk) pk = s; }
          const want = pk > 0.9 ? 0.9 / pk : 1;
          gr += (want - gr) * (want < gr ? at : rl);
          x[i] = Math.tanh(src[i] * gIn * gr * 1.05);
        }
        break;
      }
      case 'pump': {
        const rel = expi(0.03, 0.45, v.rel) * RATE, at = RATE * 0.004;
        for (let i = 0; i < L; i++) {
          const tb = posOf(i) % beat, e = tb < at ? tb / at : Math.exp(-(tb - at) / rel);
          x[i] *= 1 - v.amt * 0.95 * e;
        }
        break;
      }
      case 'trem': {
        const per = beat * [1, 0.5, 0.25, 1 / 3, 0.125][o.rate];
        let s = 1;
        for (let i = 0; i < L; i++) {
          const ph = (posOf(i) / per) % 1;
          const y = o.shape === 0 ? 0.5 + 0.5 * Math.cos(TAU * ph) : o.shape === 1 ? (ph < 0.5 ? 1 : 0) : 1 - ph;
          s += (y - s) * 0.05;
          x[i] *= 1 - v.depth * (1 - s);
        }
        break;
      }
      case 'trans': {
        const fa = 1 - Math.exp(-1 / (RATE * 0.002)), sl = 1 - Math.exp(-1 / (RATE * 0.06)), A = (v.att - 0.5) * 2, Sg = (v.sus - 0.5) * 2;
        let e1 = 0, e2 = 0;
        for (let i = 0; i < L; i++) {
          const e = Math.abs(x[i]);
          e1 += (e - e1) * fa; e2 += (e - e2) * (e > e2 ? sl : sl * 0.3);
          const tr = Math.max(0, e1 - e2), g = 1 + (A * tr * 6) / (e2 + 0.05) + Sg * 0.6 * (e2 > e1 ? 1 : 0);
          x[i] *= clamp(g, 0.1, 6);
        }
        break;
      }
      case 'gate': {
        const st = m.steps?.length === STEPS ? m.steps : newMod('gate').steps;
        const coef = expi(0.08, 0.0006, v.smooth), lo = 1 - v.depth, duty = lerp(0.2, 1, v.len);
        let gg = 1;
        for (let i = 0; i < L; i++) {
          const ps = posOf(i) / ctx.step, k = Math.floor(ps) % STEPS, on = st[k] && ps % 1 < duty;
          gg += ((on ? 1 : lo) - gg) * coef;
          x[i] *= gg;
        }
        break;
      }
      case 'pitch': for (const [a, n] of segsOf()) pitchRide(x, a, n, (o.dir ? 1 : -1) * lerp(2, 30, v.amt), expi(0.3, 3, v.curve)); break;
      case 'stutter': for (const [a, n] of segsOf()) stutter(x, a, n, Math.min(n, beat * [1, 2, 4][o.area]), beat, v.speed); break;
      case 'glitch': for (const [a, n] of segsOf()) glitch(x, a, n, beat / [2, 4, 8][o.grid], v.amt, rng(seed)); break;
      case 'shuffle': for (const [a, n] of segsOf()) shuffle(x, a, n, beat / [2, 4][o.grid], [8, 16][o.grid], v.amt, rng(seed)); break;
      case 'wobble': {
        const r = rng(seed), B = Math.round(RATE * 0.06), buf = new Float32Array(B), rate = expi(0.3, 7, v.rate), dep = v.amt * v.amt * RATE * 0.012;
        let w = 0, walk = 0;
        for (let i = 0; i < L; i++) {
          buf[w] = x[i];
          walk += (r() - 0.5) * 0.002; walk *= 0.9995;
          const d = 2 + dep * (1 + Math.sin((TAU * rate * i) / RATE) + walk * 4);
          let p = w - clamp(d, 1, B - 2); while (p < 0) p += B;
          const j = Math.floor(p), f = p - j;
          x[i] = buf[j % B] * (1 - f) + buf[(j + 1) % B] * f;
          if (++w >= B) w = 0;
        }
        break;
      }
      case 'stop': for (const [a, n] of segsOf()) tapeStop(x, a, n, Math.min(n, beat * [1, 2, 4][o.area])); tailOff(); break;
      case 'start': for (const [a, n] of segsOf()) tapeStart(x, a, n, Math.min(n, beat * [1, 2, 4][o.area])); break;
      case 'env': for (const [a, n] of segsOf()) {
        const fi = v.in * n * 0.95, fo = Math.max(RATE * 0.004, v.out * n * 0.95);
        for (let j = 0; j < n; j++) { const gi = fi > 1 ? Math.min(1, j / fi) : 1, go = Math.min(1, (n - j) / fo); x[a + j] *= gi * gi * go * go; }
        tailOff();
      } break;
      case 'rev': for (const [a, n] of segsOf()) x.subarray(a, a + n).reverse(); break;
    }
    // Nichtlineare Module brauchen einen festen Pegel; danach wieder auf Arbeitspegel
    for (let i = 0; i < L; i++) if (!Number.isFinite(x[i])) x[i] = 0;
    normalize(x, 0.9);
  }
}
/** Abschnitt mit wachsender/fallender Geschwindigkeit neu lesen (Tonhöhe fährt mit) */
function pitchRide(x, a, n, semis, curve) {
  const src = x.slice(a, a + n);
  let pos = 0;
  for (let j = 0; j < n; j++) {
    const k = Math.floor(pos) % n, f = pos - Math.floor(pos);
    x[a + j] = src[k] * (1 - f) + src[(k + 1) % n] * f;
    pos += Math.pow(2, (semis * Math.pow(j / n, curve)) / 12);
  }
}
/** Beat-Repeat: der Anfang des Bereichs wird immer wieder abgespielt, die Stücke werden kürzer */
function stutter(x, a, n, area, beat, speed) {
  const rs = Math.round(n - area), levels = Math.round(speed * 3), src = x.slice(a + rs, a + n), fd = 96;
  let lvStart = 0, lv = -1;
  for (let j = 0; j < area; j++) {
    const l = Math.min(levels, Math.floor((j / area) * (levels + 1)));
    if (l !== lv) { lv = l; lvStart = j; }
    const sl = Math.max(fd * 2, Math.round(beat / 2 / Math.pow(2, l))), q = (j - lvStart) % sl;
    x[a + rs + j] = src[q] * Math.min(1, q / fd, (sl - q) / fd);
  }
}
/** Tape-Stopp: am Ende wird das Band langsamer bis zum Stillstand */
function tapeStop(x, a, n, area) {
  const rs = Math.round(n - area), src = x.slice(a + rs, a + n);
  let pos = 0;
  for (let j = 0; j < area; j++) {
    const k = Math.floor(pos), f = pos - k, sp = 1 - j / area;
    x[a + rs + j] = k + 1 < src.length ? (src[k] * (1 - f) + src[k + 1] * f) * Math.min(1, sp * 6) : 0;
    pos += sp * sp;
  }
}
/** Tape-Start: am Anfang läuft das Band erst an (holt dabei auf) */
function tapeStart(x, a, n, area) {
  area = Math.round(area);
  const src = x.slice(a, a + n);
  let pos = 0;
  for (let j = 0; j < area; j++) {
    const sp = Math.pow(j / area, 0.6), k = Math.floor(pos), f = pos - k;
    x[a + j] = k + 1 < n ? (src[k] * (1 - f) + src[k + 1] * f) * Math.min(1, sp * 4) : 0;
    pos += sp;
  }
  // danach wieder im Takt: Rest unverändert, kurzer Übergang
  for (let j = 0; j < 96 && area + j < n; j++) { const w = j / 96; x[a + area + j] = x[a + area + j] * w + x[a + area - 1] * (1 - w); }
}
/** Glitch: einzelne Schritte werden wiederholt, umgedreht, eine Oktave höher gelesen oder stumm */
function glitch(x, a, n, st, amt, R) {
  const src = x.slice(a, a + n), steps = Math.floor(n / st), fd = 64;
  for (let k = 0; k < steps; k++) {
    if (R() > amt * 0.7) continue;
    const s0 = Math.round(k * st), len = Math.round(st), kind = Math.floor(R() * 4), prev = Math.max(0, s0 - len);
    for (let j = 0; j < len && s0 + j < n; j++) {
      let y;
      if (kind === 0) y = src[prev + (j % Math.max(fd * 2, Math.round(len / 4)))];
      else if (kind === 1) y = src[s0 + len - 1 - j] ?? 0;
      else if (kind === 2) y = src[s0 + ((j * 2) % len)] ?? 0;
      else y = 0;
      const e = Math.min(1, j / fd, (len - j) / fd);
      x[a + s0 + j] = (y || 0) * e + src[s0 + j] * (1 - e);
    }
  }
}
/** Zerstückeln: Schritte untereinander tauschen (immer innerhalb desselben Takts) */
function shuffle(x, a, n, st, inBar, amt, R) {
  const src = x.slice(a, a + n), steps = Math.floor(n / st), fd = 64;
  const map = Array.from({ length: steps }, (_, k) => k);
  for (let k = 0; k < steps; k++) {
    if (R() >= amt) continue;
    const b0 = Math.floor(k / inBar) * inBar, other = b0 + Math.floor(R() * Math.min(inBar, steps - b0));
    [map[k], map[other]] = [map[other], map[k]];
  }
  for (let k = 0; k < steps; k++) {
    if (map[k] === k) continue;
    const s0 = Math.round(k * st), f0 = Math.round(map[k] * st), len = Math.round(st);
    for (let j = 0; j < len && s0 + j < n && f0 + j < n; j++) x[a + s0 + j] = src[f0 + j] * Math.min(1, j / fd, (len - j) / fd);
  }
}

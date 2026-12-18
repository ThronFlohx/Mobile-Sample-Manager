// fxbuild.js — Baukasten: mehrere Spuren (je ein FX-Rezept aus fxsynth.js) im Takt anordnen, mischen
// und durch eine frei zusammengesteckte Effektkette schicken. Reines JS, läuft im Worker oder direkt.
//
// Projekt = { name, bpm, key, bars (1|2|4|8), end (0 Loop · 1 Einmal · 2 Mit Nachklang), layers: [Spur], chain: [Modul] }
// Spur    = { id, type, style, genes, len, c: {eigene Regler}, tone: {pitch, bright, drive, space, mel, echo, decay},
//             mode ('once' | 'loop' | 'pat'), start (16tel), steps [16 × 0/1/2], choke, vol, filt, rev, mute, solo }
// Modul   = { id, fx, on, v: {Regler 0…1}, o: {Auswahl-Index}, steps? }
import { RATE, render, fxType, styleOf, randomGenes, rng, GLOBALS, ctlDefaults, FX_TYPES, SVF, Reverb, Delay, tubeSat, applyEra, finish } from './fxsynth.js';

export const MAX_LAYERS = 6, STEPS = 16, BARS = [1, 2, 4, 8];
export const ENDS = ['Loop', 'Einmal', 'Mit Nachklang'];
export const MODES = [['once', 'Einmal'], ['loop', 'Schleife'], ['pat', 'Muster']];
/** Klang-Regler einer Spur (wie die globalen Regler im Würfeln-Modus) */
export const TONE = { pitch: 0, bright: 0.5, drive: 0.45, space: 0.3, mel: 0.3, echo: 0.5, decay: 1 };
export const CAT_COLORS = { rave: '#ff9f0a', drums: '#ff375f', krach: '#64d2ff', trans: '#bf8cff' };

const lerp = (a, b, t) => a + (b - a) * t;
const expi = (a, b, t) => a * Math.pow(b / a, t);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (v, d, a = 0, b = 1) => clamp(Number.isFinite(+v) && v !== null && v !== '' ? +v : d, a, b);
const uid = () => Math.random().toString(36).slice(2, 9);

// ---------------------------------------------------------------- Muster (16 Schritte, 0 aus · 1 an · 2 Akzent)
export const PATTERNS = [
  { id: 'four', label: '4/4', steps: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0] },
  { id: 'off', label: 'Offbeat', steps: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0] },
  { id: 'gal', label: 'Galopp', steps: [2, 0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1] },
  { id: 'all', label: '16tel', steps: [2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1] },
  { id: 'one', label: 'Nur die Eins', steps: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
];
export function randomSteps(R = Math.random) {
  const s = Array.from({ length: STEPS }, (_, i) => (i % 4 === 0 ? (R() < 0.85 ? 2 : 0) : R() < (i % 2 ? 0.25 : 0.4) ? 1 : 0));
  if (!s.some(Boolean)) s[0] = 2;
  return s;
}

// ---------------------------------------------------------------- Effektkette
// p: Regler [Schlüssel, links, rechts, Standard] · o: Auswahl [Schlüssel, [Optionen], Standard]
export const MODS = [
  { id: 'tube', label: 'Röhre', desc: 'Warm sättigen – Druck statt Kratzen', p: [['amt', 'Wenig', 'Viel', 0.5], ['tone', 'Offen', 'Dumpf', 0.35]] },
  { id: 'press', label: 'Druck', desc: 'Tiefen anheben und verdichten', p: [['amt', 'Wenig', 'Viel', 0.5]] },
  { id: 'filter', label: 'Filter', desc: 'Tief- oder Hochpass, fest oder in Bewegung', o: [['kind', ['Tiefpass', 'Hochpass', 'Bandpass'], 0], ['move', ['Fest', 'Öffnet', 'Schließt', 'Wabert'], 0]],
    p: [['freq', 'Tief', 'Hoch', 0.6], ['res', 'Weich', 'Pfeift', 0.3], ['rate', 'Langsam', 'Schnell', 0.5]] },
  { id: 'gate', label: 'Zerhacker', desc: '16 Schritte – du bestimmst, wo es durchkommt', steps: true, p: [['depth', 'Sanft', 'Hart', 1], ['len', 'Kurz', 'Voll', 0.8], ['smooth', 'Knackig', 'Weich', 0.2]] },
  { id: 'pump', label: 'Pumpen', desc: 'Duckt auf jeder Zählzeit weg, wie Sidechain', p: [['amt', 'Wenig', 'Viel', 0.6], ['rel', 'Kurz', 'Lang', 0.4]] },
  { id: 'echo', label: 'Echo', desc: 'Im Takt, mit Band-Rückweg', o: [['time', ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2'], 2]],
    p: [['mix', 'Leise', 'Laut', 0.4], ['fb', 'Kurz', 'Lange', 0.45], ['tone', 'Dumpf', 'Hell', 0.4]] },
  { id: 'verb', label: 'Hall', desc: 'Vom Kellerraum bis zur Lagerhalle', p: [['mix', 'Wenig', 'Viel', 0.35], ['size', 'Klein', 'Riesig', 0.6], ['damp', 'Hell', 'Dumpf', 0.4]] },
  { id: 'era', label: 'Gerät', desc: 'Der Dreck von damals', o: [['era', ['Akai 12-Bit', 'Kassette', 'Platte', 'Anlage am Limit'], 0]] },
  { id: 'crush', label: 'Bitcrusher', desc: 'Weniger Bits, weniger Abtastrate', p: [['bits', 'Fein', 'Grob', 0.5], ['rate', 'Fein', 'Grob', 0.3]] },
  { id: 'noise', label: 'Rauschen', desc: 'Töne zerfasern zu Rauschen', p: [['amt', 'Wenig', 'Viel', 0.4]] },
  { id: 'pitch', label: 'Tonhöhen-Fahrt', desc: 'Alles fährt runter oder rauf', o: [['dir', ['Runter', 'Rauf'], 0]], p: [['amt', 'Wenig', 'Viel', 0.4], ['curve', 'Früh', 'Spät', 0.5]] },
  { id: 'stutter', label: 'Stotter', desc: 'Wiederholt das Ende, immer schneller', o: [['area', ['Letzter Schlag', 'Letzter halber Takt', 'Letzter Takt'], 1]], p: [['speed', 'Gleich', 'Steigt', 0.6]] },
  { id: 'stop', label: 'Tape-Stopp', desc: 'Am Ende langsamer bis zum Stillstand', o: [['area', ['1 Schlag', '2 Schläge', '1 Takt'], 1]] },
  { id: 'env', label: 'Hüllkurve', desc: 'Ein- und ausblenden', p: [['in', 'Sofort', 'Langsam', 0], ['out', 'Hart', 'Langsam', 0.25]] },
  { id: 'rev', label: 'Rückwärts', desc: 'Alles rückwärts abspielen' },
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

// ---------------------------------------------------------------- Spuren
const lensFor = (T, bars) => (T.mode === 'bars' ? (T.lens.filter((l) => l <= bars).pop() ?? T.lens[0]) : T.len);
export function defaultMode(T) {
  if (T.id === 'kick') return 'pat';
  if (T.mode === 'sec' || T.cat === 'trans') return 'once';
  return 'loop';
}
/** Neue Spur. style −1 → aus den Genen bestimmen (und festhalten) */
export function newLayer(type, proj, over = {}) {
  const T = fxType(type), genes = over.genes || randomGenes();
  const style = over.style >= 0 && over.style < T.styles.length ? over.style : styleOf({ type, genes, params: { style: -1 } });
  const L = {
    id: uid(), type: T.id, style, genes, len: T.lens.includes(over.len) ? over.len : T.cat === 'trans' && T.lens.includes(proj.bars) ? proj.bars : lensFor(T, proj.bars),
    c: { ...ctlDefaults(T), ...(over.c || {}) }, tone: { ...TONE, ...(over.tone || {}) },
    mode: MODES.some(([m]) => m === over.mode) ? over.mode : defaultMode(T), start: over.start || 0, steps: (over.steps?.length === STEPS ? over.steps : T.id === 'kick' ? PATTERNS[0].steps : PATTERNS[4].steps).slice(),
    choke: over.choke ?? true, vol: over.vol ?? 0.75, filt: over.filt ?? 0.5, rev: !!over.rev, mute: false, solo: false,
  };
  return L;
}
/** Spur aus einer gewürfelten Variante (Rezept) */
export function layerFromRecipe(recipe, proj) {
  const p = recipe.params || {}, T = fxType(recipe.type);
  const tone = {}; for (const k of Object.keys(TONE)) if (p[k] != null) tone[k] = p[k];
  const style = styleOf(recipe);
  return newLayer(T.id, proj, { genes: recipe.genes.slice(), style, len: p.len, c: p.c, tone, rev: !!p.rev, mode: (T.loop || []).includes(style) ? 'loop' : undefined });
}
export const layerName = (L) => { const T = fxType(L.type); return `${T.label.replace('\u00ad', '')} · ${T.styles[L.style] ?? ''}`; };
export function layerRecipe(L, proj) {
  return {
    type: L.type, genes: L.genes,
    params: { ...GLOBALS, bpm: proj.bpm, key: proj.key, len: L.len, style: L.style, era: 0, ...TONE, ...L.tone, c: L.c, gate: 0, rev: false },
  };
}

// ---------------------------------------------------------------- Projekte
export function newProject(over = {}) {
  return { v: 1, id: uid(), name: over.name || 'Mein FX', bpm: over.bpm || 150, key: over.key ?? 9, bars: BARS.includes(over.bars) ? over.bars : 1, end: over.end ?? 0, layers: [], chain: over.chain || [newMod('tube', { v: { amt: 0.35 } }), newMod('press', { v: { amt: 0.4 } })] };
}
const L = (type, proj, over) => newLayer(type, proj, over);
export const TEMPLATES = [
  { id: 'alarm', label: 'Free-Party-Alarm', desc: 'Dub-Sirene, Trillerpfeife und Air Horn, wie von Kassette', make: (o) => {
    const p = newProject({ ...o, name: 'Alarm', bars: 2 });
    p.layers = [L('siren', p, { style: 0, len: 2, vol: 0.75 }), L('whistle', p, { style: 1, vol: 0.5 }), L('horn', p, { style: 0, vol: 0.55, filt: 0.56 })];
    p.chain = [newMod('echo', { o: { time: 1 }, v: { mix: 0.35 } }), newMod('verb', { v: { mix: 0.25 } }), newMod('era', { o: { era: 1 } })];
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
  { id: 'laser', label: 'Laser-Gewitter', desc: 'Laser-Salven und Screech, durch wabernden Filter und Echo', make: (o) => {
    const p = newProject({ ...o, name: 'Laser', bars: 2 });
    p.layers = [L('laser', p, { style: 1, vol: 0.75 }), L('screech', p, { style: 0, vol: 0.45, filt: 0.58 })];
    p.chain = [newMod('filter', { o: { move: 3 }, v: { freq: 0.8, res: 0.5, rate: 0.6 } }), newMod('echo', { o: { time: 2 }, v: { mix: 0.45, fb: 0.55 } }), newMod('verb', { v: { mix: 0.2 } })];
    return p;
  } },
  { id: 'funk', label: 'Funkspruch', desc: 'Kurzwelle mit Morse im Takt, zerknuspert', make: (o) => {
    const p = newProject({ ...o, name: 'Funkspruch', bars: 2 });
    p.layers = [L('radio', p, { style: 0, len: 2, vol: 0.6 }), L('radio', p, { style: 3, len: 2, vol: 0.7 })];
    p.chain = [newMod('crush', { v: { bits: 0.45, rate: 0.35 } }), newMod('filter', { o: { kind: 2 }, v: { freq: 0.62, res: 0.35 } }), newMod('echo', { o: { time: 3 }, v: { mix: 0.3 } })];
    return p;
  } },
  { id: 'fabrik', label: 'Fabrikhalle', desc: 'Metall-Takt, Schredder und Modem-Daten, zerhackt', make: (o) => {
    const p = newProject({ ...o, name: 'Fabrik', bars: 1 });
    p.layers = [L('metal', p, { style: 2, vol: 0.75 }), L('shred', p, { style: 2, len: 1, vol: 0.45 }), L('radio', p, { style: 2, len: 1, vol: 0.4, filt: 0.62 })];
    p.chain = [newMod('tube', { v: { amt: 0.5 } }), newMod('gate', { steps: [1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0], v: { depth: 0.7 } }), newMod('verb', { v: { mix: 0.25, size: 0.8 } })];
    return p;
  } },
  { id: 'break', label: 'Stotter-Break', desc: 'Acid und Hoover, die am Ende stottern und stehen bleiben', make: (o) => {
    const p = newProject({ ...o, name: 'Break', bars: 2, end: 1 });
    p.layers = [L('acid', p, { style: 0, len: 2, vol: 0.75 }), L('hoover', p, { style: 2, vol: 0.5 })];
    p.chain = [newMod('tube', { v: { amt: 0.4 } }), newMod('stutter', { o: { area: 1 }, v: { speed: 0.8 } }), newMod('stop', { o: { area: 0 } })];
    return p;
  } },
  { id: 'base', label: 'Mit Kick & Bass', desc: 'Kick im 4/4 + Rollbass – zum Drüberlegen deiner FX', make: (o) => {
    const p = newProject({ ...o, name: 'Tekk-Grund', bars: 1 });
    p.layers = [L('kick', p, { style: 0, mode: 'pat', steps: PATTERNS[0].steps, vol: 0.85 }), L('bass', p, { style: 1, c: { kick: 0 }, vol: 0.8 })];
    p.chain = [newMod('tube', { v: { amt: 0.45 } }), newMod('press', { v: { amt: 0.5 } })];
    return p;
  } },
];
/** Zufälliges Grundgerüst: 2–3 FX-Schichten + 2–4 Effekte, nur selten eine Kick drunter */
export function randomProject(o = {}, R = Math.random) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const p = newProject({ ...o, name: 'Zufall', bars: pick([1, 2, 2, 4]) });
  const pool = FX_TYPES.filter((t) => t.cat !== 'drums').map((t) => t.id);
  const n = R() < 0.5 ? 2 : 3;
  while (p.layers.length < n) {
    const t = pick(pool), T = fxType(t);
    if (p.layers.some((l) => l.type === t) && R() < 0.7) continue;
    const mode = T.cat === 'trans' || T.mode === 'sec' ? 'once' : R() < 0.2 ? 'pat' : 'loop';
    p.layers.push(L(t, p, { mode, steps: mode === 'pat' ? randomSteps(R) : undefined, vol: Math.round(lerp(0.5, 0.8, R()) * 100) / 100,
      filt: R() < 0.3 ? Math.round(lerp(0.55, 0.68, R()) * 100) / 100 : 0.5, tone: { mel: Math.round(R() * 60) / 100 } }));
  }
  if (R() < 0.2) p.layers.push(L('kick', p, { style: pick([0, 1, 4]), mode: 'pat', steps: PATTERNS[0].steps, vol: 0.7 }));
  const fxPool = ['tube', 'echo', 'echo', 'verb', 'verb', 'gate', 'pump', 'era', 'filter', 'filter', 'crush', 'noise', 'stutter'];
  const k = 2 + Math.floor(R() * 3), chain = [];
  while (chain.length < k) {
    const fx = pick(fxPool);
    if (chain.some((m) => m.fx === fx)) continue;
    const d = modDef(fx), m = newMod(fx);
    for (const [key] of d.p || []) m.v[key] = Math.round(lerp(0.2, 0.75, R()) * 100) / 100;
    for (const [key, opts] of d.o || []) m.o[key] = Math.floor(R() * opts.length);
    if (fx === 'filter') { m.o.move = pick([0, 1, 3, 3]); m.o.kind = pick([0, 0, 2]); m.v.freq = Math.round(lerp(0.5, 0.85, R()) * 100) / 100; }
    if (d.steps) m.steps = randomSteps(R).map((v) => (v ? 1 : 0));
    chain.push(m);
  }
  const order = ['crush', 'era', 'noise', 'filter', 'tube', 'gate', 'pump', 'stutter', 'echo', 'verb'];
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
    return { ...n, id: l.id || n.id, mute: !!l.mute, solo: !!l.solo, steps: Array.isArray(l.steps) && l.steps.length === STEPS ? l.steps.map((v) => Math.round(num(v, 0, 0, 2))) : n.steps,
      start: Math.round(num(l.start, 0, 0, q.bars * STEPS - 1)), mode: MODES.some(([m]) => m === l.mode) ? l.mode : n.mode };
  });
  q.chain = (Array.isArray(p?.chain) ? p.chain : q.chain).filter((m) => m && MODS.some((d) => d.id === m.fx)).slice(0, 12).map((m) => ({ ...newMod(m.fx, m), id: m.id || uid() }));
  return q;
}
export const projectSamples = (proj) => {
  const N = Math.round(((proj.bars * 4 * 60) / proj.bpm) * RATE);
  return proj.end === 2 ? N + Math.round(((4 * 60) / proj.bpm) * RATE) : N;
};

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
  for (const Ly of layers) {
    const src = layerPcm(Ly, { ...proj, bpm }, cache);
    const buf = placeLayer(Ly, src, N, step, bars);
    lanes.push({ id: Ly.id, peaks: peaksOf(buf, 160) });
    if (anySolo ? !Ly.solo : Ly.mute) continue;
    const v = num(Ly.vol, 0.75), gain = v * v * 1.8;
    for (let i = 0; i < N; i++) mix[i] += buf[i] * gain;
  }
  const tailN = end === 2 ? Math.round(((4 * 60) / bpm) * RATE) : 0;
  // Loop: zweimal hintereinander durch die Kette, die zweite Hälfte nehmen – so klingen Echo und Hall über die Naht weiter
  const segs = end === 0 ? 2 : 1, x = new Float32Array(end === 0 ? 2 * N : N + tailN);
  x.set(mix); if (end === 0) x.set(mix, N);
  normalize(x, 0.9);
  runChain(x, proj.chain || [], { N, segs, bpm, step });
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
function placeLayer(Ly, src0, N, step, bars) {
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
    const trig = [];
    for (let b = 0; b < bars; b++) for (let k = 0; k < STEPS; k++) { const s = Ly.steps?.[k]; if (s) trig.push([Math.round((b * STEPS + k) * step), s === 2 ? 1 : 0.6]); }
    trig.forEach(([t, vel], j) => put(t, vel, Ly.choke !== false && trig[j + 1] ? trig[j + 1][0] : N + S));
  } else {
    let t = Math.round(clamp(Ly.start || 0, 0, bars * STEPS - 1) * step);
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
function runChain(x, chain, ctx) {
  const beat = (60 / ctx.bpm) * RATE;
  // Abschnitte, auf die zeitabhängige Module (Stotter, Stopp, Hüllkurve …) einzeln wirken
  const segsOf = () => (ctx.segs === 2 ? [[0, ctx.N], [ctx.N, ctx.N]] : [[0, ctx.N]]);
  const posOf = (i) => (i < ctx.N ? i : ctx.segs === 2 ? i - ctx.N : ctx.N - 1); // Position im Takt-Raster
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
      case 'pump': {
        const rel = expi(0.03, 0.45, v.rel) * RATE, at = RATE * 0.004;
        for (let i = 0; i < L; i++) {
          const tb = posOf(i) % beat, e = tb < at ? tb / at : Math.exp(-(tb - at) / rel);
          x[i] *= 1 - v.amt * 0.95 * e;
        }
        break;
      }
      case 'echo': {
        const dl = new Delay(beat * [0.25, 0.5, 0.75, 1, 1.5, 2][o.time], lerp(0.1, 0.85, v.fb), expi(700, 12000, v.tone)), mx = v.mix * 1.3;
        for (let i = 0; i < L; i++) x[i] += dl.run(x[i]) * mx;
        break;
      }
      case 'verb': {
        const rv = new Reverb(lerp(0.72, 0.95, v.size), lerp(0.05, 0.75, v.damp)), wet = v.mix * 1.1, dry = 1 - v.mix * 0.45;
        for (let i = 0; i < L; i++) x[i] = x[i] * dry + rv.run(x[i]) * wet;
        break;
      }
      case 'era': applyEra(x, o.era + 1, () => 0.5, rng(seed)); break;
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
      case 'pitch': for (const [a, n] of segsOf()) pitchRide(x, a, n, (o.dir ? 1 : -1) * lerp(2, 30, v.amt), expi(0.3, 3, v.curve)); break;
      case 'stutter': for (const [a, n] of segsOf()) stutter(x, a, n, Math.min(n, beat * [1, 2, 4][o.area]), beat, v.speed); break;
      case 'stop': for (const [a, n] of segsOf()) tapeStop(x, a, n, Math.min(n, beat * [1, 2, 4][o.area])); if (ctx.segs === 1) x.fill(0, ctx.N); break;
      case 'env': for (const [a, n] of segsOf()) {
        const fi = v.in * n * 0.95, fo = Math.max(RATE * 0.004, v.out * n * 0.95);
        for (let j = 0; j < n; j++) { const gi = fi > 1 ? Math.min(1, j / fi) : 1, go = Math.min(1, (n - j) / fo); x[a + j] *= gi * gi * go * go; }
        if (ctx.segs === 1) x.fill(0, ctx.N);
      } break;
      case 'rev': for (const [a, n] of segsOf()) x.subarray(a, a + n).reverse(); break;
    }
    // Nichtlineare Module brauchen einen festen Pegel; danach wieder auf Arbeitspegel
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

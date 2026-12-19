// melotheory.js — Grundlagen des Melo-Builders: Tonhöhen, Skalen, Projekt-Modell (6 Spuren + Kick),
// Kick-Raster, freie Pitch-Kurven, Effekte pro Ton, Bearbeitungs-Werkzeuge, MIDI-Export (mehrspurig, mit Pitchbend).
// Reine Logik ohne DOM – wird von UI, Worker, Riff-Baukasten und Tests geteilt.

export const SPB = 16; // 16tel pro Takt
export const PBR = 4; // Punkte der Pitch-Kurve pro 16tel
export const PB_MAX = 24;
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
export const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const BARS = [1, 2, 4, 8, 16];
export const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? clamp(+v, lo, hi) : d);

// ---------------------------------------------------------------- Skalen (dunkel zuerst)
export const SCALES = [
  { id: 'phryg', name: 'Phrygisch', short: 'phryg', iv: [0, 1, 3, 5, 7, 8, 10], desc: 'Kleine Sekunde über dem Grundton – das Fundament böser Riffs' },
  { id: 'moll', name: 'Moll', short: 'moll', iv: [0, 2, 3, 5, 7, 8, 10], desc: 'Natürliches Moll – düster, aber offen' },
  { id: 'harm', name: 'Harmonisch Moll', short: 'harm', iv: [0, 2, 3, 5, 7, 8, 11], desc: 'Übermäßige Sekunde – dramatisch, finster-orientalisch' },
  { id: 'phrdom', name: 'Phrygisch-Dominant', short: 'phr-dom', iv: [0, 1, 4, 5, 7, 8, 10], desc: 'b2 plus große Terz – aggressiv und schräg' },
  { id: 'lokr', name: 'Lokrisch', short: 'lokr', iv: [0, 1, 3, 5, 6, 8, 10], desc: 'Verminderte Quinte im Zentrum – instabil, verstörend' },
  { id: 'ungar', name: 'Ungarisch Moll', short: 'ungar', iv: [0, 2, 3, 6, 7, 8, 11], desc: 'Zwei übermäßige Sekunden – theatralisch finster' },
  { id: 'dim', name: 'Vermindert', short: 'dim', iv: [0, 1, 3, 4, 6, 7, 9, 10], desc: 'Halbton-Ganzton, symmetrisch – Horror und Taumel' },
  { id: 'dor', name: 'Dorisch', short: 'dor', iv: [0, 2, 3, 5, 7, 9, 10], desc: 'Moll mit großer Sexte – groovig, weniger finster' },
  { id: 'mixo', name: 'Mixolydisch', short: 'mixo', iv: [0, 2, 4, 5, 7, 9, 10], desc: 'Dur mit kleiner Septime – frech, euphorisch' },
  { id: 'chrom', name: 'Chromatisch', short: 'chrom', iv: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], desc: 'Keine Tonart – nur Intervalle und Reibung' },
];
export const scaleById = (id) => SCALES.find((s) => s.id === id) || SCALES[0];
export const inScale = (m, root, scale) => scaleById(scale).iv.includes(mod(m - root, 12));
/** Grundton der Hauptlage (G3 … F#4) */
export const tonicOf = (root) => 55 + mod(root - 7, 12);
/** Nächster Skalenton (bei Gleichstand: dir < 0 nach unten, sonst nach oben) */
export function snapScale(m, root, scale, dir = 0) {
  if (inScale(m, root, scale)) return m;
  for (let k = 1; k < 7; k++) {
    const a = inScale(m - k, root, scale), b = inScale(m + k, root, scale);
    if (a && b) return dir < 0 ? m - k : m + k;
    if (b) return m + k;
    if (a) return m - k;
  }
  return m;
}
/** Diatonisch verschieben (Stufen innerhalb der Skala); Fremdtöne behalten ihren Abstand */
export function stepScale(m, steps, root, scale) {
  const iv = scaleById(scale).iv, n = iv.length, rel = m - root, oct = Math.floor(rel / 12), pc = mod(rel, 12);
  let k = iv.findIndex((x) => x >= pc); if (k < 0) k = n;
  const off = (iv[k] ?? 12) - pc, K = oct * n + k + steps;
  return root + Math.floor(K / n) * 12 + iv[mod(K, n)] - off;
}

// ---------------------------------------------------------------- Effekte pro Ton (vor allem Pitch)
export const FX = [[0, 'Normal', ''], [1, 'Hochziehen', '↗'], [2, 'Abfallen', '↘'], [3, 'Triller', '〰'], [4, 'Kipper', '⤴'],
  [5, 'Sturzflug', '⇊'], [6, 'Rakete', '⇈'], [7, 'Zappeln', '✱'], [8, 'Jaulen', '∩'], [9, 'Wobbeln', '≈']];
function hashN(n) { let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
/** Tonhöhen-Verlauf eines Effekts in Halbtönen; x = Position im Ton in 16teln, len = Tonlänge in 16teln (für MIDI-Pitchbend) */
export function fxCurve(fx, x, len, tr = 2, key = 0) {
  const u = clamp(x / Math.max(0.5, len), 0, 1);
  switch (fx) {
    case 1: { const v = Math.max(0, 1 - x / 1.3); return -5 * v * v; }
    case 2: { const w = (u - 0.4) / 0.6; return w > 0 ? -10 * Math.pow(Math.min(w, 1.8), 1.6) : 0; }
    case 3: return Math.floor(x * 2) % 2 ? tr : 0;
    case 4: return x < 0.5 ? 12 : 0;
    case 5: return -24 * Math.pow(u, 1.5);
    case 6: return 24 * Math.pow(u, 1.8) - 5;
    case 7: return Math.round((hashN(key + Math.floor(x * 4)) * 2 - 1) * 7);
    case 8: return 12 * Math.sin(Math.PI * u);
    case 9: return 3 * Math.sin(2 * Math.PI * x);
    default: return 0;
  }
}

// ---------------------------------------------------------------- Kick
const FULL = [0, 4, 8, 12];
export const KICK_PATS = [
  { id: 'durch', name: 'Durchgehend', desc: 'Kick auf jedem Schlag', f: () => FULL },
  { id: 'halb', name: 'Halb-halb', desc: 'Vorne Kick, hinten Melo', f: () => [0, 4] },
  { id: 'pingpong', name: 'Pingpong', desc: 'Kick und Melo im Wechsel', f: () => [0, 8] },
  { id: 'wechsel', name: 'Takt-Wechsel', desc: 'Ein Takt Kick, ein Takt Melo', f: (b) => (b % 2 ? [] : FULL) },
  { id: 'dreieins', name: 'Drei-eins', desc: 'Drei Takte Kick, ein Takt Melo', f: (b) => (b % 4 === 3 ? [0] : FULL) },
  { id: 'loecher', name: 'Löcher', desc: 'Letzter Schlag frei', f: () => [0, 4, 8] },
  { id: 'stolper', name: 'Stolpern', desc: 'Zu früh und zu spät', f: () => [0, 4, 7, 10, 12] },
  { id: 'roll', name: 'Roll', desc: 'Kick-Roll am Ende jedes zweiten Takts', f: (b) => (b % 2 ? [0, 4, 8, 12, 13, 14, 15] : FULL) },
  { id: 'chaos', name: 'Chaos', desc: 'Jeder Takt anders', f: (b) => [[0, 4], [0, 8, 10], FULL, [0, 3, 6], [], [0, 12, 14], [0, 4, 8, 12, 13, 14, 15], [4, 8]][(b * 5 + 3) % 8] },
  { id: 'aus', name: 'Keine Kick', desc: 'Nur Melo', f: () => [] },
];
export const kickPatById = (id) => KICK_PATS.find((k) => k.id === id) || KICK_PATS[0];
export function setKickPat(d, id, bars = null) {
  const k = kickPatById(id);
  for (let b = 0; b < d.bars; b++) if (!bars || bars.includes(b)) d.kick.steps[b] = k.f(b).slice();
  return d;
}
export function kickHits(d) { const out = []; d.kick.steps.forEach((st, b) => { for (const s of st) out.push(b * SPB + s); }); return out.sort((a, c) => a - c); }
/** Schritte, die eine Kick belegt (vom Schlag bis zur nächsten Kick, höchstens ein Viertel) */
export function kickZone(d) {
  const h = d.kick.on ? kickHits(d) : [], z = new Set(), N = d.bars * SPB;
  h.forEach((t, i) => { const end = Math.min(i + 1 < h.length ? h[i + 1] : N, t + 4); for (let s = t; s < end; s++) z.add(s); });
  return z;
}

// ---------------------------------------------------------------- Pitch-Kurve (pro Spur)
export const PB_PRESETS = [
  { id: 'sturz', name: 'Sturzflug', f: (u) => -PB_MAX * Math.pow(u, 1.6) },
  { id: 'rakete', name: 'Rakete', f: (u) => -12 + 24 * Math.pow(u, 1.8) },
  { id: 'sirene', name: 'Sirene', f: (u) => 7 * Math.sin(2 * Math.PI * u * 2) },
  { id: 'jaulen', name: 'Jaulen', f: (u) => 12 * Math.sin(Math.PI * ((u * 2) % 1)) },
  { id: 'treppe', name: 'Treppe runter', f: (u) => -3 * Math.floor(u * 8) },
  { id: 'zappel', name: 'Zappeln', f: (u, R) => (R ? R[Math.floor(u * 32)] : 0) },
  { id: 'wackel', name: 'Wackeln', f: (u) => 1.5 * Math.sin(2 * Math.PI * u * 16) },
  { id: 'leiern', name: 'Leiern', f: (u) => 0.8 * Math.sin(2 * Math.PI * u * 1.5) - 0.4 * Math.sin(2 * Math.PI * u * 5) },
  { id: 'kipp', name: 'Abkippen', f: (u) => (u < 0.75 ? 0 : -18 * Math.pow((u - 0.75) * 4, 1.3)) },
  { id: 'kriechen', name: 'Hochkriechen', f: (u) => 2 * u },
];
export const hasPb = (t) => !!t.pb && t.pb.some((v) => v !== 0);
export function pbAt(t, x) {
  const pb = t.pb;
  if (!pb || !pb.length) return 0;
  const i = x * PBR, k = Math.floor(i), f = i - k, n = pb.length;
  return (pb[mod(k, n)] || 0) * (1 - f) + (pb[mod(k + 1, n)] || 0) * f;
}
function ensurePb(t, bars) { const n = bars * SPB * PBR; if (!t.pb || t.pb.length !== n) t.pb = Array.from({ length: n }, (_, i) => (t.pb && t.pb[i]) || 0); return t.pb; }
export function drawPb(d, role, x0, y0, x1, y1) {
  const pb = ensurePb(d.tracks[role], d.bars);
  if (x1 < x0) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
  const a = Math.max(0, Math.round(x0 * PBR)), b = Math.min(pb.length - 1, Math.round(x1 * PBR));
  for (let i = a; i <= b; i++) { const t = b === a ? 0 : (i - a) / (b - a); pb[i] = Math.round(clamp(y0 + (y1 - y0) * t, -PB_MAX, PB_MAX) * 10) / 10; }
  return d;
}
export function pbPreset(d, role, bars, id, seed = 1, amt = 1) {
  const t = d.tracks[role], pb = ensurePb(t, d.bars), p = PB_PRESETS.find((x) => x.id === id) || PB_PRESETS[0];
  const R = rng(seed * 31 + 7), steps = Array.from({ length: 33 }, () => Math.round((R() * 2 - 1) * 12)), n = SPB * PBR;
  for (const b of bars) for (let i = 0; i < n; i++) pb[b * n + i] = Math.round(p.f(i / n, steps) * amt * 10) / 10;
  return d;
}
export function pbClear(d, role, bars) {
  const t = d.tracks[role];
  if (!t.pb || !t.pb.length) return d;
  const n = SPB * PBR;
  for (let i = 0; i < t.pb.length; i++) if (bars.includes(Math.floor(i / n))) t.pb[i] = 0;
  if (!hasPb(t)) t.pb = [];
  return d;
}

// ---------------------------------------------------------------- Zufall (reproduzierbar)
export function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

// ---------------------------------------------------------------- Spuren & Projekt
export const TW_DEF = () => ({ oct: 0, bright: 0.5, len: 0.5, drive: 0.5, echo: 0.5, rev: 0.5 });
export const ROLES = [
  { id: 'lead', name: 'Lead', desc: 'Hauptriff', poly: false, color: '#ff9f0a', inst: 'hardlead', vol: 0.9, ch: 0 },
  { id: 'konter', name: 'Layer', desc: 'Doppelung des Riffs (Oktave, Terz)', poly: false, color: '#64d2ff', inst: 'hardlead', vol: 0.6, ch: 1 },
  { id: 'stab', name: 'Stabs', desc: 'Hits, Cluster, Akkord-Stöße', poly: true, color: '#bf8cff', inst: 'ravestab', vol: 0.6, ch: 2 },
  { id: 'bass', name: 'Bass', desc: 'Bass zwischen den Kicks', poly: false, color: '#ff375f', inst: 'offbeatbass', vol: 0.7, ch: 3 },
  { id: 'fx', name: 'FX', desc: 'Schreie, Stürze, Einwürfe', poly: false, color: '#30d158', inst: 'fiepser', vol: 0.6, ch: 4 },
  { id: 'perc', name: 'Perc', desc: 'Metall, Hats, Clap', poly: true, color: '#ffd60a', inst: 'metallhit', vol: 0.5, ch: 5 },
];
export const ROLE_IDS = ROLES.map((r) => r.id);
export const roleById = (id) => ROLES.find((r) => r.id === id) || ROLES[0];
export const SRC_TYPES = [['synth', 'Synth'], ['fx', 'FX-Ton'], ['kicktop', 'Kick-Top'], ['lib', 'Sample']];
export function defaultTrack(role) {
  const R = roleById(role);
  return { role, on: role === 'lead', mute: false, solo: false, poly: R.poly, vol: R.vol, src: { type: 'synth', inst: R.inst, fx: { type: 'screech', style: 0, seed: 1 }, lib: null, base: 60, oneshot: false }, tw: TW_DEF(), notes: [], pb: [] };
}
export function defaultDesign() {
  return {
    v: 2, name: '', bpm: 190, root: 0, scale: 'phryg', bars: 8, swing: 0, pump: 0.35,
    tracks: Object.fromEntries(ROLE_IDS.map((r) => [r, defaultTrack(r)])),
    kick: { on: true, own: true, hat: true, vol: 0.8, steps: Array.from({ length: 8 }, () => FULL.slice()) },
    riff: null, gen: null,
  };
}
export const audible = (d, role) => { const t = d.tracks[role], solo = ROLE_IDS.some((r) => d.tracks[r].solo); return t.on && !t.mute && (!solo || t.solo); };

export function cleanNote(n, N) {
  const s = Math.max(0, Math.round(+n.s || 0));
  return { s, l: Math.max(1, Math.min(N - s, Math.round(num(n.l, 1, 256, 1)))), m: Math.round(num(n.m, 24, 108, 60)), v: Math.round(num(n.v, 0.05, 1, 0.8) * 100) / 100, sl: !!n.sl, fx: Math.round(num(n.fx, 0, 9, 0)) };
}
/** Einstimmige Spur: keine Überlappungen (spätere Töne kürzen frühere); mehrstimmig: keine Doppel */
export function fixOverlaps(notes, poly = false) {
  notes.sort((a, b) => a.s - b.s || b.m - a.m);
  if (poly) { const seen = new Set(); return notes.filter((n) => { const k = n.s + ':' + n.m; if (seen.has(k)) return false; seen.add(k); return true; }); }
  const out = [];
  for (const n of notes) {
    const p = out[out.length - 1];
    if (p && p.s === n.s) continue;
    if (p && p.s + p.l > n.s) p.l = Math.max(1, n.s - p.s);
    out.push(n);
  }
  return out;
}
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
export function sanitize(d0, instIds = null) {
  const d = isObj(d0) ? d0 : {};
  const o = { v: 2 };
  o.name = String(d.name || '').slice(0, 11);
  o.bpm = Math.round(num(d.bpm, 120, 230, 190));
  o.root = Math.round(num(d.root, 0, 11, 0));
  o.scale = SCALES.some((s) => s.id === d.scale) ? d.scale : 'phryg';
  o.bars = BARS.includes(+d.bars) ? +d.bars : 8;
  o.swing = Math.round(num(d.swing, 0, 0.4, 0) * 100) / 100;
  o.pump = Math.round(num(d.pump, 0, 1, 0.35) * 100) / 100;
  const N = o.bars * SPB;
  o.tracks = {};
  for (const r of ROLE_IDS) {
    const T = defaultTrack(r), t = isObj(d.tracks?.[r]) ? d.tracks[r] : {};
    const src = isObj(t.src) ? t.src : {};
    const x = {
      role: r, on: t.on === undefined ? T.on : !!t.on, mute: !!t.mute, solo: !!t.solo, poly: t.poly === undefined ? T.poly : !!t.poly, vol: num(t.vol, 0, 1, T.vol),
      src: {
        type: SRC_TYPES.some(([k]) => k === src.type) ? src.type : 'synth',
        inst: typeof src.inst === 'string' && (!instIds || instIds.includes(src.inst)) ? src.inst : T.src.inst,
        fx: isObj(src.fx) ? { type: String(src.fx.type || 'screech'), style: Math.round(num(src.fx.style, 0, 9, 0)), seed: Math.round(num(src.fx.seed, 1, 1e9, 1)) } : { ...T.src.fx },
        lib: isObj(src.lib) && src.lib.uid ? { uid: String(src.lib.uid), name: String(src.lib.name || '').slice(0, 20) } : null,
        base: Math.round(num(src.base, 24, 96, 60)), oneshot: !!src.oneshot,
      },
      tw: { ...TW_DEF(), ...(isObj(t.tw) ? t.tw : {}) },
    };
    for (const k of Object.keys(TW_DEF())) x.tw[k] = num(x.tw[k], k === 'oct' ? -2 : 0, k === 'oct' ? 2 : 1, TW_DEF()[k]);
    x.tw.oct = Math.round(x.tw.oct);
    x.notes = fixOverlaps((Array.isArray(t.notes) ? t.notes : []).filter((n) => n && +n.s < N && +n.s >= 0).map((n) => cleanNote(n, N)), x.poly);
    const npb = N * PBR;
    x.pb = Array.isArray(t.pb) && t.pb.length ? Array.from({ length: npb }, (_, i) => Math.round(num(t.pb[i % t.pb.length], -PB_MAX, PB_MAX, 0) * 10) / 10) : [];
    if (x.pb.length && !x.pb.some((v) => v !== 0)) x.pb = [];
    o.tracks[r] = x;
  }
  const k = isObj(d.kick) ? d.kick : {};
  o.kick = { on: k.on === undefined ? true : !!k.on, own: k.own === undefined ? true : !!k.own, hat: k.hat === undefined ? true : !!k.hat, vol: num(k.vol, 0, 1, 0.8) };
  o.kick.steps = Array.from({ length: o.bars }, (_, b) => (Array.isArray(k.steps) && Array.isArray(k.steps[b]) ? [...new Set(k.steps[b].map((s) => Math.round(+s)).filter((s) => s >= 0 && s < SPB))].sort((x, y) => x - y) : FULL.slice()));
  o.riff = isObj(d.riff) ? d.riff : null;
  o.gen = isObj(d.gen) ? d.gen : null;
  return o;
}

// ---------------------------------------------------------------- Lesen & Takte
export const barNotes = (t, b) => t.notes.filter((n) => n.s >= b * SPB && n.s < (b + 1) * SPB);
export function replaceBars(t, bars, notes) {
  const set = new Set(bars);
  t.notes = fixOverlaps(t.notes.filter((n) => !set.has(Math.floor(n.s / SPB))).concat(notes), t.poly);
  return t;
}
/** Taktzahl ändern: Längeres wiederholt das Vorhandene, Kürzeres schneidet ab */
export function setBars(d, bars) {
  const old = d.bars, N = bars * SPB;
  if (bars === old) return d;
  for (const r of ROLE_IDS) {
    const t = d.tracks[r];
    if (bars > old) {
      const add = [];
      for (let b = old; b < bars; b++) for (const n of barNotes(t, b % old)) add.push({ ...n, s: n.s + (b - (b % old)) * SPB });
      t.notes = fixOverlaps(t.notes.concat(add), t.poly);
      if (t.pb.length) { const n = SPB * PBR * old; t.pb = Array.from({ length: N * PBR }, (_, i) => t.pb[i % n]); }
    } else {
      t.notes = t.notes.filter((n) => n.s < N).map((n) => ({ ...n, l: Math.min(n.l, N - n.s) }));
      if (t.pb.length) t.pb = t.pb.slice(0, N * PBR);
    }
  }
  d.kick.steps = Array.from({ length: bars }, (_, b) => (d.kick.steps[b] || d.kick.steps[b % old] || FULL).slice());
  if (d.plan) d.plan = Array.from({ length: bars }, (_, b) => ({ ...(d.plan[b] || d.plan[b % old]) }));
  d.bars = bars;
  return d;
}

// ---------------------------------------------------------------- Bearbeiten (eine Spur, ausgewählte Takte)
export const EDITS = [
  ['up1', 'Halbton +'], ['down1', 'Halbton −'], ['up12', 'Oktave +'], ['down12', 'Oktave −'],
  ['stepup', 'Skalenstufe +'], ['stepdown', 'Skalenstufe −'], ['invert', 'Umkehren'], ['retro', 'Krebs'],
  ['double', 'Doppelt schnell'], ['half', 'Halb so schnell'], ['stutter', 'Stottern'], ['gaps', 'Kick-Lücken'],
  ['snap', 'In die Skala'], ['legato', 'Legato'], ['staccato', 'Staccato'], ['humanize', 'Humanize'],
  ['accent', 'Offbeat-Akzente'], ['quant8', 'Quantisieren 1/8'], ['shiftl', '1/16 früher'], ['shiftr', '1/16 später'],
];
export function edit(d0, role, name, bars, seed = 1) {
  const d = JSON.parse(JSON.stringify(d0)), t = d.tracks[role], N = d.bars * SPB, set = new Set(bars);
  const sel = (n) => set.has(Math.floor(n.s / SPB));
  const R = rng(seed * 977 + 13);
  const map = (fn) => { t.notes = t.notes.map((n) => (sel(n) ? fn(n) : n)).filter(Boolean); };
  const perBar = (fn) => { for (const b of bars) { const ns = barNotes(t, b); replaceBars(t, [b], fn(ns, b * SPB)); } };
  switch (name) {
    case 'up1': case 'down1': case 'up12': case 'down12': { const k = { up1: 1, down1: -1, up12: 12, down12: -12 }[name]; map((n) => ({ ...n, m: clamp(n.m + k, 24, 108) })); break; }
    case 'stepup': case 'stepdown': map((n) => ({ ...n, m: clamp(stepScale(n.m, name === 'stepup' ? 1 : -1, d.root, d.scale), 24, 108) })); break;
    case 'invert': perBar((ns) => { if (!ns.length) return ns; const a = ns[0].m; return ns.map((n) => ({ ...n, m: clamp(2 * a - n.m, 24, 108) })); }); break;
    case 'retro': perBar((ns) => { const ps = ns.map((n) => n.m).reverse(); return ns.map((n, i) => ({ ...n, m: ps[i] })); }); break;
    case 'double': perBar((ns, o) => { const h = ns.map((n) => ({ ...n, s: o + Math.floor((n.s - o) / 2), l: Math.max(1, Math.round(n.l / 2)) })); return h.concat(h.map((n) => ({ ...n, s: n.s + 8 }))); }); break;
    case 'half': perBar((ns, o) => ns.filter((n) => n.s - o < 8).map((n) => ({ ...n, s: o + (n.s - o) * 2, l: Math.min(n.l * 2, SPB - (n.s - o) * 2) }))); break;
    case 'stutter': perBar((ns, o) => ns.flatMap((n) => (n.l >= 2 ? Array.from({ length: Math.min(n.l, o + SPB - n.s) }, (_, i) => ({ ...n, s: n.s + i, l: 1, fx: i ? 0 : n.fx, v: i ? Math.max(0.3, n.v - 0.15) : n.v })) : [n]))); break;
    case 'gaps': { const z = kickZone(d); t.notes = t.notes.filter((n) => !(sel(n) && z.has(n.s))); break; }
    case 'snap': map((n) => ({ ...n, m: snapScale(n.m, d.root, d.scale) })); break;
    case 'legato': { const all = t.notes; t.notes = all.map((n, i) => { if (!sel(n)) return n; const nx = all.slice(i + 1).find((q) => q.s > n.s); return { ...n, l: Math.max(1, (nx ? nx.s : Math.min(N, n.s + 4)) - n.s) }; }); break; }
    case 'staccato': map((n) => ({ ...n, l: 1, sl: false })); break;
    case 'humanize': map((n) => ({ ...n, v: Math.round(clamp(n.v + (R() - 0.5) * 0.3, 0.3, 1) * 100) / 100 })); break;
    case 'accent': map((n) => ({ ...n, v: n.s % 4 === 2 ? 1 : n.s % 2 ? 0.7 : 0.82 })); break;
    case 'quant8': map((n) => { const s = Math.round(n.s / 2) * 2; return s >= N ? null : { ...n, s, l: Math.max(2, Math.round(n.l / 2) * 2) }; }); break;
    case 'shiftl': case 'shiftr': { const k = name === 'shiftl' ? -1 : 1; map((n) => { const s = n.s + k; return s < 0 || s >= N ? null : { ...n, s }; }); break; }
    case 'clear': t.notes = t.notes.filter((n) => !sel(n)); break;
    default:
  }
  t.notes = fixOverlaps(t.notes.map((n) => cleanNote(n, N)), t.poly);
  return d;
}

// ---------------------------------------------------------------- MIDI (Typ 1, 96 TPQ, Pitchbend ±24 für Effekte und Kurven)
function vlq(n) { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; }
const GM = { lead: 81, konter: 84, stab: 50, bass: 38, fx: 99, perc: 115 };
/**
 * tracks: [{ name, notes, ch, poly, pb, prog }] · drums: [{ name, hits: [{ s, m, v }] }] auf Kanal 10.
 * Einstimmige Spuren: Slides als überlappende Töne (Legato/Glide im Synth), Pitch-Effekte und Kurve als Pitchbend.
 */
export function toMidi(tracks, bpm, drums = [], swing = 0) {
  const sw = (s) => s + (swing && (s & 1) ? swing : 0);
  const TPQ = 96, tick = TPQ / 4, chunks = [];
  const us = Math.round(60000000 / bpm);
  chunks.push([0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x2f, 0]);
  const enc = (s) => [...new TextEncoder().encode(s)];
  // Ereignis: [Zeit, Reihenfolge, ...Bytes]
  const trackBytes = (name, ev) => {
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const nm = enc(name), bytes = [0, 0xff, 0x03, ...vlq(nm.length), ...nm];
    let last = 0;
    for (const e of ev) { const t = Math.max(last, Math.round(e[0])); bytes.push(...vlq(t - last), ...e.slice(2)); last = t; }
    bytes.push(0, 0xff, 0x2f, 0);
    return bytes;
  };
  for (const t of tracks) {
    const ch = t.ch & 15, ev = [];
    ev.push([0, -2, 0xc0 | ch, (t.prog ?? 81) & 127], [0, -1, 0xb0 | ch, 101, 0], [0, -1, 0xb0 | ch, 100, 0], [0, -1, 0xb0 | ch, 6, 24], [0, -1, 0xb0 | ch, 38, 0]);
    const ns = t.notes.slice().sort((a, b) => a.s - b.s);
    ns.forEach((n, i) => {
      const next = ns.slice(i + 1).find((q) => q.s > n.s);
      const on = sw(n.s) * tick, legato = !t.poly && n.sl && next && next.s <= n.s + n.l + 4;
      const off = legato ? sw(next.s) * tick + 2 : Math.max(on + 1, (n.s + n.l) * tick - 1);
      ev.push([on, 3, 0x90 | ch, n.m, Math.max(1, Math.round(127 * n.v))], [off, 0, 0x80 | ch, n.m, 0]);
    });
    if (!t.poly && ns.length) {
      let lastV = 8192;
      const N = Math.max(...ns.map((n) => n.s + n.l));
      for (let q = 0; q < N * 4; q++) {
        const x = q / 4, n = ns.find((k) => x >= k.s && x < k.s + k.l);
        let semi = t.pb && t.pb.length ? pbAt(t, x) : 0;
        if (n && n.fx) semi += fxCurve(n.fx, x - n.s, n.l, 2, n.s * 64);
        const v = clamp(Math.round(8192 + (semi / 24) * 8191), 0, 16383);
        if (v !== lastV) { ev.push([x * tick, 2, 0xe0 | ch, v & 127, v >> 7]); lastV = v; }
      }
      if (lastV !== 8192) ev.push([N * tick, 2, 0xe0 | ch, 0, 64]);
    }
    chunks.push(trackBytes(t.name, ev));
  }
  for (const dr of drums) {
    const ev = [];
    for (const h of dr.hits) ev.push([h.s * tick, 3, 0x99, h.m, Math.max(1, Math.round(127 * (h.v ?? 1)))], [h.s * tick + tick - 1, 0, 0x89, h.m, 0]);
    chunks.push(trackBytes(dr.name, ev));
  }
  const out = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, chunks.length, 0, TPQ];
  for (const c of chunks) out.push(0x4d, 0x54, 0x72, 0x6b, (c.length >>> 24) & 255, (c.length >>> 16) & 255, (c.length >>> 8) & 255, c.length & 255, ...c);
  return new Uint8Array(out);
}
/** MIDI fürs ganze Projekt: jede aktive Spur, dazu Kick und Hihat auf Kanal 10 */
export function projectMidi(d) {
  const tr = [];
  for (const R of ROLES) { const t = d.tracks[R.id]; if (t.on && t.notes.length) tr.push({ name: R.name, notes: t.notes, ch: R.ch, poly: t.poly, pb: t.pb, prog: GM[R.id] }); }
  const drums = [];
  if (d.kick.on) drums.push({ name: 'Kick', hits: kickHits(d).map((s) => ({ s, m: 36, v: 1 })) });
  if (d.kick.hat) { const h = []; for (let b = 0; b < d.bars; b++) for (const s of [2, 6, 10, 14]) h.push({ s: b * SPB + s, m: 42, v: 0.7 }); drums.push({ name: 'Hihat', hits: h }); }
  return toMidi(tr, d.bpm, drums, d.swing || 0);
}

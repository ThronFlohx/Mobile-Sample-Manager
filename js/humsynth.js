// humsynth.js — Klangerzeuger für gesummte Melodien: 50 Presets aus Synths und Instrumenten.
// Engines: Analog (PolyBLEP-Oszillatoren, Supersaw, Zustandsvariablen-Filter), FM, gezupfte Saite (Karplus-Strong),
// Additiv (Orgel, Klavier, Mallets), Formant (Chor), Atem (Flöten). Danach Verzerrer, Bitcrusher, Chorus, Echo, Hall.
// Gerendert wird als nahtloser Loop: Ausklang, Echo und Hall laufen über das Ende auf den Anfang.

export const RATE = 48000;
const TAU = Math.PI * 2;
const hzOf = (m) => 440 * Math.pow(2, (m - 69) / 12);

export const CATS = [
  ['rave', 'Rave & Hardtekk'], ['lead', 'Synth-Leads'], ['bass', 'Bass'], ['keys', 'Tasten'],
  ['pluck', 'Zupfen & Saiten'], ['pad', 'Flächen & Chor'], ['wind', 'Bläser & Flöten'], ['mallet', 'Glocken & Mallets'],
];

// Kurzschreibweisen
const saw = (o = {}) => ({ w: 'saw', ...o }), sqr = (o = {}) => ({ w: 'sqr', ...o }), sin = (o = {}) => ({ w: 'sin', ...o }), tri = (o = {}) => ({ w: 'tri', ...o });
const AMP = (a, d, s, r) => ({ a, d, s, r });
const LP = (f, q = 0, env = 0, fd = 0.3, fs = 1, o = {}) => ({ type: 'lp', f, q, env, fa: 0.002, fd, fs, key: 0.5, ...o });

/** Presets. oct: Oktave relativ zur gesungenen Lage */
export const PRESETS = [
  // ---------------------------------------------------------------- Rave & Hardtekk
  { id: 'hardlead', cat: 'rave', name: 'Hardtekk-Lead', desc: 'Breite Supersaw, angezerrt', eng: 'va', oct: 1, osc: [saw({ n: 7, d: 28 })], filt: LP(5200, 0.15, 1, 0.25, 0.6), amp: AMP(0.002, 0.2, 0.85, 0.08), drive: 2.5, delay: [0.75, 0.3, 0.14], rev: [0.5, 0.14] },
  { id: 'hoover', cat: 'rave', name: 'Hoover', desc: 'Jaulende Pulswellen, rutscht von oben in den Ton', eng: 'va', oct: 0, osc: [{ w: 'pls', pw: 0.25, n: 5, d: 38 }, { w: 'pls', pw: 0.6, o: -1, v: 0.6 }], pwm: [0.6, 0.18], pitch: [-4, 0.07], glide: 0.09, filt: LP(3200, 0.1), amp: AMP(0.01, 0.2, 0.9, 0.12), chorus: 0.6, drive: 1.6, rev: [0.5, 0.12] },
  { id: 'stab', cat: 'rave', name: 'Rave-Stab', desc: 'Kurzer Akkord-Stab mit Quinte und Oktave', eng: 'va', oct: 0, osc: [saw(), saw({ st: 7, v: 0.7 }), saw({ o: 1, v: 0.6 })], filt: LP(700, 0.25, 4, 0.18, 0), amp: AMP(0.002, 0.28, 0, 0.1), rev: [0.6, 0.22], drive: 1.4 },
  { id: 'acid', cat: 'rave', name: 'Acid-Linie', desc: 'Quietschender Resonanzfilter mit Slides', eng: 'va', oct: -1, osc: [saw()], filt: LP(280, 0.86, 3.6, 0.22, 0.12), amp: AMP(0.002, 0.1, 1, 0.02), glide: 0.06, drive: 2.2, delay: [0.75, 0.35, 0.18] },
  { id: 'screamer', cat: 'rave', name: 'Schreier', desc: 'Kreischendes Rechteck mit viel Resonanz', eng: 'va', oct: 1, osc: [sqr(), saw({ d: 9, v: 0.6 })], filt: LP(1600, 0.9, 2, 0.4, 0.5), amp: AMP(0.003, 0.2, 0.9, 0.08), vib: [6, 22, 0.2], drive: 4, rev: [0.4, 0.1] },
  { id: 'laser', cat: 'rave', name: 'Laser-Lead', desc: 'Jeder Ton schießt von oben herab', eng: 'va', oct: 1, osc: [sin(), tri({ o: 1, v: 0.3 })], pitch: [24, 0.05], amp: AMP(0.001, 0.25, 0.4, 0.1), delay: [0.5, 0.4, 0.22], rev: [0.4, 0.12] },
  { id: 'gabba', cat: 'rave', name: 'Gabba-Lead', desc: 'Brutal verzerrt, rau', eng: 'va', oct: 0, osc: [saw({ n: 3, d: 15 }), sqr({ v: 0.6 })], filt: LP(4200, 0.2), amp: AMP(0.002, 0.1, 1, 0.05), drive: 9, rev: [0.3, 0.08] },
  { id: 'pfeife', cat: 'rave', name: 'Tekk-Pfeife', desc: 'Hohe Pfeife mit Vibrato', eng: 'va', oct: 2, osc: [sin()], noise: 0.04, vib: [6, 40, 0.1], glide: 0.03, amp: AMP(0.01, 0.1, 1, 0.08), rev: [0.45, 0.2] },
  { id: 'wand', cat: 'rave', name: 'Supersaw-Wand', desc: 'Riesig breit, Hall und Chorus', eng: 'va', oct: 1, osc: [saw({ n: 7, d: 45 }), saw({ o: -1, n: 3, d: 20, v: 0.5 })], filt: LP(8000, 0.05), amp: AMP(0.01, 0.3, 0.9, 0.25), chorus: 0.5, rev: [0.8, 0.3] },
  { id: 'tekkpluck', cat: 'rave', name: 'Tekk-Pluck', desc: 'Kurzer Supersaw-Pluck mit Echo', eng: 'va', oct: 1, osc: [saw({ n: 5, d: 20 })], filt: LP(420, 0.2, 5, 0.12, 0), amp: AMP(0.001, 0.25, 0, 0.12), delay: [0.75, 0.42, 0.25], rev: [0.5, 0.18] },
  // ---------------------------------------------------------------- Synth-Leads
  { id: 'sinus', cat: 'lead', name: 'Sinus-Lead', desc: 'Rund und weich, leichtes Vibrato', eng: 'va', oct: 1, osc: [sin()], vib: [5.5, 18, 0.25], glide: 0.04, amp: AMP(0.008, 0.1, 1, 0.1), rev: [0.4, 0.18] },
  { id: 'square', cat: 'lead', name: 'Rechteck-Lead', desc: 'Hohl und klar', eng: 'va', oct: 1, osc: [sqr()], filt: LP(3500, 0.15), glide: 0.03, amp: AMP(0.004, 0.1, 1, 0.06), rev: [0.35, 0.12] },
  { id: 'bit8', cat: 'lead', name: '8-Bit', desc: 'Schmaler Puls wie alte Spielkonsolen', eng: 'va', oct: 1, osc: [{ w: 'pls', pw: 0.125 }], vib: [6, 25, 0.15], amp: AMP(0.001, 0.05, 1, 0.01), crush: 6 },
  { id: 'retro', cat: 'lead', name: 'Retro-Lead', desc: 'Pulsbreiten-Modulation, Echo', eng: 'va', oct: 1, osc: [{ w: 'pls', pw: 0.35 }], pwm: [0.8, 0.15], filt: LP(2600, 0.3), vib: [5, 15, 0.3], amp: AMP(0.005, 0.2, 0.85, 0.1), delay: [0.75, 0.3, 0.2] },
  { id: 'fett', cat: 'lead', name: 'Fett-Lead', desc: 'Zwei verstimmte Sägezähne plus Sub', eng: 'va', oct: 0, osc: [saw({ d: -12 }), saw({ d: 12 }), sqr({ o: -1, v: 0.5 })], filt: LP(2800, 0.25, 1, 0.3, 0.6), glide: 0.05, amp: AMP(0.003, 0.2, 0.9, 0.08), drive: 1.6, rev: [0.3, 0.1] },
  { id: 'weich', cat: 'lead', name: 'Weich-Lead', desc: 'Dreieck, sanfter Einsatz', eng: 'va', oct: 1, osc: [tri(), sin({ o: 1, v: 0.15 })], filt: LP(2200), amp: AMP(0.03, 0.2, 0.9, 0.2), rev: [0.55, 0.25] },
  { id: 'gleit', cat: 'lead', name: 'Gleit-Lead', desc: 'Rutscht von Ton zu Ton', eng: 'va', oct: 0, osc: [saw()], filt: LP(3400, 0.3), glide: 0.13, vib: [5.5, 14, 0.3], amp: AMP(0.004, 0.2, 0.9, 0.1), delay: [0.5, 0.3, 0.16] },
  { id: 'schneid', cat: 'lead', name: 'Schneid-Lead', desc: 'Bandpass, der sich öffnet', eng: 'va', oct: 1, osc: [saw(), sqr({ d: 7, v: 0.5 })], filt: { type: 'bp', f: 900, q: 0.65, env: 2, fa: 0.002, fd: 0.35, fs: 0.3, key: 0.6 }, amp: AMP(0.002, 0.3, 0.8, 0.08), drive: 1.8, rev: [0.35, 0.1] },
  // ---------------------------------------------------------------- Bass
  { id: 'sub', cat: 'bass', name: 'Sub-Bass', desc: 'Reiner, tiefer Sinus', eng: 'va', oct: -2, osc: [sin(), tri({ v: 0.12 })], amp: AMP(0.004, 0.1, 1, 0.05) },
  { id: 'reese', cat: 'bass', name: 'Reese-Bass', desc: 'Zwei schwebende Sägezähne', eng: 'va', oct: -2, osc: [saw({ d: -18 }), saw({ d: 18 }), sin({ v: 0.5 })], filt: LP(900, 0.2), amp: AMP(0.004, 0.1, 1, 0.06), drive: 1.4 },
  { id: 'acidbass', cat: 'bass', name: 'Acid-Bass', desc: 'Tiefer Acid mit Slides', eng: 'va', oct: -2, osc: [saw()], filt: LP(180, 0.82, 3.3, 0.2, 0.15), amp: AMP(0.002, 0.1, 1, 0.02), glide: 0.06, drive: 2 },
  { id: 'wobble', cat: 'bass', name: 'Wobble-Bass', desc: 'Filter wummert im Achtel-Takt', eng: 'va', oct: -2, osc: [saw(), sqr({ d: 6, v: 0.7 })], filt: LP(260, 0.6, 0, 0.3, 1, { lfo: [0.5, 3.2] }), amp: AMP(0.004, 0.1, 1, 0.05), drive: 2.2 },
  { id: 'zupfbass', cat: 'bass', name: 'Zupf-Bass', desc: 'Kurz, knackig, Filter schließt schnell', eng: 'va', oct: -2, osc: [saw(), sin({ v: 0.6 })], filt: LP(200, 0.3, 3, 0.12, 0.15), amp: AMP(0.001, 0.3, 0.3, 0.06) },
  { id: 'synthbass', cat: 'bass', name: 'Synth-Bass', desc: 'Rechteck mit Sub-Oktave', eng: 'va', oct: -2, osc: [sqr(), sin({ o: -1, v: 0.6 })], filt: LP(700, 0.4, 1.5, 0.15, 0.5), amp: AMP(0.002, 0.2, 0.9, 0.05), drive: 1.3 },
  // ---------------------------------------------------------------- Tasten
  { id: 'klavier', cat: 'keys', name: 'Klavier', desc: 'Gestimmte Saiten mit Hammer', eng: 'add', oct: 0, parts: [[1, 1, 1.6], [2, 0.55, 1.1], [3, 0.3, 0.7], [4, 0.2, 0.5], [5, 0.12, 0.35], [6, 0.08, 0.25], [7, 0.05, 0.2], [8, 0.03, 0.15]], stretch: 0.0004, click: 0.25, amp: AMP(0.001, 3, 0, 0.25), rev: [0.5, 0.18] },
  { id: 'epiano', cat: 'keys', name: 'E-Piano', desc: 'Glockiger Zinken-Klang, Tremolo', eng: 'fm', oct: 0, fm: [[1, 1.8, 0.4, 0.15], [14, 0.6, 0.04, 0]], amp: AMP(0.002, 2.2, 0, 0.2), trem: [4, 0.22], chorus: 0.3, rev: [0.4, 0.15] },
  { id: 'orgel', cat: 'keys', name: 'Orgel', desc: 'Zugriegel-Orgel mit Leslie-Flattern', eng: 'add', oct: 0, parts: [[0.5, 0.6, 0], [1, 1, 0], [1.5, 0.45, 0], [2, 0.7, 0], [3, 0.4, 0], [4, 0.4, 0], [6, 0.15, 0]], click: 0.15, amp: AMP(0.005, 0.1, 1, 0.05), trem: [6.5, 0.15], chorus: 0.5, drive: 1.3, rev: [0.4, 0.12] },
  { id: 'houseorgel', cat: 'keys', name: 'House-Orgel', desc: 'Kurz und perkussiv', eng: 'add', oct: 1, parts: [[1, 1, 0.5], [2, 0.8, 0.4], [3, 0.5, 0.3], [4, 0.6, 0.25], [6, 0.3, 0.2], [8, 0.3, 0.15]], click: 0.2, amp: AMP(0.001, 0.35, 0.25, 0.08), rev: [0.45, 0.2] },
  { id: 'clavi', cat: 'keys', name: 'Clavi', desc: 'Funkiger, gezupfter Puls', eng: 'va', oct: 0, osc: [{ w: 'pls', pw: 0.2 }], filt: LP(2600, 0.3, 2, 0.1, 0.3), amp: AMP(0.001, 0.4, 0, 0.05) },
  { id: 'spielzeug', cat: 'keys', name: 'Spielzeug-Klavier', desc: 'Kleine, metallische Töne', eng: 'add', oct: 1, parts: [[1, 1, 0.6], [2.76, 0.4, 0.2], [5.4, 0.2, 0.08]], click: 0.15, amp: AMP(0.001, 1, 0, 0.1), rev: [0.4, 0.15] },
  // ---------------------------------------------------------------- Zupfen & Saiten
  { id: 'gitarre', cat: 'pluck', name: 'Gitarre', desc: 'Gezupfte Stahlsaite', eng: 'ks', oct: 0, ks: [2.5, 0.55], amp: AMP(0.001, 4, 0, 0.12), rev: [0.45, 0.15] },
  { id: 'harfe', cat: 'pluck', name: 'Harfe', desc: 'Weich gezupft, langer Ausklang', eng: 'ks', oct: 0, ks: [3.5, 0.3], amp: AMP(0.001, 5, 0, 0.4), rev: [0.65, 0.3] },
  { id: 'pizzicato', cat: 'pluck', name: 'Pizzicato', desc: 'Kurz gezupfte Streicher', eng: 'ks', oct: 0, ks: [0.45, 0.4], amp: AMP(0.001, 1, 0, 0.08), rev: [0.6, 0.3] },
  { id: 'synthpluck', cat: 'pluck', name: 'Synth-Pluck', desc: 'Zupfender Synth mit Echo', eng: 'va', oct: 1, osc: [saw(), saw({ d: 7 })], filt: LP(500, 0.25, 4.5, 0.1, 0), amp: AMP(0.001, 0.35, 0, 0.15), delay: [0.75, 0.35, 0.22], rev: [0.5, 0.18] },
  { id: 'kalimba', cat: 'pluck', name: 'Kalimba', desc: 'Daumenklavier, holzig-hell', eng: 'add', oct: 1, parts: [[1, 1, 1.0], [5.4, 0.35, 0.07], [9.1, 0.1, 0.03]], click: 0.12, amp: AMP(0.001, 1.5, 0, 0.15), rev: [0.45, 0.2] },
  { id: 'sitar', cat: 'pluck', name: 'Sitar', desc: 'Schnarrende, helle Saite', eng: 'ks', oct: 0, ks: [2.6, 0.95], pitch: [0.4, 0.15], amp: AMP(0.001, 4, 0, 0.15), drive: 2.2, rev: [0.5, 0.2] },
  // ---------------------------------------------------------------- Flächen & Chor
  { id: 'streicher', cat: 'pad', name: 'Streicher', desc: 'Weiche Streicherfläche', eng: 'va', oct: 0, osc: [saw({ n: 5, d: 16 })], filt: LP(3200, 0.05), vib: [5, 10, 0.3], amp: AMP(0.22, 0.3, 0.9, 0.45), chorus: 0.4, rev: [0.75, 0.35] },
  { id: 'warmpad', cat: 'pad', name: 'Warme Fläche', desc: 'Dunkel und breit', eng: 'va', oct: 0, osc: [saw({ d: -7 }), tri({ d: 7 }), sin({ o: -1, v: 0.4 })], filt: LP(1100, 0.15), amp: AMP(0.35, 0.4, 0.9, 0.7), chorus: 0.6, rev: [0.8, 0.4] },
  { id: 'glaspad', cat: 'pad', name: 'Glas-Fläche', desc: 'Gläsern schimmernd', eng: 'fm', oct: 1, fm: [[2, 1.2, 0, 1]], amp: AMP(0.25, 0.5, 0.85, 0.8), chorus: 0.5, rev: [0.85, 0.4] },
  { id: 'choraah', cat: 'pad', name: 'Chor „Aah“', desc: 'Offener Chor-Vokal', eng: 'form', oct: 0, vowel: 'a', osc: [saw({ n: 3, d: 12 })], vib: [5, 14, 0.25], amp: AMP(0.15, 0.3, 0.9, 0.4), rev: [0.75, 0.35] },
  { id: 'chorooh', cat: 'pad', name: 'Chor „Ooh“', desc: 'Runder, dunkler Chor', eng: 'form', oct: 0, vowel: 'o', osc: [saw({ n: 3, d: 12 })], vib: [5, 14, 0.25], amp: AMP(0.18, 0.3, 0.9, 0.45), rev: [0.75, 0.38] },
  // ---------------------------------------------------------------- Bläser & Flöten
  { id: 'floete', cat: 'wind', name: 'Flöte', desc: 'Luftig mit Vibrato', eng: 'breath', oct: 1, breath: [0.15, 0.08], vib: [5, 18, 0.25], amp: AMP(0.05, 0.1, 1, 0.1), rev: [0.5, 0.2] },
  { id: 'panfloete', cat: 'wind', name: 'Panflöte', desc: 'Viel Atem, weicher Anblaskick', eng: 'breath', oct: 1, breath: [0.05, 0.28], pitch: [0.5, 0.05], amp: AMP(0.03, 0.15, 0.9, 0.15), rev: [0.6, 0.3] },
  { id: 'trompete', cat: 'wind', name: 'Trompete', desc: 'Blech, öffnet beim Anblasen', eng: 'va', oct: 0, osc: [saw(), saw({ d: 5, v: 0.5 })], filt: { type: 'lp', f: 800, q: 0.15, env: 2, fa: 0.04, fd: 0.3, fs: 0.7, key: 0.6 }, vib: [5.5, 12, 0.35], amp: AMP(0.03, 0.2, 0.9, 0.08), rev: [0.45, 0.15] },
  { id: 'sax', cat: 'wind', name: 'Saxofon-artig', desc: 'Näselnd, leicht rau', eng: 'form', oct: 0, vowel: 'e', osc: [sqr(), saw({ v: 0.5 })], vib: [5, 16, 0.3], amp: AMP(0.025, 0.2, 0.9, 0.08), drive: 1.6, rev: [0.45, 0.15] },
  { id: 'klarinette', cat: 'wind', name: 'Klarinette', desc: 'Hohles Holz', eng: 'va', oct: 0, osc: [sqr(), sin({ v: 0.3 })], filt: LP(1700, 0.1, 0.5, 0.2, 0.8), vib: [5, 8, 0.4], amp: AMP(0.04, 0.1, 1, 0.08), rev: [0.45, 0.15] },
  // ---------------------------------------------------------------- Glocken & Mallets
  { id: 'glocke', cat: 'mallet', name: 'Glocke', desc: 'Lang klingende Glocke', eng: 'fm', oct: 1, fm: [[3.5, 2.6, 1.5, 0.1]], amp: AMP(0.001, 3, 0, 1), rev: [0.7, 0.3] },
  { id: 'marimba', cat: 'mallet', name: 'Marimba', desc: 'Holzig und kurz', eng: 'add', oct: 0, parts: [[1, 1, 0.5], [4, 0.35, 0.08], [10, 0.1, 0.03]], click: 0.1, amp: AMP(0.001, 1, 0, 0.1), rev: [0.45, 0.18] },
  { id: 'vibraphon', cat: 'mallet', name: 'Vibraphon', desc: 'Metallplatten mit Tremolo', eng: 'add', oct: 1, parts: [[1, 1, 2.5], [4, 0.25, 0.4], [10, 0.05, 0.1]], click: 0.05, trem: [5.5, 0.3], amp: AMP(0.001, 3, 0, 0.4), rev: [0.55, 0.25] },
  { id: 'spieluhr', cat: 'mallet', name: 'Spieluhr', desc: 'Zarte, hohe Kämme', eng: 'add', oct: 2, parts: [[1, 1, 1.2], [3, 0.3, 0.3], [5.2, 0.15, 0.15]], click: 0.08, amp: AMP(0.001, 2, 0, 0.5), rev: [0.65, 0.35] },
];
export const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];

/** Feinschliff (0…1, Standard 0,5) */
export const TWEAKS = [['bright', 'Hell'], ['len', 'Länge'], ['echo', 'Echo'], ['rev', 'Hall']];
export const defaultTweaks = () => ({ oct: 0, bright: 0.5, len: 0.5, echo: 0.5, rev: 0.5 });

// ---------------------------------------------------------------- Bausteine
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
class SVF {
  constructor() { this.a = 0; this.b = 0; this.g = 0; this.k = 2; }
  set(fc, q) { this.g = Math.tan(Math.PI * Math.min(fc, RATE * 0.45) / RATE); this.k = 2 - 1.94 * q; const g = this.g; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2; }
  run(x) {
    const v3 = x - this.b, v1 = this.a1 * this.a + this.a2 * v3, v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b;
    this.lp = v2; this.bp = v1; this.hp = x - this.k * v1 - v2;
  }
}
/** Bandpass mit 0 dB Spitze (für Formanten) */
function bpCoef(f, q) { const w = TAU * f / RATE, al = Math.sin(w) / (2 * q), a0 = 1 + al; return [al / a0, 0, -al / a0, (-2 * Math.cos(w)) / a0, (1 - al) / a0]; }
const VOWELS = { a: [[800, 1, 9], [1150, 0.5, 11], [2900, 0.25, 22]], o: [[450, 1, 8], [800, 0.35, 9], [2830, 0.08, 22]], e: [[600, 1, 8], [1700, 0.45, 14], [2600, 0.3, 20]] };

/** Hüllkurve (ADSR) zur Zeit t (s) bei Haltedauer gate */
function adsr(e, t, gate) {
  const lv = (u) => (u < e.a ? u / e.a : e.s + (1 - e.s) * Math.exp(-(u - e.a) / Math.max(1e-3, e.d / 4)));
  if (t < gate) return lv(t);
  const r = t - gate;
  if (r >= e.r) return 0;
  return lv(gate) * Math.exp(-r / Math.max(1e-3, e.r / 4)) * (1 - r / e.r);
}

// ---------------------------------------------------------------- Eine Stimme (eine Note oder eine gebundene Kette)
function voice(out, chain, P, T, ctx) {
  const t0 = chain[0].a, gate = (chain[chain.length - 1].b - t0) / RATE;
  const relS = Math.ceil((P.amp.r + (P.eng === 'ks' || P.amp.s === 0 ? 0 : 0.01)) * RATE);
  const len = Math.min(out.length - t0, Math.round(gate * RATE) + relS);
  if (len <= 0) return;
  const R = rng(ctx.seed++ * 7919 + 13);
  const brightOct = (T.bright - 0.5) * 3;
  // Tonhöhe: Ziel je Abschnitt der Kette, Gleiten im Log-Bereich
  let ci = 0, lf = Math.log2(chain[0].hz);
  const glideK = P.glide ? 1 - Math.exp(-1 / (P.glide * RATE * 0.35)) : 1;
  // Oszillatoren
  const oscs = [];
  if (P.osc) for (const o of P.osc) {
    const n = o.n || 1;
    for (let u = 0; u < n; u++) {
      const spread = n > 1 ? (u / (n - 1) - 0.5) * 2 * (o.d || 0) : (o.d || 0);
      oscs.push({ w: o.w, mul: Math.pow(2, (o.o || 0) + (o.st || 0) / 12 + spread / 1200), v: (o.v ?? 1) / Math.sqrt(n), pw: o.pw ?? 0.5, ph: n > 1 ? R() : 0 });
    }
  }
  const F = P.filt ? new SVF() : null;
  const form = P.eng === 'form' ? VOWELS[P.vowel].map(([f, g, q]) => ({ c: bpCoef(f, q), g, z1: 0, z2: 0 })) : null;
  const bF = P.eng === 'breath' ? new SVF() : null;
  // Karplus-Strong
  let ks = null;
  if (P.eng === 'ks') {
    const hz = chain[0].hz, L = RATE / hz, N = Math.ceil(L) + 2, buf = new Float32Array(N);
    let lp = 0; const br = P.ks[1];
    for (let i = 0; i < N; i++) { lp += (0.2 + 0.8 * br) * ((R() * 2 - 1) - lp); buf[i] = lp; }
    ks = { buf, L, N, w: 0, prev: 0, g: Math.pow(10, (-3 / hz) / P.ks[0]), s: 0.5 - 0.42 * br };
  }
  const parts = P.parts ? P.parts.map(([r, l, d]) => ({ r: r * Math.sqrt(1 + (P.stretch || 0) * r * r), l, d, ph: R() * 0.2 })) : null;
  let fmP = 0, fmM = P.fm ? P.fm.map(() => 0) : null, nz = 0;
  const lfoRate = P.filt?.lfo ? ctx.bpm / 60 / P.filt.lfo[0] : 0;
  let fcCache = 0;
  for (let i = 0; i < len; i++) {
    const t = i / RATE, gi = t0 + i;
    while (ci < chain.length - 1 && gi >= chain[ci + 1].a) ci++;
    const target = Math.log2(chain[ci].hz);
    lf += (target - lf) * glideK;
    let semi = 0;
    if (P.pitch) semi += P.pitch[0] * Math.exp(-t / P.pitch[1]);
    if (P.vib) semi += (P.vib[1] / 100) * Math.sin(TAU * P.vib[0] * t) * Math.min(1, Math.max(0, (t - P.vib[2]) / 0.2));
    const hz = Math.pow(2, lf + semi / 12);
    const env = adsr(P.amp, t, gate);
    if (env <= 0 && t > gate) break;
    let x = 0;
    switch (P.eng) {
      case 'va': case 'form': {
        const pwm = P.pwm ? P.pwm[1] * Math.sin(TAU * P.pwm[0] * t) : 0;
        for (const o of oscs) {
          const dt = Math.min(0.49, (hz * o.mul) / RATE);
          o.ph += dt; if (o.ph >= 1) o.ph -= 1;
          const p = o.ph;
          switch (o.w) {
            case 'saw': x += o.v * (2 * p - 1 - blep(p, dt)); break;
            case 'sqr': case 'pls': {
              const pw = Math.min(0.95, Math.max(0.05, o.pw + pwm));
              x += o.v * ((p < pw ? 1 : -1) + blep(p, dt) - blep((p - pw + 1) % 1, dt)); break;
            }
            case 'tri': x += o.v * (4 * Math.abs(p - 0.5) - 1); break;
            default: x += o.v * Math.sin(TAU * p);
          }
        }
        if (P.noise) x += P.noise * (R() * 2 - 1);
        if (form) {
          let y = 0;
          for (const f of form) { const c = f.c, o = c[0] * x + f.z1; f.z1 = c[1] * x - c[3] * o + f.z2; f.z2 = c[2] * x - c[4] * o; y += f.g * o; }
          x = y * 2.2;
        }
        break;
      }
      case 'fm': {
        fmP += hz / RATE; if (fmP >= 1) fmP -= 1;
        let mod = 0;
        P.fm.forEach(([ratio, idx, dec, sus], k) => {
          fmM[k] += (hz * ratio) / RATE; if (fmM[k] >= 1) fmM[k] -= 1;
          const ie = idx * (sus + (1 - sus) * (dec > 0 ? Math.exp(-t / dec) : 1)) * Math.pow(2, brightOct * 0.5);
          mod += ie * Math.sin(TAU * fmM[k]);
        });
        x = Math.sin(TAU * fmP + mod);
        break;
      }
      case 'add': {
        fmP += hz / RATE; if (fmP >= 1) fmP -= 1;
        for (const p of parts) {
          if (p.r * hz > RATE * 0.45) continue;
          x += p.l * Math.sin(TAU * (p.r * fmP + p.ph)) * (p.d > 0 ? Math.exp(-t / p.d) : 1);
        }
        x *= 0.6;
        break;
      }
      case 'ks': {
        const rp = ks.w - ks.L + ks.N * 2, i0 = Math.floor(rp), fr = rp - i0;
        const y = ks.buf[i0 % ks.N] * (1 - fr) + ks.buf[(i0 + 1) % ks.N] * fr;
        const nv = ks.g * ((1 - ks.s) * y + ks.s * ks.prev);
        ks.prev = y; ks.buf[ks.w % ks.N] = nv; ks.w++;
        x = y * 1.4;
        break;
      }
      case 'breath': {
        fmP += hz / RATE; if (fmP >= 1) fmP -= 1;
        x = Math.sin(TAU * fmP) + P.breath[0] * Math.sin(2 * TAU * fmP);
        if (!(i & 15)) bF.set(hz * 2, 0.3);
        bF.run(R() * 2 - 1);
        x += P.breath[1] * 4 * bF.bp * (0.5 + 0.5 * Math.exp(-t / 0.08));
        break;
      }
    }
    if (P.click && t < 0.006) { nz += 0.5 * ((R() * 2 - 1) - nz); x += P.click * 2 * nz * (1 - t / 0.006); }
    if (F) {
      if (!(i & 7)) {
        const fl = P.filt, fe = fl.env ? fl.env * adsr({ a: fl.fa, d: fl.fd, s: fl.fs, r: P.amp.r }, t, gate) : 0;
        const kt = fl.key * Math.log2(hz / 261.6), lfo = lfoRate ? fl.lfo[1] * (0.5 - 0.5 * Math.cos(TAU * lfoRate * gi / RATE)) : 0;
        const fc = Math.max(25, fl.f * Math.pow(2, fe + kt + lfo + brightOct));
        if (fc !== fcCache) { F.set(fc, fl.q); fcCache = fc; }
      }
      F.run(P.filt.q > 0.5 ? Math.tanh(x * 0.8) : x);
      x = P.filt.type === 'bp' ? F.bp * 1.6 : P.filt.type === 'hp' ? F.hp : F.lp;
    }
    if (P.trem) x *= 1 - P.trem[1] * (0.5 + 0.5 * Math.sin(TAU * P.trem[0] * t));
    out[t0 + i] += x * env;
  }
}

// ---------------------------------------------------------------- Effekte
function fxDrive(x, d) { const n = Math.tanh(d); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) / n; }
function fxCrush(x, bits) { const q = Math.pow(2, bits - 1); for (let i = 0; i < x.length; i++) x[i] = Math.round(x[i] * q) / q; }
function fxTilt(x, b) {
  if (Math.abs(b - 0.5) < 0.02) return;
  if (b < 0.5) { // dunkler: Tiefpass
    const fc = 18000 * Math.pow(2, (b - 0.5) * 9), a = 1 - Math.exp(-TAU * fc / RATE);
    let y = 0; for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
  } else { // heller: Höhen anheben
    const a = 1 - Math.exp(-TAU * 2500 / RATE), g = (b - 0.5) * 2.4;
    let y = 0; for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] += g * (x[i] - y); }
  }
}
function fxChorus(x, mix) {
  const N = 4096, buf = new Float32Array(N);
  for (let i = 0; i < x.length; i++) {
    buf[i % N] = x[i];
    const t = i / RATE, d1 = (0.012 + 0.004 * Math.sin(TAU * 0.7 * t)) * RATE, d2 = (0.016 + 0.005 * Math.sin(TAU * 0.53 * t + 1)) * RATE;
    const rd = (d) => { const p = i - d + N * 4, k = Math.floor(p), f = p - k; return buf[k % N] * (1 - f) + buf[(k + 1) % N] * f; };
    x[i] = x[i] * (1 - mix * 0.4) + mix * 0.45 * (rd(d1) + rd(d2));
  }
}
function fxDelay(x, beats, fb, mix, bpm) {
  const D = Math.max(1, Math.round((beats * 60) / bpm * RATE)), buf = new Float32Array(D);
  const a = 1 - Math.exp(-TAU * 3500 / RATE);
  let lp = 0;
  for (let i = 0; i < x.length; i++) {
    const k = i % D, y = buf[k];
    lp += a * (y - lp);
    buf[k] = x[i] + lp * fb;
    x[i] += y * mix;
  }
}
function fxReverb(x, size, mix) {
  const sc = (RATE / 44100) * (0.55 + 0.6 * size), fb = 0.72 + 0.22 * size, damp = 0.3;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((l) => ({ b: new Float32Array(Math.round(l * sc)), i: 0, f: 0 }));
  const aps = [556, 441, 341, 225].map((l) => ({ b: new Float32Array(Math.round(l * sc)), i: 0 }));
  for (let n = 0; n < x.length; n++) {
    const inp = x[n] * 0.03;
    let y = 0;
    for (const c of combs) { const o = c.b[c.i]; c.f = o * (1 - damp) + c.f * damp; c.b[c.i] = inp + c.f * fb; if (++c.i >= c.b.length) c.i = 0; y += o; }
    for (const a of aps) { const o = a.b[a.i], v = y + o * 0.5; a.b[a.i] = v; if (++a.i >= a.b.length) a.i = 0; y = o - v * 0.5; }
    x[n] += y * mix * 2.2;
  }
}

// ---------------------------------------------------------------- Melodie rendern
/**
 * notes: [{ s, l, m }] im Raster · steps: Länge in Schritten · grid: Schritte pro Schlag
 * tweaks: { oct, bright, len, echo, rev } · wrap: Ausklang auf den Anfang legen (nahtloser Loop)
 */
export function render(notes, presetId, { bpm = 140, grid = 4, steps = 64, tweaks = defaultTweaks(), wrap = true } = {}) {
  const P = presetById(presetId), T = { ...defaultTweaks(), ...tweaks };
  const dt = (60 / bpm / grid) * RATE, L = Math.max(1, Math.round(steps * dt));
  const tail = Math.round(RATE * (2.5 + (P.delay ? 2 : 0)));
  const buf = new Float32Array(L + tail);
  const shift = 12 * ((P.oct || 0) + (T.oct || 0));
  const gateF = (0.35 + 1.3 * T.len) * (P.amp.s === 0 ? 1 : 0.92);
  const sorted = notes.filter((n) => n.s < steps).slice().sort((a, b) => a.s - b.s);
  // Ketten: bei Gleit-Presets werden direkt anschließende Töne gebunden
  const chains = [];
  for (let k = 0; k < sorted.length; k++) {
    const n = sorted[k], next = sorted[k + 1];
    const a = Math.round(n.s * dt), full = Math.min(n.l, steps - n.s) * dt;
    const legato = P.glide && next && next.s === n.s + n.l;
    const b = a + Math.max(RATE * 0.02, legato ? full : full * gateF);
    const seg = { a, b: Math.round(b), hz: hzOf(n.m + shift) };
    const last = chains[chains.length - 1];
    if (last && last.open) { last.list.push(seg); last.open = legato; } else chains.push({ list: [seg], open: legato });
  }
  const ctx = { seed: 1, bpm };
  for (const c of chains) voice(buf, c.list, P, T, ctx);
  // Pegel vor den Effekten angleichen
  let pk = 0; for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i]));
  if (pk > 0) for (let i = 0; i < buf.length; i++) buf[i] /= pk;
  if (P.drive) fxDrive(buf, P.drive);
  if (P.crush) fxCrush(buf, P.crush);
  fxTilt(buf, T.bright);
  if (P.chorus) fxChorus(buf, P.chorus);
  const echoMix = (P.delay ? P.delay[2] : 0.12) * T.echo * 2;
  if (echoMix > 0.005) fxDelay(buf, P.delay ? P.delay[0] : 0.75, P.delay ? P.delay[1] : 0.3, echoMix, bpm);
  const revMix = (P.rev ? P.rev[1] : 0.1) * T.rev * 2;
  if (revMix > 0.005) fxReverb(buf, P.rev ? P.rev[0] : 0.5, revMix);
  // Gleichanteil/Rumpeln weg
  let hx = 0, hy = 0; const ha = Math.exp(-TAU * 25 / RATE);
  for (let i = 0; i < buf.length; i++) { const y = ha * (hy + buf[i] - hx); hx = buf[i]; hy = y; buf[i] = y; }
  // Ausklang nach vorne falten → nahtloser Loop
  const out = buf.slice(0, L);
  if (wrap) for (let i = L; i < buf.length; i++) out[i % L] += buf[i];
  else { const f = Math.min(L, Math.round(RATE * 0.005)); for (let i = 0; i < f; i++) out[L - 1 - i] *= i / f; }
  pk = 0; for (let i = 0; i < L; i++) pk = Math.max(pk, Math.abs(out[i]));
  if (pk > 0) { const g = 0.891 / pk; for (let i = 0; i < L; i++) out[i] *= g; }
  return out;
}

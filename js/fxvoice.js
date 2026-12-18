// fxvoice.js — Der Klangweg: jeder FX-Sound (Würfeln und jede Baukasten-Spur) läuft durch dieselben 7 Stationen,
// wie bei einem Synthesizer. Alle Regler 0…1 (bipolare mit Mitte 0,5), Auswahlen als Index.
//
//   QUELLE → FILTER → DRECK → AMP → MOD (moduliert Tonhöhe, Filter, Lautstärke) → RAUM → AUSGANG
//
// Quelle (Pitch, Melodie, Hell, Brutal) und Teile von Raum (Hall, Größe, Echo) steuern den Generator selbst;
// der Rest wird hier nach dem Generator gerechnet (applyVoice).
import { RATE, SVF, Reverb, tubeSat, sat, applyEra } from './fxsynth.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const expi = (a, b, t) => a * Math.pow(b / a, t);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const bi = (v) => (v - 0.5) * 2; // 0…1 → −1…1

// ---------------------------------------------------------------- Stationen
// k: Regler [Schlüssel, Name, links, rechts, Standard, Format] · o: Auswahl [Schlüssel, Name, [Optionen], Standard]
// Format: '' 0…100 · 'pm' −50…+50 · 'st' Halbtöne ±12 · 'rd' Halbtöne ±24
export const FILTER_TYPES = ['Aus', 'Tiefpass', 'Hochpass', 'Bandpass', 'Kerbe', 'Acid-Ladder', 'Vokal', 'Kamm'];
export const DRECK_KINDS = ['Aus', 'Röhre', 'Fuzz', 'Falter', 'Bitcrush', 'Gleichrichter', 'Clipper', 'Zerstörer'];
export const ERA_NAMES = ['Sauber', 'Akai 12-Bit', 'Kassette', 'Platte', 'Anlage'];
export const GATE_KINDS = ['Aus', '1/4', '1/8', '1/16', '1/32', 'Triole', 'Punktiert', 'Zufall', 'Trance', 'Stotter'];
export const LFO_SHAPES = ['Sinus', 'Dreieck', 'Säge ↑', 'Säge ↓', 'Rechteck', 'Zufall'];
export const LFO_RATES = ['4 Takte', '2 Takte', '1 Takt', '1/2', '1/4', '1/8', '1/16', '1/32', '1/4 T', '1/8 T'];
const LFO_BEATS = [16, 8, 4, 2, 1, 0.5, 0.25, 0.125, 2 / 3, 1 / 3];
export const DUB_TIMES = ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2', '1/8 T'];
const DUB_BEATS = [0.25, 0.5, 0.75, 1, 1.5, 2, 1 / 3];

export const SECTIONS = [
  { id: 'src', label: 'Quelle', short: 'SRC', color: '#ffb340', desc: 'Was klingt: Tonhöhe, Melodie, Farbe, Härte',
    k: [['pitch', 'Pitch', '−12', '+12', 0.5, 'st'], ['mel', 'Melodie', 'Monoton', 'Melodie', 0.3], ['bright', 'Hell', 'Dunkel', 'Hell', 0.5],
      ['drive', 'Brutal', 'Sauber', 'Brutal', 0.4], ['thick', 'Dicke', 'Dünn', 'Dick', 0]] },
  { id: 'filter', label: 'Filter', short: 'FLT', color: '#64d2ff', desc: 'Formt den Klang – mit eigener Hüllkurve, folgt auf Wunsch der Lautstärke',
    o: [['type', 'Typ', FILTER_TYPES, 0], ['trig', 'Hüllkurve neu', ['Einmal', 'Jeder Takt', '1/4', '1/8', '1/16'], 0]],
    k: [['freq', 'Frequenz', 'Tief', 'Hoch', 0.7], ['res', 'Reso', 'Weich', 'Pfeift', 0.3], ['env', 'Hüllk.', 'Zu', 'Auf', 0.5, 'pm'],
      ['time', 'Zeit', 'Kurz', 'Lang', 0.4], ['follow', 'Folgen', 'Aus', 'Stark', 0]] },
  { id: 'dreck', label: 'Dreck', short: 'DRK', color: '#ff6b3d', desc: 'Verzerrer und das Gerät von damals',
    o: [['kind', 'Art', DRECK_KINDS, 1], ['era', 'Gerät', ERA_NAMES, 0]],
    k: [['drive', 'Drive', 'Wenig', 'Viel', 0.35], ['tone', 'Farbe', 'Dumpf', 'Scharf', 0.5, 'pm'], ['mix', 'Mix', 'Trocken', 'Voll', 1], ['noise', 'Rauschen', 'Ton', 'Rauschen', 0]] },
  { id: 'amp', label: 'Amp', short: 'AMP', color: '#30d158', desc: 'Lautstärke-Verlauf: Ein- und Ausblenden, Zerhacken im Takt, Richtung',
    o: [['gate', 'Zerhacker', GATE_KINDS, 0], ['dir', 'Richtung', ['Vorwärts', 'Rückwärts', 'Bumerang'], 0]],
    k: [['att', 'Einbl.', 'Sofort', 'Langsam', 0], ['dec', 'Ausklang', 'Kurz', 'Voll', 1], ['glen', 'Gate-Länge', 'Kurz', 'Lang', 0.6],
      ['depth', 'Gate-Tiefe', 'Sanft', 'Hart', 1], ['swing', 'Swing', 'Gerade', 'Shuffle', 0]] },
  { id: 'mod', label: 'Mod', short: 'MOD', color: '#bf8cff', desc: 'LFO im Takt auf Tonhöhe, Filter und Lautstärke – plus Tonhöhen-Fahrt',
    o: [['shape', 'Form', LFO_SHAPES, 0], ['rate', 'Tempo', LFO_RATES, 4]],
    k: [['pitch', '→ Ton', 'Aus', 'Viel', 0], ['filt', '→ Filter', 'Aus', 'Viel', 0], ['amp', '→ Laut', 'Aus', 'Viel', 0],
      ['acc', 'Beschl.', 'Bremst', 'Rast', 0.5, 'pm'], ['ride', 'Fahrt', 'Runter', 'Rauf', 0.5, 'rd'], ['curve', 'Kurve', 'Früh', 'Spät', 0.5]] },
  { id: 'raum', label: 'Raum', short: 'FX', color: '#5e5ce6', desc: 'Hall, Echo, Dub-Echo mit Rückkopplung bis zur Eskalation, Vorhall',
    o: [['dtime', 'Dub-Zeit', DUB_TIMES, 1]],
    k: [['verb', 'Hall', 'Trocken', 'Hall', 0.3], ['size', 'Größe', 'Klein', 'Riesig', 0.5], ['echo', 'Echo', 'Ohne', 'Echo', 0.5],
      ['dub', 'Dub', 'Aus', 'Laut', 0], ['fb', 'Rückk.', 'Kurz', 'Eskaliert', 0.45], ['pre', 'Vorhall', 'Aus', 'Viel', 0]] },
  { id: 'out', label: 'Ausgang', short: 'OUT', color: '#ff375f', desc: 'Druck, Klangregelung, Pumpen und Lautheit',
    k: [['press', 'Druck', 'Dünn', 'Druck', 0.4], ['bass', 'Bass', '−', '+', 0.5, 'pm'], ['treble', 'Höhen', '−', '+', 0.5, 'pm'],
      ['pump', 'Pumpen', 'Aus', 'Viel', 0], ['loud', 'Laut', 'Natürlich', 'Wand', 0]] },
];
export const section = (id) => SECTIONS.find((s) => s.id === id);
const DEF = Object.fromEntries(SECTIONS.map((s) => [s.id, { ...Object.fromEntries((s.o || []).map(([k, , , d]) => [k, d])), ...Object.fromEntries(s.k.map(([k, , , , d]) => [k, d])) }]));
/** Standard-Klangweg (frische Kopie) */
export const defaultVoice = () => JSON.parse(JSON.stringify(DEF));
export const sectionDefaults = (id) => ({ ...DEF[id] });

/** Weicht eine Station vom Standard ab? (für die LED) */
export function sectionActive(v, id) {
  const d = DEF[id], s = v?.[id] || {};
  return Object.keys(d).some((k) => Math.abs((s[k] ?? d[k]) - d[k]) > 0.011);
}

// Alte, flache Regler (bis v1.22) → Klangweg
const OLD_GATES = [0, 2, 3, 4, 7];
/**
 * Klangweg aus Parametern: neue (params.v) werden geprüft und aufgefüllt, alte flache Regler übernommen.
 */
export function voiceOf(pr = {}) {
  const v = defaultVoice(), src = pr.v && typeof pr.v === 'object' ? pr.v : null;
  const n = (x, d, a = 0, b = 1) => clamp(Number.isFinite(+x) && x !== null && x !== '' ? +x : d, a, b);
  if (!src) { // Migration
    if (pr.pitch != null) v.src.pitch = n(0.5 + pr.pitch / 24, 0.5);
    for (const k of ['mel', 'bright', 'drive']) if (pr[k] != null) v.src[k] = n(pr[k], v.src[k]);
    if (pr.space != null) v.raum.verb = n(pr.space, 0.3);
    if (pr.echo != null) v.raum.echo = n(pr.echo, 0.5);
    if (pr.tube != null) { v.dreck.drive = n(pr.tube, 0.35); v.dreck.kind = pr.tube > 0.01 ? 1 : 0; }
    if (pr.noise != null) v.dreck.noise = n(pr.noise, 0);
    if (pr.era != null) v.dreck.era = Math.round(n(pr.era, 0, 0, 4));
    if (pr.press != null) v.out.press = n(pr.press, 0.4);
    if (pr.decay != null) v.amp.dec = n(pr.decay, 1);
    if (pr.gate) v.amp.gate = OLD_GATES[Math.round(n(pr.gate, 0, 0, 4))] || 0;
    if (pr.rev) v.amp.dir = 1;
    return v;
  }
  for (const S of SECTIONS) {
    const s = src[S.id] || {};
    for (const [k, , opts, d] of S.o || []) v[S.id][k] = Math.round(n(s[k], d, 0, opts.length - 1));
    for (const [k, , , , d] of S.k) v[S.id][k] = n(s[k], d);
  }
  return v;
}

// ---------------------------------------------------------------- Würfeln pro Station
const R2 = (x) => Math.round(x * 100) / 100;
/** Eine Station zufällig, aber musikalisch sinnvoll (R = Zufallsquelle) */
export function randomSection(id, R = Math.random) {
  const s = sectionDefaults(id), p = (a) => a[Math.floor(R() * a.length)];
  switch (id) {
    case 'src': Object.assign(s, { pitch: R() < 0.5 ? 0.5 : R2(0.5 + (Math.round(R() * 14) - 7) / 24), mel: R2(R() * 0.8), bright: R2(0.2 + R() * 0.7), drive: R2(R() * 0.9), thick: R() < 0.4 ? R2(R() * 0.8) : 0 }); break;
    case 'filter': Object.assign(s, { type: p([1, 1, 2, 3, 5, 5, 6, 7, 4]), trig: p([0, 0, 2, 3, 4]), freq: R2(0.3 + R() * 0.55), res: R2(0.15 + R() * 0.7), env: R2(0.5 + (R() - 0.3) * 0.8), time: R2(R() * 0.8), follow: R() < 0.3 ? R2(R() * 0.8) : 0 }); break;
    case 'dreck': Object.assign(s, { kind: p([1, 1, 2, 3, 4, 5, 6, 7]), era: p([0, 0, 1, 2, 3, 4]), drive: R2(0.2 + R() * 0.7), tone: R2(0.25 + R() * 0.5), mix: R2(0.5 + R() * 0.5), noise: R() < 0.25 ? R2(R() * 0.5) : 0 }); break;
    case 'amp': Object.assign(s, { gate: R() < 0.6 ? p([2, 3, 3, 4, 5, 6, 7, 8, 9]) : 0, dir: R() < 0.12 ? p([1, 2]) : 0, att: R() < 0.2 ? R2(R() * 0.6) : 0, dec: R() < 0.3 ? R2(0.3 + R() * 0.6) : 1, glen: R2(0.3 + R() * 0.6), depth: R2(0.6 + R() * 0.4), swing: R() < 0.3 ? R2(R() * 0.6) : 0 }); break;
    case 'mod': Object.assign(s, { shape: p([0, 0, 1, 2, 3, 4, 5]), rate: p([2, 3, 4, 4, 5, 5, 6, 8, 9]), pitch: R() < 0.35 ? R2(R() * 0.5) : 0, filt: R() < 0.5 ? R2(R() * 0.8) : 0, amp: R() < 0.3 ? R2(R() * 0.7) : 0, acc: R() < 0.25 ? R2(R()) : 0.5, ride: R() < 0.25 ? R2(R()) : 0.5, curve: R2(R()) }); break;
    case 'raum': Object.assign(s, { dtime: p([0, 1, 1, 2, 2, 3, 6]), verb: R2(R() * 0.8), size: R2(R()), echo: R2(R() * 0.9), dub: R() < 0.5 ? R2(R() * 0.6) : 0, fb: R2(0.2 + R() * 0.65), pre: R() < 0.2 ? R2(R() * 0.7) : 0 }); break;
    case 'out': Object.assign(s, { press: R2(R() * 0.9), bass: R2(0.35 + R() * 0.35), treble: R2(0.35 + R() * 0.35), pump: R() < 0.3 ? R2(R() * 0.8) : 0, loud: R() < 0.4 ? R2(R() * 0.7) : 0 }); break;
  }
  return s;
}
/** Ganzer Klangweg zufällig (Quelle auf Wunsch behalten) */
export function randomVoice(R = Math.random, keepSrc = null) {
  const v = Object.fromEntries(SECTIONS.map((S) => [S.id, R() < 0.55 || S.id === 'dreck' || S.id === 'raum' ? randomSection(S.id, R) : sectionDefaults(S.id)]));
  if (keepSrc) v.src = { ...keepSrc };
  return v;
}

// ---------------------------------------------------------------- Klangfarben (Voreinstellungen für alles außer der Quelle)
export const PRESETS = [
  { id: 'pur', label: 'Pur', v: {} },
  { id: 'tape', label: 'Free-Party-Kassette', v: { dreck: { kind: 1, drive: 0.5, era: 2 }, raum: { dub: 0.3, dtime: 1, fb: 0.5 }, out: { press: 0.5 } } },
  { id: 'acid', label: 'Acid-Tunnel', v: { filter: { type: 5, freq: 0.35, res: 0.75, env: 0.85, time: 0.3, trig: 4 }, dreck: { kind: 2, drive: 0.5 }, raum: { dub: 0.25, dtime: 2 } } },
  { id: 'hall', label: 'Lagerhalle', v: { raum: { verb: 0.85, size: 0.95, pre: 0.3, echo: 0.6 }, out: { bass: 0.62 } } },
  { id: 'phone', label: 'Telefon', v: { filter: { type: 3, freq: 0.62, res: 0.35 }, dreck: { kind: 6, drive: 0.6 }, raum: { verb: 0.1 }, out: { bass: 0.2, treble: 0.62 } } },
  { id: 'wobble', label: 'Wobble', v: { filter: { type: 1, freq: 0.45, res: 0.6 }, mod: { shape: 0, rate: 5, filt: 0.75 }, dreck: { kind: 1, drive: 0.55 } } },
  { id: 'trance', label: 'Trance-Gate', v: { amp: { gate: 8, glen: 0.55, depth: 1 }, raum: { dub: 0.25, dtime: 2 } } },
  { id: 'space', label: 'Weltraum', v: { mod: { shape: 0, rate: 3, pitch: 0.25 }, raum: { dub: 0.45, fb: 0.78, verb: 0.75, size: 0.9, dtime: 2 } } },
  { id: 'dub', label: 'Dub-Eskalation', v: { raum: { dub: 0.6, fb: 0.95, dtime: 2 }, filter: { type: 2, freq: 0.35, res: 0.4 } } },
  { id: 'rev', label: 'Rückwärts-Welt', v: { amp: { dir: 1 }, raum: { pre: 0.5, verb: 0.6 } } },
  { id: 'crash', label: 'Absturz', v: { mod: { ride: 0.1, curve: 0.75 }, amp: { dec: 0.7 }, dreck: { kind: 1, drive: 0.6 } } },
  { id: 'pump', label: 'Pumpend', v: { out: { pump: 0.8, press: 0.6 } } },
  { id: 'robot', label: 'Roboter', v: { filter: { type: 7, freq: 0.5, res: 0.8 }, dreck: { kind: 4, drive: 0.45 }, amp: { gate: 3, glen: 0.7, depth: 0.7 } } },
  { id: 'vox', label: 'Vokal-Wah', v: { filter: { type: 6, freq: 0.5, res: 0.6 }, mod: { shape: 1, rate: 4, filt: 0.6 } } },
  { id: 'wreck', label: 'Zerstört', v: { dreck: { kind: 7, drive: 0.8, era: 4 }, out: { loud: 0.8, press: 0.7 } } },
  { id: 'speed', label: 'Durchdrehen', v: { mod: { shape: 4, rate: 6, amp: 0.8, acc: 0.95, pitch: 0.2 }, raum: { dub: 0.3 } } },
];
/** Klangfarbe anwenden: alles außer der Quelle wird ersetzt */
export function applyPreset(v, id) {
  const P = PRESETS.find((x) => x.id === id);
  if (!P) return v;
  const out = { src: { ...(v?.src || DEF.src) } };
  for (const S of SECTIONS) if (S.id !== 'src') out[S.id] = { ...DEF[S.id], ...(P.v[S.id] || {}) };
  return out;
}

// ---------------------------------------------------------------- Generator-Parameter aus dem Klangweg
/** Werte, die der Generator selbst benutzt */
export function genParams(v) {
  return {
    pitch: Math.round(bi(v.src.pitch) * 12), mel: v.src.mel, bright: v.src.bright, drive: v.src.drive,
    space: v.raum.verb, echo: v.raum.echo, sizeShift: bi(v.raum.size) * 0.07,
  };
}

// ---------------------------------------------------------------- DSP
function peakNorm(x, to = 1) {
  let pk = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; }
  if (!(pk > 1e-6)) return false;
  const k = to / pk;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return true;
}
/** LFO-Kurve (−1…1) mit Beschleunigung */
function lfoCurve(N, m, beat, r) {
  const out = new Float32Array(N), per0 = LFO_BEATS[m.rate] * beat, acc = bi(m.acc) * 3;
  let ph = 0, hold = r() * 2 - 1, next = r() * 2 - 1, sm = hold;
  for (let i = 0; i < N; i++) {
    const rate = Math.pow(2, acc * (i / N)) / per0;
    ph += rate;
    if (ph >= 1) { ph -= 1; hold = next; next = r() * 2 - 1; }
    let y;
    switch (m.shape) {
      case 1: y = ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4; break;
      case 2: y = ph * 2 - 1; break;
      case 3: y = 1 - ph * 2; break;
      case 4: y = ph < 0.5 ? 1 : -1; break;
      case 5: sm += (hold - sm) * 0.004; y = sm; break;
      default: y = Math.sin(TAU * ph);
    }
    out[i] = y;
  }
  if (m.shape === 4) { let s = 0; for (let i = 0; i < N; i++) { s += (out[i] - s) * 0.02; out[i] = s; } } // Rechteck ohne Knacken
  return out;
}
/** Neu lesen mit veränderlicher Geschwindigkeit (Tonhöhe in Halbtönen pro Sample), läuft am Ende von vorne weiter */
function resample(x, semis) {
  const N = x.length, src = x.slice();
  let pos = 0;
  for (let i = 0; i < N; i++) {
    const j = Math.floor(pos), f = pos - j, a = j % N, b = (j + 1) % N;
    x[i] = src[a] * (1 - f) + src[b] * f;
    pos += Math.pow(2, semis(i) / 12);
  }
}
const VOWELS = [[800, 1150, 2900], [500, 1750, 2600], [300, 2250, 3000], [450, 800, 2830], [325, 700, 2530]]; // a e i o u
const VOWEL_GAIN = [1, 0.5, 0.25];

function stageFilter(x, f, lfo, lfoAmt, beat) {
  const N = x.length, type = f.type || (lfoAmt > 0 ? 1 : 0);
  if (!type && !(f.follow > 0)) return;
  const base = expi(40, 18000, f.freq), q = lerp(0.6, 16, f.res * f.res), envA = bi(f.env) * 7;
  const tau = expi(0.01, 2.5, f.time) * RATE, per = [Infinity, 4 * beat, beat, beat / 2, beat / 4][f.trig];
  const flw = f.follow * 6;
  let env = 0;
  const sv = new SVF(), sv2 = new SVF(), sv3 = new SVF(), lad = { s: [0, 0, 0, 0] };
  const comb = type === 7 ? new Float32Array(Math.ceil(RATE / 30) + 2) : null;
  let ci = 0;
  for (let i = 0; i < N; i++) {
    const tt = per === Infinity ? i : i % per;
    const e = Math.exp(-tt / tau);
    const a = Math.abs(x[i]); env += (a - env) * (a > env ? 0.01 : 0.0005);
    const oct = envA * e + (lfo ? lfo[i] * lfoAmt * 4 : 0) + flw * env;
    const fc = clamp(base * Math.pow(2, oct), 20, 21000);
    const s = x[i];
    switch (type) {
      case 1: x[i] = sv.run(s, fc, q); break;
      case 2: sv.run(s, fc, q); x[i] = sv.hp; break;
      case 3: sv.run(s, fc, q); x[i] = sv.bp * (1 / q) * 2; break;
      case 4: sv.run(s, fc, q * 0.5); x[i] = s - sv.bp * (2 / q); break;
      case 5: { // Ladder: 4 Stufen, Rückkopplung mit tanh – das 303-Quietschen
        const g = 1 - Math.exp((-TAU * Math.min(fc, RATE * 0.4)) / RATE), res = f.res * 1.05, st = lad.s;
        const t0 = Math.tanh(s * 1.5 - res * 4.1 * st[3]), t1 = Math.tanh(st[0]), t2 = Math.tanh(st[1]), t3 = Math.tanh(st[2]);
        st[0] += g * (t0 - t1); st[1] += g * (t1 - t2); st[2] += g * (t2 - t3); st[3] += g * (t3 - Math.tanh(st[3]));
        x[i] = st[3] * (1 + res * 1.6);
        break;
      }
      case 6: { // Vokal: Frequenz-Regler wandert a → e → i → o → u
        const pos = clamp(f.freq * 4 + oct * 0.4, 0, 4), k = Math.min(3, Math.floor(pos)), t = pos - k, A = VOWELS[k], B = VOWELS[k + 1];
        const qq = lerp(4, 18, f.res);
        sv.run(s, lerp(A[0], B[0], t), qq); sv2.run(s, lerp(A[1], B[1], t), qq); sv3.run(s, lerp(A[2], B[2], t), qq);
        x[i] = (sv.bp * VOWEL_GAIN[0] + sv2.bp * VOWEL_GAIN[1] + sv3.bp * VOWEL_GAIN[2]) * (3 / qq) * 2.2;
        break;
      }
      case 7: { // Kamm: Rückkopplung im Abstand einer Periode → metallisch, gestimmt
        const L = comb.length, d = clamp(RATE / clamp(fc / 4, 30, 4000), 2, L - 2), fb = lerp(0.5, 0.97, f.res);
        let p = ci - d; while (p < 0) p += L;
        const j = Math.floor(p), fr = p - j, y = comb[j % L] * (1 - fr) + comb[(j + 1) % L] * fr;
        comb[ci] = s + y * fb; ci = (ci + 1) % L;
        x[i] = s * 0.3 + y * (1 - fb) * 3;
        break;
      }
      default: x[i] = s; // nur „Folgen“ ohne Filtertyp → Tiefpass
        if (f.follow > 0) x[i] = sv.run(s, fc, q);
    }
  }
}

function shape(kind, s, d) {
  switch (kind) {
    case 1: return tubeSat(s * (0.3 + d * 1.1), d * 0.6 + 0.05);
    case 2: { const y = sat(s * (1 + d * 6), 0.4 + d * 0.6); return clamp(y * 1.3, -1, 1); }
    case 3: { const k = 1 + d * 7; return Math.sin(s * k * 1.5707963); }
    case 5: { const a = Math.abs(s); return lerp(s, a * 2 - 0.5, d); }
    case 6: { const th = 1 / (1 + d * 12); return clamp(s, -th, th) / th; }
    case 7: { const k = 1 + d * 10, y = Math.sin(s * k * 2) * 0.6 + sat(s * k, 1) * 0.6; return clamp(Math.round(y * (16 - d * 12)) / (16 - d * 12), -1, 1); }
    default: return s;
  }
}
function stageDreck(x, D, g, r) {
  const N = x.length;
  if (D.noise > 0.01) { // Ringmodulation mit tiefem Rauschen: Töne zerfasern, Hüllkurve bleibt
    const f = new SVF(), a = D.noise, fc = lerp(250, 1400, a);
    for (let i = 0; i < N; i++) { f.run(r() * 2 - 1, fc, 0.6); x[i] = x[i] * (1 - a) + x[i] * f.lp * 7 * a; }
  }
  if (D.kind && D.mix > 0.01) {
    const d = D.drive, mix = D.mix, lp = new SVF();
    let dc = 0;
    if (D.kind === 4) { // Bitcrush: weniger Bits, weniger Abtastrate
      const lv = Math.pow(2, Math.round(lerp(12, 2.5, d))) / 2, inc = expi(1, 1 / 24, d * d);
      let ph = 1, hold = 0;
      for (let i = 0; i < N; i++) { ph += inc; if (ph >= 1) { ph -= 1; hold = Math.round(x[i] * lv) / lv; } x[i] = x[i] * (1 - mix) + hold * mix; }
    } else if (D.kind === 1) { // Röhre: weich, asymmetrisch, „hängt durch“ bei lauten Stellen
      let env = 0;
      for (let i = 0; i < N; i++) {
        const e = Math.abs(x[i]); env += (e - env) * (e > env ? 0.003 : 0.0002);
        const y = lp.run(tubeSat((x[i] * (0.3 + d * 1.1)) / (1 + env * Math.max(0, d - 0.5) * 2), d * 0.6), lerp(18000, 7000, d), 0.6);
        x[i] = x[i] * (1 - mix) * 0.7 + y * mix;
      }
    } else {
      for (let i = 0; i < N; i++) {
        let y = shape(D.kind, x[i], d);
        if (D.kind === 5) { dc += (y - dc) * 0.0005; y -= dc; }
        y = lp.run(y, 15000, 0.6);
        x[i] = x[i] * (1 - mix) * 0.6 + y * mix;
      }
    }
  }
  if (Math.abs(D.tone - 0.5) > 0.02) { // Farbe: links dumpfer, rechts schärfer
    const sv = new SVF(), t = bi(D.tone);
    if (t < 0) { const fc = expi(18000, 900, -t); for (let i = 0; i < N; i++) x[i] = sv.run(x[i], fc, 0.6); }
    else { for (let i = 0; i < N; i++) { sv.run(x[i], 2500, 0.6); x[i] += sv.hp * t * 2.2; } }
  }
  if (D.era) applyEra(x, D.era, g, r);
}

function gateMask(kind, i, beat, A, pat) {
  let st, ph, k;
  switch (kind) {
    case 1: st = beat; break;
    case 2: st = beat / 2; break;
    case 3: case 7: case 8: st = beat / 4; break;
    case 4: st = beat / 8; break;
    case 5: st = beat / 3; break;
    case 6: st = (beat * 3) / 8; break;
    case 9: { // Stotter: wird zum Taktende immer schneller
      const bar = beat * 4, inBar = (i % bar) / bar, lev = Math.floor(inBar * 4);
      st = beat / Math.pow(2, lev); break;
    }
    default: return 1;
  }
  k = Math.floor(i / st); ph = (i / st) % 1;
  if (A.swing > 0.01 && k % 2 === 1) { ph -= A.swing * 0.45; if (ph < 0) return 0; } // Shuffle: jeder zweite Schritt später
  if (pat) { if (!pat[k % pat.length]) return 0; }
  return ph < lerp(0.12, 0.95, A.glen) ? 1 : 0;
}
const TRANCE = [1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0];
function stageAmp(x, A, lfo, ampAmt, beat, r) {
  const N = x.length;
  if (A.gate) {
    const pat = A.gate === 7 ? Array.from({ length: 16 }, (_, j) => j % 4 === 0 || r() < 0.55) : A.gate === 8 ? TRANCE : null;
    const lo = 1 - A.depth;
    let gg = 1;
    for (let i = 0; i < N; i++) {
      const on = gateMask(A.gate, i, beat, A, pat);
      gg += ((on ? 1 : lo) - gg) * 0.02;
      x[i] *= gg;
    }
  }
  if (lfo && ampAmt > 0) for (let i = 0; i < N; i++) x[i] *= 1 - ampAmt * (0.5 - 0.5 * lfo[i]);
  if (A.att > 0.01) { const n = Math.max(1, A.att * A.att * N * 0.95); for (let i = 0; i < n && i < N; i++) { const t = i / n; x[i] *= t * t; } }
  if (A.dec < 0.99) { const tau = N * expi(0.02, 1.2, A.dec); for (let i = 0; i < N; i++) x[i] *= Math.exp(-i / tau); }
  if (A.dir === 1) x.reverse();
  else if (A.dir === 2) { // Bumerang: erste Hälfte vorwärts, dann rückwärts zurück
    const h = Math.floor(N / 2);
    for (let i = 0; i < N - h; i++) x[h + i] = x[Math.max(0, h - 1 - i)];
  }
}
function stageRaum(x, Rm, beat) {
  const N = x.length;
  if (Rm.pre > 0.01) { // Vorhall: Hall rückwärts – schwillt vor jedem Ton an
    const rv = new Reverb(0.9, 0.35), w = new Float32Array(N);
    for (let i = N - 1; i >= 0; i--) w[i] = rv.run(x[i]);
    const a = Rm.pre * 1.6;
    for (let i = 0; i < N; i++) x[i] = x[i] * (1 - Rm.pre * 0.3) + w[i] * a;
  }
  if (Rm.dub > 0.01) { // Dub-Echo: Band-Rückweg mit Sättigung – ab ca. 85 % schaukelt es sich auf
    const n = Math.max(1, Math.round(DUB_BEATS[Rm.dtime] * beat)), buf = new Float32Array(n), lp = new SVF(), hp = new SVF();
    const fb = lerp(0.2, 1.08, Rm.fb), mix = Rm.dub * 1.4;
    let j = 0;
    for (let i = 0; i < N; i++) {
      const y = buf[j];
      lp.run(y, 3800, 0.7); hp.run(lp.lp, 180, 0.7);
      buf[j] = x[i] + Math.tanh(hp.hp * fb * 1.15) * 0.92;
      if (++j >= n) j = 0;
      x[i] += y * mix;
    }
  }
}
function stageOut(x, O, beat) {
  const N = x.length;
  if (O.press > 0.01) { // Druck: Tiefen anheben, dann verdichten
    const lp = new SVF(), a = O.press;
    let env = 0;
    for (let i = 0; i < N; i++) {
      const y = x[i] + lp.run(x[i], 110, 0.7) * a * 2.5, e = Math.abs(y);
      env += (e - env) * (e > env ? 0.01 : 0.0004);
      x[i] = y / (1 + a * 1.6 * env);
    }
  }
  const b = bi(O.bass), t = bi(O.treble);
  if (Math.abs(b) > 0.02 || Math.abs(t) > 0.02) {
    const lo = new SVF(), hi = new SVF();
    for (let i = 0; i < N; i++) {
      const s = x[i];
      lo.run(s, 160, 0.7); hi.run(s, 3500, 0.7);
      x[i] = s + lo.lp * (b > 0 ? b * 2 : b * 0.95) + hi.hp * (t > 0 ? t * 1.8 : t * 0.95);
    }
  }
  if (O.pump > 0.01) { // wie Sidechain an der Kick: duckt auf jeder Zählzeit weg
    const rel = 0.12 * RATE, at = RATE * 0.004;
    for (let i = 0; i < N; i++) { const tb = i % beat, e = tb < at ? tb / at : Math.exp(-(tb - at) / rel); x[i] *= 1 - O.pump * 0.9 * e; }
  }
  if (O.loud > 0.01) { // Lautheit: weicher Limiter mit kurzer Vorausschau
    peakNorm(x);
    const gIn = 1 + O.loud * 5, look = 48, att = 1 - Math.exp(-1 / 24), rel = 1 - Math.exp(-1 / (RATE * 0.08));
    const src = x.slice();
    let gr = 1;
    for (let i = 0; i < N; i++) {
      let pk = 0;
      for (let k = 0; k < look; k += 4) { const v = Math.abs(src[Math.min(N - 1, i + k)]) * gIn; if (v > pk) pk = v; }
      const want = pk > 0.9 ? 0.9 / pk : 1;
      gr += (want - gr) * (want < gr ? att : rel);
      x[i] = Math.tanh(src[i] * gIn * gr * 1.05);
    }
  }
}
function stageThick(x, amt, r) {
  if (amt < 0.01) return;
  const N = x.length, L = Math.round(RATE * 0.05), buf = new Float32Array(L), ph = [r(), r(), r()], rate = [0.31, 0.47, 0.73];
  let w = 0;
  for (let i = 0; i < N; i++) {
    buf[w] = x[i];
    let y = 0;
    for (let k = 0; k < 3; k++) {
      ph[k] += rate[k] / RATE;
      const d = RATE * (0.008 + k * 0.004 + 0.0035 * (1 + Math.sin(TAU * ph[k])) * (0.4 + amt));
      let p = w - d; while (p < 0) p += L;
      const j = Math.floor(p), f = p - j;
      y += buf[j % L] * (1 - f) + buf[(j + 1) % L] * f;
    }
    if (++w >= L) w = 0;
    x[i] = x[i] * (1 - amt * 0.45) + y * amt * 0.5;
  }
}

/**
 * Klangweg nach dem Generator anwenden (in place). v: vollständiger Klangweg (voiceOf), bpm für Takt-Bezüge.
 */
export function applyVoice(x, v, bpm, g, r) {
  if (!peakNorm(x)) return;
  const N = x.length, beat = (60 / bpm) * RATE, M = v.mod;
  stageThick(x, v.src.thick, r);
  const needLfo = M.pitch > 0.005 || M.filt > 0.005 || M.amp > 0.005;
  const lfo = needLfo ? lfoCurve(N, M, beat, r) : null;
  const ride = bi(M.ride) * 24;
  if (M.pitch > 0.005 || Math.abs(ride) > 0.3) {
    const vib = M.pitch * M.pitch * 12, cur = expi(0.25, 4, M.curve);
    resample(x, (i) => (lfo ? lfo[i] * vib : 0) + ride * Math.pow(i / N, cur));
  }
  if (v.filter.type || v.filter.follow > 0 || M.filt > 0.005) { stageFilter(x, v.filter, lfo, M.filt, beat); peakNorm(x); }
  stageDreck(x, v.dreck, g, r); // Pegel danach bewusst nicht angleichen: die Röhre „drückt“ leiser, das prägt den Druck danach
  stageAmp(x, v.amp, lfo, M.amp, beat, r);
  if (v.raum.dub > 0.01 || v.raum.pre > 0.01) { peakNorm(x); stageRaum(x, v.raum, beat); }
  stageOut(x, v.out, beat);
}

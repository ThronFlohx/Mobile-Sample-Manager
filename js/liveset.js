// liveset.js — Live-Set: aus einer Melodie werden Szenen wie bei einem Live-Act (Blöcke, die man live umschaltet)
// und ein Ablauf, der die Szenen zu einem ganzen Track aneinanderreiht. Reine Logik ohne DOM.
import * as T from './melotheory.js';
import * as RF from './riff.js';
import * as MG from './melogen.js';

const { SPB, PBR } = T;
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Szenen: jede ist dasselbe Riff in einer anderen Rolle im Set – wie Patterns auf der Electribe */
export const SCENES = [
  { id: 'intro', name: 'Intro', short: 'INTRO', color: '#8e8e93', desc: 'Nur Kick und Hihat – der Floor wird warm' },
  { id: 'riff', name: 'Riff', short: 'RIFF', color: '#ff9f0a', desc: 'Kick und Riff, sonst nichts' },
  { id: 'druck', name: 'Druck', short: 'DRUCK', color: '#ff375f', desc: 'Alles drin: Riff, Layer, Stabs' },
  { id: 'halb', name: 'Halbes Pattern', short: 'HALB', color: '#bf8cff', desc: 'Vorne Kick, hinten Riff – Wechselspiel' },
  { id: 'break', name: 'Break', short: 'BREAK', color: '#64d2ff', desc: 'Kick raus, Riff allein, am Ende Kick-Roll' },
  { id: 'eskal', name: 'Eskalation', short: 'ESKAL', color: '#ffd60a', desc: 'Riff stottert, Oktave drüber, Kick rollt' },
  { id: 'absturz', name: 'Absturz', short: 'STURZ', color: '#30d158', desc: 'Pitch stürzt ab, die Kick bricht weg' },
];
export const sceneById = (id) => SCENES.find((s) => s.id === id) || SCENES[0];
/** Typischer Ablauf eines Live-Act-Tracks: Dauerdruck, kurze Breaks statt langer Breakdowns */
export const DEFAULT_FLOW = ['intro', 'riff', 'druck', 'halb', 'druck', 'break', 'eskal', 'druck', 'absturz'];

const quiet = (d, roles) => { for (const r of T.ROLE_IDS) if (!roles.includes(r)) d.tracks[r].on = false; };
const kickAll = (d, f) => { for (let b = 0; b < d.bars; b++) d.kick.steps[b] = f(b).slice(); d.kick.on = true; };
const FULL = [0, 4, 8, 12];

/** Basis: das Riff mit voller Begleitung (Layer und Stabs werden ergänzt, wenn sie aus sind) */
export function fullDesign(d0) {
  let d;
  if (d0.gen) d = MG.fullAccomp(d0);
  else if (d0.riff) {
    const rf = RF.cleanRiff(d0.riff);
    d = RF.accomp(d0, { ...rf, layer: rf.layer === 'aus' ? 'okt' : rf.layer, stab: rf.stab === 'aus' ? 'offbeat' : rf.stab, arr: 'loop' });
  } else d = T.sanitize(clone(d0));
  d.kick.steps = d.kick.steps.map((s) => (s.length ? s : FULL.slice()));
  return d;
}
/** Eine Szene aus dem vollen Riff ableiten */
export function scene(full, id) {
  const d = clone(full), n = d.bars, last = n - 1;
  for (const r of T.ROLE_IDS) d.tracks[r].pb = d.tracks[r].pb || [];
  const lead = d.tracks.lead;
  switch (id) {
    case 'intro':
      quiet(d, []); kickAll(d, () => FULL); d.kick.hat = true;
      if (n >= 2) d.kick.steps[last] = [0, 4, 8, 10, 12, 13, 14, 15];
      break;
    case 'riff':
      quiet(d, ['lead']); kickAll(d, () => FULL);
      break;
    case 'druck':
      quiet(d, ['lead', 'konter', 'stab', 'bass']); kickAll(d, () => FULL);
      break;
    case 'halb':
      quiet(d, ['lead', 'stab']); kickAll(d, () => [0, 4]);
      lead.notes = lead.notes.filter((x) => x.s % SPB >= 8);
      if (!lead.notes.length) lead.notes = clone(full.tracks.lead.notes).filter((x) => x.s % SPB < 8).map((x) => ({ ...x, s: x.s + 8, l: Math.min(x.l, 8 - (x.s % SPB)) }));
      d.tracks.stab.notes = d.tracks.stab.notes.filter((x) => x.s % SPB >= 8);
      break;
    case 'break':
      quiet(d, ['lead', 'konter']); kickAll(d, () => []); d.kick.hat = false;
      d.kick.steps[last] = [8, 10, 12, 13, 14, 15];
      break;
    case 'eskal': {
      quiet(d, ['lead', 'konter', 'stab', 'bass']);
      kickAll(d, (b) => (b % 2 ? [0, 4, 8, 12, 13, 14, 15] : FULL));
      // jeder zweite Takt: zweite Hälfte stottert auf dem letzten Ton
      for (let b = 1; b < n; b += 2) {
        const ns = T.barNotes(lead, b), p = ns.filter((x) => x.s % SPB < 8).pop() || ns[0];
        if (!p) continue;
        const keep = lead.notes.filter((x) => Math.floor(x.s / SPB) !== b || x.s % SPB < 8).map((x) => (Math.floor(x.s / SPB) === b ? { ...x, l: Math.min(x.l, 8 - (x.s % SPB)) } : x));
        for (let i = 8; i < 16; i++) keep.push({ ...p, s: b * SPB + i, l: 1, v: Math.round((0.6 + 0.4 * (i - 8) / 7) * 100) / 100, sl: false, fx: 0 });
        lead.notes = T.fixOverlaps(keep, lead.poly);
      }
      d.tracks.konter.notes = lead.poly ? [] : lead.notes.map((x) => ({ ...x, m: x.m + 12, v: Math.round(x.v * 0.85 * 100) / 100 }));
      d.tracks.konter.on = d.tracks.konter.notes.length > 0;
      break;
    }
    case 'absturz':
      quiet(d, ['lead', 'stab']); kickAll(d, (b) => (b === last ? [0] : FULL));
      T.pbPreset(d, 'lead', [last], 'sturz', 3); T.pbPreset(d, 'stab', [last], 'sturz', 3);
      break;
    default:
  }
  for (const r of T.ROLE_IDS) if (!d.tracks[r].notes.length) d.tracks[r].on = false;
  d.name = (full.name || 'Melo').slice(0, 11);
  return d;
}
export function scenes(d0) {
  const full = fullDesign(d0);
  return Object.fromEntries(SCENES.map((s) => [s.id, scene(full, s.id)]));
}

/** Ablauf → ein langes Projekt (für MIDI und Länge) */
/** Ablauf aus ganzen Szenen-Blöcken zu einem langen Projekt (für MIDI) */
export function chain(sc, flow) {
  return chainSegs(sc, flow.filter((id) => sc[id]).map((id) => ({ id, from: 0, bars: sc[id].bars })));
}
/** Beliebige Abschnitte aneinander: {id, from, bars} – from = Starttakt in der Szene, die Szene loopt.
 *  So wird auch eine Live-Aufnahme (Pads, auch mitten im Pattern gewechselt) zu einem Projekt. */
export function chainSegs(sc, segs) {
  const list = segs.filter((g) => sc[g.id] && g.bars > 0);
  if (!list.length) return null;
  const n = sc[list[0].id].bars, out = clone(sc[list[0].id]);
  const total = list.reduce((a, g) => a + g.bars, 0);
  out.bars = total;
  // Quelltakt für jeden Zieltakt
  const map = [];
  for (const g of list) for (let k = 0; k < g.bars; k++) map.push({ p: sc[g.id], b: ((g.from || 0) + k) % n });
  for (const r of T.ROLE_IDS) {
    const t = out.tracks[r];
    t.notes = []; t.pb = [];
    const anyPb = map.some(({ p }) => p.tracks[r].on && p.tracks[r].pb?.length);
    let on = false;
    map.forEach(({ p, b }, i) => {
      const pt = p.tracks[r];
      if (pt.on) { on = true; for (const x of pt.notes) if (x.s >= b * SPB && x.s < (b + 1) * SPB) t.notes.push({ ...x, s: x.s - b * SPB + i * SPB }); }
      if (anyPb) { const w = SPB * PBR; t.pb.push(...(pt.on && pt.pb?.length ? pt.pb.slice(b * w, (b + 1) * w) : new Array(w).fill(0))); }
    });
    t.on = on;
  }
  out.kick.steps = map.map(({ p, b }) => (p.kick.on ? (p.kick.steps[b] || []).slice() : []));
  out.kick.on = true;
  out.kick.hat = map.some(({ p }) => p.kick.hat);
  return out;
}
export const flowSeconds = (d, flow) => flow.length * d.bars * 4 * (60 / d.bpm);

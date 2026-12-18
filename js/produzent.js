// produzent.js — mit dem Komponisten reden wie mit einem anderen Produzenten.
// Versteht deutsche Ansagen („Mach das deutlich boshafter“, „Ab Takt 5 komplett eskalieren“, „Mehr Quietscher, weniger Harmonie“,
// „Grundidee behalten, andere Melodie“, „Überrasch mich“ …), übersetzt sie in Änderungen an Vision und Plan
// und lässt den Komponisten nur die betroffenen Takte und Spuren neu denken. Reine Logik ohne DOM.
import * as T from './melotheory.js';
import * as K from './komponist.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clone = (o) => JSON.parse(JSON.stringify(o));

export const SUGGESTIONS = [
  'Mach das deutlich boshafter',
  'Ab Takt 5 komplett eskalieren',
  'Mehr Quietscher, weniger Harmonie',
  'Grundidee behalten, andere Melodie',
  'Überrasch mich',
  'Break vor dem Ende',
  'Mehr Wechselspiel mit der Kick',
  'Mehr Pitch und Slides',
  'Luftiger',
  'Chaotischer',
  'Was hast du dir gedacht?',
];

/** Kleinschreibung, Umlaute ausschreiben, Satzzeichen weg */
export function norm(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[!?.;:"„“”'()]/g, ' ').replace(/–|—/g, '-').replace(/\s+/g, ' ').trim();
}
const NUMW = { ein: 1, eins: 1, einen: 1, einem: 1, erste: 1, ersten: 1, erster: 1, zwei: 2, zweite: 2, zweiten: 2, drei: 3, dritte: 3, dritten: 3, vier: 4, vierte: 4, vierten: 4, fuenf: 5, fuenfte: 5, fuenften: 5, sechs: 6, sechste: 6, sechsten: 6, sieben: 7, siebte: 7, siebten: 7, acht: 8, achte: 8, achten: 8, neun: 9, neunte: 9, zehn: 10, zehnte: 10, elf: 11, zwoelf: 12, dreizehn: 13, vierzehn: 14, fuenfzehn: 15, sechzehn: 16 };
const NW = '(\\d+|' + Object.keys(NUMW).sort((a, b) => b.length - a.length).join('|') + ')';
const num = (x) => (x == null ? null : /^\d+$/.test(x) ? +x : NUMW[x] ?? null);
const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };

/** Takt-Bereich aus dem Satz lesen (0-basiert). null = ganzes Pattern */
export function parseBars(q, bars) {
  let m, r = null;
  const fit = (a, b) => { a = clamp(a, 0, bars - 1); b = clamp(b, 0, bars - 1); return a <= b ? range(a, b) : range(b, a); };
  if ((m = q.match(new RegExp(`(?:ab|von)\\s+takt\\s+${NW}(?:\\s*(?:bis|-)\\s*(?:takt\\s+)?${NW})?`)))) r = fit(num(m[1]) - 1, m[2] ? num(m[2]) - 1 : bars - 1);
  else if ((m = q.match(new RegExp(`takte?\\s+${NW}\\s*(?:-|bis|und)\\s*${NW}`)))) r = fit(num(m[1]) - 1, num(m[2]) - 1);
  else if ((m = q.match(new RegExp(`bis\\s+(?:zum\\s+)?takt\\s+${NW}`)))) r = fit(0, num(m[1]) - 1);
  else if ((m = q.match(new RegExp(`letzte[nmr]?\\s+(?:${NW}\\s+)?takte?`)))) { const n = num(m[1]) || 1; r = fit(bars - n, bars - 1); }
  else if ((m = q.match(new RegExp(`erste[nmr]?\\s+(?:${NW}\\s+)?takte?`)))) { const n = num(m[1]) || 1; r = fit(0, n - 1); }
  else if ((m = q.match(new RegExp(`takt\\s+${NW}`)))) r = fit(num(m[1]) - 1, num(m[1]) - 1);
  else if ((m = q.match(new RegExp(`${NW}\\.?\\s+takt\\b`)))) r = fit(num(m[1]) - 1, num(m[1]) - 1);
  else if (/(zweite|hintere|letzte)\s+haelfte/.test(q)) r = range(Math.floor(bars / 2), bars - 1);
  else if (/(erste|vordere)\s+haelfte/.test(q)) r = range(0, Math.max(0, Math.ceil(bars / 2) - 1));
  else if (/am ende|zum schluss|am schluss|gegen ende|hinten raus|vor dem ende|zum ende/.test(q)) r = range(Math.max(0, bars - Math.max(1, Math.round(bars / 4))), bars - 1);
  else if (/am anfang|zu beginn|im intro|ganz vorne|am start/.test(q)) r = range(0, Math.max(0, Math.round(bars / 4) - 1));
  else if (/in der mitte|mittelteil|in die mitte/.test(q)) r = range(Math.floor(bars / 4), Math.max(Math.floor(bars / 4), Math.ceil(bars * 3 / 4) - 1));
  return r && r.length ? r : null;
}
/** Wie stark? */
function degree(q) {
  if (/komplett|total|extrem|voll\b|maximal|richtig|brutal|deutlich|viel |massiv|krass|absolut|heftig|deutlicher/.test(q)) return 2;
  if (/etwas|bisschen|bissl|leicht|minimal|wenig |ein ticken|nen tick|einen tick/.test(q)) return 0.5;
  return 1;
}
const TRACK_WORDS = [['lead', /\b(lead|hauptmelo|melo|melodie|hauptstimme)\b/], ['konter', /\b(konter|gegenstimme|zweitstimme|zweite stimme)\b/], ['stab', /\b(stabs?|akkorde?|chords?)\b/], ['bass', /\bbass\b/], ['fx', /\b(fx|effekte?)\b/], ['perc', /\b(perc|percussion|hats?|hihats?|clap|claps)\b/]];
const tracksIn = (q) => TRACK_WORDS.filter(([, re]) => re.test(q)).map(([r]) => r);

const THEME_WORDS = [
  ['wut', /wuet|\bwut|hass|gewalt|zorn|wuetender/],
  ['rausch', /rausch|hypno|drogen|trance|psychedel|tunnel|verballert|druff/],
  ['absturz', /absturz|abstuerz|filmriss|kontrollverlust|abfuck/],
  ['schmerz', /traurig|schmerz|trauer|verlust|melanchol/],
  ['einsam', /einsam|allein|nebel|verlassen/],
  ['euphorie', /euphor|froehlich|gluecklich|lebensfreude|haende hoch|gute laune|feiern/],
  ['wahnsinn', /fasching|wahnsinn|jahrmarkt|zirkus|irrenhaus|kirmes/],
  ['lust', /sexy|\blust|erotisch|sex|verfuehr|schmutzig/],
  ['freiheit', /freiheit|\bfrei\b|weite|ausbruch/],
  ['bande', /\bcrew|freundschaft|freunde|zusammenhalt|mitgroel|brueder/],
  ['liebe', /\bliebe|romant|sehnsucht|herzschmerz|verliebt/],
  ['horror', /horror|grusel|unheimlich|verstoer|paranoi|creepy|psycho|schauer/],
  ['exzess', /exzess|party|saufen|alkohol|vollgas|ohne bremse/],
];
const DARKER = { mixo: 'dor', dor: 'moll', moll: 'phryg', harm: 'phrdom', ungar: 'phrdom', phryg: 'lokr', phrdom: 'lokr', lokr: 'dim', dim: 'chrom', chrom: 'chrom' };
const BRIGHTER = { chrom: 'dim', dim: 'lokr', lokr: 'phryg', phryg: 'moll', phrdom: 'harm', harm: 'moll', ungar: 'harm', moll: 'dor', dor: 'mixo', mixo: 'mixo' };
const ROOTS = { c: 0, cis: 1, des: 1, d: 2, dis: 3, es: 3, e: 4, f: 5, fis: 6, ges: 6, g: 7, gis: 8, as: 8, a: 9, ais: 10, b: 10, h: 11 };
const SCALE_WORDS = [['phryg', /phryg(isch)?(?! ?dur)/], ['phrdom', /phrygisch ?dur|spanisch|phrygisch-dominant/], ['lokr', /lokrisch/], ['harm', /harmonisch/], ['ungar', /ungarisch|zigeuner/], ['dim', /vermindert|ganzton-halbton|halbton-ganzton/], ['dor', /dorisch/], ['mixo', /mixolyd/], ['chrom', /chromatisch|zwoelfton/], ['moll', /\bmoll\b|aeolisch/]];
const fmtBars = (bars, all) => (!bars || bars.length === all ? 'das ganze Pattern' : bars.length === 1 ? `Takt ${bars[0] + 1}` : `Takt ${bars[0] + 1}–${bars[bars.length - 1] + 1}`);

// ---------------------------------------------------------------- Absichten
// Jede Absicht: re (Erkennung), f (Wirkung). f(ctx) verändert ctx.d / ctx.adj / ctx.roles … und gibt einen Satz zurück.
const DOWN = /weniger|nicht so|kein|keine|ohne|raus|zu viel|zu viele|runter mit|reduzier|weg mit/;
function adj(c, k, v) { c.adj[k] = (c.adj[k] || 0) + v; }
function darkenMotif(d, R, amt) {
  const M = d.motif; if (!M) return 0;
  let n = 0;
  const dark = (list) => list.forEach((x, i) => {
    const r = T.mod(x.iv, 12);
    if ([2, 4, 9, 11].includes(r) && R() < 0.7 * amt) { x.iv -= 1; n++; } else if (i && R() < 0.22 * amt) { x.iv += R() < 0.5 ? 1 : 6; n++; }
  });
  dark(M.A); if (M.B?.notes) dark(M.B.notes);
  return n;
}
const INTENTS = [
  { id: 'undo', re: /rueckgaengig|mach das weg|zurueck zu vorher|undo|vorher war besser/, f: (c) => { c.action = 'undo'; return 'Okay, zurück zur vorigen Version.'; } },
  { id: 'erklaer', re: /erklaer|warum|was hast du dir|beschreib|was ist die idee|konzept\b.*\?|wie bist du|was soll das|was denkst du/, f: (c) => { c.explain = true; return null; } },
  {
    id: 'ueberrasch', re: /ueberrasch|was ganz anderes|auf das ich nicht|worauf ich (selbst )?nicht|selbst nicht gekommen|experimentier|riskier|trau dich/,
    f: (c) => { c.compose = { risk: 0.95, avoid: c.d.vision?.theme }; return null; },
  },
  {
    id: 'neu', re: /komplett neu|ganz neu|von vorne|neues konzept|anderes konzept|neue idee|andere idee|neuer versuch|nochmal neu|neu (machen|bauen|komponieren)|\bneu\b$/,
    f: (c) => { if (c.bars) { c.reroll = true; c.roles.add('all'); return `${fmtBars(c.bars, c.d.bars)} denke ich neu, Konzept und Motiv bleiben.`; } c.compose = { risk: 0.5 }; return null; },
  },
  { id: 'melo', re: /grundidee|(andere|neue|anderen|neuen) (melo|melodie|toene|tonfolge|noten)|behalt.*(idee|rhythmus|groove)|gleiche[rn]? rhythmus/, f: (c) => { c.newMotif = 'pitch'; c.roles.add('lead'); c.roles.add('konter'); return 'Rhythmus und Aufbau bleiben, ich erfinde die Tonfolge neu.'; } },
  { id: 'motiv', re: /(neues|anderes) motiv|(anderer|neuer|anderen|neuen) (rhythmus|groove)/, f: (c) => { c.newMotif = 'all'; c.roles.add('lead'); c.roles.add('konter'); return 'Neues Motiv mit neuem Rhythmus, gleicher Spannungsbogen.'; } },
  { id: 'variante', re: /variante|variation|abwandl|leicht anders|ein bisschen anders|alternative/, f: (c) => { c.reroll = true; c.roles.add('all'); return 'Gleiches Motiv, andere Entwicklung.'; } },
  {
    id: 'boese', re: /boes|boshaft|dunkl|duest|fies|aggress|haert|dreckig|gemein|finster|evil|bedrohlich|kaputter|kranker|kindisch|brav|harmlos|lahm|zu nett|zu froh|zu lieb/,
    f: (c) => {
      const g = c.deg * (c.down ? -1 : 1);
      if (g > 0) {
        adj(c, 'diss', 0.16 * g); adj(c, 'squeak', 0.04 * g); adj(c, 'leaps', 0.05 * g);
        const from = c.d.scale; let s = from; for (let i = 0; i < Math.round(c.deg); i++) s = DARKER[s] || s;
        if (!c.bars && s !== from) { c.d.scale = s; if (c.d.vision) c.d.vision.scale = s; }
        const n = darkenMotif(c.d, T.rng(c.seed * 77 + 1), c.deg);
        if (!c.bars && c.d.tracks.lead.src.type === 'synth' && c.deg >= 2) c.swapSound = 'boese';
        c.roles.add('all'); if (!c.bars) c.d.motif && (c.motifChanged = true);
        return `Boshafter: ${s !== from && !c.bars ? `Skala von ${T.scaleById(from).name} nach ${T.scaleById(s).name}, ` : ''}${n ? `${n} Motivtöne auf kleine Sekunden und Tritoni verbogen, ` : ''}mehr Reibung${c.bars ? ` in ${fmtBars(c.bars, c.d.bars)}` : ''}.`;
      }
      adj(c, 'diss', -0.15 * c.deg); c.roles.add('all');
      const from = c.d.scale, s = BRIGHTER[from] || from;
      if (!c.bars && s !== from) { c.d.scale = s; if (c.d.vision) c.d.vision.scale = s; }
      return 'Etwas weniger fies – weniger Reibung' + (s !== from && !c.bars ? `, Skala ${T.scaleById(s).name}` : '') + '.';
    },
  },
  {
    id: 'harmonie', re: /harmoni|klassisch|melodisch|schoen|sauber|tonal|kinderlied|musikunterricht|tonleiter/,
    f: (c) => {
      const less = c.down || /kinderlied|musikunterricht|tonleiter/.test(c.q) ? 1 : -1, g = c.deg * less;
      adj(c, 'diss', 0.18 * g); adj(c, 'motion', 0.1 * g); adj(c, 'leaps', 0.06 * g); c.roles.add('lead'); c.roles.add('konter'); c.roles.add('stab');
      if (less > 0) { darkenMotif(c.d, T.rng(c.seed * 13 + 5), c.deg * 0.7); return 'Weniger klassische Harmonie: mehr tonartfremde Töne, mehr Pitch statt Tonleiter.'; }
      return 'Mehr Harmonie: Töne bleiben näher an der Skala.';
    },
  },
  {
    id: 'quietsch', re: /quietsch|schrill|fiep|kreisch|piep|hohe toene|pfeif|squeak/,
    f: (c) => {
      const g = c.deg * (c.down ? -1 : 1); adj(c, 'squeak', 0.25 * g);
      c.roles.add('lead'); c.roles.add('konter'); c.roles.add('fx');
      if (g > 0 && c.d.vision && c.d.vision.konter !== 'quietsch' && !c.bars) { c.d.vision.konter = 'quietsch'; c.d.tracks.konter.on = true; }
      if (g > 0) c.d.tracks.fx.on = true;
      return g > 0 ? 'Mehr Quietscher: Oktav-Ausreißer im Lead, die Konter quietscht dazwischen, FX-Spur an.' : 'Weniger Quietscher, der Lead bleibt unten.';
    },
  },
  {
    id: 'eskal', re: /eskal|explod|abgeh|ausrast|knall|steiger|abriss|draufhau|zerleg/,
    f: (c) => {
      if (c.down) { c.bars = c.bars || range(0, c.d.bars - 1); for (const b of c.bars) { const p = c.d.plan[b]; p.t = Math.max(0.3, p.t - 0.25); if (p.role === 'eskalation') p.role = 'variation'; } c.roles.add('all'); c.kickRebuild = true; return `Weniger Eskalation in ${fmtBars(c.bars, c.d.bars)}.`; }
      const bars = c.bars || range(Math.floor(c.d.bars / 2), c.d.bars - 1);
      c.bars = bars;
      const R = T.rng(c.seed * 5 + 3), ops = c.deg >= 2 ? ['verdicht', 'stotter', 'chaos', 'oktav', 'spreiz'] : ['verdicht', 'oktav', 'sequenz', 'spreiz'];
      bars.forEach((b, i) => {
        const p = c.d.plan[b];
        p.t = clamp(0.82 + 0.06 * c.deg + 0.04 * i, 0, 1); p.role = 'eskalation'; p.mot = 'A'; p.theme = null;
        p.op = ops[Math.floor(R() * ops.length)];
        p.ev = p.ev.filter((e) => e !== 'break' && e !== 'stille');
        if (c.deg >= 2) { p.reg = i >= bars.length / 2 ? 1 : p.reg; p.adj = { ...(p.adj || {}), dens: 0.12, squeak: 0.12, diss: 0.08 }; }
        p.kick = [0, 4, 8, 12];
        if (i === bars.length - 1) { p.kick = [0, 4, 8, 12, 13, 14, 15]; p.end = c.deg >= 2 ? 'schrei' : 'sturz'; }
      });
      if (bars[0] > 0 && c.deg >= 1) { const pb = c.d.plan[bars[0] - 1]; if (pb.role !== 'break') { pb.ev = [...new Set([...pb.ev, 'stille'])]; pb.kick = pb.kick.filter((s) => s < 12); } }
      if (c.deg >= 2) { c.d.tracks.perc.on = true; c.d.tracks.fx.on = true; if (c.d.vision) c.d.vision.stab.rh = 'off'; }
      c.roles.add('all'); c.kickRebuild = true; c.bigChange = true;
      return `${fmtBars(bars, c.d.bars)} eskaliert${c.deg >= 2 ? ' komplett' : ''}: Motiv ${c.deg >= 2 ? 'verdichtet, gestottert, ins Chaos gerissen' : 'verdichtet und hochgeschraubt'}, Kick durchgehend mit Roll am Ende${bars[0] > 0 ? `, davor reißt Takt ${bars[0]} kurz ab` : ''}${c.deg >= 2 ? ', Perc und FX dazu' : ''}.`;
    },
  },
  {
    id: 'chaos', re: /chaos|chaotisch|wild|durchgedreht|irre\b|irrer|verrueckt|unberechenbar|unvorhersehbar|zerfahren|ordentlich|aufgeraeumt|strukturiert|gerader|klarer|weniger durcheinander/,
    f: (c) => {
      const tidy = /ordentlich|aufgeraeumt|strukturiert|gerader|klarer|weniger durcheinander/.test(c.q) || c.down, g = c.deg * (tidy ? -1 : 1);
      adj(c, 'leaps', 0.18 * g); adj(c, 'motion', 0.14 * g); adj(c, 'diss', 0.08 * g);
      if (c.d.vision && !c.bars) c.d.vision.tgt.rep = clamp(c.d.vision.tgt.rep - 0.18 * g, 0.2, 0.95);
      if (!tidy && c.d.plan) { const R = T.rng(c.seed * 3 + 11); for (const b of c.bars || range(1, c.d.bars - 1)) if (R() < 0.35 * c.deg) c.d.plan[b].op = ['chaos', 'stotter', 'versatz', 'krebs'][Math.floor(R() * 4)]; }
      if (tidy && c.d.plan) for (const b of c.bars || range(1, c.d.bars - 1)) if (['chaos', 'stotter'].includes(c.d.plan[b].op)) c.d.plan[b].op = 'wieder';
      c.roles.add('all');
      return tidy ? 'Aufgeräumter: das Motiv kommt öfter wieder, weniger Sprünge.' : 'Mehr Chaos: wilde Sprünge, Stottern, Versätze – das Motiv bleibt als roter Faden drin.';
    },
  },
  {
    id: 'dicht', re: /dichter|voller|mehr toene|mehr noten|hektisch|treibender|luftiger|weniger toene|weniger noten|sparsam|minimal|duenner|mehr platz|mehr raum|leerer/,
    f: (c) => {
      const sparse = /luftiger|weniger toene|weniger noten|sparsam|minimal|duenner|mehr platz|mehr raum|leerer/.test(c.q), g = c.deg * (sparse ? -1 : 1);
      adj(c, 'dens', 0.18 * g); adj(c, 'space', -0.18 * g); c.roles.add('lead'); c.roles.add('konter'); c.roles.add('perc');
      return sparse ? 'Luftiger: weniger Töne, mehr Pausen – die Kick bekommt Platz.' : 'Dichter: mehr Töne, weniger Luft.';
    },
  },
  {
    id: 'break', re: /\bbreak|pause|stille|luft holen|abriss vor|loch\b|aussetzer/,
    f: (c) => {
      if (c.down) { const bs = c.bars || range(0, c.d.bars - 1); for (const b of bs) { const p = c.d.plan[b]; if (p.role === 'break') { p.role = 'variation'; p.t = 0.6; } p.ev = p.ev.filter((e) => e !== 'break' && e !== 'stille'); } c.roles.add('all'); c.kickRebuild = true; return 'Breaks raus, es läuft durch.'; }
      let bs = /vor dem ende/.test(c.q) ? [Math.max(0, c.d.bars - 2)] : c.bars;
      if (!bs) { const n = c.d.bars, esk = c.d.plan.findIndex((p) => p.role === 'eskalation'); const at = /vor dem ende|am ende/.test(c.q) || esk < 1 ? n - 2 : esk - 1; bs = [clamp(at, 0, n - 1)]; }
      if (bs.length > 2) bs = [bs[0]];
      for (const b of bs) { const p = c.d.plan[b]; p.role = 'break'; p.t = 0.2; p.op = c.deg >= 2 ? 'schrei' : 'loch'; p.ev = ['break']; p.kick = c.deg >= 2 ? [] : [0]; }
      c.bars = bs; c.roles.add('all'); c.kickRebuild = true;
      return `Break in ${fmtBars(bs, c.d.bars)}: Kick raus${c.deg >= 2 ? ' komplett' : ' bis auf den ersten Schlag'}, die Melo ${c.deg >= 2 ? 'schreit einmal' : 'dünnt aus'}.`;
    },
  },
  {
    id: 'kick', re: /\bkick|wechselspiel|abwechseln|pingpong|halbes pattern|halb-halb|halb halb/,
    f: (c) => {
      const q = c.q, bs = c.bars || range(0, c.d.bars - 1);
      let pat = null, txt = '';
      if (/wechselspiel|abwechseln|pingpong|im wechsel|mehr wechsel/.test(q)) { pat = 'pingpong'; adj(c, 'inter', 0.3); txt = 'Kick und Melo spielen Pingpong – die Melo weicht den Kicks aus.'; }
      else if (/halbes pattern|halb-halb|halb halb|halbe/.test(q)) { pat = 'halb'; adj(c, 'inter', 0.3); txt = 'Halbes Pattern: vorne Kick, hinten Melo.'; }
      else if (/roll/.test(q)) { for (const b of c.bars || [c.d.bars - 1]) c.d.plan[b].kick = [...new Set([...c.d.plan[b].kick, 12, 13, 14, 15])].sort((a, x) => a - x); c.kickRebuild = true; c.roles.add('kick'); return `Kick-Roll in ${fmtBars(c.bars || [c.d.bars - 1], c.d.bars)}.`; }
      else if (/\b(aus|weg|raus|ohne)\b/.test(q) || c.down && /kick/.test(q) && /keine|ohne/.test(q)) { pat = 'aus'; adj(c, 'inter', -0.3); txt = `Kick raus in ${fmtBars(c.bars, c.d.bars)}.`; }
      else if (c.down) { pat = 'loecher'; adj(c, 'inter', 0.15); txt = 'Weniger Kick: der letzte Schlag ist frei für die Melo.'; }
      else if (/mehr|durch|voll|jeder schlag/.test(q)) { pat = 'durch'; adj(c, 'inter', -0.1); txt = 'Kick läuft durch, die Melo legt sich drüber.'; }
      else if (/stolper/.test(q)) { pat = 'stolper'; txt = 'Stolper-Kick.'; }
      else if (/chaos|wild/.test(q)) { pat = 'chaos'; txt = 'Die Kick macht beim Chaos mit – jeder Takt anders.'; }
      if (!pat) return null;
      const P = T.kickPatById(pat);
      for (const b of bs) c.d.plan[b].kick = P.f(b).slice();
      if (!c.bars && c.d.vision) c.d.vision.inter = pat;
      if (pat === 'aus' && !c.bars) c.d.kick.on = false; else c.d.kick.on = true;
      c.kickRebuild = true; c.roles.add('all');
      return txt;
    },
  },
  {
    id: 'pitch', re: /pitch|slide|gleit|bend|jaul|leier|rutsch|zieh|glissando|portamento/,
    f: (c) => {
      const g = c.deg * (c.down ? -1 : 1); adj(c, 'motion', 0.25 * g);
      if (c.d.vision && !c.bars) c.d.vision.tgt.slide = clamp(c.d.vision.tgt.slide + 0.2 * g, 0, 0.9);
      c.roles.add('lead');
      if (g > 0) { const th = K.themeById(c.d.vision?.theme || 'wut'), bs = c.bars || [c.d.bars - 1]; const R = T.rng(c.seed + 41); c.pbAfter = { bars: bs, id: th.pbs[Math.floor(R() * th.pbs.length)], amt: Math.min(1, 0.5 * c.deg) }; }
      return g > 0 ? 'Mehr Pitch: Töne gleiten, kippen und stürzen statt sauber zu stehen.' : 'Weniger Pitch, die Töne stehen gerader.';
    },
  },
  {
    id: 'laenge', re: /kuerzer|staccato|abgehackt|knackiger|zackiger|laengere toene|laenger|legato|getragen|gezogen/,
    f: (c) => {
      const short = /kuerzer|staccato|abgehackt|knackiger|zackiger/.test(c.q);
      c.post.push({ edit: short ? 'staccato' : 'legato', roles: c.tracks.length ? c.tracks : ['lead'] });
      return short ? 'Töne kürzer und knackiger.' : 'Töne länger, mehr gezogen.';
    },
  },
  {
    id: 'register', re: /hoeher|tiefer|rauf|runter|nach oben|nach unten|oktave/,
    f: (c) => {
      const up = /hoeher|rauf|nach oben/.test(c.q) ? 1 : -1, semis = /halbton/.test(c.q);
      const tr = c.tracks.filter((r) => r !== 'lead');
      if (tr.length) { c.post.push({ edit: up > 0 ? (semis ? 'up1' : 'up12') : semis ? 'down1' : 'down12', roles: tr }); return `${tr.map((r) => T.roleById(r).name).join(', ')} ${semis ? 'einen Halbton' : 'eine Oktave'} ${up > 0 ? 'höher' : 'tiefer'}.`; }
      for (const b of c.bars || range(0, c.d.bars - 1)) { const p = c.d.plan[b]; if (semis) p.center += up; else p.reg = clamp(p.reg + up, -1, 2); }
      c.roles.add('lead'); c.roles.add('konter'); c.roles.add('stab');
      return `${fmtBars(c.bars, c.d.bars)} ${semis ? 'einen Halbton' : 'eine Oktave'} ${up > 0 ? 'höher' : 'tiefer'}.`;
    },
  },
  {
    id: 'tempo', re: /\d{3}\s*bpm|tempo|schneller|langsamer|\bbpm/,
    f: (c) => {
      const m = c.q.match(/(\d{3})/); let bpm = c.d.bpm;
      if (m) bpm = +m[1]; else if (/schneller/.test(c.q)) bpm += 4 * Math.max(1, Math.round(c.deg * 2)); else if (/langsamer/.test(c.q)) bpm -= 4 * Math.max(1, Math.round(c.deg * 2));
      bpm = clamp(bpm, 120, 230); c.d.bpm = bpm; if (c.d.vision) c.d.vision.bpm = bpm; c.noRebuild = true;
      return `Tempo ${bpm} BPM.`;
    },
  },
  {
    id: 'tonart', re: /tonart|\bin (c|cis|des|d|dis|es|e|f|fis|ges|g|gis|as|a|ais|b|h)\b|phryg|lokrisch|harmonisch|ungarisch|vermindert|dorisch|mixolyd|chromatisch|\bmoll\b/,
    f: (c) => {
      const out = [];
      const m = c.q.match(/(?:tonart|\bin|nach|auf)\s+(cis|des|dis|es|fis|ges|gis|as|ais|c|d|e|f|g|a|b|h)\b/);
      if (m) { const r = ROOTS[m[1]], dlt = T.mod(r - c.d.root + 6, 12) - 6; for (const role of T.ROLE_IDS) for (const n of c.d.tracks[role].notes) n.m = clamp(n.m + dlt, 24, 108); c.d.root = r; if (c.d.vision) c.d.vision.root = r; out.push(`Grundton ${T.NOTE_NAMES[r]}`); }
      const sc = SCALE_WORDS.find(([, re]) => re.test(c.q));
      if (sc) { c.d.scale = sc[0]; if (c.d.vision) c.d.vision.scale = sc[0]; out.push(`Skala ${T.scaleById(sc[0]).name}`); c.roles.add('all'); } else c.noRebuild = true;
      return out.length ? out.join(', ') + '.' : null;
    },
  },
  {
    id: 'takte', re: new RegExp(`(?:auf|nur noch|insgesamt|laenge auf|mach (?:es |das )?)\\s*${NW}\\s+takte?\\b|${NW}\\s+takte?\\s+lang`),
    f: (c) => {
      const m = c.q.match(new RegExp(`${NW}\\s+takte?`)); const n = num(m?.[1]);
      if (!T.BARS.includes(n)) return `Geht nur mit ${T.BARS.join(', ')} Takten.`;
      c.setBars = n; return `${n} Takte.`;
    },
  },
  {
    id: 'spur', rep: true, re: /\b(ohne|mit|kein|keine|keinen|plus|dazu|rein|raus|weg|aus|an|stumm)\b/,
    f: (c) => {
      const tr = c.tracks.filter((r) => r !== 'lead');
      if (!tr.length) return null;
      const off = /\b(ohne|kein|keine|keinen|raus|weg|aus|stumm)\b/.test(c.q);
      for (const r of tr) { c.d.tracks[r].on = !off; if (!off) c.roles.add(r); }
      return `${tr.map((r) => T.roleById(r).name).join(', ')} ${off ? 'aus' : 'an'}.`;
    },
  },
  {
    id: 'laut', rep: true, re: /lauter|leiser/,
    f: (c) => { const up = /lauter/.test(c.q) ? 1 : -1, tr = c.tracks.length ? c.tracks : ['lead']; for (const r of tr) c.d.tracks[r].vol = clamp(c.d.tracks[r].vol + 0.12 * up * c.deg, 0, 1); c.noRebuild = true; return `${tr.map((r) => T.roleById(r).name).join(', ')} ${up > 0 ? 'lauter' : 'leiser'}.`; },
  },
  {
    id: 'thema', re: new RegExp(THEME_WORDS.map(([, re]) => re.source).join('|')),
    f: (c) => {
      const hit = THEME_WORDS.find(([, re]) => re.test(c.q)); if (!hit) return null;
      const th = K.themeById(hit[0]);
      if (c.bars) { for (const b of c.bars) c.d.plan[b].theme = th.id; c.roles.add('all'); return `${fmtBars(c.bars, c.d.bars)} färbe ich mit ${th.name} (${th.sub}).`; }
      const V = c.d.vision, w = Math.min(1, 0.45 * c.deg);
      for (const [k, v] of Object.entries(th.tgt)) V.tgt[k] = Math.round((V.tgt[k] + (v - V.tgt[k]) * w) * 100) / 100;
      if (c.deg >= 2 || V.theme === th.id) { V.theme = th.id; } else V.theme2 = th.id;
      for (const b of range(0, c.d.bars - 1)) if (c.d.plan[b].role !== 'kontrast') c.d.plan[b].theme = c.deg >= 2 ? null : th.id;
      c.roles.add('all'); c.motifChanged = true;
      if (c.deg >= 2) c.newMotif = 'pitch';
      return `Mehr ${th.name}: ${th.lines[0].split(':')[1]?.trim() || th.sub}`;
    },
  },
  { id: 'lob', re: /\b(geil|krass|nice|fett|gut so|perfekt|passt|stark|mega|bombe|hammer|feier ich)\b/, f: (c) => { c.reward = 1; c.noRebuild = !c.roles.size; return 'Merk ich mir.'; } },
  { id: 'tadel', re: /\b(scheisse|kacke|kack|schlecht|nicht gut|gefaellt mir nicht|nicht mein ding|langweilig|monoton|eintoenig|uninspiriert)\b/, f: (c) => { c.reward = -1; if (/langweilig|monoton|eintoenig|uninspiriert/.test(c.q) && !c.roles.size) { c.reroll = true; c.roles.add('all'); adj(c, 'leaps', 0.1); c.d.vision && (c.d.vision.tgt.rep = clamp(c.d.vision.tgt.rep - 0.15, 0.2, 0.95)); return 'Verstanden, zu brav. Ich bring mehr Bewegung rein.'; } return 'Okay, merk ich mir.'; } },
];

/** Die Ansage in Teilsätze zerlegen: jede Absicht bekommt ihre eigene Richtung (mehr/weniger) */
function clauses(q) { return q.split(/,|\bund\b|\baber\b|\bdafuer\b|\bsondern\b|\bplus\b(?= )/).map((s) => s.trim()).filter(Boolean); }

/**
 * Eine Ansage ausführen.
 * @returns {{d, reply, action, critique?, before?, bars?, reward?, matched: string[]}}
 */
export function command(d0, text, ctx = {}) {
  const prefs = ctx.prefs || null, seed = ctx.seed || 1;
  const q = norm(text);
  if (!q) return { d: d0, reply: 'Sag mir, was du hören willst.', action: 'none', matched: [] };
  let d = K.ensureConcept(clone(d0), prefs);
  const c = { d, q, seed, deg: degree(q), bars: parseBars(q, d.bars), tracks: tracksIn(q), adj: {}, roles: new Set(), post: [], down: false, reward: 0, matched: [], newMotif: null };
  const said = [];
  for (const cl of clauses(q)) {
    const local = { ...c, q: cl, deg: degree(cl) || c.deg, down: DOWN.test(cl), tracks: tracksIn(cl).length ? tracksIn(cl) : c.tracks };
    const lb = parseBars(cl, d.bars); if (lb) local.bars = lb;
    for (const it of INTENTS) {
      if (!it.re.test(cl)) continue;
      if (c.matched.includes(it.id) && !it.rep) continue;
      // „Spur aus“ nur, wenn eine Spur genannt ist; Kick hat Vorrang vor Spur
      if (it.id === 'spur' && (!local.tracks.some((r) => r !== 'lead') || /kick/.test(cl))) continue;
      if (it.id === 'thema' && c.matched.includes('boese') && /aggress/.test(cl)) continue;
      const s = it.f(local);
      // gemeinsamen Zustand zurückschreiben
      for (const k of ['action', 'explain', 'compose', 'reroll', 'newMotif', 'kickRebuild', 'noRebuild', 'setBars', 'pbAfter', 'reward', 'swapSound', 'bigChange', 'motifChanged']) if (local[k] !== undefined && local[k] !== c[k] && local[k] !== false && local[k] !== null) c[k] = local[k];
      if (local.bars && (!c.bars || c.bars.length === d.bars)) c.bars = local.bars;
      c.adjBars = c.adjBars || []; if (Object.keys(local.adj).length) c.adjBars.push({ bars: local.bars, adj: { ...local.adj } }); local.adj = {};
      if (!c.matched.includes(it.id)) c.matched.push(it.id);
      if (s) said.push(s);
      if (c.action === 'undo' || c.compose) break;
    }
    if (c.action === 'undo' || c.compose) break;
  }
  if (c.action === 'undo') return { d: d0, reply: said.join(' '), action: 'undo', matched: c.matched };
  // Neu komponieren (Überrasch mich / neues Konzept)
  if (c.compose) {
    const r = K.compose(d, { seed: seed * 7 + 13, prefs, risk: c.compose.risk, avoid: c.compose.avoid, bars: d.bars, keepSounds: false });
    const D = K.describe(r.d, r.critique);
    const lead = c.compose.risk > 0.8 ? pickLine(seed, ['Pass auf, ich hab da was.', 'Okay, ich riskier was.', 'Hier, damit hast du nicht gerechnet.', 'Ganz andere Richtung:']) : pickLine(seed, ['Neue Idee:', 'Neuer Ansatz:', 'Ich hab was Neues:']);
    return { d: r.d, reply: `${lead} „${D.title}“ – ${K.themeById(r.d.vision.theme).name}${r.d.vision.theme2 ? ' trifft ' + K.themeById(r.d.vision.theme2).name : ''}. ${D.text}`, action: 'compose', critique: r.critique, log: r.log, matched: c.matched };
  }
  if (c.explain && c.matched.length === 1) {
    const cr = K.critique(d, prefs), D = K.describe(d, cr);
    return { d: d0.vision ? d0 : d, reply: `„${D.title}“. ${D.text} ${critiqueLine(cr)}`, action: 'explain', critique: cr, matched: c.matched };
  }
  if (!c.matched.length) {
    return { d: d0, reply: 'Das hab ich nicht verstanden. Sag z. B. „boshafter“, „ab Takt 5 eskalieren“, „mehr Quietscher“, „andere Melodie, gleiche Idee“, „Break am Ende“, „mehr Pitch“ oder „überrasch mich“.', action: 'none', matched: [] };
  }
  // Ziele anwenden: global in die Vision, mit Takt-Bereich in den Plan
  for (const { bars, adj: a } of c.adjBars || []) {
    if (!bars) for (const [k, v] of Object.entries(a)) d.vision.tgt[k] = Math.round(clamp((d.vision.tgt[k] ?? 0.4) + v, 0.02, 0.98) * 100) / 100;
    else for (const b of bars) { const p = d.plan[b]; p.adj = { ...(p.adj || {}) }; for (const [k, v] of Object.entries(a)) p.adj[k] = Math.round(clamp((p.adj[k] || 0) + v, -0.8, 0.8) * 100) / 100; }
  }
  if (c.setBars) {
    const old = d.bars;
    T.setBars(d, c.setBars);
    d.plan = K.makePlan(d.vision, d.bars, (d.vision.seed || 1) + 3);
    if (d.motif && d.motif.len > d.bars * T.SPB) d.motif.len = d.bars * T.SPB;
    if (c.setBars > old) { c.bars = range(old, c.setBars - 1); c.roles.add('all'); } else c.noRebuild = !c.roles.size;
    c.kickRebuild = c.setBars > old;
  }
  if (c.swapSound) { const th = K.themeById(d.vision.theme), list = th.sounds.lead; const cur = d.tracks.lead.src.inst; const alt = ['terror', 'kreischer', 'rasierer', 'kettensaege', 'screech'].find((x) => x !== cur && (list.includes(x) || true)); if (alt) { d.tracks.lead.src.inst = alt; said.push(`Lead-Sound auf etwas Fieseres gestellt.`); } }
  let res = { d, critique: null, before: null, log: [] };
  const roles = c.roles.has('all') || !c.roles.size ? ['lead', 'konter', 'stab', 'bass', 'fx', 'perc', 'kick'] : [...c.roles, ...(c.kickRebuild ? ['kick'] : [])];
  if (!c.noRebuild || c.roles.size || c.newMotif || c.reroll) {
    if (c.newMotif || c.roles.size || c.reroll || c.kickRebuild) {
      res = K.recompose(d, { bars: c.bars, roles, newMotif: c.newMotif, seed: seed * 3 + 5, prefs, reroll: c.reroll || c.bigChange, candidates: c.bigChange ? 10 : 8 });
      d = res.d;
    }
  }
  if (c.pbAfter) T.pbPreset(d, 'lead', c.pbAfter.bars, c.pbAfter.id, seed, c.pbAfter.amt);
  for (const p of c.post) for (const r of p.roles) d = T.edit(d, r, p.edit, c.bars || range(0, d.bars - 1), seed);
  const cr = res.critique || K.critique(d, prefs);
  let reply = said.join(' ');
  if (res.before) {
    const dl = Math.round((cr.score - res.before.score) * 100);
    reply += ` ${dl > 0 ? `Mein Kritiker sagt: besser (+${dl}).` : dl < -2 ? `Der Kritiker findet’s ${-dl} Punkte schwächer – aber du wolltest es so.` : ''}`;
  }
  if (res.log?.length) reply += ' ' + res.log.join(' ');
  if (c.explain) { const D = K.describe(d, cr); reply += ` ${D.text}`; }
  return { d, reply: reply.trim(), action: 'edit', critique: cr, before: res.before, bars: c.bars, reward: c.reward, matched: c.matched };
}
function pickLine(seed, arr) { return arr[seed % arr.length]; }
export function critiqueLine(cr) {
  if (!cr) return '';
  const weak = cr.bars.map((b, i) => [i, b]).filter(([, b]) => b.issues.length).slice(0, 2);
  const good = cr.bars.flatMap((b) => b.good);
  const g = [...new Set(good)].slice(0, 2);
  let s = `Selbstkritik: ${Math.round(cr.score * 100)} %.`;
  if (g.length) s += ` Gut: ${g.join(', ')}.`;
  if (weak.length) s += ` Schwach: ${weak.map(([i, b]) => `Takt ${i + 1} ${b.issues[0]}`).join('; ')}.`;
  return s;
}

// komponist.js — der Tekk-Komponist. Denkt in Konzepten statt in Zufallsnoten:
//  1 Vision   – Thema (Wut, Rausch, Absturz …), Skala, Tempo, Spannungsbogen, Kick-Melo-Wechselspiel, Klangfarben, Geschichte
//  2 Plan     – pro Takt Rolle (Thema, Antwort, Variation, Break, Eskalation, Absturz …), Spannung, Ziele, Kick, tonales Zentrum
//  3 Motiv    – Rhythmus aus Zellen der Thema-Sprache, Tonfolge aus typischen Intervallen (b2, Tritonus, Oktave …)
//  4 Entwicklung – Motivarbeit pro Takt: Wiederholen, Versetzen, Umkehren, Krebs, Fragment, Verdichten, Spreizen, Chromatik, Schrei, Sturz …
//  5 Spuren   – Lead, Konter (Antwort/Doppelung/Quietschen/Echo/Drone), Stabs, Bass, FX, Perc, Kick
//  6 Kritik   – bewertet Spannungsverlauf, Motiv-Identität, Reibung, Dichte, Raum, Kick-Kollisionen, „Kinderlied“-Muster, Geschmack
//  7 Suche    – viele Entwürfe, der beste gewinnt; schwache Takte werden gezielt neu versucht
//  8 Lernen   – merkt sich, was dir gefällt (Thema, Skala, Merkmale), und mischt Neugier dazu
// Reine Logik ohne DOM, reproduzierbar über Seeds.
import * as T from './melotheory.js';

const { SPB } = T;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
const mod = T.mod;
function pickW(R, list) {
  let s = 0; for (const [, w] of list) s += Math.max(0, w);
  if (s <= 0) return list[0][0];
  let x = R() * s;
  for (const [v, w] of list) { x -= Math.max(0, w); if (x <= 0) return v; }
  return list[list.length - 1][0];
}
const pick = (R, arr) => arr[Math.floor(R() * arr.length)];

// ---------------------------------------------------------------- Rhythmus-Sprache
// Ein Schlag = 4 Sechzehntel: x Anschlag, - gehalten, . Pause
const CELL_SRC = { q: 'x...', e: 'x.x.', s: 'xxxx', vz: 'x..x', o16: '.x.x', gal: 'xx.x', gal2: 'x.xx', off: '..x.', syn: '.xx.', dop: 'xx..', auf: '...x', kl: 'x-..', lang: 'x---', nach: '.x..', drei: 'xxx.', hl: 'x-x-', pause: '....' };
// Halbtakt-Figuren, die über die Schläge hinweg laufen (3-3-2 & Co.)
const FIG_SRC = ['x..x..x.', 'x-.x-.x.', 'x.xx.xx.', 'xx.xx.x.', 'x..xx..x', '.x.x.xx.', 'x..x.x..'];
function parseCell(p) {
  const ev = [];
  for (let i = 0; i < p.length; i++) if (p[i] === 'x') { let l = 1; while (p[i + l] === '-') l++; ev.push([i, l]); }
  return ev;
}
export const CELLS = Object.fromEntries(Object.entries(CELL_SRC).map(([k, p]) => [k, { p, ev: parseCell(p), d: parseCell(p).length / 4 }]));
const FIGS = FIG_SRC.map((p) => ({ p, ev: parseCell(p), d: parseCell(p).length / 8 }));

// ---------------------------------------------------------------- Themen: was Tekk erzählt
// tgt: Zielwerte (0–1) für dens Dichte · diss Reibung · squeak hohe Quietscher · motion Pitch-Bewegung · leaps Sprünge · space Raum · inter Kick-Ausweichen · legato · slide · rep Wiederholung
export const THEMES = [
  {
    id: 'wut', name: 'Wut', sub: 'Gewalt, Aggression, Druck', color: '#ff375f',
    scales: [['phryg', 3], ['lokr', 2], ['phrdom', 2]], bpm: [192, 205],
    cells: { s: 3, gal: 3, gal2: 2, dop: 2, e: 2, vz: 2, o16: 1, drei: 2 }, figs: 0.2,
    iv: [[0, 5], [1, 4], [-1, 3], [6, 3], [-6, 2], [12, 2], [-12, 1], [3, 2], [-2, 1], [7, 1]], gravity: 0.6, start: [[0, 6], [1, 1], [12, 1]],
    tgt: { dens: 0.6, diss: 0.35, squeak: 0.15, motion: 0.2, leaps: 0.25, space: 0.25, inter: 0.5, legato: 0.1, slide: 0.1, rep: 0.7 },
    arcs: [['treppe', 2], ['frontal', 3], ['spaet', 2]], inter: [['halb', 3], ['pingpong', 2], ['durch', 2], ['loecher', 1]], mlen: [[4, 2], [8, 3], [16, 2]],
    konter: [['doppel', 3], ['antwort', 1], ['quietsch', 1]], stab: { p: 0.7, voc: [['cluster', 3], ['tritonus', 2], ['power', 2]], rh: [['stoss', 2], ['off', 2]] },
    bass: { p: 0.4, mode: [['rollend', 2], ['offbeat', 2]] }, fx: 0.5, perc: 0.7,
    centers: [[[0, 0, 0, 1], 3], [[0, 0, 1, -1], 2], [[0, 6, 0, 1], 1]], trans: [1, 6, -1, 5], turns: [1, 6, -1, 13],
    pfx: [4, 5, 1, 7], pbs: ['sturz', 'kipp', 'zappel'],
    sounds: { lead: ['screech', 'terror', 'kreischer', 'rasierer', 'hardlead', 'kettensaege', 'gabba'], konter: ['knarz', 'roboquaek', 'quaeker'], stab: ['ravestabdreck', 'detunestab', 'orchesterhit'], bass: ['knarzbass', 'hackbass', 'tekkbass'], fx: ['irre', 'fiepser'], perc: ['metallhit', 'clap'] },
    words: ['Faustrecht', 'Kettenreaktion', 'Abrisskommando', 'Bunkerwut', 'Kurzschluss', 'Knochenbrecher', 'Rotsehen', 'Schlagabtausch', 'Hausverbot'],
    lines: ['Wut ohne Filter: kurze, harte Schläge, die immer wieder auf die kleine Sekunde zurückprallen.', 'Druck, der kein Ventil findet – das Motiv hämmert auf dem Grundton, bis es reißt.', 'Aggression als Rhythmus: wenig Töne, viel Gewicht, jeder Anschlag sitzt wie ein Schlag.'],
  },
  {
    id: 'rausch', name: 'Rausch', sub: 'Drogen, Hypnose, Tunnel', color: '#bf8cff',
    scales: [['phryg', 2], ['moll', 2], ['dim', 1], ['harm', 1]], bpm: [180, 192],
    cells: { e: 3, o16: 2, off: 3, syn: 2, kl: 2, hl: 2 }, figs: 0.15,
    iv: [[0, 7], [1, 3], [-1, 3], [2, 2], [-2, 2], [12, 1], [3, 1]], gravity: 0.8, start: [[0, 6], [7, 1]],
    tgt: { dens: 0.42, diss: 0.25, squeak: 0.1, motion: 0.45, leaps: 0.1, space: 0.4, inter: 0.4, legato: 0.4, slide: 0.3, rep: 0.9 },
    arcs: [['hypno', 4], ['welle', 2]], inter: [['durch', 2], ['halb', 2], ['pingpong', 1]], mlen: [[8, 2], [16, 3], [32, 1]],
    konter: [['echo', 3], ['drone', 2]], stab: { p: 0.4, voc: [['moll', 2], ['susb2', 2]], rh: [['lang', 2], ['off', 1]] },
    bass: { p: 0.5, mode: [['offbeat', 3]] }, fx: 0.3, perc: 0.6,
    centers: [[[0, 0, 0, 0], 4], [[0, 0, -1, -1], 2]], trans: [1, -1, 2, 7], turns: [1, -1, 7],
    pfx: [9, 3, 8], pbs: ['leiern', 'wackel', 'kriechen', 'sirene'],
    sounds: { lead: ['hooverhoch', 'acid', 'pulslead', 'gleit', 'hoover'], konter: ['spiralquietsch', 'hoover', 'theremin'], stab: ['padstab', 'detunestab'], bass: ['offbeatbass', 'sub'], fx: ['spiralquietsch'], perc: ['hat', 'metallhit'] },
    words: ['Tunnelblick', 'Pupillen', 'Nachbild', 'Sechs Uhr früh', 'Endlosschleife', 'Stroboskop', 'Wahrnehmung', 'Zeitlupe'],
    lines: ['Rausch: ein Motiv, das sich endlos dreht und dabei kaum merklich verbiegt – Tonhöhe und Zeit fangen an zu leiern.', 'Hypnose statt Melodie: immer derselbe Kreis, nur die Farbe verschiebt sich, bis man nicht mehr weiß, wo man ist.'],
  },
  {
    id: 'absturz', name: 'Absturz', sub: 'Kontrollverlust, Filmriss', color: '#ff9f0a',
    scales: [['phryg', 2], ['lokr', 2], ['chrom', 1]], bpm: [188, 200],
    cells: { s: 2, e: 2, gal: 2, dop: 2, drei: 2, syn: 1 }, figs: 0.2,
    iv: [[0, 3], [1, 3], [-1, 4], [-2, 2], [-5, 2], [6, 2], [-12, 2], [12, 1]], gravity: 0.5, start: [[0, 4], [12, 2], [7, 1]],
    tgt: { dens: 0.55, diss: 0.4, squeak: 0.2, motion: 0.5, leaps: 0.35, space: 0.3, inter: 0.5, legato: 0.2, slide: 0.2, rep: 0.55 },
    arcs: [['absturz', 5]], inter: [['halb', 2], ['wechsel', 2], ['chaos', 1]], mlen: [[8, 3], [16, 2]],
    konter: [['antwort', 2], ['quietsch', 2]], stab: { p: 0.5, voc: [['cluster', 3], ['dim', 2]], rh: [['stoss', 2]] },
    bass: { p: 0.3, mode: [['rollend', 1], ['offbeat', 1]] }, fx: 0.7, perc: 0.6,
    centers: [[[0, 0, -1, -2], 3], [[0, -1, -3, -6], 2]], trans: [-1, -2, -5, 6], turns: [-1, -6, -12],
    pfx: [5, 2, 7], pbs: ['sturz', 'treppe', 'kipp', 'zappel'],
    sounds: { lead: ['kaputtorgel', 'screech', 'maschine', 'irre', 'laser'], konter: ['quaeker', 'fiepser'], stab: ['fallstab', 'ravestabdreck'], bass: ['knarzbass', 'tekkbass'], fx: ['irre', 'schreihals'], perc: ['metallhit', 'zap'] },
    words: ['Filmriss', 'Freier Fall', 'Totalausfall', 'Letzte Runde', 'Kreislauf', 'Blackout', 'Bodenlos'],
    lines: ['Absturz: Es fängt geordnet an und zerfällt Takt für Takt – Töne rutschen weg, der Rhythmus stolpert, am Ende fällt alles.', 'Kontrollverlust in Zeitlupe: das Motiv sackt halbtonweise ab, bis es nur noch in Stücken ankommt.'],
  },
  {
    id: 'schmerz', name: 'Schmerz', sub: 'Verlust, Trauer, Narben', color: '#64d2ff',
    scales: [['harm', 3], ['moll', 2], ['ungar', 2]], bpm: [180, 190],
    cells: { q: 2, e: 2, kl: 3, lang: 2, hl: 2, syn: 1 }, figs: 0.1,
    iv: [[0, 2], [-1, 3], [-2, 3], [1, 2], [3, 2], [-3, 2], [-5, 1], [8, 1], [7, 1]], gravity: 0.5, start: [[0, 3], [7, 2], [3, 1]],
    tgt: { dens: 0.33, diss: 0.25, squeak: 0.05, motion: 0.35, leaps: 0.15, space: 0.4, inter: 0.45, legato: 0.55, slide: 0.25, rep: 0.7 },
    arcs: [['welle', 2], ['spaet', 2], ['treppe', 1]], inter: [['halb', 2], ['durch', 2], ['dreieins', 1]], mlen: [[16, 3], [32, 2], [8, 1]],
    konter: [['drone', 2], ['antwort', 2]], stab: { p: 0.6, voc: [['moll', 3], ['dim', 1]], rh: [['lang', 3], ['off', 1]] },
    bass: { p: 0.4, mode: [['offbeat', 2]] }, fx: 0.3, perc: 0.4,
    centers: [[[0, -4, 0, -5], 2], [[0, 0, -2, -4], 2], [[0, 0, 8, 7], 1]], trans: [-2, 3, -4, 5], turns: [-1, -2, 7],
    pfx: [2, 1, 9], pbs: ['kipp', 'leiern'],
    sounds: { lead: ['sehnsucht', 'traenen', 'tranceled', 'hoover'], konter: ['dunkelpad', 'tranceled'], stab: ['detunestab', 'padstab', 'chorstab'], bass: ['offbeatbass', 'sub'], fx: ['spiralquietsch'], perc: ['hat'] },
    words: ['Narbengewebe', 'Leerer Platz', 'Letzte Nachricht', 'Kalter Kaffee', 'Abschied', 'Grauzone', 'Was bleibt'],
    lines: ['Schmerz: lange Töne, die nach unten wegknicken – die übermäßige Sekunde klingt wie ein Riss.', 'Verlust ohne Kitsch: wenig Töne, die zu früh abbrechen, und Pausen, die mehr sagen als die Melo.'],
  },
  {
    id: 'einsam', name: 'Einsamkeit', sub: 'Leere, Nacht, allein im Nebel', color: '#8e8e93',
    scales: [['moll', 2], ['phryg', 2], ['dor', 1]], bpm: [178, 190],
    cells: { q: 3, off: 2, nach: 2, auf: 2, lang: 2, pause: 2 }, figs: 0.05,
    iv: [[0, 2], [7, 2], [12, 2], [-5, 2], [1, 1], [5, 2], [-12, 1]], gravity: 0.4, start: [[0, 3], [12, 2], [7, 1]],
    tgt: { dens: 0.22, diss: 0.2, squeak: 0.3, motion: 0.3, leaps: 0.35, space: 0.65, inter: 0.6, legato: 0.3, slide: 0.15, rep: 0.75 },
    arcs: [['hypno', 2], ['welle', 2], ['spaet', 1]], inter: [['halb', 2], ['wechsel', 2], ['dreieins', 2]], mlen: [[16, 2], [32, 3]],
    konter: [['echo', 3], ['quietsch', 1]], stab: { p: 0.2, voc: [['susb2', 2], ['moll', 1]], rh: [['lang', 2]] },
    bass: { p: 0.2, mode: [['offbeat', 1]] }, fx: 0.5, perc: 0.3,
    centers: [[[0, 0, 0, 0], 3], [[0, 0, -2, 0], 1]], trans: [7, -5, 12], turns: [7, 12, -1],
    pfx: [8, 2, 1], pbs: ['leiern', 'kipp'],
    sounds: { lead: ['tekkpfeife', 'sinus', 'theremin', 'mausfiep'], konter: ['theremin', 'tekkpfeife'], stab: ['padstab'], bass: ['sub'], fx: ['mausfiep', 'spiralquietsch'], perc: ['hat', 'rim'] },
    words: ['Nebelbank', 'Leere Halle', 'Letzter Zug', 'Rauschen', 'Fünf nach vier', 'Niemandsland'],
    lines: ['Einsamkeit: einzelne hohe Töne in viel Raum, die Kick ist lauter als die Melo – und genau das ist der Punkt.'],
  },
  {
    id: 'euphorie', name: 'Euphorie', sub: 'Lebensfreude, Hände hoch, Sonnenaufgang', color: '#30d158',
    scales: [['mixo', 3], ['dor', 2], ['moll', 1]], bpm: [185, 195],
    cells: { e: 2, o16: 2, gal: 3, off: 3, syn: 2, s: 1 }, figs: 0.35,
    iv: [[0, 3], [2, 2], [-2, 2], [5, 2], [7, 2], [12, 3], [-12, 1], [3, 1], [4, 1]], gravity: 0.55, start: [[0, 4], [7, 2], [12, 1]],
    tgt: { dens: 0.55, diss: 0.12, squeak: 0.35, motion: 0.3, leaps: 0.35, space: 0.25, inter: 0.45, legato: 0.2, slide: 0.2, rep: 0.75 },
    arcs: [['treppe', 3], ['welle', 1], ['spaet', 2]], inter: [['durch', 2], ['halb', 2], ['pingpong', 2]], mlen: [[8, 3], [16, 2]],
    konter: [['quietsch', 2], ['doppel', 2]], stab: { p: 0.6, voc: [['power', 2], ['quart', 2]], rh: [['off', 3]] },
    bass: { p: 0.5, mode: [['offbeat', 3]] }, fx: 0.4, perc: 0.7,
    centers: [[[0, 0, -2, 0], 2], [[0, 5, 0, -2], 2], [[0, 0, 0, 0], 1]], trans: [5, 7, -2, 12], turns: [12, 7, 5],
    pfx: [4, 6, 1], pbs: ['rakete', 'jaulen'],
    sounds: { lead: ['hardlead', 'hardbreit', 'rave91', 'hooverhoch', 'pulslead'], konter: ['quietsch', 'tekkpfeife'], stab: ['supersawstab', 'ravestab', 'synthstab'], bass: ['offbeatbass', 'tekkbass'], fx: ['quietsch', 'cartoon'], perc: ['clap', 'hat'] },
    words: ['Sonnenaufgang', 'Hände hoch', 'Ausnahmezustand', 'Freiflug', 'Zugabe', 'Bis zum Mittag'],
    lines: ['Euphorie ohne Kitsch: frech, hüpfend, hohe Kipper – das Grinsen, wenn um sieben die Sonne reinknallt.'],
  },
  {
    id: 'wahnsinn', name: 'Wahnsinn', sub: 'Fasching, Chaos, kaputter Jahrmarkt', color: '#ffd60a',
    scales: [['chrom', 2], ['phryg', 2], ['dim', 2], ['lokr', 1]], bpm: [188, 200],
    cells: { s: 2, gal: 2, drei: 2, syn: 2, auf: 2, nach: 2, pause: 1, dop: 2 }, figs: 0.2,
    iv: [[0, 2], [1, 3], [-1, 3], [6, 2], [12, 3], [-12, 2], [24, 1], [11, 2], [-11, 1], [13, 1], [5, 1]], gravity: 0.35, start: [[0, 3], [12, 2], [1, 1], [6, 1]],
    tgt: { dens: 0.5, diss: 0.55, squeak: 0.5, motion: 0.6, leaps: 0.5, space: 0.35, inter: 0.7, legato: 0.1, slide: 0.2, rep: 0.45 },
    arcs: [['frontal', 2], ['absturz', 2], ['zwei', 2]], inter: [['pingpong', 3], ['halb', 2], ['wechsel', 2], ['chaos', 2]], mlen: [[4, 2], [8, 3], [16, 1]],
    konter: [['quietsch', 3], ['antwort', 2]], stab: { p: 0.4, voc: [['cluster', 3]], rh: [['stoss', 2]] },
    bass: { p: 0.2, mode: [['rollend', 1]] }, fx: 0.8, perc: 0.6,
    centers: [[[0, 1, 0, 6], 2], [[0, 0, 1, -1], 2]], trans: [1, 6, 11, -1, 13], turns: [13, 6, -11, 24],
    pfx: [6, 5, 7, 8, 4], pbs: ['zappel', 'rakete', 'sturz', 'jaulen'],
    sounds: { lead: ['quietsch', 'irre', 'quaeker', 'fiepser', 'maschine', 'kaputtorgel'], konter: ['fiepser', 'mausfiep', 'quaeker'], stab: ['ravestabdreck', 'orchesterhit'], bass: ['knarzbass', 'hackbass'], fx: ['irre', 'schreihals', 'cartoon'], perc: ['metallhit', 'zap'] },
    words: ['Kaputter Jahrmarkt', 'Geisterbahn', 'Irrenhaus', 'Zirkus brennt', 'Durchgedreht', 'Kirmes um vier', 'Narrenfreiheit'],
    lines: ['Wahnsinn: eine durchgedrehte Maschine spielt Jahrmarkt und fällt dabei auseinander – Quietscher, Stürze, Kick und Melo reißen sich gegenseitig die Bühne weg.', 'Fasching im Keller: nichts ist vorhersehbar, aber alles sitzt – Chaos mit Timing.'],
  },
  {
    id: 'lust', name: 'Lust', sub: 'Verführung, Sex, Nachtclub', color: '#ff2d55',
    scales: [['phrdom', 2], ['harm', 2], ['dor', 1]], bpm: [182, 192],
    cells: { syn: 3, vz: 2, kl: 2, hl: 2, off: 2, o16: 1 }, figs: 0.25,
    iv: [[0, 2], [1, 3], [-1, 3], [3, 2], [-3, 1], [4, 1], [-2, 1]], gravity: 0.7, start: [[0, 4], [-1, 1]],
    tgt: { dens: 0.4, diss: 0.3, squeak: 0.1, motion: 0.55, leaps: 0.1, space: 0.4, inter: 0.5, legato: 0.45, slide: 0.45, rep: 0.8 },
    arcs: [['welle', 3], ['spaet', 1]], inter: [['halb', 2], ['pingpong', 2], ['loecher', 1]], mlen: [[8, 2], [16, 3]],
    konter: [['drone', 1], ['echo', 2]], stab: { p: 0.4, voc: [['moll', 2], ['dim', 1]], rh: [['off', 2]] },
    bass: { p: 0.5, mode: [['folgt', 2], ['offbeat', 1]] }, fx: 0.3, perc: 0.6,
    centers: [[[0, 0, 1, 0], 3], [[0, -1, 0, 1], 1]], trans: [1, -1, 3], turns: [1, -1, 4],
    pfx: [1, 9, 2], pbs: ['leiern', 'kriechen'],
    sounds: { lead: ['acid', 'gleit', 'tiefhoover', 'reese', 'sehnsucht'], konter: ['acidquietsch', 'theremin'], stab: ['detunestab'], bass: ['acidbass', 'reese', 'brummbass'], fx: ['spiralquietsch'], perc: ['clap', 'rim'] },
    words: ['Hinterzimmer', 'Rotes Licht', 'Schweiß', 'Nachtschicht', 'Gänsehaut am Hals', 'Unter der Haut'],
    lines: ['Lust: schmierig groovend, Töne gleiten statt zu springen, die kleine Sekunde zieht wie ein Blick über die Schulter.'],
  },
  {
    id: 'freiheit', name: 'Freiheit', sub: 'Ausbruch, Weite, Fahrtwind', color: '#0a84ff',
    scales: [['moll', 2], ['dor', 2], ['mixo', 1]], bpm: [186, 196],
    cells: { e: 3, q: 2, gal: 2, kl: 2 }, figs: 0.2,
    iv: [[0, 2], [5, 3], [7, 3], [12, 2], [-5, 2], [3, 2], [-2, 1], [10, 1]], gravity: 0.5, start: [[0, 4], [7, 2]],
    tgt: { dens: 0.45, diss: 0.15, squeak: 0.25, motion: 0.3, leaps: 0.4, space: 0.3, inter: 0.4, legato: 0.35, slide: 0.25, rep: 0.7 },
    arcs: [['treppe', 3], ['spaet', 2]], inter: [['durch', 2], ['halb', 2]], mlen: [[16, 3], [32, 2]],
    konter: [['doppel', 2], ['antwort', 1]], stab: { p: 0.5, voc: [['power', 2], ['quart', 2]], rh: [['off', 2], ['lang', 1]] },
    bass: { p: 0.5, mode: [['offbeat', 2]] }, fx: 0.4, perc: 0.6,
    centers: [[[0, 0, 5, 3], 2], [[0, -2, -4, -5], 2]], trans: [5, 7, 12], turns: [12, 7, 5],
    pfx: [6, 1], pbs: ['rakete'],
    sounds: { lead: ['hoover', 'hooverhoch', 'hardbreit', 'fett'], konter: ['tekkpfeife', 'hardlead'], stab: ['supersawstab', 'hooverstab'], bass: ['offbeatbass', 'reese'], fx: ['sirene'], perc: ['hat', 'clap'] },
    words: ['Fahrtwind', 'Ausbruch', 'Ohne Ziel', 'Offene Straße', 'Zaun drüber', 'Fernlicht'],
    lines: ['Freiheit: weite Sprünge nach oben, Quinten und Oktaven, die aus dem Raster ausbrechen – und Hoover, die Platz machen.'],
  },
  {
    id: 'bande', name: 'Zusammenhalt', sub: 'Freundschaft, Crew, Mitbrüllen', color: '#ff9f0a',
    scales: [['moll', 2], ['phryg', 2], ['mixo', 1]], bpm: [184, 194],
    cells: { q: 2, e: 3, off: 2, kl: 2, gal: 1 }, figs: 0.3,
    iv: [[0, 4], [3, 2], [-2, 2], [5, 2], [7, 1], [-5, 1], [12, 1]], gravity: 0.75, start: [[0, 5], [7, 1]],
    tgt: { dens: 0.4, diss: 0.15, squeak: 0.15, motion: 0.2, leaps: 0.2, space: 0.35, inter: 0.5, legato: 0.3, slide: 0.1, rep: 0.85 },
    arcs: [['treppe', 2], ['welle', 2]], inter: [['halb', 3], ['pingpong', 2]], mlen: [[8, 3], [16, 2]],
    konter: [['antwort', 4]], stab: { p: 0.6, voc: [['power', 2], ['moll', 2]], rh: [['stoss', 1], ['off', 2]] },
    bass: { p: 0.5, mode: [['offbeat', 2]] }, fx: 0.3, perc: 0.7,
    centers: [[[0, 0, 3, -2], 2], [[0, 5, 3, 0], 1]], trans: [3, 5, -2], turns: [0, 7, -2],
    pfx: [4, 1], pbs: ['rakete'],
    sounds: { lead: ['hardlead', 'rave91', 'pulslead', 'screech'], konter: ['hardbreit', 'quaeker'], stab: ['ravestab', 'chorstab', 'orchesterhit'], bass: ['offbeatbass'], fx: ['quietsch'], perc: ['clap', 'metallhit'] },
    words: ['Crew', 'Rücken an Rücken', 'Alle für einen', 'Kreis', 'Brüder & Schwestern', 'Schulter an Schulter'],
    lines: ['Zusammenhalt: Ruf und Antwort – Lead fragt, Konter antwortet, wie eine Crew, die sich gegenseitig anbrüllt.'],
  },
  {
    id: 'liebe', name: 'Liebe', sub: 'dunkel-romantisch, Sehnsucht', color: '#ff6482',
    scales: [['harm', 3], ['ungar', 1], ['moll', 2]], bpm: [180, 190],
    cells: { kl: 3, lang: 2, hl: 2, q: 2, e: 1, syn: 1 }, figs: 0.1,
    iv: [[0, 2], [2, 3], [-2, 3], [1, 2], [-1, 2], [3, 2], [-3, 1], [5, 1], [8, 1]], gravity: 0.5, start: [[0, 3], [7, 2], [3, 1]],
    tgt: { dens: 0.32, diss: 0.2, squeak: 0.1, motion: 0.3, leaps: 0.2, space: 0.35, inter: 0.45, legato: 0.6, slide: 0.3, rep: 0.7 },
    arcs: [['welle', 3], ['spaet', 2]], inter: [['halb', 2], ['durch', 2]], mlen: [[16, 3], [32, 2]],
    konter: [['drone', 2], ['antwort', 1]], stab: { p: 0.6, voc: [['moll', 3]], rh: [['lang', 3]] },
    bass: { p: 0.4, mode: [['offbeat', 2]] }, fx: 0.2, perc: 0.4,
    centers: [[[0, -4, -2, -5], 2], [[0, 0, 8, 7], 2]], trans: [-2, 3, 5], turns: [-1, 2, 7],
    pfx: [1, 2, 3, 9], pbs: ['leiern'],
    sounds: { lead: ['sehnsucht', 'tranceled', 'traenen', 'hoover'], konter: ['streicher', 'chorooh'], stab: ['detunestab', 'padstab', 'chorstab'], bass: ['offbeatbass', 'sub'], fx: ['spiralquietsch'], perc: ['hat'] },
    words: ['Dein Name', 'Kalte Hände', 'Rote Augen', 'Zu spät', 'Zwei Uhr vierzig', 'Für immer kurz'],
    lines: ['Liebe, aber nicht süß: harmonisch Moll, lange Bögen, die kurz vor dem Ziel kippen.'],
  },
  {
    id: 'horror', name: 'Horror', sub: 'Verstörung, Paranoia, Keller', color: '#5e5ce6',
    scales: [['dim', 3], ['lokr', 2], ['chrom', 2]], bpm: [176, 190],
    cells: { q: 2, pause: 3, auf: 2, nach: 2, lang: 2, s: 1 }, figs: 0.05,
    iv: [[0, 2], [1, 3], [-1, 3], [6, 4], [-6, 2], [11, 2], [13, 1], [3, 1]], gravity: 0.4, start: [[0, 3], [6, 2], [1, 1]],
    tgt: { dens: 0.25, diss: 0.6, squeak: 0.25, motion: 0.45, leaps: 0.4, space: 0.6, inter: 0.55, legato: 0.4, slide: 0.25, rep: 0.6 },
    arcs: [['spaet', 3], ['hypno', 2]], inter: [['dreieins', 2], ['wechsel', 2], ['loecher', 2]], mlen: [[16, 3], [32, 2]],
    konter: [['drone', 3], ['quietsch', 1]], stab: { p: 0.5, voc: [['cluster', 2], ['tritonus', 2]], rh: [['stoss', 2], ['lang', 1]] },
    bass: { p: 0.3, mode: [['offbeat', 1]] }, fx: 0.6, perc: 0.4,
    centers: [[[0, 0, 6, 0], 2], [[0, 1, 0, -1], 2], [[0, 3, 6, 9], 1]], trans: [6, 1, -1, 3], turns: [6, 11, 13],
    pfx: [8, 9, 5], pbs: ['leiern', 'sirene', 'kipp'],
    sounds: { lead: ['theremin', 'kaputtorgel', 'roboter', 'tiefhoover', 'schneid'], konter: ['dunkelpad', 'theremin'], stab: ['detunestab', 'orchesterhit'], bass: ['brummbass', 'sub'], fx: ['schreihals', 'spiralquietsch'], perc: ['metallhit', 'rim'] },
    words: ['Kellertür', 'Paranoia', 'Wer ist da', 'Neonflackern', 'Unter dem Bett', 'Zimmer 13'],
    lines: ['Horror: kaum Töne, viel Stille – und dann ein Tritonus, der in die Stille schneidet.', 'Verstörung: Halbton-Cluster, die nicht auflösen, und eine Melo, die hinter der Kick lauert.'],
  },
  {
    id: 'exzess', name: 'Exzess', sub: 'Party, Alkohol, Vollgas', color: '#ff9500',
    scales: [['phryg', 2], ['mixo', 1], ['moll', 2], ['phrdom', 2]], bpm: [192, 205],
    cells: { s: 2, gal: 3, gal2: 2, off: 2, drei: 2, e: 2 }, figs: 0.3,
    iv: [[0, 4], [12, 3], [-12, 2], [1, 2], [3, 2], [7, 2], [5, 1], [-2, 1]], gravity: 0.6, start: [[0, 5], [12, 2]],
    tgt: { dens: 0.65, diss: 0.3, squeak: 0.4, motion: 0.4, leaps: 0.4, space: 0.2, inter: 0.5, legato: 0.1, slide: 0.15, rep: 0.65 },
    arcs: [['frontal', 3], ['treppe', 2]], inter: [['durch', 2], ['halb', 2], ['roll', 1]], mlen: [[4, 2], [8, 3]],
    konter: [['doppel', 2], ['quietsch', 2]], stab: { p: 0.6, voc: [['power', 3], ['cluster', 1]], rh: [['off', 2], ['stoss', 1]] },
    bass: { p: 0.5, mode: [['rollend', 2], ['offbeat', 1]] }, fx: 0.6, perc: 0.8,
    centers: [[[0, 0, 0, 1], 2], [[0, 0, 3, 1], 1]], trans: [12, 1, 3, 7], turns: [12, 13, 7],
    pfx: [4, 6, 7], pbs: ['rakete', 'jaulen'],
    sounds: { lead: ['gabba', 'hardlead', 'screech', 'acidquietsch', 'kettensaege'], konter: ['quietsch', 'quaeker', 'fiepser'], stab: ['ravestabdreck', 'supersawstab'], bass: ['rasebass', 'tekkbass', 'hackbass'], fx: ['irre', 'sirene'], perc: ['clap', 'metallhit', 'hat'] },
    words: ['Vollgas', 'Letzte Runde', 'Nachspiel', 'Kater', 'Afterhour', 'Kopf durch die Wand', 'Ohne Bremse'],
    lines: ['Exzess: alles gleichzeitig, alles zu laut, Oktavsprünge wie Rempler im Gedränge – und keiner will nach Hause.'],
  },
];
export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

// ---------------------------------------------------------------- Spannungsbögen
export const ARCS = {
  treppe: { name: 'Treppe', f: (b, n) => 0.3 + 0.62 * Math.floor((b / n) * 4) / 3 },
  spaet: { name: 'Späte Explosion', f: (b, n) => (b < Math.max(1, Math.round(n * 0.6)) ? 0.35 + 0.1 * (b % 2) : 0.95) },
  welle: { name: 'Welle', f: (b, n) => 0.55 + 0.32 * Math.sin(Math.PI * 2 * (b + 0.5) / Math.max(2, n) - Math.PI / 2) },
  absturz: { name: 'Absturz', f: (b, n) => { const p = Math.max(1, Math.round(n * 0.55)); return b < p ? 0.45 + 0.45 * (b / p) : 0.92 - 0.12 * (b - p); } },
  hypno: { name: 'Hypnose', f: (b, n) => (n >= 4 && b === Math.round(n * 0.7) - 1 ? 0.2 : b >= Math.round(n * 0.7) ? 0.62 : 0.5) },
  frontal: { name: 'Frontal', f: (b, n) => (n >= 4 && b === Math.floor(n / 2) - 1 ? 0.3 : b >= Math.floor(n / 2) ? 0.95 : 0.82) },
  zwei: { name: 'Hin und her', f: (b, n) => (b === n - 1 ? 0.92 : b % 2 ? 0.72 : 0.45) },
};
const ROLE_NAMES = { thema: 'Thema', wiederholung: 'Wiederholung', antwort: 'Antwort', variation: 'Variation', kontrast: 'Kontrast', break: 'Break', eskalation: 'Eskalation', absturz: 'Absturz' };
export const roleName = (r) => ROLE_NAMES[r] || r;
const ROLE_OPS = {
  thema: [['wieder', 1]],
  wiederholung: [['wieder', 5], ['versatz', 1], ['oktav', 1]],
  antwort: [['umkehr', 2], ['transp', 3], ['krebs', 2], ['sequenz', 2], ['wieder', 1]],
  variation: [['fragment', 2], ['versatz', 2], ['spreiz', 2], ['oktav', 2], ['chrom', 2], ['transp', 1]],
  kontrast: [['wieder', 3], ['umkehr', 1]],
  eskalation: [['verdicht', 3], ['oktav', 2], ['stotter', 2], ['spreiz', 2], ['sequenz', 2], ['chaos', 1]],
  break: [['fragment', 2], ['loch', 3], ['schrei', 2]],
  absturz: [['sturz', 3], ['chaos', 2], ['dehn', 2], ['loch', 1]],
};
export const OP_NAMES = { wieder: 'wiederholt', versatz: 'verschoben', oktav: 'mit Oktav-Quietschern', umkehr: 'umgekehrt', transp: 'versetzt', krebs: 'rückwärts', sequenz: 'als Sequenz', fragment: 'zerstückelt', spreiz: 'gespreizt', chrom: 'chromatisch angeraut', verdicht: 'verdichtet', stotter: 'gestottert', chaos: 'ins Chaos gerissen', loch: 'ausgedünnt', schrei: 'als Schrei', sturz: 'abstürzend', dehn: 'gedehnt', ende: 'mit Wendung', neu: 'neu' };
const VOICINGS = { cluster: [0, 1, 3], tritonus: [0, 6, 12], power: [0, 7, 12], moll: [0, 3, 7], dim: [0, 3, 6], susb2: [0, 1, 7], quart: [0, 5, 10] };

// ---------------------------------------------------------------- 1 Vision
const relIn = (iv, scale) => T.scaleById(scale).iv.includes(mod(iv, 12));
function relSnap(iv, scale) { for (let k = 0; k < 7; k++) { if (relIn(iv + k, scale)) return iv + k; if (relIn(iv - k, scale)) return iv - k; } return iv; }

/** Thema wählen: Vorlieben + Neugier (risk) */
export function chooseTheme(prefs, risk, R, avoid = null) {
  const w = THEMES.map((t) => {
    const like = prefs?.themes?.[t.id] || 0;
    let x = Math.exp(clamp(like, -4, 6) * 0.25 * (1 - risk));
    if (t.id === avoid) x *= 0.15;
    if (risk > 0.75 && like > 2) x *= 0.6; // Überraschen: Bekanntes etwas seltener
    return [t.id, x];
  });
  return pickW(R, w);
}

export function makeVision(o = {}) {
  const seed = o.seed >>> 0 || 1, R = T.rng(seed * 2654435761), prefs = o.prefs || null, risk = clamp(o.risk ?? 0.5, 0, 1);
  const th = themeById(o.theme || chooseTheme(prefs, risk, R, o.avoid));
  const lock = o.lock || {};
  const scaleW = th.scales.map(([s, w]) => [s, w * Math.exp(clamp(prefs?.scales?.[s] || 0, -3, 5) * 0.15)]);
  if (risk > 0.7) scaleW.push(['chrom', 0.6], ['dim', 0.4], ['lokr', 0.4]);
  const V = {
    v: 1, seed, theme: th.id, risk,
    scale: lock.scale || pickW(R, scaleW),
    root: lock.root ?? mod(Math.floor(R() * 12) + th.id.length * 5 + th.id.charCodeAt(0), 12),
    bpm: lock.bpm ?? Math.round(th.bpm[0] + R() * (th.bpm[1] - th.bpm[0])),
    arc: pickW(R, th.arcs), inter: pickW(R, th.inter),
    mlen: pickW(R, th.mlen),
    konter: pickW(R, th.konter),
    stab: { on: R() < th.stab.p, voc: pickW(R, th.stab.voc), rh: pickW(R, th.stab.rh) },
    bass: { on: R() < th.bass.p, mode: pickW(R, th.bass.mode) },
    fx: { on: R() < th.fx }, perc: { on: R() < th.perc },
    centers: pickW(R, th.centers),
    tgt: {},
    theme2: null, poly: false,
  };
  // Ziele: Thema + Streuung nach Risiko + Geschmack
  for (const [k, v] of Object.entries(th.tgt)) {
    let x = v + (R() * 2 - 1) * (0.06 + 0.16 * risk);
    const p = prefs?.mean?.[k];
    if (prefs && p != null && prefs.n > 0) x += (p - x) * Math.min(0.5, prefs.n / 16) * (1 - risk);
    V.tgt[k] = Math.round(clamp(x, 0.02, 0.98) * 100) / 100;
  }
  if (o.tgt) for (const [k, v] of Object.entries(o.tgt)) V.tgt[k] = clamp(v, 0, 1);
  // Mutige Ideen
  if (risk > 0.55 && R() < risk * 0.6) V.theme2 = chooseTheme(prefs, 1, R, th.id); // zweites Thema für den Kontrast
  if (risk > 0.7 && R() < (risk - 0.6)) { V.mlen = pick(R, [12, 6, 20]); V.poly = true; } // Polymetrie: Motiv gegen die Viertel
  if (risk > 0.8 && R() < 0.3) V.arc = pick(R, Object.keys(ARCS));
  const bars = o.bars || 8;
  if (V.mlen > bars * SPB) V.mlen = bars * SPB;
  // Klangfarben
  V.sounds = {};
  for (const r of T.ROLE_IDS) {
    const list = th.sounds[r];
    const liked = list.map((id) => [id, Math.exp(clamp(prefs?.insts?.[id] || 0, -3, 5) * 0.3)]);
    V.sounds[r] = pickW(R, liked);
  }
  V.title = makeTitle(th, R);
  return V;
}
function makeTitle(th, R) {
  const w = pick(R, th.words);
  const tail = pick(R, ['', '', '', ' um fünf', ' im Bunker', ' ohne Bremse', ' (Rohfassung)', ' bei Rotlicht', ' – Teil 2', ' im Treppenhaus']);
  return w + tail;
}

// ---------------------------------------------------------------- 2 Plan
export function makePlan(V, bars, seed = 1) {
  const R = T.rng(seed * 40503 + 17), arc = ARCS[V.arc] || ARCS.treppe;
  const t = Array.from({ length: bars }, (_, b) => clamp(arc.f(b, bars), 0.05, 1));
  const plan = t.map((x, b) => ({ t: Math.round(x * 100) / 100, role: 'wiederholung', op: 'wieder', end: null, mot: 'A', center: 0, reg: 0, ev: [], seed: Math.floor(R() * 1e6), theme: null }));
  const peak = V.arc === 'absturz' ? Math.max(1, Math.round(bars * 0.55)) : -1;
  // Break vor dem größten Sprung
  if (bars >= 4) {
    let jb = -1, jv = 0.22;
    for (let b = 1; b < bars; b++) if (t[b] - t[b - 1] > jv) { jv = t[b] - t[b - 1]; jb = b; }
    if (jb > 0) {
      if (t[jb - 1] <= 0.32 || V.arc === 'hypno' || V.arc === 'frontal') plan[jb - 1].ev.push('break');
      else plan[jb - 1].ev.push('stille');
    }
  }
  // Kontrast-Takte (Motiv B) im Mittelteil langer Patterns
  const contrast = bars >= 8 && (V.theme2 || R() < 0.45) ? [Math.round(bars / 2) - 2, Math.round(bars / 2) - 1].filter((b) => b > 0) : [];
  const ctr = V.centers || [0, 0, 0, 0];
  plan.forEach((p, b) => {
    const brk = p.ev.includes('break');
    p.role = brk ? 'break' : b === 0 ? 'thema' : peak >= 0 && b > peak ? 'absturz' : p.t >= 0.8 ? 'eskalation' : contrast.includes(b) ? 'kontrast' : b % 2 ? 'antwort' : b % 4 === 2 ? 'variation' : 'wiederholung';
    if (p.role === 'kontrast') { p.mot = 'B'; if (V.theme2) p.theme = V.theme2; }
    p.op = pickW(R, ROLE_OPS[p.role]);
    p.end = p.role === 'antwort' && R() < 0.6 ? 'ende' : p.role === 'variation' && R() < 0.5 ? pick(R, ['ende', 'sturz']) : null;
    p.center = ctr[b % ctr.length] || 0;
    // Eskalation schraubt sich hoch
    if (p.role === 'eskalation' && V.risk > 0.4 && R() < 0.35 && b > 0 && plan[b - 1].role === 'eskalation') p.center = plan[b - 1].center + 1;
    p.reg = p.t >= 0.88 && R() < 0.6 ? 1 : 0;
  });
  if (bars >= 2) {
    const last = plan[bars - 1];
    if (last.role === 'eskalation' && !last.end) last.end = pick(R, ['sturz', 'schrei', 'ende']);
    if (last.role !== 'break') last.ev.push('roll');
  }
  plan.forEach((p, b) => { p.kick = kickFor(V, p, b); });
  return plan;
}
function kickFor(V, p, b) {
  let k = T.kickPatById(V.inter === 'roll' ? 'durch' : V.inter).f(b).slice();
  if (p.role === 'eskalation' && V.inter !== 'wechsel' && V.inter !== 'pingpong') k = [0, 4, 8, 12];
  if (p.role === 'break') k = p.t < 0.25 ? [] : [0];
  if (p.ev.includes('stille')) k = k.filter((s) => s < 12);
  if (p.ev.includes('roll') && (p.role === 'eskalation' || V.inter === 'roll' || p.t > 0.7)) k = [...new Set([...k, 12, 13, 14, 15])].sort((a, c) => a - c);
  return k;
}
/** Ziele eines Takts aus Vision + Spannung (+ eigenes Thema des Takts) */
export function barTargets(V, p) {
  const base = p.theme ? themeById(p.theme).tgt : V.tgt, tt = p.t, o = {};
  const g = (k) => (p.theme ? (V.tgt[k] + base[k]) / 2 : V.tgt[k]);
  o.dens = clamp(g('dens') * (0.65 + 0.7 * tt), 0.05, 1);
  o.diss = clamp(g('diss') * (0.8 + 0.45 * tt), 0, 1);
  o.squeak = clamp(g('squeak') * (0.4 + 1.0 * tt), 0, 1);
  o.motion = clamp(g('motion') * (0.6 + 0.8 * tt), 0, 1);
  o.leaps = clamp(g('leaps') * (0.7 + 0.6 * tt), 0, 1);
  o.space = clamp(g('space') * (1.35 - 0.7 * tt), 0, 0.95);
  o.inter = g('inter');
  if (p.role === 'break') { o.dens *= 0.3; o.space = 0.8; }
  if (p.role === 'absturz') { o.leaps = clamp(o.leaps + 0.2, 0, 1); o.motion = clamp(o.motion + 0.25, 0, 1); }
  for (const k of Object.keys(o)) if (p.adj && p.adj[k] != null) o[k] = clamp(o[k] + p.adj[k], 0, 1);
  return o;
}

// ---------------------------------------------------------------- 3 Motiv
function rhythm(V, th, len, R, dens) {
  const ev = [], avoid0 = V.tgt.inter > 0.55 && V.inter !== 'wechsel';
  for (let o = 0; o < len;) {
    if (len - o >= 8 && o % 8 === 0 && R() < th.figs) {
      const f = pickW(R, FIGS.map((x) => [x, Math.exp(-5 * Math.abs(x.d - dens))]));
      for (const [a, l] of f.ev) ev.push([o + a, l]);
      o += 8; continue;
    }
    const c = CELLS[pickW(R, Object.entries(th.cells).map(([id, w]) => { const c = CELLS[id]; let x = w * Math.exp(-5 * Math.abs(c.d - dens)); if (avoid0 && o % 4 === 0 && c.p[0] === 'x' && o % 8 === 0) x *= 0.45; return [id, x]; }))];
    for (const [a, l] of c.ev) if (o + a < len) ev.push([o + a, Math.min(l, len - o - a)]);
    o += 4;
  }
  if (!ev.length) ev.push([avoid0 ? 2 : 0, 2]);
  for (let i = 0; i < ev.length; i++) {
    const nx = ev[i + 1] ? ev[i + 1][0] : len;
    if (R() < V.tgt.legato) ev[i][1] = Math.max(ev[i][1], Math.min(6, nx - ev[i][0]));
  }
  return ev;
}
function pitches(V, th, ev, R, scale, startIv = null) {
  let cur = startIv ?? pickW(R, th.start);
  const out = [];
  ev.forEach(([o], i) => {
    if (i > 0) {
      if (o % 4 === 0 && R() < th.gravity * 0.55) cur = pickW(R, [[0, 5], [12, 1], [-12, 0.5], [7, 1]]);
      else cur += pickW(R, th.iv);
    }
    while (cur > 19) cur -= 12;
    while (cur < -9) cur += 12;
    if (scale !== 'chrom' && !relIn(cur, scale) && R() > V.tgt.diss * 1.1) cur = relSnap(cur, scale);
    out.push(cur);
  });
  return out;
}
function motifFrom(V, th, len, R, scale, dens, startIv = null) {
  const ev = rhythm(V, th, len, R, dens), ps = pitches(V, th, ev, R, scale, startIv);
  return ev.map(([o, l], i) => ({
    o, l, iv: ps[i],
    v: i === 0 ? 1 : o % 4 === 2 ? 0.9 : Math.round((0.7 + R() * 0.18) * 100) / 100,
    sl: R() < V.tgt.slide, fx: 0,
  }));
}
export function makeMotif(V, seed = 1, keepRhythm = null) {
  const R = T.rng(seed * 69069 + 5), th = themeById(V.theme), len = V.mlen;
  let A;
  if (keepRhythm) {
    const ps = pitches(V, th, keepRhythm.map((n) => [n.o, n.l]), R, V.scale);
    A = keepRhythm.map((n, i) => ({ ...n, iv: ps[i] }));
  } else A = motifFrom(V, th, len, R, V.scale, V.tgt.dens);
  const th2 = V.theme2 ? themeById(V.theme2) : th;
  const B = motifFrom(V, th2, Math.min(16, len > 16 ? 16 : Math.max(8, len)), R, V.scale, clamp(V.tgt.dens * (R() < 0.5 ? 1.35 : 0.7), 0.15, 0.9), pick(R, [5, 7, 1, -2, 3, 6]));
  return { len, A, B: { len: Math.min(16, Math.max(8, len)), notes: B }, seed };
}

// ---------------------------------------------------------------- 4 Entwicklung
function applyOp(op, ns, c) {
  const { R, L, th, V } = c;
  switch (op) {
    case 'transp': { const k = c.tr ?? pick(R, th.trans); return ns.map((n) => ({ ...n, iv: n.iv + k })); }
    case 'umkehr': { const a = ns[0]?.iv ?? 0; return ns.map((n) => ({ ...n, iv: V.scale === 'chrom' ? 2 * a - n.iv : relSnap(2 * a - n.iv, V.scale) })); }
    case 'krebs': { const ps = ns.map((n) => n.iv).reverse(); return ns.map((n, i) => ({ ...n, iv: ps[i] })); }
    case 'fragment': { const h = ns.filter((n) => n.o < L / 2); return h.concat(h.map((n) => ({ ...n, o: n.o + L / 2 }))); }
    case 'verdicht': { if (L < 4) return ns; const h = ns.map((n) => ({ ...n, o: Math.floor(n.o / 2), l: Math.max(1, Math.round(n.l / 2)) })); return h.concat(h.map((n) => ({ ...n, o: n.o + L / 2, v: Math.min(1, n.v + 0.05) }))); }
    case 'dehn': return ns.filter((n) => n.o < L / 2).map((n) => ({ ...n, o: n.o * 2, l: Math.min(n.l * 2, L - n.o * 2) }));
    case 'versatz': { const k = c.k ?? pick(R, [1, 2, 3]); return ns.map((n) => ({ ...n, o: (n.o + k) % L, l: Math.min(n.l, L - ((n.o + k) % L)) })); }
    case 'spreiz': { const a = ns[0]?.iv ?? 0; return ns.map((n) => ({ ...n, iv: a + Math.round((n.iv - a) * 1.8) })); }
    case 'oktav': return ns.map((n, i) => (i && R() < 0.4 ? { ...n, iv: n.iv + (R() < 0.25 ? 24 : 12), l: Math.min(n.l, 2) } : n));
    case 'chrom': return ns.map((n, i) => (i && R() < 0.4 ? { ...n, iv: n.iv + (R() < 0.5 ? 1 : -1) } : n));
    case 'stotter': return ns.flatMap((n) => (n.l >= 2 ? Array.from({ length: n.l }, (_, i) => ({ ...n, o: n.o + i, l: 1, v: i ? Math.max(0.4, n.v - 0.12) : n.v })) : [n]));
    case 'loch': return ns.filter((n, i) => i === 0 || R() > 0.5);
    case 'schrei': { const f = ns[0] ? [{ ...ns[0], l: Math.min(ns[0].l, 2) }] : []; return f.concat([{ o: Math.min(L - 1, Math.max(2, Math.round(L / 4))), l: Math.max(2, Math.round(L * 0.6)), iv: 12 + pick(R, [0, 1, 6, 7, 11]), v: 1, sl: false, fx: pick(R, [6, 8, 5]) }]); }
    case 'sturz': { if (!ns.length) return ns; const o = ns.slice(), last = o[o.length - 1]; o[o.length - 1] = { ...last, l: Math.max(last.l, L - last.o), fx: 5, v: 1 }; return o.map((n, i) => (i < o.length - 1 && R() < 0.3 ? { ...n, iv: n.iv - 1 } : n)); }
    case 'chaos': return ns.map((n, i) => (i && R() < 0.5 ? { ...n, iv: n.iv + pick(R, [-12, -7, -5, 5, 7, 11, 12, 13, -11]) } : n));
    case 'ende': { if (!ns.length) return ns; const o = ns.slice(), i = o.length - 1; o[i] = { ...o[i], iv: o[0].iv + pick(R, th.turns) }; return o; }
    default: return ns;
  }
}
/** Lead-Töne eines Takts aus Motiv + Plan */
function leadBar(d, V, plan, motif, b, R) {
  const p = plan[b], th = themeById(p.theme || V.theme), tg = barTargets(V, p), tonic = T.tonicOf(d.root);
  const M = p.mot === 'B' ? motif.B : { len: motif.len, notes: motif.A };
  const L = M.len, b0 = b * SPB;
  const out = [];
  const firstK = Math.floor(b0 / L), lastK = Math.floor((b0 + SPB - 1) / L);
  for (let k = firstK; k <= lastK; k++) {
    const c = { R, L, th, V, tr: null, k: null };
    let ns = M.notes.map((n) => ({ ...n }));
    if (p.op === 'sequenz') ns = applyOp('transp', ns, { ...c, tr: (k - firstK) * pick(R, th.trans.filter((x) => Math.abs(x) <= 7).concat([1])) });
    else if (p.op !== 'wieder') ns = applyOp(p.op, ns, c);
    const isLast = (k + 1) * L >= b0 + SPB;
    if (isLast && p.end) ns = applyOp(p.end, ns, c);
    for (const n of ns) {
      const s = k * L + n.o;
      if (s < b0 || s >= b0 + SPB) continue;
      out.push({ s, l: Math.min(n.l, b0 + SPB - s), iv: n.iv, v: n.v, sl: n.sl, fx: n.fx || 0 });
    }
  }
  shapeBar(out, d, V, p, tg, th, R, b0);
  return out.map((n) => {
    let m = tonic + p.center + n.iv + 12 * p.reg;
    while (m > 96) m -= 12;
    while (m < 40) m += 12;
    return { s: n.s, l: n.l, m, v: Math.round(clamp(n.v, 0.3, 1) * 100) / 100, sl: n.sl, fx: n.fx };
  });
}
/** Dichte, Reibung, Quietschen, Bewegung, Raum und Kick-Wechsel an die Ziele des Takts anpassen */
function shapeBar(ns, d, V, p, tg, th, R, b0) {
  const kz = new Set(p.kick.map((s) => b0 + s));
  // Dichte: auffüllen oder ausdünnen
  let dens = ns.length / SPB;
  if (dens < tg.dens - 0.12) {
    const free = [...Array(SPB).keys()].map((s) => b0 + s).filter((s) => !ns.some((n) => s >= n.s && s < n.s + n.l));
    for (const s of free) {
      if (ns.length / SPB >= tg.dens) break;
      if (R() < 0.55 && !(kz.has(s) && R() < tg.inter)) { const prev = ns.filter((n) => n.s < s).pop(); ns.push({ s, l: 1, iv: (prev?.iv ?? 0) + pick(R, [0, 0, 12, 1, -1]), v: 0.72, sl: false, fx: 0 }); }
    }
    ns.sort((a, b) => a.s - b.s);
  } else if (dens > tg.dens + 0.15) {
    for (let i = ns.length - 1; i > 0 && ns.length / SPB > tg.dens; i--) if (ns[i].v < 0.95 && R() < 0.5) ns.splice(i, 1);
  }
  // Kick-Wechsel: Töne verlassen die Kick-Schläge
  for (let i = ns.length - 1; i >= 0; i--) {
    const n = ns[i];
    if (kz.has(n.s) && R() < tg.inter) {
      const s2 = n.s + 2;
      if (s2 < b0 + SPB && !kz.has(s2) && !ns.some((q) => q.s === s2) && R() < 0.5) { n.s = s2; n.l = Math.min(n.l, b0 + SPB - s2); } else ns.splice(i, 1);
    }
  }
  ns.sort((a, b) => a.s - b.s);
  // Raum: Pausen schaffen
  const sounding = () => { let c = 0; for (let s = 0; s < SPB; s++) if (ns.some((n) => b0 + s >= n.s && b0 + s < n.s + n.l)) c++; return c / SPB; };
  if (1 - sounding() < tg.space - 0.15) for (const n of ns) if (n.l > 1 && R() < 0.6) n.l = Math.max(1, Math.round(n.l / 2));
  // Reibung: tonartfremde Töne
  const out = (n) => !relIn(n.iv, d.scale);
  const curDiss = ns.length ? ns.filter(out).length / ns.length : 0;
  if (curDiss < tg.diss - 0.1) for (const n of ns) if (R() < (tg.diss - curDiss) * 0.9 && n !== ns[0]) n.iv += R() < 0.5 ? 1 : -1;
  // Quietscher: hohe Ausreißer
  for (const n of ns) if (n !== ns[0] && n.l <= 2 && R() < tg.squeak * 0.45) n.iv += R() < 0.3 ? 24 : 12;
  // Sprünge
  for (let i = 1; i < ns.length; i++) if (R() < (tg.leaps - 0.2) * 0.5) ns[i].iv += pick(R, [7, -7, 12, -12, 6, -5]);
  // Pitch-Bewegung und Slides
  for (const n of ns) {
    if (!n.fx && R() < tg.motion * 0.55) n.fx = n.l >= 3 ? pick(R, th.pfx) : pick(R, th.pfx.filter((f) => [1, 2, 4, 7].includes(f)).concat([4]));
    if (R() < V.tgt.slide * 0.5) n.sl = true;
  }
  // Ereignisse
  if (p.ev.includes('stille')) for (let i = ns.length - 1; i >= 0; i--) if (ns[i].s >= b0 + 12) ns.splice(i, 1);
  for (const n of ns) if (n.s + n.l > b0 + SPB) n.l = b0 + SPB - n.s;
}
/** Konter: Antwort in den Lücken, Doppelung, Quietscher, Echo oder Drone */
function konterBar(d, V, plan, lead, b, R) {
  const p = plan[b], th = themeById(p.theme || V.theme), b0 = b * SPB, out = [];
  if (p.role === 'break' || (p.t < 0.45 && V.konter !== 'drone' && V.konter !== 'echo')) return out;
  const ln = lead.filter((n) => n.s >= b0 && n.s < b0 + SPB), tonic = T.tonicOf(d.root) + p.center;
  const busy = new Set(); for (const n of ln) for (let s = n.s; s < n.s + n.l; s++) busy.add(s);
  const kz = new Set(p.kick.map((s) => b0 + s));
  const mode = p.role === 'eskalation' && R() < 0.5 ? 'doppel' : V.konter;
  if (mode === 'doppel') {
    const iv = pick(R, [12, 6, 3, -12, 1, 7]);
    for (const n of ln) if (R() < 0.85) out.push({ ...n, m: n.m + iv, v: Math.max(0.4, n.v - 0.1) });
  } else if (mode === 'antwort') {
    const k = pick(R, [7, 5, -5, 12, 3]);
    let i = 0;
    for (let s = b0; s < b0 + SPB; s++) if (!busy.has(s) && !kz.has(s) && ln.length && R() < 0.5) { const src = ln[i++ % ln.length]; out.push({ s, l: 1, m: src.m + k, v: 0.8, sl: false, fx: R() < 0.2 ? 4 : 0 }); }
  } else if (mode === 'quietsch') {
    for (let s = b0 + 2; s < b0 + SPB; s += 2) if (!busy.has(s) && !kz.has(s) && R() < 0.35 + p.t * 0.3) out.push({ s, l: 1, m: tonic + 12 + pick(R, [12, 13, 18, 19, 24, 11]), v: 0.85, sl: false, fx: pick(R, [4, 6, 7, 0]) });
  } else if (mode === 'echo') {
    for (const n of ln) { const s = n.s + 3; if (s < b0 + SPB) out.push({ ...n, s, l: Math.min(n.l, b0 + SPB - s), m: n.m + 12, v: Math.max(0.35, n.v - 0.3), fx: 0 }); }
  } else if (mode === 'drone') {
    if (b % 2 === 0 || p.t > 0.7) out.push({ s: b0, l: SPB, m: tonic - 12 + pick(R, [0, 0, 1, 6, 7]), v: 0.7, sl: false, fx: R() < 0.4 ? 9 : 0 });
  }
  void th;
  return out;
}
function stabBar(d, V, plan, lead, b, R) {
  const p = plan[b], b0 = b * SPB, out = [];
  if (p.role === 'break' && R() < 0.6) return out;
  const voc = VOICINGS[V.stab.voc] || VOICINGS.power, root = T.tonicOf(d.root) - 12 + p.center + (p.reg ? 12 : 0);
  const kz = new Set(p.kick.map((s) => b0 + s));
  let pos;
  switch (V.stab.rh) {
    case 'off': pos = p.t > 0.65 ? [2, 6, 10, 14] : [6, 14]; break;
    case 'lang': pos = b % 2 === 0 ? [0] : []; break;
    default: pos = p.role === 'eskalation' ? [2, 6, 10, 14] : b % 2 === 0 ? [0] : [10];
  }
  const len = V.stab.rh === 'lang' ? 24 : V.stab.rh === 'off' ? 1 : 2;
  for (const s of pos) {
    const at = b0 + s;
    if (kz.has(at) && V.stab.rh !== 'lang' && s !== 0) continue;
    for (const iv of voc) out.push({ s: at, l: Math.min(len, d.bars * SPB - at), m: root + iv, v: s === 0 ? 0.95 : 0.85, sl: false, fx: 0 });
  }
  void lead;
  return out;
}
function bassBar(d, V, plan, lead, b, R) {
  const p = plan[b], b0 = b * SPB, out = [];
  if (p.role === 'break' || !p.kick.length) return out;
  let root = T.tonicOf(d.root) - 24 + p.center;
  while (root < 31) root += 12;
  while (root > 47) root -= 12;
  const kick = new Set(p.kick);
  if (V.bass.mode === 'rollend') { for (let s = 0; s < SPB; s++) if (!kick.has(s) && s % 4 !== 0) out.push({ s: b0 + s, l: 1, m: root, v: s % 4 === 2 ? 0.95 : 0.7, sl: false, fx: 0 }); }
  else if (V.bass.mode === 'folgt') {
    for (let q = 0; q < 4; q++) { const n = lead.find((x) => x.s >= b0 + q * 4 && x.s < b0 + q * 4 + 4); const m = n ? root + mod(n.m - root, 12) : root; out.push({ s: b0 + q * 4 + 2, l: 2, m: m > 47 ? m - 12 : m, v: 0.9, sl: R() < 0.2, fx: 0 }); }
  } else for (const s of [2, 6, 10, 14]) out.push({ s: b0 + s, l: 2, m: root, v: 0.9, sl: false, fx: 0 });
  return out;
}
function fxBar(d, V, plan, lead, b, R) {
  const p = plan[b], b0 = b * SPB, out = [], th = themeById(p.theme || V.theme), tonic = T.tonicOf(d.root) + p.center;
  const nx = plan[b + 1], phraseEnd = !nx || nx.role === 'eskalation' && p.role !== 'eskalation' || nx.role === 'break' || b % 4 === 3;
  if (p.role === 'break') out.push({ s: b0 + 4, l: 10, m: tonic + 12 + pick(R, [0, 6, 7]), v: 1, sl: false, fx: pick(R, [8, 6, 9]) });
  else if (phraseEnd && R() < 0.75) out.push({ s: b0 + pick(R, [10, 12, 13]), l: pick(R, [3, 4, 6]), m: tonic + 12 + pick(R, [0, 7, 12, 1]), v: 1, sl: false, fx: pick(R, [6, 5, 8]) });
  else if (p.t > 0.75 && R() < 0.35) out.push({ s: b0 + pick(R, [3, 7, 11]), l: 1, m: tonic + 24 + pick(R, [0, 1, 6]), v: 0.9, sl: false, fx: pick(R, th.pfx) });
  return out.filter((n) => n.s < d.bars * SPB);
}
function percBar(d, V, plan, lead, b, R) {
  const p = plan[b], b0 = b * SPB, out = [], base = T.tonicOf(d.root) + 12;
  if (p.role === 'break') return out;
  const kz = new Set(p.kick);
  if (p.t > 0.3) for (const s of [2, 6, 10, 14]) out.push({ s: b0 + s, l: 1, m: base, v: 0.75, sl: false, fx: 0 });
  if (p.t > 0.72) for (let s = 1; s < SPB; s += 2) if (!out.some((n) => n.s === b0 + s)) out.push({ s: b0 + s, l: 1, m: base + 7, v: 0.45 + (s % 4 === 3 ? 0.1 : 0), sl: false, fx: 0 });
  if (p.t > 0.5) for (const s of [3, 11]) if (!kz.has(s) && R() < 0.6) out.push({ s: b0 + s, l: 1, m: base - 5, v: 0.85, sl: false, fx: 0 });
  return out;
}

// ---------------------------------------------------------------- Bauen
const WRITERS = { konter: konterBar, stab: stabBar, bass: bassBar, fx: fxBar, perc: percBar };
/** Takte (bars) der Spuren (roles) aus Vision, Plan und Motiv bauen */
export function buildBars(d, bars, roles = ['lead', 'konter', 'stab', 'bass', 'fx', 'perc', 'kick'], salt = 0) {
  const V = d.vision, plan = d.plan, motif = d.motif;
  const N = d.bars * SPB;
  if (roles.includes('kick')) for (const b of bars) d.kick.steps[b] = plan[b].kick.slice();
  const lead = d.tracks.lead;
  if (roles.includes('lead')) {
    const add = [];
    for (const b of bars) add.push(...leadBar(d, V, plan, motif, b, T.rng(plan[b].seed * 7919 + salt * 104729 + 1)));
    T.replaceBars(lead, bars, add.map((n) => T.cleanNote(n, N)));
  }
  for (const r of ['konter', 'stab', 'bass', 'fx', 'perc']) {
    if (!roles.includes(r)) continue;
    const add = [];
    for (const b of bars) add.push(...WRITERS[r](d, V, plan, lead.notes, b, T.rng(plan[b].seed * 31337 + salt * 7 + r.length * 101)));
    T.replaceBars(d.tracks[r], bars, add.map((n) => T.cleanNote(n, N)));
  }
  // Pitch-Kurven für Absturz/Eskalation (Lead)
  if (roles.includes('lead')) {
    for (const b of bars) {
      const p = plan[b], th = themeById(p.theme || V.theme), R = T.rng(p.seed + salt * 13 + 99);
      T.pbClear(d, 'lead', [b]);
      const want = barTargets(V, p).motion;
      if ((p.role === 'absturz' || p.role === 'eskalation' || p.role === 'break') && R() < want * 1.2) T.pbPreset(d, 'lead', [b], pick(R, th.pbs), p.seed, p.role === 'eskalation' ? 0.6 : 1);
      else if (R() < (want - 0.35) * 0.6) T.pbPreset(d, 'lead', [b], pick(R, th.pbs), p.seed, 0.5);
    }
  }
  return d;
}
/** Konzept auf ein Projekt anwenden: Tonart, Tempo, Spuren, Klänge */
function applyVision(d, V, keepSounds) {
  d.vision = V; d.bpm = V.bpm; d.root = V.root; d.scale = V.scale;
  const on = { lead: true, konter: true, stab: V.stab.on, bass: V.bass.on, fx: V.fx.on, perc: V.perc.on };
  for (const r of T.ROLE_IDS) {
    const t = d.tracks[r];
    t.on = on[r]; t.notes = []; t.pb = [];
    if (!keepSounds && t.src.type === 'synth') t.src.inst = V.sounds[r];
  }
  d.kick.on = true;
}

// ---------------------------------------------------------------- 6 Analyse & Kritik
const STEP_IV = new Set([1, 2]);
/** Merkmale eines Takts der Lead-Spur */
function barFeatures(d, b, tonic) {
  const t = d.tracks.lead, ns = T.barNotes(t, b), b0 = b * SPB;
  const f = { n: ns.length, dens: ns.length / SPB, diss: 0, squeak: 0, motion: 0, leaps: 0, space: 0, kick: 0, run: 0, triad: 0, consonant: 0, vel: 0, reg: 0 };
  let sound = 0;
  for (let s = 0; s < SPB; s++) if (t.notes.some((n) => b0 + s >= n.s && b0 + s < n.s + n.l)) sound++;
  f.space = 1 - sound / SPB;
  if (!ns.length) return f;
  const kz = kickZoneBar(d, b);
  let out = 0, harsh = 0, leaps = 0, run = 0, dir = 0, maxRun = 0, triad = 0, cons = 0;
  ns.forEach((n, i) => {
    if (!T.inScale(n.m, d.root, d.scale) || d.scale === 'chrom' && [1, 6, 11].includes(mod(n.m - d.root, 12))) out++;
    if (n.m >= tonic + 17) f.squeak++;
    if (n.fx || n.sl) f.motion++;
    if (kz.has(n.s - b0)) f.kick++;
    f.vel += n.v; f.reg += n.m;
    if (i) {
      const iv = n.m - ns[i - 1].m, a = Math.abs(iv);
      if ([1, 6, 11, 13].includes(a % 24)) harsh++;
      if (a >= 7) leaps++;
      if ([0, 3, 4, 5, 7, 12].includes(a)) cons++;
      if (STEP_IV.has(a) && T.inScale(n.m, d.root, d.scale) && Math.sign(iv) === dir) { run++; maxRun = Math.max(maxRun, run); } else { run = STEP_IV.has(a) ? 1 : 0; dir = Math.sign(iv); }
      if (i >= 2) { const a1 = ns[i - 1].m - ns[i - 2].m; if ((a1 === 4 && iv === 3) || (a1 === 3 && iv === 4)) triad++; }
    }
  });
  const k = ns.length;
  f.diss = clamp((out / k) * 0.65 + (k > 1 ? harsh / (k - 1) : 0) * 0.6, 0, 1);
  f.squeak /= k; f.motion = clamp(f.motion / k + (T.hasPb(t) && t.pb.slice(b * 64, b * 64 + 64).some((v) => v !== 0) ? 0.35 : 0), 0, 1);
  f.leaps = k > 1 ? leaps / (k - 1) : 0; f.kick /= k; f.run = maxRun + 1; f.triad = triad; f.consonant = k > 2 ? cons / (k - 1) : 0;
  f.vel /= k; f.reg = f.reg / k;
  return f;
}
function kickZoneBar(d, b) { const st = d.kick.on ? d.kick.steps[b] : []; const z = new Set(); st.forEach((s, i) => { const e = Math.min(i + 1 < st.length ? st[i + 1] : SPB, s + 2); for (let x = s; x < e; x++) z.add(x); }); return z; }
/** Ähnlichkeit zweier Takte (Rhythmus + Kontur), 0–1 */
function similarity(d, a, b) {
  const A = T.barNotes(d.tracks.lead, a), B = T.barNotes(d.tracks.lead, b);
  if (!A.length || !B.length) return A.length === B.length ? 1 : 0;
  const ra = new Set(A.map((n) => n.s % SPB)), rb = new Set(B.map((n) => n.s % SPB));
  const inter = [...ra].filter((x) => rb.has(x)).length, rj = inter / (ra.size + rb.size - inter);
  const ca = A.map((n) => n.m - A[0].m), cb = B.map((n) => n.m - B[0].m), k = Math.min(ca.length, cb.length);
  let cm = 0; for (let i = 0; i < k; i++) cm += Math.abs(ca[i] - cb[i]) <= 1 ? 1 : mod(ca[i] - cb[i], 12) === 0 ? 0.6 : 0;
  return rj * 0.55 + (cm / Math.max(ca.length, cb.length)) * 0.45;
}
export function analyze(d) {
  const tonic = T.tonicOf(d.root), bars = [];
  for (let b = 0; b < d.bars; b++) {
    const f = barFeatures(d, b, tonic);
    f.rep = b === 0 ? 1 : similarity(d, 0, b);
    const kon = T.barNotes(d.tracks.konter, b).length / SPB;
    f.intensity = clamp(0.4 * Math.min(1, f.dens / 0.7) + 0.18 * clamp((f.reg - tonic + 2) / 18, 0, 1) + 0.14 * f.diss + 0.14 * f.motion + 0.1 * f.vel + 0.1 * Math.min(1, kon * 2) + 0.06 * (d.kick.on ? d.kick.steps[b].length / 4 : 0), 0, 1.2);
    bars.push(f);
  }
  const avg = (k) => bars.reduce((a, f) => a + f[k], 0) / Math.max(1, bars.length);
  const total = { dens: avg('dens'), diss: avg('diss'), squeak: avg('squeak'), motion: avg('motion'), leaps: avg('leaps'), space: avg('space'), kick: avg('kick'), rep: avg('rep') };
  return { bars, total };
}
function corr(a, b) {
  const n = a.length; if (n < 3) return 0.5;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
  if (sa < 1e-6 || sb < 1e-6) return sb < 1e-6 ? 0.6 : 0.4;
  return (sab / Math.sqrt(sa * sb) + 1) / 2;
}
/** Kritiker: Wertung 0–1 mit Begründungen pro Takt */
export function critique(d, prefs = null) {
  const V = d.vision, plan = d.plan, A = analyze(d), bars = [];
  const close = (x, t, w = 1) => w * (1 - Math.min(1, Math.abs(x - t) * 1.6));
  let sum = 0;
  A.bars.forEach((f, b) => {
    const p = plan?.[b] || { t: 0.5, role: 'wiederholung' }, tg = V ? barTargets(V, p) : { dens: 0.45, diss: 0.3, squeak: 0.2, motion: 0.3, leaps: 0.25, space: 0.35, inter: 0.5 };
    const issues = [], good = [];
    let s = 0;
    s += close(f.dens, tg.dens, 1.4) + close(f.diss, tg.diss, 1.2) + close(f.squeak, tg.squeak, 0.7) + close(f.motion, tg.motion, 0.8) + close(f.leaps, tg.leaps, 0.6) + close(f.space, tg.space, 0.8);
    const wantKick = 1 - tg.inter;
    s += close(f.kick, wantKick * 0.6, 0.8);
    let pen = 0;
    if (!f.n && p.role !== 'break') { pen += 2; issues.push('leer'); }
    if (f.run >= 4) { pen += 0.5 + 0.2 * (f.run - 4); issues.push(`klingt brav – ${f.run} Tonleiterschritte in eine Richtung`); }
    if (f.triad >= 1 && (V?.tgt.diss ?? 0.3) > 0.2) { pen += 0.35 * f.triad; issues.push('Dur-/Moll-Dreiklang gebrochen – zu sehr Musikunterricht'); }
    if (f.n > 3 && f.consonant > 0.9 && tg.diss > 0.25) { pen += 0.4; issues.push('nur brave Intervalle, keine Reibung'); }
    if (f.dens > tg.dens + 0.25) issues.push('zu dicht für die Stelle');
    if (f.dens < tg.dens - 0.25 && p.role !== 'break') issues.push('zu dünn für die Stelle');
    if (f.diss < tg.diss - 0.25) issues.push('zu wenig Reibung');
    if (f.diss > tg.diss + 0.35) issues.push('mehr Reibung als geplant');
    if (f.kick > 0.5 && tg.inter > 0.55) issues.push('Melo klebt auf der Kick');
    if (b > 0 && ['wiederholung', 'antwort', 'variation'].includes(p.role) && f.rep < 0.2 && (V?.tgt.rep ?? 0.6) > 0.5) { pen += 0.4; issues.push('Motiv kaum noch erkennbar'); }
    if (f.n && f.motion > 0.3 && tg.motion > 0.3) good.push('lebt vom Pitch');
    if (f.diss >= tg.diss - 0.1 && tg.diss > 0.3) good.push('reibt schön');
    if (f.kick < 0.2 && tg.inter > 0.5 && f.n) good.push('weicht der Kick aus');
    const sc = clamp((s / 7.3) - pen * 0.12, 0, 1);
    bars.push({ score: Math.round(sc * 100) / 100, issues, good });
    sum += sc;
  });
  const n = Math.max(1, A.bars.length);
  let score = sum / n;
  const parts = { takte: score };
  // Spannungsbogen
  if (plan && A.bars.length >= 3) { const c = corr(A.bars.map((f) => f.intensity), plan.map((p) => p.t)); parts.bogen = c; score = score * 0.72 + c * 0.28; }
  // Identität: alles gleich ist langweilig (außer Hypnose), nichts gleich ist beliebig
  const reps = A.bars.slice(1).map((f) => f.rep), same = reps.filter((r) => r > 0.97).length;
  if (reps.length >= 3 && same === reps.length && (V?.tgt.rep ?? 0.6) < 0.88) { score -= 0.08; parts.monoton = true; }
  if (reps.length >= 3 && reps.every((r) => r < 0.25) && (V?.tgt.rep ?? 0.6) > 0.4) { score -= 0.06; parts.beliebig = true; }
  // Geschmack
  if (prefs && prefs.n > 0) { const pt = prefTerm(prefs, A.total); parts.geschmack = pt; score += pt; }
  return { score: Math.round(clamp(score, 0, 1) * 1000) / 1000, bars, parts, features: A };
}

// ---------------------------------------------------------------- 7 Komponieren (Suche)
/** Neue Komposition: Vision → Plan → viele Entwürfe → Kritik → beste Version → schwache Takte nachbessern */
export function compose(d0, o = {}) {
  const t0 = Date.now(), K = o.candidates ?? 14;
  const d = clone(d0);
  const bars = o.bars || d.bars;
  T.setBars(d, bars);
  const V = o.vision || makeVision({ ...o, bars });
  applyVision(d, V, o.keepSounds);
  d.plan = makePlan(V, d.bars, V.seed + 3);
  let best = null, bestSc = null;
  const log = [];
  for (let k = 0; k < K; k++) {
    const x = clone(d);
    x.motif = makeMotif(V, V.seed * 13 + k * 7 + 1);
    if (k > 0) x.plan = reroll(x.plan, V, T.rng(V.seed + k * 977), 0.35);
    buildBars(x, [...Array(x.bars).keys()]);
    const c = critique(x, o.prefs);
    if (!best || c.score > bestSc.score) { best = x; bestSc = c; }
  }
  log.push(`${K} Entwürfe gebaut, bester mit ${pct(bestSc.score)} bewertet.`);
  const ref = refine(best, bestSc, o.prefs, V.seed, o.refine ?? 2);
  best = ref.d; bestSc = ref.c; log.push(...ref.log);
  return { d: best, critique: bestSc, log, ms: Date.now() - t0 };
}
/** Ops eines Plans teilweise neu würfeln (für alternative Entwürfe) */
function reroll(plan, V, R, amt) {
  return plan.map((p) => {
    const q = { ...p, ev: p.ev.slice(), kick: p.kick.slice() };
    if (R() < amt) q.op = pickW(R, ROLE_OPS[q.role] || ROLE_OPS.wiederholung);
    if (R() < amt * 0.6) q.end = q.role === 'antwort' || q.role === 'variation' ? pick(R, ['ende', 'sturz', null]) : q.end;
    q.seed = Math.floor(R() * 1e6);
    return q;
  });
}
/** Die schwächsten Takte gezielt neu versuchen (anderer Kniff, anderes Würfelglück) */
function refine(d, c, prefs, seed, rounds = 2, only = null) {
  const log = [];
  for (let r = 0; r < rounds; r++) {
    const order = c.bars.map((x, b) => [b, x.score]).filter(([b]) => !only || only.includes(b)).sort((a, b) => a[1] - b[1]);
    const [wb, ws] = order[0] || [];
    if (wb == null || ws > 0.8) break;
    const R = T.rng(seed * 31 + r * 7 + wb);
    let gotD = null, gotC = c;
    for (let k = 0; k < 6; k++) {
      const x = clone(d);
      const p = x.plan[wb];
      p.op = pickW(R, ROLE_OPS[p.role] || ROLE_OPS.wiederholung);
      p.seed = Math.floor(R() * 1e6);
      buildBars(x, [wb], ['lead', 'konter', 'stab', 'bass', 'fx', 'perc']);
      const cx = critique(x, prefs);
      if (cx.score > gotC.score + 0.002) { gotD = x; gotC = cx; }
    }
    if (gotD) {
      const why = c.bars[wb].issues[0];
      log.push(`Takt ${wb + 1} überarbeitet${why ? ` (war: ${why})` : ''} – jetzt ${OP_NAMES[gotD.plan[wb].op] || gotD.plan[wb].op}.`);
      d = gotD; c = gotC;
    }
  }
  return { d, c, log };
}
const pct = (x) => Math.round(x * 100) + ' %';

/** Fehlt ein Konzept (selbst gebautes Pattern), wird es aus dem Bestehenden abgeleitet: Takt 1 ist das Motiv */
export function ensureConcept(d, prefs = null) {
  if (d.vision && d.plan && d.motif) return d;
  const A = analyze(d), tot = A.total;
  let bestT = THEMES[0], bd = 1e9;
  for (const th of THEMES) { const x = th.tgt; const dist = Math.abs(x.dens - tot.dens) + Math.abs(x.diss - tot.diss) + Math.abs(x.squeak - tot.squeak) + Math.abs(x.motion - tot.motion) + Math.abs(x.space - tot.space); if (dist < bd) { bd = dist; bestT = th; } }
  const V = makeVision({ theme: bestT.id, seed: 7, prefs, lock: { bpm: d.bpm, root: d.root, scale: d.scale }, bars: d.bars, risk: 0.3 });
  V.mlen = 16;
  const tonic = T.tonicOf(d.root);
  const first = [...Array(d.bars).keys()].find((b) => T.barNotes(d.tracks.lead, b).length) ?? 0;
  const A0 = T.barNotes(d.tracks.lead, first).map((n) => ({ o: n.s - first * SPB, l: n.l, iv: n.m - tonic, v: n.v, sl: n.sl, fx: n.fx }));
  d.vision = V;
  d.motif = A0.length ? { len: 16, A: A0, B: makeMotif(V, 3).B, seed: 0 } : makeMotif(V, 3);
  const mx = Math.max(0.01, ...A.bars.map((f) => f.intensity));
  d.plan = makePlan(V, d.bars, 5).map((p, b) => ({ ...p, t: Math.round(clamp(A.bars[b].intensity / mx, 0.1, 1) * 100) / 100, kick: d.kick.steps[b].slice(), op: b === first ? 'wieder' : p.op }));
  d.plan[first].role = 'thema';
  return d;
}

/**
 * Gezielt neu komponieren: nur bestimmte Takte/Spuren, Konzept und Motiv bleiben (außer newMotif).
 * newMotif: 'pitch' (Rhythmus bleibt, neue Töne) | 'all' (neues Motiv) | null
 */
export function recompose(d0, o = {}) {
  let d = ensureConcept(clone(d0), o.prefs);
  const bars = o.bars?.length ? o.bars : [...Array(d.bars).keys()];
  const roles = o.roles || ['lead', 'konter', 'stab', 'bass', 'fx', 'perc', 'kick'];
  const seed = o.seed || 1, K = o.candidates ?? 8;
  if (o.newMotif === 'pitch') d.motif = { ...makeMotif(d.vision, seed * 3 + 1, d.motif.A), B: d.motif.B };
  else if (o.newMotif === 'all') d.motif = makeMotif(d.vision, seed * 3 + 2);
  const before = critique(d, o.prefs);
  let best = null, bestC = null;
  for (let k = 0; k < K; k++) {
    const x = clone(d);
    const R = T.rng(seed * 7 + k * 131);
    if (k > 0 || o.reroll) for (const b of bars) { const p = x.plan[b]; if (k > 0 && R() < 0.5) p.op = pickW(R, ROLE_OPS[p.role] || ROLE_OPS.wiederholung); p.seed = Math.floor(R() * 1e6); }
    buildBars(x, bars, roles, k);
    const c = critique(x, o.prefs);
    if (!best || c.score > bestC.score) { best = x; bestC = c; }
  }
  const ref = refine(best, bestC, o.prefs, seed, 1, bars);
  return { d: ref.d, critique: ref.c, before, log: ref.log };
}

/** Einen einzelnen Ton neu denken: Alternativen aus der Thema-Sprache, der Kritiker wählt */
export function regenNote(d0, role, s, seed = 1, prefs = null) {
  const d = ensureConcept(clone(d0), prefs), t = d.tracks[role], i = t.notes.findIndex((n) => n.s === s);
  if (i < 0) return d;
  const th = themeById(d.vision.theme), R = T.rng(seed * 2711 + s), prev = t.notes[i - 1], cur = t.notes[i];
  let best = null, bestS = -1;
  for (let k = 0; k < 8; k++) {
    const x = clone(d), n = x.tracks[role].notes[i];
    n.m = clamp((prev ? prev.m : T.tonicOf(d.root)) + pickW(R, th.iv) + (R() < 0.2 ? 12 : 0), 36, 100);
    if (R() < 0.35) n.fx = pick(R, th.pfx);
    if (n.m === cur.m && n.fx === cur.fx) continue;
    const sc = critique(x, prefs).score + R() * 0.02;
    if (sc > bestS) { best = x; bestS = sc; }
  }
  return best || d;
}

// ---------------------------------------------------------------- 8 Lernen (Geschmack)
export const PREF_KEYS = ['dens', 'diss', 'squeak', 'motion', 'leaps', 'space', 'rep'];
export const newPrefs = () => ({ v: 1, n: 0, nn: 0, mean: {}, neg: {}, themes: {}, scales: {}, arcs: {}, insts: {} });
/** reward: +1 gefällt, +2 gemerkt/exportiert, −1 gefällt nicht, +0.3 bearbeitet */
export function learn(prefs0, d, reward) {
  const p = { ...newPrefs(), ...(prefs0 || {}) };
  for (const k of ['mean', 'neg', 'themes', 'scales', 'arcs', 'insts']) p[k] = { ...(p[k] || {}) };
  const f = analyze(d).total;
  if (reward > 0) {
    p.n += reward;
    const a = clamp(reward / (p.n + 1) * 1.6, 0.08, 0.6);
    for (const k of PREF_KEYS) p.mean[k] = Math.round((p.mean[k] == null ? f[k] : p.mean[k] + a * (f[k] - p.mean[k])) * 1000) / 1000;
  } else if (reward < 0) {
    p.nn += -reward;
    const a = clamp(-reward / (p.nn + 1) * 1.6, 0.08, 0.6);
    for (const k of PREF_KEYS) p.neg[k] = Math.round((p.neg[k] == null ? f[k] : p.neg[k] + a * (f[k] - p.neg[k])) * 1000) / 1000;
  }
  const bump = (o, k, w) => { if (k) o[k] = Math.round(((o[k] || 0) + w) * 100) / 100; };
  bump(p.themes, d.vision?.theme, reward); bump(p.scales, d.scale, reward * 0.7); bump(p.arcs, d.vision?.arc, reward * 0.5);
  for (const r of T.ROLE_IDS) if (d.tracks[r].on && d.tracks[r].src.type === 'synth') bump(p.insts, d.tracks[r].src.inst, reward * 0.5);
  return p;
}
export function prefTerm(p, f) {
  let s = 0;
  if (p.n > 0) { const w = Math.min(1, p.n / 10) * 0.12; for (const k of PREF_KEYS) if (p.mean[k] != null) s -= w * Math.abs(f[k] - p.mean[k]) / PREF_KEYS.length * 3; }
  if (p.nn > 0) { const w = Math.min(1, p.nn / 10) * 0.05; for (const k of PREF_KEYS) if (p.neg[k] != null) s -= w * Math.max(0, 0.25 - Math.abs(f[k] - p.neg[k])) * 4 / PREF_KEYS.length; }
  return Math.round(s * 1000) / 1000;
}
const FEAT_WORDS = { dens: ['luftig', 'dicht'], diss: ['eher sauber', 'viel Reibung'], squeak: ['wenig Quietschen', 'viel Quietschen'], motion: ['gerade Töne', 'viel Pitch-Bewegung'], leaps: ['kleine Schritte', 'wilde Sprünge'], space: ['durchgehend', 'viele Pausen'], rep: ['ständig neu', 'hypnotische Wiederholung'] };
const FEAT_MID = { dens: 0.4, diss: 0.25, squeak: 0.15, motion: 0.3, leaps: 0.25, space: 0.35, rep: 0.6 };
export function tasteLines(p) {
  if (!p || p.n + p.nn < 1) return ['Noch nichts gelernt. Bewerte Ergebnisse, merk dir Patterns oder exportiere sie – daraus lerne ich.'];
  const out = [];
  const top = (o) => Object.entries(o || {}).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  const th = top(p.themes).map((id) => themeById(id).name), sc = top(p.scales).map((id) => T.scaleById(id).name);
  if (th.length) out.push('Themen: ' + th.join(', '));
  if (sc.length) out.push('Skalen: ' + sc.join(', '));
  const feats = PREF_KEYS.filter((k) => p.mean[k] != null).map((k) => [k, p.mean[k]]).filter(([k, v]) => Math.abs(v - FEAT_MID[k]) > 0.1);
  if (feats.length) out.push('Du magst: ' + feats.map(([k, v]) => FEAT_WORDS[k][v > FEAT_MID[k] ? 1 : 0]).join(', '));
  const neg = Object.entries(p.themes || {}).filter(([, v]) => v < -0.5).map(([id]) => themeById(id).name);
  if (neg.length) out.push('Eher nicht: ' + neg.join(', '));
  out.push(`Grundlage: ${Math.round(p.n)} positive, ${Math.round(p.nn)} negative Rückmeldungen.`);
  return out;
}

// ---------------------------------------------------------------- Erklären
export function describe(d, c = null) {
  const V = d.vision, plan = d.plan;
  if (!V || !plan) return { title: 'Ohne Konzept', text: 'Dieses Pattern hat noch kein Konzept. Lass mich eins entwickeln oder gib mir eine Richtung.', sections: [] };
  const th = themeById(V.theme), sc = T.scaleById(d.scale), R = T.rng(V.seed + 5);
  const parts = [pick(R, th.lines)];
  const A = d.motif?.A || [];
  const ivs = new Set(); for (let i = 1; i < A.length; i++) ivs.add(Math.abs(A[i].iv - A[i - 1].iv) % 24);
  const sig = [[1, 'kleine Sekunde'], [6, 'Tritonus'], [12, 'Oktavsprung'], [11, 'große Septime'], [13, 'kleine None'], [3, 'kleine Terz'], [7, 'Quinte']].filter(([k]) => ivs.has(k)).map(([, w]) => w).slice(0, 3);
  const lenTxt = V.mlen === 4 ? 'Ein-Schlag' : V.mlen === 8 ? 'Halbtakt' : V.mlen === 16 ? 'Ein-Takt' : V.mlen === 32 ? 'Zwei-Takt' : `${V.mlen}-Sechzehntel`;
  parts.push(`Kern ist ein ${lenTxt}-Motiv aus ${A.length} Tönen in ${sc.name}${sig.length ? ` – gebaut auf ${sig.join(', ')}` : ''}.${V.poly ? ' Das Motiv ist absichtlich nicht durch 4 teilbar: es läuft gegen die Viertel-Kick und landet jedes Mal woanders (Polymetrie).' : ''}`);
  // Abschnitte
  const sections = [];
  let s0 = 0;
  for (let b = 1; b <= plan.length; b++) if (b === plan.length || groupOf(plan[b].role) !== groupOf(plan[s0].role)) { sections.push({ from: s0, to: b - 1, role: groupOf(plan[s0].role) }); s0 = b; }
  const bt = (s) => (s.from === s.to ? `Takt ${s.from + 1}` : `Takt ${s.from + 1}–${s.to + 1}`);
  const arcTxt = sections.map((s) => {
    switch (s.role) {
      case 'aufbau': return `${bt(s)} stellt das Motiv vor und variiert es`;
      case 'break': return `${bt(s)} reißt ein Break auf`;
      case 'eskalation': return `${bt(s)} eskaliert`;
      case 'kontrast': return `${bt(s)} bringt ein Gegenmotiv${V.theme2 ? ` mit ${themeById(V.theme2).name}` : ''}`;
      case 'absturz': return `${bt(s)} stürzt ab`;
      default: return '';
    }
  }).filter(Boolean);
  if (arcTxt.length) parts.push(arcTxt.join(', ') + '.');
  const inter = { durch: 'Die Kick läuft durch, die Melo legt sich drüber.', halb: 'Kick und Melo teilen sich jeden Takt: vorne Kick, hinten Melo.', pingpong: 'Kick und Melo spielen Pingpong.', wechsel: 'Ein Takt gehört der Kick, einer der Melo.', dreieins: 'Drei Takte Kick, dann bekommt die Melo die Bühne.', loecher: 'Die Kick lässt am Taktende Löcher für die Melo.', chaos: 'Die Kick ist selbst Teil des Chaos.', roll: 'Kick durchgehend mit Rolls.' }[V.inter];
  if (inter) parts.push(inter);
  return { title: V.title, theme: th, text: parts.join(' '), sections, score: c?.score };
}
function groupOf(role) { return ['thema', 'wiederholung', 'antwort', 'variation'].includes(role) ? 'aufbau' : role; }

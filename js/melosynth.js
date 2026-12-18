// melosynth.js — Klangerzeuger des Melo-Builders: 142 Instrumente für Hardtekk (Fasching, Rave, Emotional, Stabs, Bass, Arps, Kirmes …).
// Engines: Analog (PolyBLEP, Supersaw, Zustandsvariablen-Filter), FM, gezupfte Saite (Karplus-Strong), Additiv, Formant (Stimmen,
// Kazoo, Tröten), Atem (Flöten). Pro Note: Anschlag, Slide und 9 Tonhöhen-Effekte, dazu eine freie Pitch-Kurve. Danach Verzerrer, Bitcrusher,
// Chorus, Echo, Hall. Gerendert wird als nahtloser Loop: Ausklang, Echo und Hall laufen über das Ende auf den Anfang.
// Dazu die Führungs-Kick aus dem Kick-Builder und der Mix aller Spuren.
import { renderTop, renderBass, mixOne, sanitize as kickSanitize } from './kicksynth.js';

export const RATE = 48000;
const TAU = Math.PI * 2;
const hzOf = (m) => 440 * Math.pow(2, (m - 69) / 12);

export const CATS = [
  ['fasching', 'Fasching: Quietschen & Quäken'], ['rave', 'Hardtekk & Rave'], ['emo', 'Emotional & Flächen'], ['stab', 'Stabs & Akkorde'],
  ['bass', 'Bass'], ['arp', 'Arps & Plucks'], ['retro', 'Synth & Retro'], ['kirmes', 'Kirmes & Blasmusik'], ['inst', 'Instrumente'],
];

// Kurzschreibweisen
const saw = (o = {}) => ({ w: 'saw', ...o }), sqr = (o = {}) => ({ w: 'sqr', ...o }), sin = (o = {}) => ({ w: 'sin', ...o }), tri = (o = {}) => ({ w: 'tri', ...o }), pls = (pw, o = {}) => ({ w: 'pls', pw, ...o });
const AMP = (a, d, s, r) => ({ a, d, s, r });
const LP = (f, q = 0, env = 0, fd = 0.3, fs = 1, o = {}) => ({ type: 'lp', f, q, env, fa: 0.002, fd, fs, key: 0.5, ...o });
const BP = (f, q = 0.5, env = 0, fd = 0.3, fs = 1, o = {}) => ({ type: 'bp', f, q, env, fa: 0.002, fd, fs, key: 0.6, ...o });
const P = (id, cat, name, desc, o) => ({ id, cat, name, desc, eng: 'va', oct: 0, ...o });

/**
 * Presets. oct: Oktave relativ zur geschriebenen Note.
 * Extras: pitch [Halbtöne, s] Anlauf je Ton · flick [Halbtöne, s] Kipper am Tonanfang · siren [Schläge, Halbtöne] Tonhöhen-LFO
 * trill [Hz, Halbtöne] eingebauter Triller · ring [Verhältnis, Anteil] Ringmodulator · noise / nzDec Rauschen (mit Abklingen)
 * chaos [Wahrscheinlichkeit, Halbtöne] zufällige Tonhöhen-Sprünge je 32tel (kaputte Maschine)
 */
export const PRESETS = [
  // ---------------------------------------------------------------- Fasching: Quietschen, Quäken, Knarzen
  P('quaeker', 'fasching', 'Quäker', 'Quäkt von oben in den Ton – wie eine verzerrte Gummiente mit Wut', { eng: 'form', vowel: 'a', osc: [pls(0.15), saw({ d: 25, v: 0.6 })], pitch: [7, 0.035], amp: AMP(0.003, 0.12, 0.7, 0.04), drive: 4, rev: [0.3, 0.08] }),
  P('knarz', 'fasching', 'Knarz-Synth', 'Ringmodulation eine Oktave drunter, Bitcrusher, Biss – knarzt wie eine alte Tür', { osc: [saw({ n: 2, d: 30 }), sqr({ o: -1, v: 0.6 })], filt: LP(1400, 0.7, 1.5, 0.12, 0.4), ring: [0.5, 0.45], crush: 7, drive: 5, amp: AMP(0.002, 0.1, 0.8, 0.04), rev: [0.3, 0.08] }),
  P('cartoon', 'fasching', 'Cartoon-Pfeife', 'Lotterpfeife mit Rutsch-Gleiten – Zeichentrick-Gefühl', { osc: [sin(), tri({ o: 1, v: 0.3 })], vib: [9, 60, 0], pitch: [-12, 0.06], glide: 0.08, amp: AMP(0.002, 0.1, 0.9, 0.05), drive: 1.6, delay: [0.75, 0.25, 0.12], rev: [0.4, 0.1] }),
  P('fiepser', 'fasching', 'Fiepser', 'Kurzer, giftiger Fieps mit Kipper am Anfang', { osc: [pls(0.08)], filt: BP(3000, 0.7, 0.8, 0.08, 0.5), flick: [12, 0.012], amp: AMP(0.001, 0.08, 0.5, 0.03), drive: 2.5, rev: [0.3, 0.08] }),
  P('kaputtorgel', 'fasching', 'Kaputte Orgel', 'Jahrmarkt-Orgel, die leiert, flattert und zerbröselt', { osc: [sqr(), sqr({ o: 1, d: 25, v: 0.5 }), sin({ o: 2, v: 0.3 })], filt: LP(3500, 0.2), vib: [3.2, 45, 0], trem: [11, 0.35], crush: 7, drive: 2, amp: AMP(0.003, 0.1, 1, 0.05), chorus: 0.5, rev: [0.45, 0.12] }),
  P('maschine', 'fasching', 'Durchgedrehte Maschine', 'Springt zufällig um eine Oktave, Ringmod und Crusher – nie vorhersehbar', { osc: [sqr(), saw({ st: 7, v: 0.4 })], filt: BP(1800, 0.6, 1, 0.1, 0.5), chaos: [0.35, 12], ring: [1.5, 0.4], crush: 6, drive: 3, amp: AMP(0.002, 0.1, 0.85, 0.04), rev: [0.3, 0.08] }),
  P('irre', 'fasching', 'Irrer Quietscher', 'Quietscht schräg, zittert und hüpft wild um Quinten', { osc: [pls(0.1), saw({ o: 1, d: 40, v: 0.4 })], filt: BP(2400, 0.75, 1.4, 0.15, 0.5), chaos: [0.25, 7], vib: [8, 80, 0.02], drive: 3, amp: AMP(0.002, 0.1, 0.85, 0.05), rev: [0.35, 0.1] }),
  P('schreihals', 'fasching', 'Schreihals', 'Verzerrte Kreisch-Stimme „aaa“, rutscht von unten rein', { eng: 'form', vowel: 'a', oct: 1, osc: [saw({ n: 3, d: 25 }), sqr({ v: 0.5 })], pitch: [-7, 0.05], drive: 5, crush: 8, amp: AMP(0.004, 0.12, 0.9, 0.05), rev: [0.35, 0.1] }),
  P('mausfiep', 'fasching', 'Maus-Fiep', 'Winzig, hoch, zappelig – fällt in jeden Ton', { oct: 2, osc: [sin(), sqr({ v: 0.15 })], pitch: [9, 0.02], vib: [14, 50, 0], amp: AMP(0.001, 0.06, 0.6, 0.03), delay: [0.5, 0.2, 0.1], rev: [0.3, 0.08] }),
  P('spiralquietsch', 'fasching', 'Spiral-Quietscher', 'Filter und Tonhöhe drehen sich im Kreis', { osc: [pls(0.15), saw({ v: 0.4 })], filt: BP(2000, 0.7, 0, 0.2, 1, { lfo: [0.25, 2] }), siren: [0.5, 5], drive: 2.5, amp: AMP(0.002, 0.1, 0.9, 0.05), rev: [0.35, 0.1] }),
  P('roboquaek', 'fasching', 'Robo-Quäker', 'Metallisches FM-Quäken mit Ringmod und Crusher', { eng: 'fm', fm: [[1, 4, 0.05, 0.4], [0.5, 2, 0.2, 0.3]], ring: [0.75, 0.5], crush: 6, pitch: [4, 0.03], drive: 2, amp: AMP(0.002, 0.1, 0.8, 0.04), rev: [0.3, 0.08] }),
  P('quietsch', 'fasching', 'Quietsch-Lead', 'Schmaler Puls durch Resonanz-Bandpass, rutscht von unten rein', { osc: [pls(0.12), sqr({ o: 1, v: 0.3 })], filt: BP(1700, 0.62, 1.2, 0.2, 0.6), vib: [7, 28, 0.08], pitch: [-3, 0.03], amp: AMP(0.002, 0.15, 0.85, 0.06), drive: 2.2, delay: [0.75, 0.25, 0.12], rev: [0.4, 0.1] }),
  P('sirene', 'fasching', 'Sirenen-Lead', 'Jeder Ton heult von tief hoch und eiert', { osc: [saw({ n: 3, d: 14 }), sqr({ v: 0.5 })], filt: LP(3800, 0.3), pitch: [-12, 0.09], siren: [2, 0.7], amp: AMP(0.004, 0.2, 0.9, 0.08), drive: 2.4, rev: [0.45, 0.12] }),
  P('troete', 'fasching', 'Partytröte', 'Schnarrende Tröte, leicht verbogen', { eng: 'form', vowel: 'e', osc: [pls(0.2), saw({ d: 9, v: 0.7 })], pitch: [-2, 0.04], amp: AMP(0.008, 0.2, 0.9, 0.05), drive: 3.2, rev: [0.35, 0.1] }),
  P('kazoo', 'fasching', 'Kazoo', 'Gesummt durch die Membran – brummig und frech', { eng: 'form', vowel: 'u', osc: [saw(), sqr({ v: 0.3 })], noise: 0.08, vib: [5.5, 20, 0.1], amp: AMP(0.015, 0.1, 1, 0.06), drive: 2.6, rev: [0.35, 0.1] }),
  P('mickey', 'fasching', 'Micky-Stimme', 'Hohe Quietsch-Stimme „iii“ mit Zitter-Vibrato', { eng: 'form', vowel: 'i', oct: 1, osc: [saw({ n: 3, d: 10 })], vib: [7.5, 35, 0.05], pitch: [-2, 0.05], amp: AMP(0.01, 0.15, 0.9, 0.08), rev: [0.45, 0.15] }),
  P('schlumpf', 'fasching', 'Zwerg-Chor', 'Viele kleine hohe Stimmen „aaa“', { eng: 'form', vowel: 'a', oct: 1, osc: [saw({ n: 5, d: 18 })], vib: [6, 25, 0.1], amp: AMP(0.02, 0.2, 0.9, 0.12), chorus: 0.5, rev: [0.5, 0.18] }),
  P('akkordeon', 'kirmes', 'Akkordeon', 'Musette: zwei schwebende Stimmzungen', { osc: [pls(0.35, { d: -13 }), pls(0.35, { d: 13 }), pls(0.4, { o: -1, v: 0.45 })], filt: LP(2600, 0.12, 0.4, 0.3, 0.8), amp: AMP(0.025, 0.1, 1, 0.08), rev: [0.35, 0.1] }),
  P('kirmesorgel', 'kirmes', 'Kirmes-Orgel', 'Jahrmarkt-Orgel mit Flatter-Tremolo', { osc: [sqr(), sqr({ o: 1, d: 6, v: 0.5 }), sin({ o: 2, v: 0.25 })], filt: LP(4200, 0.1), trem: [7, 0.22], click: 0.15, amp: AMP(0.003, 0.1, 1, 0.05), chorus: 0.45, rev: [0.4, 0.12] }),
  P('drehorgel', 'kirmes', 'Drehorgel', 'Pfeifen mit leiernder Tonhöhe', { eng: 'add', parts: [[1, 1, 0], [2, 0.55, 0], [3, 0.3, 0], [4, 0.18, 0], [5, 0.08, 0]], vib: [4.5, 14, 0], trem: [4.5, 0.15], noise: 0.02, amp: AMP(0.02, 0.1, 1, 0.06), chorus: 0.3, rev: [0.45, 0.15] }),
  P('schalmei', 'kirmes', 'Schalmei', 'Näselndes Doppelrohr – wie im Spielmannszug', { eng: 'form', vowel: 'e', osc: [sqr(), saw({ o: 1, v: 0.4 })], vib: [5.5, 12, 0.2], amp: AMP(0.02, 0.1, 1, 0.06), drive: 2, rev: [0.45, 0.14] }),
  P('blaskap', 'kirmes', 'Blaskapelle', 'Helle Trompete, öffnet beim Anblasen', { osc: [saw(), saw({ d: 6, v: 0.6 }), sqr({ v: 0.25 })], filt: { type: 'lp', f: 900, q: 0.18, env: 2.4, fa: 0.03, fd: 0.25, fs: 0.75, key: 0.6 }, vib: [5.5, 12, 0.3], pitch: [-1, 0.03], amp: AMP(0.02, 0.2, 0.9, 0.08), rev: [0.45, 0.14] }),
  P('posaune', 'kirmes', 'Posaune', 'Tiefes Blech mit Zug-Glissando', { oct: -1, osc: [saw(), saw({ d: -5, v: 0.6 })], filt: { type: 'lp', f: 600, q: 0.15, env: 2, fa: 0.04, fd: 0.3, fs: 0.7, key: 0.5 }, glide: 0.09, pitch: [-1.5, 0.05], vib: [5, 10, 0.35], amp: AMP(0.03, 0.2, 0.9, 0.1), rev: [0.45, 0.14] }),
  P('fanfare', 'kirmes', 'Fanfare', 'Strahlendes Blech-Ensemble', { osc: [saw({ n: 3, d: 10 }), saw({ o: -1, v: 0.4 })], filt: { type: 'lp', f: 1300, q: 0.12, env: 2.2, fa: 0.025, fd: 0.3, fs: 0.75, key: 0.5 }, vib: [5.5, 10, 0.3], amp: AMP(0.015, 0.2, 0.9, 0.1), chorus: 0.3, rev: [0.55, 0.18] }),
  P('tuba', 'kirmes', 'Tuba', 'Humpta-Bass aus dem Festzelt', { osc: [saw(), sin({ v: 0.8 })], filt: { type: 'lp', f: 380, q: 0.1, env: 1.6, fa: 0.02, fd: 0.15, fs: 0.4, key: 0.6 }, amp: AMP(0.012, 0.25, 0.6, 0.06), drive: 1.3 }),
  P('blechstab', 'kirmes', 'Blech-Stab', 'Kurzer Bläser-Akkordstoß', { osc: [saw({ n: 3, d: 9 }), sqr({ v: 0.3 })], filt: { type: 'lp', f: 900, q: 0.15, env: 2.5, fa: 0.012, fd: 0.12, fs: 0.3, key: 0.5 }, amp: AMP(0.008, 0.2, 0.3, 0.06), rev: [0.5, 0.15] }),
  P('fahrradhupe', 'fasching', 'Fahrrad-Hupe', 'Quietsch-Ballhupe: tröt!', { eng: 'form', vowel: 'a', osc: [sqr({ d: -25 }), sqr({ d: 25 })], pitch: [3, 0.03], amp: AMP(0.004, 0.25, 0.5, 0.05), drive: 3.5, rev: [0.3, 0.08] }),
  P('clownhupe', 'fasching', 'Clown-Hupe', 'Schräger Zweiklang-Honk', { eng: 'form', vowel: 'o', osc: [sqr(), sqr({ st: 3, d: 12, v: 0.8 })], pitch: [-1, 0.02], amp: AMP(0.004, 0.2, 0.6, 0.05), drive: 4, rev: [0.3, 0.08] }),
  P('jodler', 'fasching', 'Jodel-Lead', 'Kippt am Tonanfang in die Kopfstimme', { eng: 'form', vowel: 'o', osc: [saw({ n: 2, d: 8 })], flick: [12, 0.045], vib: [5.5, 20, 0.15], amp: AMP(0.01, 0.15, 0.9, 0.08), rev: [0.45, 0.14] }),
  P('quietscheente', 'fasching', 'Quietsche-Ente', 'Gummitier: kurzer hoher Quietscher', { oct: 1, osc: [sqr(), sin({ o: 1, v: 0.3 })], filt: BP(2400, 0.7, 1, 0.08, 0.4), pitch: [5, 0.03], amp: AMP(0.003, 0.18, 0.4, 0.05), drive: 1.8, rev: [0.3, 0.1] }),
  P('trillerpfeife', 'fasching', 'Trillerpfeife', 'Schrille Pfeife, trillert von selbst', { oct: 1, osc: [sin()], noise: 0.06, trill: [22, 1], amp: AMP(0.005, 0.1, 1, 0.04), rev: [0.4, 0.12] }),
  P('luftballon', 'fasching', 'Luftballon', 'Quietscht hoch und zappelt', { eng: 'form', vowel: 'i', oct: 1, osc: [sqr(), saw({ v: 0.5 })], pitch: [-7, 0.08], vib: [9, 55, 0.03], amp: AMP(0.006, 0.2, 0.8, 0.06), drive: 2, rev: [0.35, 0.1] }),
  P('gummilead', 'fasching', 'Gummi-Lead', 'Wabbelt im Filter wie Gummi', { osc: [saw(), sqr({ d: 8, v: 0.6 })], filt: LP(700, 0.55, 0, 0.3, 1, { lfo: [0.25, 2.2] }), pitch: [-3, 0.05], glide: 0.05, amp: AMP(0.003, 0.2, 0.9, 0.06), drive: 2, rev: [0.35, 0.1] }),
  P('gummibass', 'fasching', 'Gummi-Bass', 'Hüpfender Bass, plumpst in den Ton', { osc: [sqr(), sin({ o: -1, v: 0.7 })], filt: LP(450, 0.35, 2, 0.12, 0.3), pitch: [7, 0.04], amp: AMP(0.002, 0.25, 0.5, 0.05), drive: 1.6 }),
  P('kirmeschip', 'fasching', 'Kirmes-Chip', 'Spielautomat: Puls mit Oktav-Flackern', { oct: 1, osc: [pls(0.25)], flick: [12, 0.025], vib: [6, 20, 0.15], amp: AMP(0.001, 0.05, 1, 0.02), crush: 5, delay: [0.75, 0.3, 0.12] }),
  P('glockenspiel', 'kirmes', 'Glockenspiel', 'Helle Metallplättchen wie beim Umzug', { eng: 'add', oct: 1, parts: [[1, 1, 1.2], [2.76, 0.45, 0.25], [5.4, 0.25, 0.1], [8.9, 0.1, 0.05]], click: 0.12, amp: AMP(0.001, 1.6, 0, 0.3), rev: [0.5, 0.2] }),
  P('mundharmonika', 'kirmes', 'Mundharmonika', 'Durchschlagzunge, rau und nasal', { eng: 'form', vowel: 'i', osc: [sqr({ d: -8 }), sqr({ d: 8 }), saw({ v: 0.4 })], vib: [5, 15, 0.3], amp: AMP(0.03, 0.1, 1, 0.06), drive: 1.6, rev: [0.4, 0.12] }),

  // ---------------------------------------------------------------- Hardtekk & Rave
  P('hardlead', 'rave', 'Hardtekk-Lead', 'Breite Supersaw, angezerrt', { osc: [saw({ n: 7, d: 28 })], filt: LP(5200, 0.15, 1, 0.25, 0.6), amp: AMP(0.002, 0.2, 0.85, 0.08), drive: 2.5, delay: [0.75, 0.3, 0.14], rev: [0.5, 0.14] }),
  P('hardbreit', 'rave', 'Breit-Lead', 'Supersaw plus Unteroktave – volle Breite', { osc: [saw({ n: 9, d: 40 }), saw({ o: -1, n: 3, d: 18, v: 0.5 })], filt: LP(6000, 0.1, 0.7, 0.3, 0.7), amp: AMP(0.004, 0.25, 0.9, 0.12), chorus: 0.3, drive: 1.8, delay: [0.75, 0.28, 0.12], rev: [0.65, 0.2] }),
  P('hoover', 'rave', 'Hoover', 'Jaulende Pulswellen, rutscht von oben in den Ton', { osc: [pls(0.25, { n: 5, d: 38 }), pls(0.6, { o: -1, v: 0.6 })], pwm: [0.6, 0.18], pitch: [-4, 0.07], glide: 0.09, filt: LP(3200, 0.1), amp: AMP(0.01, 0.2, 0.9, 0.12), chorus: 0.6, drive: 1.6, rev: [0.5, 0.12] }),
  P('hooverhoch', 'rave', 'Hoover hoch', 'Schneidender, heller Hoover', { oct: 1, osc: [pls(0.2, { n: 5, d: 30 })], pwm: [0.9, 0.2], pitch: [-5, 0.06], glide: 0.07, filt: LP(5000, 0.2), amp: AMP(0.006, 0.2, 0.9, 0.1), chorus: 0.5, drive: 2.2, rev: [0.45, 0.12] }),
  P('screech', 'rave', 'Kreisch-Lead', 'Bandpass-Kreischen mit Biss', { osc: [saw(), sqr({ d: 11, v: 0.7 })], filt: BP(1400, 0.75, 1.5, 0.25, 0.5), vib: [6.5, 25, 0.12], amp: AMP(0.002, 0.2, 0.9, 0.06), drive: 5, rev: [0.4, 0.1] }),
  P('kreischer', 'rave', 'Schreier', 'Kreischendes Rechteck mit viel Resonanz', { osc: [sqr(), saw({ d: 9, v: 0.6 })], filt: LP(1600, 0.9, 2, 0.4, 0.5), amp: AMP(0.003, 0.2, 0.9, 0.08), vib: [6, 22, 0.2], drive: 4, rev: [0.4, 0.1] }),
  P('terror', 'rave', 'Terror-Lead', 'Rasend schnelles Vibrato, zerbröselt', { osc: [saw({ n: 3, d: 20 }), sqr({ v: 0.6 })], filt: LP(5000, 0.3), vib: [11, 45, 0.02], amp: AMP(0.002, 0.1, 1, 0.04), drive: 6, crush: 7, rev: [0.3, 0.08] }),
  P('laser', 'rave', 'Laser-Lead', 'Jeder Ton schießt von oben herab', { oct: 1, osc: [sin(), tri({ o: 1, v: 0.3 })], pitch: [24, 0.05], amp: AMP(0.001, 0.25, 0.4, 0.1), delay: [0.5, 0.4, 0.22], rev: [0.4, 0.12] }),
  P('gabba', 'rave', 'Gabba-Lead', 'Brutal verzerrt, rau', { osc: [saw({ n: 3, d: 15 }), sqr({ v: 0.6 })], filt: LP(4200, 0.2), amp: AMP(0.002, 0.1, 1, 0.05), drive: 9, rev: [0.3, 0.08] }),
  P('tekkpfeife', 'rave', 'Tekk-Pfeife', 'Hohe Pfeife mit Vibrato', { oct: 1, osc: [sin()], noise: 0.04, vib: [6, 40, 0.1], glide: 0.03, amp: AMP(0.01, 0.1, 1, 0.08), rev: [0.45, 0.2] }),
  P('acid', 'rave', 'Acid-Linie', 'Quietschender Resonanzfilter mit Slides', { osc: [saw()], filt: LP(280, 0.86, 3.6, 0.22, 0.12), amp: AMP(0.002, 0.1, 1, 0.02), glide: 0.06, drive: 2.2, delay: [0.75, 0.35, 0.18] }),
  P('acidquietsch', 'rave', 'Acid-Quietscher', 'Rechteck-Acid, Resonanz bis kurz vorm Pfeifen', { osc: [sqr()], filt: LP(420, 0.92, 4, 0.16, 0.15), amp: AMP(0.002, 0.1, 1, 0.02), glide: 0.05, drive: 3, delay: [0.75, 0.3, 0.15] }),
  P('pulslead', 'rave', 'Puls-Lead', 'Treibender Puls mit Pulsbreiten-Wabern', { osc: [pls(0.3, { n: 3, d: 14 })], pwm: [1.2, 0.15], filt: LP(3600, 0.25, 0.8, 0.2, 0.6), amp: AMP(0.002, 0.15, 0.9, 0.05), drive: 2, delay: [0.75, 0.25, 0.12], rev: [0.35, 0.1] }),
  P('rasierer', 'rave', 'Rasierer', 'Hauchdünner Puls, surrt und sägt', { osc: [pls(0.06), pls(0.08, { d: 12, v: 0.7 })], filt: LP(6000, 0.2), amp: AMP(0.002, 0.1, 1, 0.04), drive: 3.5, rev: [0.3, 0.08] }),
  P('kettensaege', 'rave', 'Kettensäge', 'Zerrender Sägezahn-Klotz', { osc: [saw({ n: 3, d: 25 }), saw({ o: -1, v: 0.7 })], filt: LP(2600, 0.35, 1, 0.2, 0.6), amp: AMP(0.002, 0.1, 1, 0.04), drive: 12, rev: [0.25, 0.06] }),
  P('alarm', 'rave', 'Alarm', 'Heulendes Rechteck – Achtung, Rave!', { osc: [sqr(), sqr({ d: 15, v: 0.6 })], siren: [0.5, 1.2], filt: LP(3000, 0.4), amp: AMP(0.003, 0.1, 1, 0.05), drive: 3, rev: [0.4, 0.1] }),
  P('dudel', 'rave', 'Dudel-Lead', 'Hohes Rechteck, schnelles Zittern', { oct: 1, osc: [sqr(), tri({ v: 0.4 })], vib: [8.5, 30, 0.04], filt: LP(4500, 0.2), amp: AMP(0.002, 0.1, 1, 0.04), drive: 1.6, delay: [0.75, 0.28, 0.14] }),
  P('fmhammer', 'rave', 'FM-Hammer', 'Metallisch harte FM-Attacke', { eng: 'fm', fm: [[1, 3.5, 0.12, 0.35], [3, 1.2, 0.05, 0.1]], amp: AMP(0.001, 0.25, 0.7, 0.05), drive: 3, rev: [0.35, 0.1] }),
  P('rave91', 'rave', 'Rave-Orgel', 'Kantige Orgel-Hookline wie in frühen Rave-Tagen', { eng: 'add', parts: [[1, 1, 0.4], [2, 0.8, 0.3], [3, 0.6, 0.25], [4, 0.5, 0.2], [6, 0.35, 0.15], [8, 0.3, 0.1]], click: 0.25, amp: AMP(0.001, 0.3, 0.3, 0.06), drive: 2, rev: [0.45, 0.15] }),
  P('tiefhoover', 'rave', 'Tief-Hoover', 'Dunkler, mächtiger Hoover eine Oktave tiefer', { oct: -1, osc: [pls(0.3, { n: 5, d: 40 }), saw({ o: -1, v: 0.5 })], pwm: [0.5, 0.2], pitch: [-4, 0.08], glide: 0.1, filt: LP(2200, 0.15), amp: AMP(0.01, 0.2, 0.9, 0.12), chorus: 0.5, drive: 2, rev: [0.5, 0.12] }),

  // ---------------------------------------------------------------- Emotional & Flächen
  P('emopluck', 'emo', 'Gänsehaut-Pluck', 'Weicher Supersaw-Pluck mit Echo und Hall', { osc: [saw({ n: 5, d: 22 })], filt: LP(700, 0.15, 3.8, 0.2, 0.05), amp: AMP(0.002, 0.45, 0.05, 0.2), delay: [0.75, 0.4, 0.24], rev: [0.7, 0.25] }),
  P('tranceled', 'emo', 'Trance-Lead', 'Sanfte Supersaw mit langem Echo', { osc: [saw({ n: 7, d: 24 })], filt: LP(3400, 0.1, 0.8, 0.3, 0.7), amp: AMP(0.01, 0.3, 0.8, 0.2), chorus: 0.3, delay: [0.75, 0.38, 0.2], rev: [0.7, 0.25] }),
  P('traenen', 'emo', 'Tränen-Lead', 'Dreieck mit spät einsetzendem Vibrato', { osc: [tri(), sin({ o: 1, v: 0.12 })], vib: [5, 22, 0.35], glide: 0.05, amp: AMP(0.02, 0.2, 0.9, 0.25), delay: [0.75, 0.3, 0.16], rev: [0.65, 0.25] }),
  P('sehnsucht', 'emo', 'Sehnsuchts-Lead', 'Warmer Säge-Lead, gleitet weich', { osc: [saw({ d: -6 }), saw({ d: 6 })], filt: LP(1800, 0.2, 0.6, 0.4, 0.7), vib: [5, 15, 0.3], glide: 0.07, amp: AMP(0.015, 0.25, 0.9, 0.2), chorus: 0.3, delay: [0.75, 0.3, 0.15], rev: [0.6, 0.22] }),
  P('streicher', 'emo', 'Streicher', 'Weiche Streicherfläche', { osc: [saw({ n: 5, d: 16 })], filt: LP(3200, 0.05), vib: [5, 10, 0.3], amp: AMP(0.22, 0.3, 0.9, 0.45), chorus: 0.4, rev: [0.75, 0.35] }),
  P('warmpad', 'emo', 'Warme Fläche', 'Dunkel und breit', { osc: [saw({ d: -7 }), tri({ d: 7 }), sin({ o: -1, v: 0.4 })], filt: LP(1100, 0.15), amp: AMP(0.35, 0.4, 0.9, 0.7), chorus: 0.6, rev: [0.8, 0.4] }),
  P('glaspad', 'emo', 'Glas-Fläche', 'Gläsern schimmernd', { eng: 'fm', oct: 1, fm: [[2, 1.2, 0, 1]], amp: AMP(0.25, 0.5, 0.85, 0.8), chorus: 0.5, rev: [0.85, 0.4] }),
  P('aether', 'emo', 'Äther-Fläche', 'Schwebend, hell, sehr weit', { osc: [saw({ n: 7, d: 35 }), sin({ o: 1, v: 0.3 })], filt: LP(2400, 0.1, 0, 0.3, 1, { lfo: [8, 0.8] }), amp: AMP(0.5, 0.5, 0.9, 1), chorus: 0.6, rev: [0.9, 0.45] }),
  P('dunkelpad', 'emo', 'Dunkle Fläche', 'Tief, bedrohlich, langsam atmend', { oct: -1, osc: [saw({ n: 3, d: 18 }), sqr({ o: -1, v: 0.4 })], filt: LP(600, 0.3, 0, 0.3, 1, { lfo: [4, 1] }), amp: AMP(0.4, 0.5, 0.9, 0.8), chorus: 0.4, rev: [0.85, 0.35] }),
  P('choraah', 'emo', 'Chor „Aah“', 'Offener Chor-Vokal', { eng: 'form', vowel: 'a', osc: [saw({ n: 3, d: 12 })], vib: [5, 14, 0.25], amp: AMP(0.15, 0.3, 0.9, 0.4), rev: [0.75, 0.35] }),
  P('chorooh', 'emo', 'Chor „Ooh“', 'Runder, dunkler Chor', { eng: 'form', vowel: 'o', osc: [saw({ n: 3, d: 12 })], vib: [5, 14, 0.25], amp: AMP(0.18, 0.3, 0.9, 0.45), rev: [0.75, 0.38] }),
  P('engel', 'emo', 'Engelschor', 'Hohe, helle Stimmen in viel Hall', { eng: 'form', vowel: 'a', oct: 1, osc: [saw({ n: 5, d: 15 })], vib: [5.5, 12, 0.3], amp: AMP(0.12, 0.3, 0.9, 0.5), chorus: 0.4, rev: [0.9, 0.45] }),
  P('hymnenwand', 'emo', 'Hymnen-Wand', 'Riesig breit, Hall und Chorus', { osc: [saw({ n: 7, d: 45 }), saw({ o: -1, n: 3, d: 20, v: 0.5 })], filt: LP(8000, 0.05), amp: AMP(0.01, 0.3, 0.9, 0.25), chorus: 0.5, rev: [0.8, 0.3] }),

  // ---------------------------------------------------------------- Stabs & Akkorde
  P('ravestab', 'stab', 'Rave-Stab', 'Kurzer Stab mit Quinte und Oktave', { osc: [saw(), saw({ st: 7, v: 0.7 }), saw({ o: 1, v: 0.6 })], filt: LP(700, 0.25, 4, 0.18, 0), amp: AMP(0.002, 0.28, 0, 0.1), rev: [0.6, 0.22], drive: 1.4 }),
  P('ravestabdreck', 'stab', 'Dreck-Stab', 'Zerrender Rave-Stab, schmutzig und laut', { osc: [saw({ n: 3, d: 18 }), sqr({ o: -1, v: 0.5 })], filt: LP(900, 0.35, 3.5, 0.15, 0.1), amp: AMP(0.002, 0.22, 0.1, 0.06), drive: 6, rev: [0.45, 0.12] }),
  P('supersawstab', 'stab', 'Supersaw-Stab', 'Breiter Akkord-Stoß, öffnet hell', { osc: [saw({ n: 7, d: 30 })], filt: LP(900, 0.15, 3.5, 0.22, 0.15), amp: AMP(0.002, 0.3, 0.15, 0.12), chorus: 0.3, drive: 1.5, rev: [0.6, 0.2] }),
  P('detunestab', 'stab', 'Schwebe-Stab', 'Verstimmte Sägen, düster schwebend', { osc: [saw({ d: -22 }), saw({ d: 22 }), saw({ st: -12, v: 0.5 })], filt: LP(1200, 0.3, 2.5, 0.2, 0.2), amp: AMP(0.002, 0.25, 0.2, 0.08), drive: 2.4, rev: [0.5, 0.15] }),
  P('hooverstab', 'stab', 'Hoover-Stab', 'Kurz angerissener Hoover', { osc: [pls(0.25, { n: 5, d: 35 })], pwm: [0.8, 0.2], pitch: [-5, 0.05], filt: LP(2800, 0.15), amp: AMP(0.004, 0.25, 0.3, 0.1), chorus: 0.5, drive: 1.8, rev: [0.5, 0.14] }),
  P('orgelstab', 'stab', 'Orgel-Stab', 'Perkussive House-Orgel', { eng: 'add', parts: [[1, 1, 0.5], [2, 0.8, 0.4], [3, 0.5, 0.3], [4, 0.6, 0.25], [6, 0.3, 0.2], [8, 0.3, 0.15]], click: 0.2, amp: AMP(0.001, 0.35, 0.25, 0.08), rev: [0.45, 0.2] }),
  P('synthstab', 'stab', 'Synth-Stab', 'Klassischer kurzer Synth-Akkord', { osc: [saw(), sqr({ d: 7, v: 0.6 })], filt: LP(1100, 0.3, 2.5, 0.12, 0.1), amp: AMP(0.002, 0.2, 0.1, 0.06), rev: [0.45, 0.15] }),
  P('orchesterhit', 'stab', 'Orchester-Schlag', 'Tutti-Schlag mit Blech und Pauke', { osc: [saw({ n: 5, d: 15 }), sqr({ o: -1, v: 0.5 })], noise: 0.5, nzDec: 0.05, filt: { type: 'lp', f: 2600, q: 0.1, env: 1.2, fa: 0.002, fd: 0.15, fs: 0.3, key: 0.4 }, amp: AMP(0.002, 0.3, 0, 0.15), rev: [0.75, 0.3] }),
  P('chorstab', 'stab', 'Chor-Stab', 'Kurzer „Hah!“-Chorschlag', { eng: 'form', vowel: 'a', osc: [saw({ n: 5, d: 15 })], noise: 0.15, nzDec: 0.03, amp: AMP(0.003, 0.25, 0.1, 0.12), rev: [0.65, 0.25] }),
  P('pianostab', 'stab', 'Rave-Piano', 'Helles Akkord-Piano, kurz angeschlagen', { eng: 'add', parts: [[1, 1, 0.6], [2, 0.65, 0.4], [3, 0.4, 0.25], [4, 0.3, 0.18], [5, 0.2, 0.12], [6, 0.12, 0.1]], stretch: 0.0004, click: 0.3, amp: AMP(0.001, 1, 0, 0.15), rev: [0.5, 0.18] }),
  P('fallstab', 'stab', 'Absturz-Stab', 'Stab, der nach unten wegkippt', { osc: [saw({ n: 3, d: 15 }), saw({ o: 1, v: 0.4 })], filt: LP(1500, 0.25, 2.5, 0.15, 0.2), pitch: [3, 0.02], amp: AMP(0.002, 0.25, 0.1, 0.08), drive: 2, rev: [0.5, 0.15] }),
  P('padstab', 'stab', 'Weich-Stab', 'Gedämpfter, runder Akkord', { osc: [saw({ n: 3, d: 12 }), tri({ v: 0.6 })], filt: LP(700, 0.1, 1.5, 0.3, 0.3), amp: AMP(0.008, 0.4, 0.2, 0.2), chorus: 0.4, rev: [0.65, 0.25] }),

  // ---------------------------------------------------------------- Bass
  P('knarzbass', 'bass', 'Knarz-Bass', 'Dreckig, knarzend, Ringmod eine Oktave drunter – für Fasching-Gerase', { osc: [saw({ n: 2, d: 20 }), sqr({ o: -1, v: 0.5 })], filt: LP(500, 0.6, 2, 0.08, 0.3), ring: [0.5, 0.3], crush: 8, drive: 5, amp: AMP(0.002, 0.08, 0.6, 0.03) }),
  P('hackbass', 'bass', 'Hack-Bass', 'Kurz und hart gehackt – jedes 16tel ein Schlag', { osc: [sqr(), saw({ d: 12 })], filt: LP(800, 0.5, 2.5, 0.05, 0.2), amp: AMP(0.001, 0.06, 0.3, 0.02), drive: 4 }),
  P('rasebass', 'bass', 'Rase-Bass', 'Schneller, aggressiver Saw-Bass mit Filter-Klatsch', { osc: [saw({ n: 3, d: 15 })], filt: LP(700, 0.4, 1.8, 0.1, 0.4), amp: AMP(0.001, 0.07, 0.5, 0.02), drive: 3.5 }),
  P('offbeatbass', 'bass', 'Offbeat-Bass', 'Der klassische Tekk-Bass zwischen den Kicks', { osc: [saw(), sqr({ d: 6, v: 0.6 }), sin({ o: -1, v: 0.5 })], filt: LP(420, 0.3, 2.2, 0.1, 0.25), amp: AMP(0.002, 0.18, 0.5, 0.04), drive: 2 }),
  P('tekkbass', 'bass', 'Tekk-Bass', 'Verzerrter, knurrender Bass', { osc: [saw({ n: 2, d: 10 }), sqr({ v: 0.6 })], filt: LP(600, 0.4, 2, 0.12, 0.3), amp: AMP(0.002, 0.15, 0.6, 0.04), drive: 5 }),
  P('rollingbass', 'bass', 'Roll-Bass', 'Kurze Rolle für 16tel-Bässe', { osc: [saw(), sin({ v: 0.7 })], filt: LP(350, 0.35, 2.5, 0.06, 0.1), amp: AMP(0.001, 0.08, 0.3, 0.02), drive: 2.5 }),
  P('brummbass', 'bass', 'Brumm-Bass', 'Schwebender, dreckiger Reese', { osc: [saw({ d: -20 }), saw({ d: 20 }), sqr({ o: -1, v: 0.4 })], filt: LP(700, 0.3), amp: AMP(0.003, 0.1, 1, 0.04), drive: 4 }),
  P('sub', 'bass', 'Sub-Bass', 'Reiner, tiefer Sinus', { osc: [sin(), tri({ v: 0.12 })], amp: AMP(0.004, 0.1, 1, 0.05) }),
  P('reese', 'bass', 'Reese-Bass', 'Zwei schwebende Sägezähne', { osc: [saw({ d: -18 }), saw({ d: 18 }), sin({ v: 0.5 })], filt: LP(900, 0.2), amp: AMP(0.004, 0.1, 1, 0.06), drive: 1.4 }),
  P('acidbass', 'bass', 'Acid-Bass', 'Tiefer Acid mit Slides', { osc: [saw()], filt: LP(180, 0.82, 3.3, 0.2, 0.15), amp: AMP(0.002, 0.1, 1, 0.02), glide: 0.06, drive: 2 }),
  P('wobble', 'bass', 'Wobble-Bass', 'Filter wummert im Achtel-Takt', { osc: [saw(), sqr({ d: 6, v: 0.7 })], filt: LP(260, 0.6, 0, 0.3, 1, { lfo: [0.5, 3.2] }), amp: AMP(0.004, 0.1, 1, 0.05), drive: 2.2 }),
  P('zupfbass', 'bass', 'Zupf-Bass', 'Kurz, knackig, Filter schließt schnell', { osc: [saw(), sin({ v: 0.6 })], filt: LP(200, 0.3, 3, 0.12, 0.15), amp: AMP(0.001, 0.3, 0.3, 0.06) }),
  P('synthbass', 'bass', 'Synth-Bass', 'Rechteck mit Sub-Oktave', { osc: [sqr(), sin({ o: -1, v: 0.6 })], filt: LP(700, 0.4, 1.5, 0.15, 0.5), amp: AMP(0.002, 0.2, 0.9, 0.05), drive: 1.3 }),
  P('fmbass', 'bass', 'FM-Bass', 'Knackiger, metallischer FM-Bass', { eng: 'fm', fm: [[1, 2.5, 0.08, 0.2]], amp: AMP(0.001, 0.2, 0.6, 0.04), drive: 2 }),
  P('hardbass', 'bass', 'Hart-Bass', 'Rechteck bis zum Anschlag verzerrt', { osc: [sqr(), sqr({ d: 9, v: 0.6 })], filt: LP(900, 0.25, 1.5, 0.1, 0.4), amp: AMP(0.002, 0.12, 0.7, 0.04), drive: 8 }),
  P('hupbass', 'bass', 'Hüpf-Bass', 'Bass mit Oktav-Kipper am Anfang', { osc: [saw(), sin({ v: 0.7 })], filt: LP(500, 0.35, 2, 0.1, 0.3), flick: [12, 0.03], amp: AMP(0.002, 0.15, 0.6, 0.04), drive: 2.5 }),

  // ---------------------------------------------------------------- Arps & Plucks
  P('arpchip', 'arp', 'Chip-Arp', 'Spielkonsolen-Puls, kurz und hell', { osc: [pls(0.125)], amp: AMP(0.001, 0.12, 0.2, 0.02), crush: 6, delay: [0.75, 0.3, 0.12] }),
  P('arppluck', 'arp', 'Supersaw-Arp', 'Kurze Supersaw-Tupfer mit Echo', { osc: [saw({ n: 5, d: 20 })], filt: LP(600, 0.2, 4.2, 0.1, 0), amp: AMP(0.001, 0.2, 0, 0.1), delay: [0.75, 0.38, 0.22], rev: [0.5, 0.18] }),
  P('arpglas', 'arp', 'Glas-Arp', 'Gläserne FM-Tropfen', { eng: 'fm', fm: [[3.5, 1.6, 0.15, 0], [1, 0.4, 0.3, 0]], amp: AMP(0.001, 0.6, 0, 0.3), delay: [0.75, 0.35, 0.2], rev: [0.65, 0.28] }),
  P('arpsaw', 'arp', 'Säge-Arp', 'Rauer Säge-Arp mit Filterbiss', { osc: [saw(), saw({ d: 9, v: 0.7 })], filt: LP(800, 0.4, 3, 0.08, 0.1), amp: AMP(0.001, 0.12, 0.2, 0.03), drive: 1.8, delay: [0.75, 0.25, 0.12] }),
  P('tekkpluck', 'arp', 'Tekk-Pluck', 'Kurzer Supersaw-Pluck mit Echo', { osc: [saw({ n: 5, d: 20 })], filt: LP(420, 0.2, 5, 0.12, 0), amp: AMP(0.001, 0.25, 0, 0.12), delay: [0.75, 0.42, 0.25], rev: [0.5, 0.18] }),
  P('synthpluck', 'arp', 'Synth-Pluck', 'Zupfender Synth mit Echo', { osc: [saw(), saw({ d: 7 })], filt: LP(500, 0.25, 4.5, 0.1, 0), amp: AMP(0.001, 0.35, 0, 0.15), delay: [0.75, 0.35, 0.22], rev: [0.5, 0.18] }),
  P('blubber', 'arp', 'Blubber-Arp', 'Resonanz-Blubbern wie Blasen', { osc: [saw()], filt: BP(500, 0.8, 3, 0.07, 0), amp: AMP(0.001, 0.12, 0.1, 0.03), delay: [0.5, 0.3, 0.15] }),
  P('laserarp', 'arp', 'Laser-Arp', 'Mini-Laserschüsse', { osc: [sqr(), sin({ o: 1, v: 0.4 })], pitch: [12, 0.025], amp: AMP(0.001, 0.1, 0.1, 0.03), delay: [0.75, 0.3, 0.15] }),
  P('glockenarp', 'arp', 'Glocken-Arp', 'Kleine Glöckchen', { eng: 'fm', oct: 1, fm: [[3.5, 2, 0.4, 0.05]], amp: AMP(0.001, 1, 0, 0.4), delay: [0.75, 0.3, 0.15], rev: [0.6, 0.25] }),
  P('harfenarp', 'arp', 'Harfen-Arp', 'Gezupfte Saiten, weich', { eng: 'ks', ks: [2.5, 0.35], amp: AMP(0.001, 3, 0, 0.3), rev: [0.65, 0.28] }),
  P('kalimba', 'arp', 'Kalimba', 'Daumenklavier, holzig-hell', { eng: 'add', parts: [[1, 1, 1.0], [5.4, 0.35, 0.07], [9.1, 0.1, 0.03]], click: 0.12, amp: AMP(0.001, 1.5, 0, 0.15), rev: [0.45, 0.2] }),
  P('spieluhr', 'arp', 'Spieluhr', 'Zarte, hohe Kämme', { eng: 'add', oct: 1, parts: [[1, 1, 1.2], [3, 0.3, 0.3], [5.2, 0.15, 0.15]], click: 0.08, amp: AMP(0.001, 2, 0, 0.5), rev: [0.65, 0.35] }),

  // ---------------------------------------------------------------- Synth & Retro
  P('sinus', 'retro', 'Sinus-Lead', 'Rund und weich, leichtes Vibrato', { osc: [sin()], vib: [5.5, 18, 0.25], glide: 0.04, amp: AMP(0.008, 0.1, 1, 0.1), rev: [0.4, 0.18] }),
  P('square', 'retro', 'Rechteck-Lead', 'Hohl und klar', { osc: [sqr()], filt: LP(3500, 0.15), glide: 0.03, amp: AMP(0.004, 0.1, 1, 0.06), rev: [0.35, 0.12] }),
  P('bit8', 'retro', '8-Bit', 'Schmaler Puls wie alte Spielkonsolen', { osc: [pls(0.125)], vib: [6, 25, 0.15], amp: AMP(0.001, 0.05, 1, 0.01), crush: 6 }),
  P('chiptri', 'retro', 'Chip-Dreieck', 'Dreieck wie aus dem Handheld', { osc: [tri()], amp: AMP(0.001, 0.05, 1, 0.01), crush: 4 }),
  P('retro', 'retro', 'Retro-Lead', 'Pulsbreiten-Modulation, Echo', { osc: [pls(0.35)], pwm: [0.8, 0.15], filt: LP(2600, 0.3), vib: [5, 15, 0.3], amp: AMP(0.005, 0.2, 0.85, 0.1), delay: [0.75, 0.3, 0.2] }),
  P('fett', 'retro', 'Fett-Lead', 'Zwei verstimmte Sägezähne plus Sub', { osc: [saw({ d: -12 }), saw({ d: 12 }), sqr({ o: -1, v: 0.5 })], filt: LP(2800, 0.25, 1, 0.3, 0.6), glide: 0.05, amp: AMP(0.003, 0.2, 0.9, 0.08), drive: 1.6, rev: [0.3, 0.1] }),
  P('weich', 'retro', 'Weich-Lead', 'Dreieck, sanfter Einsatz', { osc: [tri(), sin({ o: 1, v: 0.15 })], filt: LP(2200), amp: AMP(0.03, 0.2, 0.9, 0.2), rev: [0.55, 0.25] }),
  P('gleit', 'retro', 'Gleit-Lead', 'Rutscht von Ton zu Ton', { osc: [saw()], filt: LP(3400, 0.3), glide: 0.13, vib: [5.5, 14, 0.3], amp: AMP(0.004, 0.2, 0.9, 0.1), delay: [0.5, 0.3, 0.16] }),
  P('schneid', 'retro', 'Schneid-Lead', 'Bandpass, der sich öffnet', { osc: [saw(), sqr({ d: 7, v: 0.5 })], filt: BP(900, 0.65, 2, 0.35, 0.3), amp: AMP(0.002, 0.3, 0.8, 0.08), drive: 1.8, rev: [0.35, 0.1] }),
  P('roboter', 'retro', 'Roboter', 'Ringmodulierte Blechstimme', { eng: 'form', vowel: 'e', osc: [sqr(), saw({ v: 0.5 })], ring: [1.5, 0.6], amp: AMP(0.003, 0.1, 1, 0.04), drive: 1.6, rev: [0.35, 0.1] }),
  P('theremin', 'retro', 'Theremin', 'Gespenstisch gleitender Sinus', { osc: [sin(), sin({ o: 1, v: 0.08 })], glide: 0.12, vib: [6, 35, 0.15], amp: AMP(0.04, 0.1, 1, 0.15), rev: [0.6, 0.25] }),

  // ---------------------------------------------------------------- Instrumente
  P('klavier', 'inst', 'Klavier', 'Gestimmte Saiten mit Hammer', { eng: 'add', parts: [[1, 1, 1.6], [2, 0.55, 1.1], [3, 0.3, 0.7], [4, 0.2, 0.5], [5, 0.12, 0.35], [6, 0.08, 0.25], [7, 0.05, 0.2], [8, 0.03, 0.15]], stretch: 0.0004, click: 0.25, amp: AMP(0.001, 3, 0, 0.25), rev: [0.5, 0.18] }),
  P('epiano', 'inst', 'E-Piano', 'Glockiger Zinken-Klang, Tremolo', { eng: 'fm', fm: [[1, 1.8, 0.4, 0.15], [14, 0.6, 0.04, 0]], amp: AMP(0.002, 2.2, 0, 0.2), trem: [4, 0.22], chorus: 0.3, rev: [0.4, 0.15] }),
  P('orgel', 'inst', 'Orgel', 'Zugriegel-Orgel mit Leslie-Flattern', { eng: 'add', parts: [[0.5, 0.6, 0], [1, 1, 0], [1.5, 0.45, 0], [2, 0.7, 0], [3, 0.4, 0], [4, 0.4, 0], [6, 0.15, 0]], click: 0.15, amp: AMP(0.005, 0.1, 1, 0.05), trem: [6.5, 0.15], chorus: 0.5, drive: 1.3, rev: [0.4, 0.12] }),
  P('clavi', 'inst', 'Clavi', 'Funkiger, gezupfter Puls', { osc: [pls(0.2)], filt: LP(2600, 0.3, 2, 0.1, 0.3), amp: AMP(0.001, 0.4, 0, 0.05) }),
  P('spielzeug', 'inst', 'Spielzeug-Klavier', 'Kleine, metallische Töne', { eng: 'add', oct: 1, parts: [[1, 1, 0.6], [2.76, 0.4, 0.2], [5.4, 0.2, 0.08]], click: 0.15, amp: AMP(0.001, 1, 0, 0.1), rev: [0.4, 0.15] }),
  P('gitarre', 'inst', 'Gitarre', 'Gezupfte Stahlsaite', { eng: 'ks', ks: [2.5, 0.55], amp: AMP(0.001, 4, 0, 0.12), rev: [0.45, 0.15] }),
  P('banjo', 'inst', 'Banjo', 'Hell und kurz, Country-Kirmes', { eng: 'ks', ks: [0.9, 0.85], amp: AMP(0.001, 2, 0, 0.08), drive: 1.4, rev: [0.35, 0.1] }),
  P('harfe', 'inst', 'Harfe', 'Weich gezupft, langer Ausklang', { eng: 'ks', ks: [3.5, 0.3], amp: AMP(0.001, 5, 0, 0.4), rev: [0.65, 0.3] }),
  P('pizzicato', 'inst', 'Pizzicato', 'Kurz gezupfte Streicher', { eng: 'ks', ks: [0.45, 0.4], amp: AMP(0.001, 1, 0, 0.08), rev: [0.6, 0.3] }),
  P('sitar', 'inst', 'Sitar', 'Schnarrende, helle Saite', { eng: 'ks', ks: [2.6, 0.95], pitch: [0.4, 0.15], amp: AMP(0.001, 4, 0, 0.15), drive: 2.2, rev: [0.5, 0.2] }),
  P('floete', 'inst', 'Flöte', 'Luftig mit Vibrato', { eng: 'breath', oct: 1, breath: [0.15, 0.08], vib: [5, 18, 0.25], amp: AMP(0.05, 0.1, 1, 0.1), rev: [0.5, 0.2] }),
  P('panfloete', 'inst', 'Panflöte', 'Viel Atem, weicher Anblaskick', { eng: 'breath', oct: 1, breath: [0.05, 0.28], pitch: [0.5, 0.05], amp: AMP(0.03, 0.15, 0.9, 0.15), rev: [0.6, 0.3] }),
  P('blockfloete', 'inst', 'Blockflöte', 'Schulflöte – herrlich schief', { eng: 'breath', oct: 1, breath: [0.35, 0.12], vib: [5.5, 8, 0.5], pitch: [-0.6, 0.06], amp: AMP(0.025, 0.1, 1, 0.06), rev: [0.4, 0.14] }),
  P('trompete', 'inst', 'Trompete', 'Blech, öffnet beim Anblasen', { osc: [saw(), saw({ d: 5, v: 0.5 })], filt: { type: 'lp', f: 800, q: 0.15, env: 2, fa: 0.04, fd: 0.3, fs: 0.7, key: 0.6 }, vib: [5.5, 12, 0.35], amp: AMP(0.03, 0.2, 0.9, 0.08), rev: [0.45, 0.15] }),
  P('sax', 'inst', 'Saxofon-artig', 'Näselnd, leicht rau', { eng: 'form', vowel: 'e', osc: [sqr(), saw({ v: 0.5 })], vib: [5, 16, 0.3], amp: AMP(0.025, 0.2, 0.9, 0.08), drive: 1.6, rev: [0.45, 0.15] }),
  P('klarinette', 'inst', 'Klarinette', 'Hohles Holz', { osc: [sqr(), sin({ v: 0.3 })], filt: LP(1700, 0.1, 0.5, 0.2, 0.8), vib: [5, 8, 0.4], amp: AMP(0.04, 0.1, 1, 0.08), rev: [0.45, 0.15] }),
  P('glocke', 'inst', 'Glocke', 'Lang klingende Glocke', { eng: 'fm', oct: 1, fm: [[3.5, 2.6, 1.5, 0.1]], amp: AMP(0.001, 3, 0, 1), rev: [0.7, 0.3] }),
  P('marimba', 'inst', 'Marimba', 'Holzig und kurz', { eng: 'add', parts: [[1, 1, 0.5], [4, 0.35, 0.08], [10, 0.1, 0.03]], click: 0.1, amp: AMP(0.001, 1, 0, 0.1), rev: [0.45, 0.18] }),
  P('xylophon', 'inst', 'Xylophon', 'Hart angeschlagenes Holz, hell', { eng: 'add', oct: 1, parts: [[1, 1, 0.25], [3, 0.5, 0.08], [6.3, 0.2, 0.03]], click: 0.2, amp: AMP(0.001, 0.6, 0, 0.08), rev: [0.4, 0.15] }),
  P('vibraphon', 'inst', 'Vibraphon', 'Metallplatten mit Tremolo', { eng: 'add', oct: 1, parts: [[1, 1, 2.5], [4, 0.25, 0.4], [10, 0.05, 0.1]], click: 0.05, trem: [5.5, 0.3], amp: AMP(0.001, 3, 0, 0.4), rev: [0.55, 0.25] }),
  P('steeldrum', 'inst', 'Steeldrum', 'Blechtrommel, sommerlich', { eng: 'fm', fm: [[1.5, 1.4, 0.15, 0.1], [2.5, 0.4, 0.1, 0]], amp: AMP(0.001, 0.8, 0, 0.2), rev: [0.5, 0.2] }),
];
export const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];
export const PRESET_IDS = PRESETS.map((p) => p.id);

/** Feinschliff (0…1, Standard 0,5; Oktave −2…+2) */
export const TWEAKS = [['bright', 'Hell'], ['len', 'Länge'], ['drive', 'Biss'], ['echo', 'Echo'], ['rev', 'Hall']];
export const defaultTweaks = () => ({ oct: 0, bright: 0.5, len: 0.5, drive: 0.5, echo: 0.5, rev: 0.5 });

// ---------------------------------------------------------------- Bausteine
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
/** Deterministischer Zufall 0..1 aus einer Zahl */
function hash(n) { let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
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
const VOWELS = {
  a: [[800, 1, 9], [1150, 0.5, 11], [2900, 0.25, 22]], o: [[450, 1, 8], [800, 0.35, 9], [2830, 0.08, 22]], e: [[600, 1, 8], [1700, 0.45, 14], [2600, 0.3, 20]],
  i: [[300, 1, 8], [2300, 0.4, 16], [3000, 0.3, 22]], u: [[320, 1, 8], [800, 0.25, 9], [2250, 0.06, 20]],
};

/** Hüllkurve (ADSR) zur Zeit t (s) bei Haltedauer gate */
function adsr(e, t, gate) {
  const lv = (u) => (u < e.a ? u / e.a : e.s + (1 - e.s) * Math.exp(-(u - e.a) / Math.max(1e-3, e.d / 4)));
  if (t < gate) return lv(t);
  const r = t - gate;
  if (r >= e.r) return 0;
  return lv(gate) * Math.exp(-r / Math.max(1e-3, e.r / 4)) * (1 - r / e.r);
}

// ---------------------------------------------------------------- Eine Stimme (eine Note oder eine gebundene Kette)
// chain: [{ a, b (Samples), hz, v, fx, tr, slid }]
function voice(out, chain, P, T, ctx) {
  const t0 = chain[0].a, gate = (chain[chain.length - 1].b - t0) / RATE;
  const relS = Math.ceil((P.amp.r + (P.eng === 'ks' || P.amp.s === 0 ? 0 : 0.01)) * RATE);
  const len = Math.min(out.length - t0, Math.round(gate * RATE) + relS);
  if (len <= 0) return;
  const R = rng(ctx.seed++ * 7919 + 13);
  const brightOct = (T.bright - 0.5) * 3;
  let ci = 0, lf = Math.log2(chain[0].hz);
  const gl = P.glide || (chain.length > 1 ? 0.06 : 0);
  const glideK = gl ? 1 - Math.exp(-1 / (gl * RATE * 0.35)) : 1;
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
  let ks = null;
  if (P.eng === 'ks') {
    const hz = chain[0].hz, L = RATE / hz, N = Math.ceil(L) + 2, buf = new Float32Array(N);
    let lp = 0; const br = Math.min(1, P.ks[1] * Math.pow(2, brightOct * 0.3) * (0.6 + 0.4 * chain[0].v));
    for (let i = 0; i < N; i++) { lp += (0.2 + 0.8 * br) * ((R() * 2 - 1) - lp); buf[i] = lp; }
    ks = { buf, L, N, w: 0, prev: 0, g: Math.pow(10, (-3 / hz) / P.ks[0]), s: 0.5 - 0.42 * br };
  }
  const parts = P.parts ? P.parts.map(([r, l, d]) => ({ r: r * Math.sqrt(1 + (P.stretch || 0) * r * r), l, d, ph: R() * 0.2 })) : null;
  let fmP = 0, nz = 0, ringP = 0, vel = chain[0].v;
  const fmM = P.fm ? P.fm.map(() => 0) : null;
  const beat = 60 / ctx.bpm, lfoRate = P.filt?.lfo ? 1 / (beat * P.filt.lfo[0]) : 0, sirenRate = P.siren ? 1 / (beat * P.siren[0]) : 0;
  const t32 = beat / 8;
  let fcCache = 0;
  for (let i = 0; i < len; i++) {
    const t = i / RATE, gi = t0 + i;
    while (ci < chain.length - 1 && gi >= chain[ci + 1].a) ci++;
    const seg = chain[ci], sT = (gi - seg.a) / RATE, sLen = (seg.b - seg.a) / RATE;
    lf += (Math.log2(seg.hz) - lf) * glideK;
    vel += (seg.v - vel) * 0.002;
    let semi = 0;
    if (P.pitch && !seg.slid) semi += P.pitch[0] * Math.exp(-sT / P.pitch[1]);
    if (P.flick && !seg.slid && sT < P.flick[1]) semi += P.flick[0];
    if (P.vib) semi += (P.vib[1] / 100) * Math.sin(TAU * P.vib[0] * t) * Math.min(1, Math.max(0, (t - P.vib[2]) / 0.2));
    if (P.siren) semi += P.siren[1] * Math.sin(TAU * sirenRate * sT);
    if (P.trill) semi += Math.floor(sT * P.trill[0] * 2) % 2 ? P.trill[1] : 0;
    if (P.chaos) { const k = Math.floor(gi / (t32 * RATE)); if (hash(k * 2 + 1) < P.chaos[0]) semi += Math.round((hash(k * 2 + 2) * 2 - 1) * P.chaos[1]); }
    if (ctx.pb) { const p = gi / ctx.pbDt, k = Math.floor(p), f = p - k, n = ctx.pb.length; semi += ctx.pb[k % n] * (1 - f) + ctx.pb[(k + 1) % n] * f; }
    const u = Math.min(1, sT / Math.max(0.02, sLen));
    switch (seg.fx) {
      case 1: { const u = Math.max(0, 1 - sT / Math.min(0.09, beat / 3)); semi -= 5 * u * u; break; }
      case 2: { const u = (sT - sLen * 0.4) / Math.max(0.05, sLen * 0.6); if (u > 0) semi -= 10 * Math.pow(Math.min(u, 1.8), 1.6); break; }
      case 3: if (Math.floor(sT / t32) % 2) semi += seg.tr; break;
      case 4: if (sT < t32) semi += 12; break;
      case 5: semi -= 24 * Math.pow(u, 1.5); break;
      case 6: semi += 24 * Math.pow(u, 1.8) - 5; break;
      case 7: semi += Math.round((hash(seg.a + Math.floor(sT / (t32 / 2))) * 2 - 1) * 7); break;
      case 8: semi += 12 * Math.sin(Math.PI * u); break;
      case 9: semi += 3 * Math.sin(TAU * sT / (beat / 4)); break;
      default:
    }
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
        if (P.noise) x += P.noise * (R() * 2 - 1) * (P.nzDec ? Math.exp(-sT / P.nzDec) : 1);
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
          const ie = idx * (sus + (1 - sus) * (dec > 0 ? Math.exp(-t / dec) : 1)) * Math.pow(2, brightOct * 0.5) * (0.6 + 0.4 * vel);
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
        if (P.noise) x += P.noise * (R() * 2 - 1);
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
      default:
    }
    if (P.ring) { ringP += (hz * P.ring[0]) / RATE; if (ringP >= 1) ringP -= 1; x = x * (1 - P.ring[1]) + x * P.ring[1] * Math.sin(TAU * ringP) * 1.4; }
    if (P.click && t < 0.006) { nz += 0.5 * ((R() * 2 - 1) - nz); x += P.click * 2 * nz * (1 - t / 0.006); }
    if (F) {
      if (!(i & 7)) {
        const fl = P.filt, fe = fl.env ? fl.env * (0.55 + 0.45 * vel) * adsr({ a: fl.fa, d: fl.fd, s: fl.fs, r: P.amp.r }, t, gate) : 0;
        const kt = fl.key * Math.log2(hz / 261.6), lfo = lfoRate ? fl.lfo[1] * (0.5 - 0.5 * Math.cos(TAU * lfoRate * gi / RATE)) : 0;
        const fc = Math.max(25, fl.f * Math.pow(2, fe + kt + lfo + brightOct));
        if (fc !== fcCache) { F.set(fc, fl.q); fcCache = fc; }
      }
      F.run(P.filt.q > 0.5 ? Math.tanh(x * 0.8) : x);
      x = P.filt.type === 'bp' ? F.bp * 1.6 : P.filt.type === 'hp' ? F.hp : F.lp;
    }
    if (P.trem) x *= 1 - P.trem[1] * (0.5 + 0.5 * Math.sin(TAU * P.trem[0] * t));
    out[t0 + i] += x * env * (0.3 + 0.7 * vel);
  }
}

// ---------------------------------------------------------------- Effekte
function fxDrive(x, d) { const n = Math.tanh(d); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) / n; }
function fxCrush(x, bits) { const q = Math.pow(2, bits - 1); for (let i = 0; i < x.length; i++) x[i] = Math.round(x[i] * q) / q; }
function fxTilt(x, b) {
  if (Math.abs(b - 0.5) < 0.02) return;
  if (b < 0.5) {
    const fc = 18000 * Math.pow(2, (b - 0.5) * 9), a = 1 - Math.exp(-TAU * fc / RATE);
    let y = 0; for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
  } else {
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
const peak = (x) => { let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); return p; };
function scale(x, to) { const p = peak(x); if (p > 1e-9) { const g = to / p; for (let i = 0; i < x.length; i++) x[i] *= g; } return x; }

// ---------------------------------------------------------------- Spur rendern
/**
 * notes: [{ s, l, m, v, sl, fx, tr }] im 16tel-Raster · steps: Länge in 16teln
 * pb: Pitch-Kurve in Halbtönen, 4 Punkte je 16tel (wird über die Länge wiederholt)
 * mono: einstimmig mit Slides (Lead, Bass) – sonst mehrstimmig (Stabs, Arps)
 * wrap: Ausklang auf den Anfang legen (nahtloser Loop)
 */
export function render(notes, presetId, { bpm = 172, steps = 64, tweaks = defaultTweaks(), wrap = true, mono = true, pb = null } = {}) {
  const P = presetById(presetId), T = { ...defaultTweaks(), ...tweaks };
  const dt = (60 / bpm / 4) * RATE, L = Math.max(1, Math.round(steps * dt));
  const tail = Math.round(RATE * (2.5 + (P.delay ? 2 : 0)));
  const buf = new Float32Array(L + tail);
  const shift = 12 * ((P.oct || 0) + (T.oct || 0));
  const gateF = (0.35 + 1.3 * T.len) * (P.amp.s === 0 ? 1 : 0.92);
  const sorted = notes.filter((n) => n.s < steps).slice().sort((a, b) => a.s - b.s || b.m - a.m);
  const canChain = mono && P.eng !== 'ks';
  const chains = [];
  for (let k = 0; k < sorted.length; k++) {
    const n = sorted[k], next = sorted[k + 1];
    const a = Math.round(n.s * dt), full = Math.min(n.l, steps - n.s) * dt;
    const legato = canChain && next && next.s > n.s && ((n.sl && next.s <= n.s + n.l + 4) || (P.glide && next.s === n.s + n.l));
    const b = legato ? Math.round(next.s * dt) : a + Math.max(RATE * 0.02, full * gateF);
    const last = chains[chains.length - 1];
    const seg = { a, b: Math.round(b), hz: hzOf(n.m + shift), v: n.v ?? 0.8, fx: n.fx || 0, tr: n.tr || 2, slid: !!(last && last.open) };
    if (last && last.open) { last.list.push(seg); last.open = legato; } else chains.push({ list: [seg], open: legato });
  }
  const ctx = { seed: 1, bpm, pb: pb && pb.length && pb.some((v) => v !== 0) ? pb : null, pbDt: dt / 4 };
  for (const c of chains) voice(buf, c.list, P, T, ctx);
  scale(buf, 1);
  const drv = (P.drive || 1) * Math.pow(2, (T.drive - 0.5) * 3.2);
  if (drv > 1.05) fxDrive(buf, drv);
  if (P.crush) fxCrush(buf, P.crush);
  fxTilt(buf, T.bright);
  if (P.chorus) fxChorus(buf, P.chorus);
  const echoMix = (P.delay ? P.delay[2] : 0.12) * T.echo * 2;
  if (echoMix > 0.005) fxDelay(buf, P.delay ? P.delay[0] : 0.75, P.delay ? P.delay[1] : 0.3, echoMix, bpm);
  const revMix = (P.rev ? P.rev[1] : 0.1) * T.rev * 2;
  if (revMix > 0.005) fxReverb(buf, P.rev ? P.rev[0] : 0.5, revMix);
  hp(buf, 25);
  const out = buf.slice(0, L);
  if (wrap) for (let i = L; i < buf.length; i++) out[i % L] += buf[i];
  else { const f = Math.min(L, Math.round(RATE * 0.005)); for (let i = 0; i < f; i++) out[L - 1 - i] *= i / f; }
  return scale(out, 0.891);
}
function hp(x, f) { let hx = 0, hy = 0; const ha = Math.exp(-TAU * f / RATE); for (let i = 0; i < x.length; i++) { const y = ha * (hy + x[i] - hx); hx = x[i]; hy = y; x[i] = y; } }

/** Ein einzelner Ton (Vorhören beim Tippen, Einzelton-Sample fürs Keyboard der Electribe) */
export function renderNote(m, presetId, { bpm = 172, steps = 2, tweaks = defaultTweaks(), tail = 0.6 } = {}) {
  const P = presetById(presetId), dt = (60 / bpm / 4) * RATE;
  const ring = Math.min(tail, P.amp.s === 0 ? P.amp.d * 0.5 + P.amp.r : P.amp.r + 0.15);
  const extra = Math.ceil((ring * RATE) / dt) + 1;
  const x = render([{ s: 0, l: steps, m, v: 0.9 }], presetId, { bpm, steps: steps + extra, tweaks: { ...tweaks, echo: Math.min(tweaks.echo ?? 0.5, 0.25), rev: Math.min(tweaks.rev ?? 0.5, 0.3) }, wrap: false, mono: true });
  return x;
}

// ---------------------------------------------------------------- Führungs-Kick und Mix
/** Kick (aus dem Kick-Builder oder Standard), auf den Grundton gestimmt; optional Offbeat-Hihat.
 *  hits: Kick-Schläge in 16teln (sonst jeder Schlag). Jede Kick endet bei der nächsten, spätestens nach einem Viertel. */
export function renderGuide(kickDesign, { bpm, bars, root = 0, hat = true, kickOn = true, hits = null }) {
  const step = (60 / bpm / 4) * RATE, N = Math.round(step * 16 * bars), x = new Float32Array(N);
  if (kickOn) {
    const d = kickSanitize({ ...(kickDesign || {}), bpm, note: root });
    const top = renderTop(d).pcm, bass = renderBass(d).pcm, k = mixOne(d, top, bass);
    const beat = Math.round(step * 4), fade = Math.round(RATE * 0.003);
    const H = (hits || Array.from({ length: bars * 4 }, (_, b) => b * 4)).filter((h) => h >= 0 && h < bars * 16).sort((a, b) => a - b);
    H.forEach((h, j) => {
      const t = Math.round(h * step), nx = j + 1 < H.length ? Math.round(H[j + 1] * step) : N;
      const n = Math.min(k.length, beat, nx - t, N - t);
      for (let i = 0; i < n; i++) x[t + i] += k[i] * (n - i < fade ? (n - i) / fade : 1);
    });
  }
  if (hat) {
    const R = rng(99), hl = Math.round(RATE * 0.05), h = new Float32Array(hl);
    let y1 = 0, x1 = 0;
    for (let i = 0; i < hl; i++) { const w = R() * 2 - 1, v = 0.6 * (y1 + w - x1); x1 = w; y1 = v; h[i] = v * Math.exp(-i / (RATE * 0.012)); }
    for (let b = 0; b < bars * 4; b++) { const t = Math.round((b * 4 + 2) * step); for (let i = 0; i < hl && t + i < N; i++) x[t + i] += h[i] * 0.35; }
  }
  return x;
}
/** Spuren mischen: [{ pcm, vol }] → Summe, weich begrenzt, −1 dBFS */
export function mixLayers(layers) {
  const N = Math.max(1, ...layers.map((l) => l.pcm?.length || 0)), x = new Float32Array(N);
  for (const { pcm, vol } of layers) if (pcm && vol > 0) for (let i = 0; i < pcm.length; i++) x[i] += pcm[i] * vol;
  const p = peak(x);
  if (p > 0.9) { const g = 1.25 / p; for (let i = 0; i < N; i++) x[i] = Math.tanh(x[i] * g); }
  return scale(x, 0.891);
}

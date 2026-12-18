// Prüft den Handbuch-Inhalt: Struktur, Bausteine, Pattern-/Noten-Schreibweise, Sounds und Symbole.
import { readFileSync } from 'node:fs';
import { HANDBUCH, LEKTIONEN, ARTEN } from '../js/handbuch-inhalt.js';
import { parseSteps, parseNotes, renderPattern, renderSound, SOUNDS } from '../js/handbuch-synth.js';

let fails = 0;
const check = (c, msg) => { if (!c) { fails++; console.error('✗ ' + msg); } };
const sprite = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const hasIcon = (n) => sprite.includes(`id="i-${n}"`);
const TYPES = ['text', 'pattern', 'rolle', 'regler', 'huelle', 'sound', 'schritte', 'tasten', 'zahlen', 'tipp', 'warnung', 'fakt', 'bild', 'filter', 'loop', 'lektionen', 'touchpad', 'glide', 'anzeige', 'kette', 'ueberlappung'];

check(HANDBUCH.titel && HANDBUCH.untertitel, 'Handbuch-Titel');
const ids = new Set();
for (const l of LEKTIONEN) {
  const w = `Lektion ${l.id}`;
  check(l.id && !ids.has(l.id), `${w}: id fehlt/doppelt`); ids.add(l.id);
  check(l.titel && /^#[0-9a-f]{6}$/i.test(l.farbe), `${w}: titel/farbe`);
  check(hasIcon(l.icon), `${w}: Symbol i-${l.icon} fehlt in index.html`);
  check(Array.isArray(l.artikel), `${w}: artikel muss eine Liste sein`);
  const aids = new Set();
  for (const a of l.artikel) {
    const wa = `${w}/${a.id}`;
    check(a.id && !aids.has(a.id), `${wa}: id fehlt/doppelt`); aids.add(a.id);
    check(ARTEN[a.art], `${wa}: unbekannte Art „${a.art}“`);
    check(a.titel, `${wa}: titel`);
    for (const [i, b] of (a.bloecke || []).entries()) {
      const wb = `${wa} Block ${i + 1} (${b.t})`;
      check(TYPES.includes(b.t), `${wb}: unbekannter Baustein`);
      const spuren = b.t === 'pattern' ? b.spuren : b.t === 'sound' ? (b.varianten || []).flatMap((v) => v.spuren || []) : [];
      for (const sp of spuren || []) {
        check(SOUNDS[sp.sound], `${wb}: Sound „${sp.sound}“ unbekannt`);
        if (sp.noten != null) check(parseNotes(sp.noten).some((n) => n && n !== 'tie'), `${wb}: keine Noten erkannt`);
        else check(/^[Xxo1.■□\s|-]+$/.test(sp.steps || ''), `${wb}: steps nur aus ■ □ X x . bauen`);
      }
      if (b.t === 'rolle') {
        const ns = b.noten.trim().split(/\s+/).filter((t) => t !== '|');
        const bad = ns.filter((t) => !['-', '_', '.'].includes(t) && parseNotes(t)[0] == null);
        check(!bad.length, `${wb}: unbekannte Noten ${bad.join(', ')}`);
      }
      if (b.t === 'sound') for (const v of b.varianten || []) check(v.spuren || SOUNDS[v.sound], `${wb}: Sound „${v.sound}“ unbekannt`);
      if (b.t === 'regler') for (const k of b.regler || []) check(k.name && (k.wert == null || Number.isFinite(k.wert)) && (!k.bereich || k.bereich.length === 2), `${wb}: Regler braucht name (wert/bereich optional)`);
      if (b.t === 'lektionen') for (const id of b.ids || []) check(LEKTIONEN.some((x) => x.id === id), `${wb}: Lektion „${id}“ unbekannt`);
      if (b.t === 'anzeige') check((b.items || []).length && b.items.every((x) => Array.isArray(x) && x.length === 2), `${wb}: anzeige braucht [[Name, Wert]]`);
      if (b.t === 'kette') check((b.items || []).length >= 2, `${wb}: kette braucht mind. 2 items`);
      if (b.t === 'filter') check(!b.typen || b.typen.every((t) => ['LPF', 'HPF', 'BPF'].includes(t)), `${wb}: Filtertyp unbekannt`);
      if (b.t === 'loop') check((b.items || []).every((x) => x.name && x.laenge > 0), `${wb}: loop-items brauchen name und laenge`);
    }
  }
}
for (const a of Object.values(ARTEN)) check(hasIcon(a.icon), `Art-Symbol i-${a.icon} fehlt`);

// Synth
check(parseSteps('X... x...').join() === '1,0,0,0,0.7,0,0,0', 'parseSteps');
check(parseSteps('■□□□ □□■□').join() === '1,0,0,0,0,0,1,0', 'parseSteps ■□');
const n = parseNotes('A1 - . C#2');
check(n[0].len === 2 && n[1] === 'tie' && n[2] === null && n[3].midi === 37, 'parseNotes');
const r = renderPattern([{ sound: 'kick', steps: 'X...X...X...X...' }, { sound: 'bass', noten: '. . A1 - . . A1 .' }], 180);
check(r.steps === 16 && Math.abs(r.pcm.length - Math.round(16 * (60 / 180 / 4) * 44100)) <= 1, 'Pattern-Länge = 1 Takt');
{ // Mono schneidet den ersten Schlag ab, Poly lässt ihn ausklingen
  const sp = { sound: 'kick', steps: '■□■□', params: { decay: 0.4 } };
  const po = renderPattern([sp], 180).pcm, mo = renderPattern([{ ...sp, mono: true }], 180).pcm;
  check(po.some((v, i) => Math.abs(v - mo[i]) > 0.01), 'Mono unterscheidet sich von Poly');
}
for (const s of Object.keys(SOUNDS)) { const p = renderSound(s); check(p.length > 100 && p.every(Number.isFinite), `Sound ${s}`); }

if (fails) { console.error(`${fails} Fehler im Handbuch`); process.exit(1); }
console.log(`handbuch tests ok · ${LEKTIONEN.length} Lektionen · ${LEKTIONEN.reduce((a, l) => a + l.artikel.length, 0)} Artikel`);

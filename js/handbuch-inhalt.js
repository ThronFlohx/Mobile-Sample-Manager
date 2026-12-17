// handbuch-inhalt.js — Inhalt des Anfänger-Handbuchs (Hardtekk auf der Korg Electribe 2 Sampler).
//
// Aufbau: LEKTIONEN → artikel → bloecke. Alle Bausteine sind in docs/HANDBUCH.md beschrieben.
// Kurzfassung der Bausteine (Feld „t“):
//   text      { text }                         Fließtext: Leerzeile = Absatz, **fett**, *kursiv*, "- " Liste, "## " Zwischentitel
//   pattern   { bpm, spuren:[{ name, sound, steps, params }], text }   16tel-Raster wie auf den Pads, abspielbar
//                 steps: "X...x...X...x..." (X = Akzent, x = Schlag, . = Pause, Leerzeichen/| egal)
//   rolle     { bpm, sound, noten, params, text }  Pianorolle für Bass/Melo: "A1 - . A1 C2 - . ." (- = halten, . = Pause)
//   regler    { titel, regler:[{ name, wert, min, max, hl, info }] }    Drehregler mit Werten (hl = hervorheben)
//   huelle    { titel, a, d, s, r }             Hüllkurve (0–127)
//   sound     { titel, varianten:[{ name, sound, params, text }] }       Wellenform + Anhören, z. B. vorher/nachher
//   schritte  { titel, items:[ "Text" | { text, tasten:[…] } ] }         Nummerierte Anleitung, optional mit Tasten
//   tasten    { titel, folge:[ "PLAY", ["SHIFT","PART"], … ] }           Tastenfolge (Array = gleichzeitig drücken)
//   zahlen    { items:[{ wert, label }] }        Große Kennzahlen
//   tipp | warnung | fakt  { titel, text }      Hinweis-Kästen
//   bild      { src, text }                     Eigenes Bild (Datei z. B. in icons/handbuch/)
//
// Sounds für pattern/sound/rolle: kick, snare, clap, hat, offenehat, bass, lead (= melo)
//
// entwurf: true zeigt „Entwurf · Text folgt“ – sobald der echte Text drin ist, einfach entfernen.

const PLATZHALTER = 'Hier kommt dein Text hin. Dieser Artikel zeigt nur, welche Bausteine möglich sind – die Beispiele sind Platzhalter.';

export const HANDBUCH = {
  titel: 'Anfänger-Handbuch',
  untertitel: 'Hardtekk auf der Korg Electribe 2 Sampler',
  intro: 'Lektion für Lektion zum ersten eigenen Track: Kick, Bass, Snare, Hi-Hats und Melo – jeweils wie du sie legst, wie du sie baust und was du darüber wissen solltest.',
};

export const LEKTIONEN = [
  // ================================================================ KICK
  {
    id: 'kick', titel: 'Kick', untertitel: 'Das Fundament jedes Hardtekk-Tracks', farbe: '#ff5a52', icon: 'kick',
    vorschau: { bpm: 180, spuren: [{ name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 } }] },
    artikel: [
      {
        id: 'legen', art: 'legen', titel: 'So legst du die Kick', kurz: 'Das Grundmuster auf den 16 Steps', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'pattern', bpm: 180, text: 'Beispiel: Kick auf jeder Zählzeit (Pad 1, 5, 9, 13).', spuren: [
            { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 } },
          ] },
          { t: 'schritte', titel: 'Beispiel-Anleitung', items: [
            { text: 'Part für die Kick auswählen', tasten: ['PART'] },
            { text: 'In den Step-Modus wechseln', tasten: ['SEQUENCER'] },
            { text: 'Pads 1, 5, 9 und 13 drücken', tasten: ['Pad 1', 'Pad 5', 'Pad 9', 'Pad 13'] },
            { text: 'Abspielen', tasten: ['PLAY'] },
          ] },
          { t: 'tipp', titel: 'Tipp', text: 'Platz für einen kurzen Tipp.' },
        ],
      },
      {
        id: 'bauen', art: 'bauen', titel: 'So baust du die Kick', kurz: 'Sample, Pitch, Hüllkurve, Verzerrung', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'sound', titel: 'Vorher / nachher', varianten: [
            { name: 'Sauber', sound: 'kick', params: { drive: 0, decay: 0.3 }, text: 'Ohne Verzerrung' },
            { name: 'Verzerrt', sound: 'kick', params: { drive: 0.8, decay: 0.35 }, text: 'Mit Verzerrung' },
          ] },
          { t: 'regler', titel: 'Beispiel-Einstellungen', regler: [
            { name: 'Pitch', wert: 0, min: -63, max: 63 },
            { name: 'Cutoff', wert: 110, hl: true, info: 'Wichtig' },
            { name: 'Resonance', wert: 20 },
            { name: 'Drive', wert: 90, hl: true },
          ] },
          { t: 'huelle', titel: 'Amp-Hüllkurve (Beispiel)', a: 0, d: 70, s: 0, r: 20 },
          { t: 'warnung', titel: 'Achtung', text: 'Platz für eine Warnung.' },
        ],
      },
      {
        id: 'wissen', art: 'wissen', titel: 'Wissenswertes zur Kick', kurz: 'Facts rund um die Hardtekk-Kick', entwurf: true,
        bloecke: [
          { t: 'zahlen', items: [{ wert: '16', label: 'Steps pro Takt' }, { wert: '4', label: 'Kicks pro Takt' }, { wert: '4/4', label: 'Taktart' }] },
          { t: 'text', text: PLATZHALTER },
          { t: 'fakt', titel: 'Fakt', text: 'Platz für einen Fakt.' },
        ],
      },
    ],
  },

  // ================================================================ BASS
  {
    id: 'bass', titel: 'Bass', untertitel: 'Druck zwischen den Kicks', farbe: '#ffa53d', icon: 'bass',
    vorschau: { bpm: 180, spuren: [
      { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 }, vol: 0.9 },
      { name: 'Bass', sound: 'bass', noten: '. . A1 . . . A1 . . . A1 . . . A1 .' },
    ] },
    artikel: [
      {
        id: 'legen', art: 'legen', titel: 'So legst du den Bass', kurz: 'Rhythmus und Töne', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'pattern', bpm: 180, text: 'Beispiel: Bass zwischen den Kicks.', spuren: [
            { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 } },
            { name: 'Bass', sound: 'bass', steps: '..x...x...x...x.' },
          ] },
          { t: 'rolle', bpm: 180, sound: 'bass', text: 'Beispiel: Töne auf der Pianorolle.', noten: '. . A1 . . . A1 . . . C2 . . . G1 .' },
        ],
      },
      {
        id: 'bauen', art: 'bauen', titel: 'So baust du den Bass', kurz: 'Sound und Filter', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'sound', titel: 'Filter zu / offen', varianten: [
            { name: 'Dunkel', sound: 'bass', params: { note: 'A1', laenge: 0.3, cutoff: 400 } },
            { name: 'Hell', sound: 'bass', params: { note: 'A1', laenge: 0.3, cutoff: 2400, reso: 4 } },
          ] },
          { t: 'regler', titel: 'Beispiel-Einstellungen', regler: [{ name: 'Cutoff', wert: 70, hl: true }, { name: 'Resonance', wert: 45 }, { name: 'EG Int', wert: 30, min: -63, max: 63 }] },
        ],
      },
      {
        id: 'wissen', art: 'wissen', titel: 'Wissenswertes zum Bass', kurz: 'Facts zum Hardtekk-Bass', entwurf: true,
        bloecke: [{ t: 'text', text: PLATZHALTER }, { t: 'fakt', titel: 'Fakt', text: 'Platz für einen Fakt.' }],
      },
    ],
  },

  // ================================================================ SNARE
  {
    id: 'snare', titel: 'Snare', untertitel: 'Akzente auf 2 und 4', farbe: '#34d77b', icon: 'snare',
    vorschau: { bpm: 180, spuren: [
      { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 }, vol: 0.8 },
      { name: 'Snare', sound: 'snare', steps: '....X.......X...' },
    ] },
    artikel: [
      {
        id: 'legen', art: 'legen', titel: 'So legst du die Snare', kurz: 'Position im Takt', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'pattern', bpm: 180, text: 'Beispiel-Pattern.', spuren: [
            { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 } },
            { name: 'Snare', sound: 'snare', steps: '....X.......X...' },
            { name: 'Clap', sound: 'clap', steps: '....x.......x...' },
          ] },
        ],
      },
      {
        id: 'bauen', art: 'bauen', titel: 'So baust du die Snare', kurz: 'Ton, Rauschen, Länge', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'sound', titel: 'Snare und Clap', varianten: [{ name: 'Snare', sound: 'snare' }, { name: 'Clap', sound: 'clap' }] },
        ],
      },
      {
        id: 'wissen', art: 'wissen', titel: 'Wissenswertes zur Snare', kurz: 'Facts zur Snare', entwurf: true,
        bloecke: [{ t: 'text', text: PLATZHALTER }],
      },
    ],
  },

  // ================================================================ HI-HAT
  {
    id: 'hihat', titel: 'Hi-Hat', untertitel: 'Tempo und Groove', farbe: '#64d2ff', icon: 'hat',
    vorschau: { bpm: 180, spuren: [
      { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 }, vol: 0.8 },
      { name: 'Hat', sound: 'hat', steps: '..x...x...x...x.' },
    ] },
    artikel: [
      {
        id: 'legen', art: 'legen', titel: 'So legst du die Hi-Hats', kurz: 'Offbeats und 16tel', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'pattern', bpm: 180, text: 'Beispiel-Pattern.', spuren: [
            { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 } },
            { name: 'Hat zu', sound: 'hat', steps: 'x.x.x.x.x.x.x.x.' },
            { name: 'Hat offen', sound: 'offenehat', steps: '..x...x...x...x.' },
          ] },
          { t: 'tasten', titel: 'Beispiel-Tastenfolge', folge: [['SHIFT', 'PART'], 'Pad 3', 'PLAY'] },
        ],
      },
      {
        id: 'bauen', art: 'bauen', titel: 'So baust du die Hi-Hats', kurz: 'Kurz, offen, Lautstärke', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'sound', titel: 'Geschlossen / offen', varianten: [{ name: 'Geschlossen', sound: 'hat' }, { name: 'Offen', sound: 'offenehat' }] },
          { t: 'huelle', titel: 'Amp-Hüllkurve (Beispiel)', a: 0, d: 25, s: 0, r: 10 },
        ],
      },
      {
        id: 'wissen', art: 'wissen', titel: 'Wissenswertes zur Hi-Hat', kurz: 'Facts zur Hi-Hat', entwurf: true,
        bloecke: [{ t: 'text', text: PLATZHALTER }],
      },
    ],
  },

  // ================================================================ MELO
  {
    id: 'melo', titel: 'Melo', untertitel: 'Die Melodie, die hängen bleibt', farbe: '#b57cff', icon: 'note',
    vorschau: { bpm: 180, spuren: [
      { name: 'Kick', sound: 'kick', steps: 'X...X...X...X...', params: { drive: 0.6 }, vol: 0.7 },
      { name: 'Melo', sound: 'lead', noten: 'A4 - . A4 C5 - . E5 - . D5 - C5 - . .' },
    ] },
    artikel: [
      {
        id: 'legen', art: 'legen', titel: 'So legst du die Melo', kurz: 'Töne auf dem Raster', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'rolle', bpm: 180, sound: 'lead', text: 'Beispiel-Melodie.', noten: 'A4 - . A4 C5 - . E5 - . D5 - C5 - . .' },
        ],
      },
      {
        id: 'bauen', art: 'bauen', titel: 'So baust du die Melo', kurz: 'Sample, Tonhöhe, Effekte', entwurf: true,
        bloecke: [
          { t: 'text', text: PLATZHALTER },
          { t: 'sound', titel: 'Sound-Beispiel', varianten: [
            { name: 'Weich', sound: 'lead', params: { note: 'A4', laenge: 0.5, cutoff: 1500, detune: 6 } },
            { name: 'Breit', sound: 'lead', params: { note: 'A4', laenge: 0.5, cutoff: 6000, detune: 22 } },
          ] },
        ],
      },
      {
        id: 'wissen', art: 'wissen', titel: 'Wissenswertes zur Melo', kurz: 'Facts zur Melo', entwurf: true,
        bloecke: [{ t: 'text', text: PLATZHALTER }, { t: 'bild', src: '', text: 'Platz für ein eigenes Bild' }],
      },
    ],
  },
];

/** Artikel-Arten: Beschriftung und Symbol */
export const ARTEN = {
  legen: { label: 'Legen', icon: 'grid' },
  bauen: { label: 'Bauen', icon: 'sliders' },
  wissen: { label: 'Wissen', icon: 'bulb' },
};

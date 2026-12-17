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
// Lektion:  { id, titel, untertitel?, farbe, icon, vorschau?: { bpm, spuren }, artikel: [] }
// Artikel:  { id, art: 'legen' | 'bauen' | 'wissen', titel, kurz?, entwurf?, bloecke: [] }
// entwurf: true zeigt „Entwurf · Text folgt“.

export const HANDBUCH = {
  titel: 'Anfänger-Handbuch',
  untertitel: 'Hardtekk auf der Korg Electribe 2 Sampler',
  intro: '',
};

// Inhalte folgen – bisher nur das Gerüst der Lektionen.
export const LEKTIONEN = [
  { id: 'kick', titel: 'Kick', farbe: '#ff5a52', icon: 'kick', artikel: [] },
  { id: 'bass', titel: 'Bass', farbe: '#ffa53d', icon: 'bass', artikel: [] },
  { id: 'snare', titel: 'Snare', farbe: '#34d77b', icon: 'snare', artikel: [] },
  { id: 'hihat', titel: 'Hi-Hat', farbe: '#64d2ff', icon: 'hat', artikel: [] },
  { id: 'melo', titel: 'Melo', farbe: '#b57cff', icon: 'note', artikel: [] },
];

/** Artikel-Arten: Beschriftung und Symbol */
export const ARTEN = {
  legen: { label: 'Legen', icon: 'grid' },
  bauen: { label: 'Bauen', icon: 'sliders' },
  wissen: { label: 'Wissen', icon: 'bulb' },
};

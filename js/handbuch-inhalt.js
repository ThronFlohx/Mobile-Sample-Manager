// handbuch-inhalt.js — Inhalt des Anfänger-Handbuchs (Hardtekk auf der Korg Electribe 2 Sampler).
//
// Aufbau: LEKTIONEN → artikel → bloecke. Alle Bausteine sind in docs/HANDBUCH.md beschrieben.
// Kurzfassung der Bausteine (Feld „t“):
//   text      { text }                         Fließtext: Leerzeile = Absatz, **fett**, *kursiv*, "- " Liste, "## " Zwischentitel,
//                                              [[Taste]] = Taste als graues 3D-Kästchen, {{Regler}} = Regler-Markierung
//   pattern   { bpm, spuren:[{ name, sound, steps, params }], text }   16tel-Raster wie auf den Pads, abspielbar
//                 steps: "■□□□ ■□□□ ■□□□ ■□□□" oder "X...x..." (■/X = Schlag, x = leiser, □/. = Pause, Leerzeichen/| egal)
//                 ansicht: 'pads' (Pads zuerst) · abspielen: false (ohne Abspielknopf) · Spur: vol (Lautstärke 0–1)
//   rolle     { bpm, sound, noten, params, text }  Pianorolle für Bass/Melo: "A1 - . A1 C2 - . ." (- = halten, . = Pause)
//   regler    { titel, regler:[{ name, wert, min, max, hl, info, bereich:[a,b], anzeige, richtung:'runter'|'hoch' }] }
//                 ohne wert/bereich = „nach Gehör“ (offen)
//   huelle    { titel, a, d, s, r }             Hüllkurve (0–127)
//   sound     { titel, varianten:[{ name, sound, params, text } | { name, spuren, text }] }  Wellenform + Anhören (vorher/nachher)
//   filter    { titel, typ:'LPF'|'HPF', cutoff, text }  Filterkurve: was durchkommt, was gefiltert wird
//   loop      { titel, takte, items:[{ name, laenge, text }] }  Sample-Länge gegen Pattern-Länge (Takte)
//   lektionen { ids:[…] }                       Verweis-Karten auf Lektionen (mit Mini-Pads)
//   schritte  { titel, items:[ "Text" | { text, tasten:[…], anzeige:['Length','4'] } ] }  Anleitung, optional Tasten/Display
//   tasten    { titel, folge:[ "PLAY", ["SHIFT","PART"], … ] }           Tastenfolge (Array = gleichzeitig drücken)
//   zahlen    { items:[{ wert, label }] }        Große Kennzahlen
//   tipp | warnung | fakt  { titel, text }      Hinweis-Kästen
//   bild      { src, text }                     Eigenes Bild (Datei z. B. in icons/handbuch/)
//
// Sounds für pattern/sound/rolle: kick, snare, clap, hat, offenehat, bass, lead (= melo)
//
// Lektion:  { id, titel, untertitel?, farbe, icon, breit?, vorschau?: { bpm, spuren }, artikel: [] }
// Artikel:  { id, art: 'grundlagen' | 'legen' | 'bauen' | 'wissen', titel, kurz?, entwurf?, bloecke: [] }
// entwurf: true zeigt „Entwurf · Text folgt“.


export const HANDBUCH = {
  titel: 'Anfänger-Handbuch',
  untertitel: 'Hardtekk auf der Korg Electribe 2 Sampler',
  intro: '',
};

// ---------------------------------------------------------------- Pattern der Bestandteile
// Schreibweise wie auf den 16 Pads: ■ = Step gesetzt, □ = leer (je 4 Steps = 1 Schlag).
const P = {
  kick:  '■□□□ ■□□□ ■□□□ ■□□□',
  bass:  '□□■□ □□■□ □□■□ □□■□',
  snare: '□□□□ ■□□□ □□□□ ■□□□',
  hat:   '□□■□ □□■□ □□■□ □□■□',
  melo:  '■□□□ □□□□ □□□□ □□□□',
};

// Klang der Hörbeispiele (Synth im Browser, keine echten Electribe-Sounds)
const KICK = { start: 300, ende: 90, pitch: 0.02, decay: 0.05, drive: 0.5, klick: 0.8 };
const BASS = { note: 'A1', laenge: 0.14, cutoff: 300, reso: 0.9, drive: 0.8, decay: 0.15, welle: 'sinus', fall: 12 };

const SP = {
  kick: { name: 'Top Kick', sound: 'kick', steps: P.kick, params: KICK },
  bass: { name: 'Bass', sound: 'bass', steps: P.bass, params: BASS },
  snare: { name: 'Snare', sound: 'snare', steps: P.snare },
  hat: { name: 'Hi Hat', sound: 'hat', steps: P.hat, vol: 0.8 },
};

export const LEKTIONEN = [
  // ------------------------------------------------------------ Neues Pattern
  {
    id: 'pattern',
    titel: 'Neues Pattern',
    untertitel: 'Was mach ich als Erstes?',
    farbe: '#4d8dff',
    icon: 'pattern',
    breit: true,
    vorschau: { spuren: [SP.kick, SP.bass, SP.snare, SP.hat] },
    artikel: [
      {
        id: 'erstes',
        art: 'grundlagen',
        titel: 'Neues Pattern – was mach ich als Erstes?',
        kurz: 'BPM, Length und Alternate einstellen',
        bloecke: [
          {
            t: 'schritte',
            titel: 'Neues Pattern, was mach ich als Erstes?',
            items: [
              { text: 'BPM einstellen' },
              { text: 'Length auf 4 stellen', anzeige: ['Length', '4'] },
              { text: 'Alternate 13-14 auf Off stellen', anzeige: ['Alternate 13-14', 'Off'] },
              { text: 'Alternate 15-16 auf Off stellen', anzeige: ['Alternate 15-16', 'Off'] },
            ],
          },
        ],
      },
      {
        id: 'aufbau',
        art: 'grundlagen',
        titel: 'Wie baue ich nun mein Pattern?',
        kurz: 'Pad auswählen und die Bestandteile des Hardtekk',
        bloecke: [
          { t: 'text', text: 'Wähle mit [[Trigger]] eins der 16 Pads aus, auf welchem du Instrumente hinzufügen willst.' },
          { t: 'tasten', folge: ['Trigger', 'Pad'] },
          { t: 'text', text: 'Folgende Bestandteile gibt es im Hardtekk:' },
          { t: 'lektionen', ids: ['kick', 'bass', 'snare', 'hihat', 'melo'] },
          {
            t: 'pattern',
            titel: 'Alles zusammen',
            spuren: [SP.kick, SP.bass, SP.snare, SP.hat],
            text: 'Top Kick, Bass, Snare und Hi Hat übereinander – tippe auf „Pads“, um jede Spur einzeln auf den 16 Pads zu sehen.',
          },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Top Kick
  {
    id: 'kick',
    titel: 'Top Kick',
    untertitel: 'auch Attack genannt',
    farbe: '#ff5a52',
    icon: 'kick',
    vorschau: { spuren: [SP.kick] },
    artikel: [
      {
        id: 'legen',
        art: 'legen',
        titel: 'Top Kick legen',
        kurz: 'Liegt auf jedem Takt',
        bloecke: [
          { t: 'pattern', titel: 'Top Kick', ansicht: 'pads', spuren: [SP.kick] },
          { t: 'text', text: 'Der Top Kick, auch Attack genannt, ist der kurze, punchige Sound am Anfang eines Kicks, welcher später zusammen mit dem Bass den typischen Hardtekk Kick bildet. Er liegt auf jedem Takt.' },
        ],
      },
      {
        id: 'bauen',
        art: 'bauen',
        titel: 'Top Kick bauen',
        kurz: 'Fertiges Kick-Sample, Decay auf 10 bis 18',
        bloecke: [
          { t: 'text', text: 'Nimm hierfür ein fertiges Kick Sample und stelle den {{Decay}} runter auf 10 bis 18, sodass nur der Attack eines fertigen Kick Samples bleibt.' },
          {
            t: 'regler',
            regler: [{ name: 'Decay', bereich: [10, 18], hl: true, info: 'nur der Attack bleibt' }],
          },
          {
            t: 'sound',
            titel: 'Vorher / nachher',
            varianten: [
              { name: 'Fertiges Kick Sample', sound: 'kick', params: { ...KICK, decay: 0.32 }, text: 'Decay offen' },
              { name: 'Decay 10–18', sound: 'kick', params: KICK, text: 'nur der Attack' },
            ],
          },
          { t: 'text', text: 'Bearbeite diesen mit {{IFX}} oder {{Modulation}} bis dir dieser gefällt.' },
          { t: 'regler', regler: [{ name: 'IFX' }, { name: 'Modulation' }], text: 'Nach Gehör – bis er dir gefällt.' },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Bass
  {
    id: 'bass',
    titel: 'Bass',
    farbe: '#ffa53d',
    icon: 'bass',
    vorschau: { spuren: [SP.kick, SP.bass] },
    artikel: [
      {
        id: 'legen',
        art: 'legen',
        titel: 'Bass legen',
        kurz: 'Immer zwischen den Top Kicks',
        bloecke: [
          { t: 'pattern', titel: 'Bass', ansicht: 'pads', spuren: [SP.bass, SP.kick] },
          { t: 'text', text: 'Der Bass einer Kick bildet zusammen mit dem Attack die typische Hardtekk Kick. Dieser liegt immer zwischen den Top Kicks und sollte bestenfalls enden, bevor der nächste Top Kick spielt. Arbeite hierfür mit dem {{Decay}}.' },
          {
            t: 'sound',
            titel: 'Endet der Bass vor dem nächsten Top Kick?',
            varianten: [
              { name: 'Bass zu lang', sound: 'bass', spuren: [SP.kick, { ...SP.bass, params: { ...BASS, laenge: 0.3, decay: 0.6 } }], text: 'läuft in den nächsten Top Kick' },
              { name: 'Bass endet rechtzeitig', sound: 'bass', spuren: [SP.kick, SP.bass], text: 'Decay passt' },
            ],
          },
        ],
      },
      {
        id: 'bauen',
        art: 'bauen',
        titel: 'Bass bauen',
        kurz: 'Saw Oszillator oder Bass-Sample, Pitch runter, LPF',
        bloecke: [
          { t: 'text', text: 'Nimm hierfür entweder einen Saw Oszillator oder ein sehr basslastiges Sample.' },
          { t: 'text', text: 'Dreh den {{Pitch}} runter. Stelle den {{Filter}} auf LPF (Low Pass Filter), um nur niedrige Frequenzen durchzulassen. Drehe den {{Filter}} Regler runter, bis nur noch tiefe Töne zu hören sind.' },
          {
            t: 'regler',
            regler: [
              { name: 'Pitch', richtung: 'runter', hl: true },
              { name: 'Filter', wert: 20, anzeige: 'LPF' },
              { name: 'Filter Regler', richtung: 'runter', hl: true },
            ],
          },
          { t: 'filter', typ: 'LPF', cutoff: 30, text: 'Nur die tiefen Töne kommen durch.' },
          { t: 'text', text: 'Arbeite mit {{Resonance}}, {{EG Int}} und {{IFX}} Effekten (Distortion, Overdrive, oder ähnliche), bis dir der Bass gefällt. Hier muss man wirklich einfach rumprobieren.' },
          { t: 'regler', regler: [{ name: 'Resonance' }, { name: 'EG Int' }, { name: 'IFX' }], text: 'Rumprobieren, bis dir der Bass gefällt.' },
          {
            t: 'sound',
            titel: 'Vorher / nachher',
            varianten: [
              { name: 'Saw Oszillator', sound: 'bass', params: { note: 'A2', laenge: 0.3, cutoff: 6000, reso: 1, drive: 0, decay: 0.4 }, text: 'unbearbeitet' },
              { name: 'Fertiger Bass', sound: 'bass', params: BASS, text: 'Pitch runter, LPF, IFX' },
            ],
          },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Snare
  {
    id: 'snare',
    titel: 'Snare',
    farbe: '#34d77b',
    icon: 'snare',
    vorschau: { spuren: [SP.kick, SP.snare] },
    artikel: [
      {
        id: 'legen',
        art: 'legen',
        titel: 'Snare legen',
        kurz: 'Auf jedem zweiten Kick',
        bloecke: [
          { t: 'pattern', titel: 'Snare', ansicht: 'pads', spuren: [SP.snare, SP.kick] },
          { t: 'text', text: 'Die Snare spielt auf jedem zweiten Kick. Sie sollte bestenfalls laut genug sein, um nicht vom Kick komplett übertönt zu werden.' },
          {
            t: 'sound',
            titel: 'Laut genug?',
            varianten: [
              { name: 'Snare zu leise', sound: 'snare', spuren: [SP.kick, SP.bass, { ...SP.snare, vol: 0.15 }], text: 'wird vom Kick übertönt' },
              { name: 'Snare laut genug', sound: 'snare', spuren: [SP.kick, SP.bass, SP.snare], text: 'setzt sich durch' },
            ],
          },
        ],
      },
      {
        id: 'bauen',
        art: 'bauen',
        titel: 'Snare bauen',
        kurz: 'Snare Samples mit IFX bearbeiten',
        bloecke: [
          { t: 'text', text: 'Nutze hierfür Snare Samples und bearbeite diese mit {{IFX}} Effekten und anderen bis sie dir gefällt.' },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Hi Hat
  {
    id: 'hihat',
    titel: 'Hi Hat',
    farbe: '#64d2ff',
    icon: 'hat',
    vorschau: { spuren: [SP.bass, SP.hat] },
    artikel: [
      {
        id: 'legen',
        art: 'legen',
        titel: 'Hi Hat legen',
        kurz: 'Liegt auf dem Bass',
        bloecke: [
          { t: 'pattern', titel: 'Hi Hat', ansicht: 'pads', spuren: [SP.hat, SP.bass] },
          { t: 'text', text: 'Die Hi Hat liegt auf dem Bass. Sie sollte bestenfalls laut genug sein, um nicht vom Bass komplett übertönt zu werden.' },
          {
            t: 'sound',
            titel: 'Laut genug?',
            varianten: [
              { name: 'Hi Hat zu leise', sound: 'hat', spuren: [SP.kick, SP.bass, { ...SP.hat, vol: 0.12 }], text: 'wird vom Bass übertönt' },
              { name: 'Hi Hat laut genug', sound: 'hat', spuren: [SP.kick, SP.bass, SP.hat], text: 'setzt sich durch' },
            ],
          },
        ],
      },
      {
        id: 'bauen',
        art: 'bauen',
        titel: 'Hi Hat bauen',
        kurz: 'Hi Hat Samples mit IFX bearbeiten',
        bloecke: [
          { t: 'text', text: 'Nutze hierfür Hi Hat Samples und bearbeite diese mit {{IFX}} Effekten und anderen bis sie dir gefällt.' },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Melo
  {
    id: 'melo',
    titel: 'Melo',
    farbe: '#b57cff',
    icon: 'note',
    vorschau: { abspielen: false, spuren: [{ name: 'Sample Melo', sound: 'lead', steps: P.melo }] },
    artikel: [
      {
        id: 'sample',
        art: 'legen',
        titel: 'Sample Melo',
        kurz: '4 Bars, nur auf den ersten Step',
        bloecke: [
          { t: 'pattern', titel: 'Sample Melo', ansicht: 'pads', abspielen: false, spuren: [{ name: 'Sample Melo', sound: 'lead', steps: P.melo }] },
          { t: 'text', text: 'Ein 4 Bar langes Sample, welches vorher passend zugeschnitten wurde, legst du nur auf den ersten Step im Sequencer, da das Sample über alle 4 Bars spielt, und dann wieder von vorne anfängt.' },
          { t: 'warnung', titel: 'Wichtig', text: 'Du kannst die BPM des Samples nicht ändern. Das heißt das Pattern muss dieselbe BPM haben wie das Sample, wenn es sich perfekt loopen soll. Andernfalls ist die Melo nicht im Takt und wird am Ende abgeschnitten oder endet zu früh.' },
          {
            t: 'loop',
            titel: 'Sample-BPM gegen Pattern-BPM',
            takte: 4,
            items: [
              { name: 'Gleiche BPM', laenge: 4, text: 'loopt perfekt' },
              { name: 'Andere BPM', laenge: 4.7, text: 'wird am Ende abgeschnitten' },
              { name: 'Andere BPM', laenge: 3.3, text: 'endet zu früh' },
            ],
          },
        ],
      },
      {
        id: 'einspielen',
        art: 'bauen',
        titel: 'Selbst eingespielte Melo',
        kurz: 'Mit dem Keyboard einspielen',
        bloecke: [
          { t: 'text', text: 'Du kannst außerdem mithilfe von [[Keyboard]] selbst Melos einspielen.' },
          {
            t: 'schritte',
            items: [
              { text: 'Nimm hierfür einen Oszillator, bearbeite diesen bis er dir vom Ton gefällt.' },
              { text: 'Drücke nun die [[Record]] Taste und spiele die gewünschte Melo im [[Keyboard]] ein.' },
              { text: 'Diese ist nun aufgenommen.' },
            ],
          },
          {
            t: 'tipp',
            titel: 'Fehler gemacht?',
            text: 'Gefällt sie dir nicht, oder du hast einen Fehler gemacht beim Einspielen, drücke [[Part Erase]] und halte das Pad gedrückt, auf dem die Melo ist, während der Sequencer läuft. Warte alle 4 Bars ab. Die Melo ist nun gelöscht und du kannst von vorn anfangen.',
          },
          { t: 'tasten', titel: 'Melo löschen', folge: [['Part Erase', 'Pad']], text: 'Gedrückt halten, während der Sequencer läuft – alle 4 Bars abwarten.' },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Tipps und Tricks
  {
    id: 'tipps',
    titel: 'Tipps und Tricks',
    untertitel: 'Von Krimzor höchstpersönlich',
    farbe: '#ffd60a',
    icon: 'sparkle',
    artikel: [],
  },
];

export const ARTEN = {
  grundlagen: { label: 'Grundlagen', icon: 'book' },
  legen: { label: 'Legen', icon: 'grid' },
  bauen: { label: 'Bauen', icon: 'sliders' },
  wissen: { label: 'Wissen', icon: 'bulb' },
};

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
//   touchpad  { titel, x:[links,rechts], xname, y:[unten,oben], yname, punkt:[x,y], halten, verlauf, text }
//   glide     { titel, ohne?, mit?, text }       Ton springt / gleitet zwischen zwei Noten
//   anzeige   { titel?, items:[['Chain Mode','On']], text }   Display-Anzeige(n)
//   kette     { titel, items:[{ name, text }], zurueck, text }  Abfolge mit Pfeilen
//   ueberlappung { titel, toene, items:[{ name, mono, text }] }  zweimal ausgelöst: übereinander (Poly) oder abgeschnitten (Mono)
//   schritte  { titel, items:[ "Text" | { text, tasten:[…], anzeige:['Length','4'] } ] }  Anleitung, optional Tasten/Display
//   tasten    { titel, folge:[ "PLAY", ["SHIFT","PART"], … ] }           Tastenfolge (Array = gleichzeitig drücken)
//   zahlen    { items:[{ wert, label }] }        Große Kennzahlen
//   tipp | warnung | fakt  { titel, text }      Hinweis-Kästen
//   bild      { src, text }                     Eigenes Bild (Datei z. B. in icons/handbuch/)
//
// Sounds für pattern/sound/rolle: kick, snare, clap, hat, offenehat, bass, lead (= melo)
//
// Lektion:  { id, titel, untertitel?, farbe, icon, breit?, vorschau?: { bpm, spuren }, artikel: [] }
// Artikel:  { id, art: 'grundlagen' | 'legen' | 'bauen' | 'wissen' | 'tipp', titel, kurz?, gruppe?, entwurf?, bloecke: [] }
//           gruppe: Zwischenüberschrift in der Artikelliste (z. B. „Für Neulinge“)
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
const BASS = { note: 'E1', laenge: 0.15, cutoff: 110, reso: 0.7, drive: 0.3, decay: 0.6, welle: 'sinus', fall: 4 };

// Mono/Poly: langer Ton und ein höherer, der später dazukommt
const MELO = { cutoff: 2600, decay: 2, detune: 10 };
const MELO_LANG = { sound: 'lead', noten: 'A3 - - - - - - - - - - - . . . .', params: MELO };
const MELO_HOCH = { sound: 'lead', noten: '. . . . E4 - - - - - - - - - . .', params: MELO };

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
              { name: 'Saw Oszillator', sound: 'bass', params: { note: 'E2', laenge: 0.3, cutoff: 6000, reso: 1, drive: 0, decay: 0.4 }, text: 'unbearbeitet' },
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
    artikel: [
      // ---------------------------------------------- Für Neulinge
      {
        id: 'speichern',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Pattern speichern',
        kurz: 'Write und Shift + Write',
        bloecke: [
          { t: 'text', text: 'Drücke [[Write]] im Hauptmenü des Patterns, um dieses speichern zu können. Halte [[Shift]] gedrückt und drücke [[Write]], um das Pattern zu speichern und den Namen des Patterns beliebig zu ändern.' },
          { t: 'tasten', titel: 'Speichern', folge: ['Write'] },
          { t: 'tasten', titel: 'Speichern und Namen ändern', folge: [['Shift', 'Write']], text: 'Shift gedrückt halten, dann Write drücken.' },
        ],
      },
      {
        id: 'variation',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Variation im Pattern',
        kurz: 'Instrumente in den 4 Bars anders legen, Parts mit Trigger auslösen',
        bloecke: [
          { t: 'text', text: 'Willst du in deinem Pattern ein wenig Spannung reinbringen, so kannst du die Instrumente deines Patterns in den 4 Bars auch anders legen und variieren. Wie zum Beispiel:' },
          {
            t: 'pattern',
            titel: 'Beispiel',
            taktnamen: ['Ohne Variation', 'Mit Variation'],
            spuren: [
              { name: 'Kick', sound: 'kick', params: KICK, steps: '■□□□ ■□□□ ■□□□ ■□□□  ■□□□ ■□□□ ■□□□ ■□■□' },
              { name: 'Snare', sound: 'snare', steps: '□□□□ ■□□□ □□□□ ■□□□  □□□□ ■□□□ □□□□ ■□■□' },
              { name: 'Hi Hat', sound: 'hat', vol: 0.8, steps: '□□■□ □□■□ □□■□ □□■□  □□■□ □□■□ ■□■□ ■□■□' },
            ],
            text: 'Abspielen: erst ohne, dann mit Variation – achte auf das Ende.',
          },
          { t: 'text', text: '## Live mit Trigger\nAußerdem kannst du während des Spielens manuell Variation reinbringen, indem du mit [[Trigger]] selbst Parts auslöst. Du kannst zum Beispiel das Pad mit deinem Kick auslösen, um ihn so öfter spielen zu lassen. Dabei solltest du üben, im Takt zu bleiben. Das kommt aber mit der Zeit.' },
          { t: 'tasten', titel: 'Part auslösen', folge: ['Trigger', 'Pad'] },
          { t: 'text', text: '## Pad auswählen, ohne es zu spielen\nHältst du [[Trigger]] gedrückt und berührst ein beliebiges Pad, kannst du ein anderes Pad auswählen, ohne dieses spielen zu lassen. Das ist sehr nützlich, wenn du gerade live spielst und das Pad nicht auslösen willst. Alternativ funktioniert das auch mit den [[< Part]] [[Part >]] Tasten.' },
          { t: 'tasten', titel: 'Auswählen ohne Auslösen', folge: [['Trigger', 'Pad']], text: 'Trigger gedrückt halten und ein Pad berühren.' },
          { t: 'tasten', titel: 'Alternativ', folge: ['< Part', 'Part >'] },
        ],
      },
      {
        id: 'touchpad',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Das Touchpad',
        kurz: 'Gate Arp, Master Fx, Touch Scale, MFX Hold',
        bloecke: [
          { t: 'text', text: 'Das Touchpad hat verschiedene Modi und Funktionen.' },
          { t: 'text', text: '## Gate Arp\nIst [[Gate Arp]] aktiv, kannst du das aktuell ausgewählte Pad im ⅛ Takt schnell hintereinander spielen lassen. Dabei sind standardmäßig von links nach rechts 2 Oktaven eingestellt. Das heißt, je nachdem wo du das Touchpad berührst, hat der Ton unterschiedliche Tonhöhen (links tief, rechts hoch).' },
          { t: 'touchpad', titel: 'Gate Arp', x: ['tief', 'hoch'], xname: '2 Oktaven', verlauf: true, punkt: [0.7, 0.5], text: 'Links tief, rechts hoch.' },
          { t: 'text', text: '## Master Fx\nIst [[Master Fx]] aktiv, dient das Touchpad dazu, einen ausgewählten Effekt auf alle Parts, welche MFX Send aktiviert haben, anzuwenden. Dabei können die Achsen des Touchpads die Intensität des Effektes und andere (vom Effekt abhängige) Variablen einstellen. Den aktiven MFX Effekt kannst du im Pattern Menü wechseln.' },
          { t: 'touchpad', titel: 'Master Fx', x: [' ', ' '], xname: 'X', y: [' ', ' '], yname: 'Y', punkt: [0.38, 0.32], text: 'X und Y stellen die Intensität des Effektes und andere, vom Effekt abhängige Werte ein.' },
          { t: 'text', text: '## Touch Scale\n[[Touch Scale]] wird mit der Blechtribe Firmware zum 2. Master FX. Damit kannst du schnell per Knopfdruck den MFX Effekt wechseln, ohne dafür ins Menü gehen zu müssen.' },
          { t: 'text', text: '## MFX Hold\nIst [[MFX Hold]] aktiv, wird der ausgewählte MFX Effekt gehalten, auch nach Loslassen des Pads. (X und Y bleiben genau dort, wo du das Touchpad zuletzt berührt hattest.)' },
          { t: 'touchpad', titel: 'MFX Hold', x: [' ', ' '], xname: 'X', y: [' ', ' '], yname: 'Y', punkt: [0.66, 0.42], halten: true, text: 'Der Punkt bleibt dort, wo du zuletzt berührt hast.' },
        ],
      },
      {
        id: 'ampeg',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Amp EG',
        kurz: 'Hüllkurve mit Attack und Decay',
        bloecke: [
          { t: 'text', text: 'Aktivierst du [[Amp EG]], kannst du die Hüllkurve eines Pads mit {{Attack}} und {{Decay}} einstellen. Dabei bestimmt Attack, wie schnell der Ton nach dem Spielen die volle Lautstärke erreicht, und Decay, wie lang der Ton nach dem Spielen ausklingt.' },
          {
            t: 'huelle',
            ad: true,
            a: 30,
            d: 80,
            titel: 'Amp EG',
            legende: [['Attack', 'wie schnell der Ton die volle Lautstärke erreicht'], ['Decay', 'wie lang der Ton ausklingt']],
          },
        ],
      },
      {
        id: 'edit',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Edit Drehregler',
        kurz: 'Klang des Oszillators oder Startpunkt des Samples',
        bloecke: [
          { t: 'text', text: 'Bei Oszillatoren verändert der {{Edit}} Drehregler den Klang des Oszillators. Bei Samples kannst du damit einstellen, wo das Sample starten soll. Du kannst also den vorderen Teil des Samples zuschneiden.' },
          {
            t: 'sound',
            titel: 'Sample mit Edit zuschneiden',
            varianten: [
              { name: 'Ganzes Sample', sound: 'kick', params: { ...KICK, decay: 0.3 }, text: 'Start ganz vorne' },
              { name: 'Edit aufgedreht', sound: 'kick', params: { ...KICK, decay: 0.3 }, start: 0.25, text: 'vorderer Teil fehlt' },
            ],
          },
        ],
      },
      {
        id: 'menuregler',
        gruppe: 'Für Neulinge',
        art: 'tipp',
        titel: 'Menüdrehregler',
        kurz: 'Mit Shift in Zehnerschritten',
        bloecke: [
          { t: 'text', text: 'Hältst du [[Shift]] gedrückt und drehst am {{Menüdrehregler}} im Patternmenü, bewegst du dich in Zehnerschritten. Bei der BPM Einstellung kannst du gleichermaßen auch Kommazahlen einstellen.' },
          { t: 'tasten', titel: 'Zehnerschritte', folge: [['Shift']], text: 'Shift gedrückt halten und am Menüdrehregler drehen.' },
        ],
      },

      // ---------------------------------------------- Für Fortgeschrittene
      {
        id: 'shortcuts',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Shortcuts',
        kurz: 'Shift + Pad 1 bis 16',
        bloecke: [
          { t: 'text', text: 'Mit [[Shift]] + [[Pad]] 1 bis 16 kannst du Menüshortcuts aufrufen. Somit kommst du schneller zu bestimmten Menüpunkten, ohne dich durch das Menü durchklicken zu müssen.' },
          { t: 'tasten', titel: 'Menüshortcut', folge: [['Shift', 'Pad 1']], text: 'Shift halten und eins der Pads 1 bis 16 drücken.' },
        ],
      },
      {
        id: 'filter',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Filter',
        kurz: 'LPF, HPF oder BPF mehrmals drücken',
        bloecke: [
          { t: 'text', text: 'Drückst du mehrmals auf [[LPF]], [[HPF]] oder [[BPF]], kannst du zwischen verschiedenen Arten von Filtern auswählen. Jeder filtert etwas anders.' },
          { t: 'filter', typen: ['LPF', 'HPF', 'BPF'], cutoff: 64, text: 'Hell = kommt durch.' },
        ],
      },
      {
        id: 'glide',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Glide',
        kurz: 'Shift + Pitch Rad',
        bloecke: [
          { t: 'text', text: 'Hältst du [[Shift]] gedrückt und drehst am {{Pitch}} Rad, kannst du die Intensität des Glides eines Pads einstellen. Damit gleitet der Ton zwischen verschieden gespielten Noten.' },
          { t: 'glide', titel: 'Zwei Noten nacheinander' },
        ],
      },
      {
        id: 'monopoly',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Mono/Poly',
        kurz: 'Überlappen oder abschneiden',
        bloecke: [
          { t: 'text', text: 'Ist ein Part auf Poly eingestellt, kann dieser nach doppeltem Abspielen übereinander laufen, bis er ausgeklungen ist. Ist er auf Mono eingestellt, schneidet ein weiteres Spielen des Tons den ersten komplett ab und spielt dann zu Ende. Das ist praktisch, wenn die Hardtekk Kick sich nach mehrfachem Auslösen nicht überlappen, sondern immer nur „einzeln“ spielen soll.' },
          {
            t: 'ueberlappung',
            titel: 'Langer Melo-Ton, dann ein höherer Ton darüber',
            toene: ['A3', 'E4'],
            items: [
              { name: 'Poly', text: 'beide klingen zusammen' },
              { name: 'Mono', mono: true, text: 'der zweite schneidet den ersten ab' },
            ],
          },
          {
            t: 'sound',
            titel: 'Anhören',
            varianten: [
              { name: 'Poly', sound: 'lead', bpm: 120, spuren: [MELO_LANG, MELO_HOCH], text: 'erster Ton klingt weiter' },
              { name: 'Mono', sound: 'lead', bpm: 120, spuren: [{ ...MELO_LANG, noten: 'A3 - - - . . . . . . . . . . . .' }, MELO_HOCH], text: 'erster Ton wird abgeschnitten' },
            ],
          },
        ],
      },
      {
        id: 'priority',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Part Priority',
        kurz: 'Wichtige Parts nicht abschneiden lassen',
        bloecke: [
          { t: 'text', text: 'Die Korg hat eine begrenzte Anzahl an sogenannten Stimmen. Diese werden durch aktive, laufende Pads und Effekte aufgebraucht. Hast du viele Pads gleichzeitig laufen, auf denen auch viele Effekte an sind, kommt die Korg schnell an ihre Grenze. Dabei kann es dazu kommen, dass bestimmte einzelne Töne nicht mehr abgespielt werden können oder bereits laufende Töne abgeschnitten werden.' },
          { t: 'text', text: 'Stellst du die Part Priority eines Pads auf High, wird dieser Part bevorzugt und spielt, ohne gestört zu werden. Dafür werden dann andere Parts unterdrückt. Das ist praktisch, wenn ein wichtiger Part, wie z. B. ein Melo Sample, nicht einfach während des Spielens abgeschnitten werden soll.' },
          { t: 'anzeige', items: [['Part Priority', 'High']] },
          {
            t: 'loop',
            titel: 'Melo Sample, wenn die Stimmen knapp werden',
            takte: 4,
            items: [
              { name: 'Ohne Part Priority High', laenge: 2.4, text: 'wird abgeschnitten' },
              { name: 'Part Priority High', laenge: 4, text: 'spielt ungestört' },
            ],
          },
        ],
      },
      {
        id: 'stepedit',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Step Edit',
        kurz: 'Noten pro Step einstellen',
        bloecke: [
          { t: 'text', text: 'Im Step Edit kannst du für jeden Step im Sequencer Noten einstellen, um eine Melodie auf einem Pad zu bauen, ohne diese manuell einspielen zu müssen.' },
          { t: 'rolle', titel: 'Beispiel: eine Note pro Step', sound: 'lead', noten: 'A3 . C4 . E4 . A3 . G3 . C4 . E4 . G3 .', text: 'Jeder Step bekommt seine eigene Note.' },
        ],
      },
      {
        id: 'copypart',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Copy Part',
        kurz: 'Parts aus anderen Patterns kopieren',
        bloecke: [
          { t: 'text', text: 'Unter Part Utility kannst du Parts vom jetzigen oder von anderen Patterns auf das jetzige kopieren. Damit kannst du z. B. eine Kick eines anderen Patterns auf dein jetziges kopieren.' },
          { t: 'kette', titel: 'Beispiel', items: [{ name: 'Kick', text: 'aus anderem Pattern' }, { name: 'Part Utility', text: 'Copy Part' }, { name: 'Kick', text: 'in deinem Pattern' }] },
        ],
      },
      {
        id: 'chain',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Chain Mode',
        kurz: 'Patterns aneinanderreihen',
        bloecke: [
          { t: 'text', text: 'Unter Global Parameters kannst du Chain Mode anschalten. Tust du dies, kannst du ab sofort Patterns aneinanderreihen. Chained Patterns wechseln dann automatisch auf das zuvor eingestellte Zielpattern, wenn diese am Ende angelangt sind.' },
          { t: 'anzeige', items: [['Chain Mode', 'On']] },
          { t: 'kette', titel: 'Am Ende geht es automatisch weiter', items: [{ name: 'Pattern', text: 'läuft bis zum Ende' }, { name: 'Zielpattern', text: 'startet automatisch' }] },
        ],
      },
      {
        id: 'plus12',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: '+12dB',
        kurz: 'Zu leise Samples lauter machen',
        bloecke: [
          { t: 'text', text: 'Ist dir ein Sample zu leise, obwohl {{Level}} schon komplett aufgedreht ist, kannst du im Sample Edit dein Sample auswählen und Play Level auf +12dB stellen.' },
          { t: 'regler', regler: [{ name: 'Level', wert: 127, anzeige: 'voll', info: 'reicht nicht' }] },
          {
            t: 'schritte',
            items: [
              { text: 'Im Sample Edit dein Sample auswählen' },
              { text: 'Play Level auf +12dB stellen', anzeige: ['Play Level', '+12dB'] },
            ],
          },
          { t: 'warnung', titel: 'Damit es bleibt', text: 'Damit das auch bleibt, wenn du die Korg neu startest, musst du unter Data Utility einmal Export all Samples durchführen.' },
        ],
      },
      {
        id: 'resampling',
        gruppe: 'Für Fortgeschrittene',
        art: 'tipp',
        titel: 'Resampling',
        kurz: 'Shift + Record',
        bloecke: [
          { t: 'text', text: 'Drücke [[Shift]] + [[Record]], um ins Resampling Menü zu kommen. Dort kannst du Töne, welche du vorher eingestellt hast, recorden und als eigenes Sample speichern. Auf dieses kannst du dann erneut Effekte packen. Somit kannst du mehrere Effekte auf einen Ursprungston anwenden.' },
          { t: 'tasten', titel: 'Resampling Menü', folge: [['Shift', 'Record']] },
          { t: 'kette', titel: 'Effekte stapeln', items: [{ name: 'Ursprungston', text: 'mit Effekten' }, { name: 'Resampling', text: 'recorden' }, { name: 'Eigenes Sample', text: 'erneut Effekte drauf' }], zurueck: true },
        ],
      },
    ],
  },
];

export const ARTEN = {
  grundlagen: { label: 'Grundlagen', icon: 'book' },
  legen: { label: 'Legen', icon: 'grid' },
  bauen: { label: 'Bauen', icon: 'sliders' },
  wissen: { label: 'Wissen', icon: 'bulb' },
  tipp: { label: 'Tipp', icon: 'sparkle' },
};

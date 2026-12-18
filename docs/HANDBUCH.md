# Handbuch – Inhalte schreiben

Der Tab **Handbuch** zeigt das Anfänger-Handbuch „Hardtekk auf der Korg Electribe 2 Sampler“.
Der komplette Inhalt steht in [`js/handbuch-inhalt.js`](../js/handbuch-inhalt.js); Darstellung und
Hörbeispiele erledigt die App. `npm test` prüft den Inhalt auf Tippfehler (unbekannte Bausteine,
Sounds, Noten …).

## Aufbau

```
LEKTIONEN          Neues Pattern · Top Kick · Bass · Snare · Hi Hat · Melo · Tipps und Tricks
 └─ artikel        z. B. „Top Kick legen“ (art: grundlagen | legen | bauen | wissen)
     └─ bloecke    Text, Pattern, Regler, Hüllkurve, Sound-Vergleich …
```

```js
{
  id: 'kick', titel: 'Kick', untertitel: 'Das Fundament', farbe: '#ff5a52', icon: 'kick',
  vorschau: { spuren: [{ name: 'Top Kick', sound: 'kick', steps: '■□□□ ■□□□ ■□□□ ■□□□' }] },
  artikel: [
    { id: 'legen', art: 'legen', titel: 'So legst du die Kick', kurz: 'Untertitel', bloecke: [ … ] },
  ],
}
```

`breit: true` an einer Lektion zeigt sie auf der Startseite über die ganze Breite.

`gruppe: 'Für Neulinge'` an Artikeln setzt Zwischenüberschriften in der Artikelliste.

`entwurf: true` an einem Artikel zeigt den Hinweis „Entwurf · Text folgt“ – entfernen, sobald der Text fertig ist.

## Bausteine

| `t` | Felder | Darstellung |
|---|---|---|
| `text` | `text` | Fließtext. Leerzeile = neuer Absatz, `**fett**`, `*kursiv*`, Zeilen mit `- ` = Liste, `## ` = Zwischentitel, `[[Record]]` = Taste als graues 3D-Kästchen, `{{Decay}}` = Regler-Markierung |
| `pattern` | `bpm?`, `spuren: [{ name, sound, steps \| noten, params, vol?, mono? }]`, `titel?`, `text?`, `ansicht: 'pads'?`, `abspielen: false?`, `taktnamen?` | 16tel-Raster wie ein Step-Sequencer, umschaltbar auf die 16 Electribe-Pads, mit Abspielen und Laufpunkt. Mehr als 16 Steps = mehrere Takte. `ansicht: 'pads'` zeigt zuerst die Pads, `abspielen: false` blendet den Abspielknopf aus, ohne `bpm` wird mit 180 BPM abgespielt und keine BPM angezeigt |
| `rolle` | `bpm`, `sound`, `noten`, `params?`, `titel?`, `text?` | Pianorolle für Bass/Melo mit Abspielen |
| `regler` | `titel?`, `text?`, `regler: [{ name, wert?, bereich?, anzeige?, richtung?, min?, max?, hl?, info? }]` | Drehregler. Standard 0–127, `min: -63, max: 63` = Mittelstellung. `bereich: [10, 18]` = Bereich, `anzeige: 'LPF'` = eigener Text statt Zahl, `richtung: 'runter' \| 'hoch'` = Pfeil, ohne `wert`/`bereich` = „nach Gehör“. `hl: true` hebt hervor, `info` = kleine Notiz |
| `huelle` | `titel?`, `a`, `d`, `s`, `r` (0–127), `ad?`, `legende?` | Gezeichnete Hüllkurve. `ad: true` = nur Attack und Decay (Amp EG), `legende: [['Attack', 'Erklärung'], …]` |
| `sound` | `titel?`, `varianten: [{ name, sound, params?, text? } \| { name, sound, spuren, text? }]` | Wellenformen nebeneinander zum Anhören (z. B. vorher/nachher). Mit `spuren` wird ein ganzer Takt gerendert (z. B. Snare zu leise / laut genug). `start: 0.25` schneidet das erste Viertel ab (Startpunkt). Gleicher Zeitmaßstab für alle Varianten |
| `schritte` | `titel?`, `items: ["Text", { text, tasten?: [...], anzeige?: ['Length', '4'] }]` | Nummerierte Anleitung, optional mit Tasten und Display-Anzeige |
| `tasten` | `titel?`, `folge: ["PLAY", ["SHIFT", "PART"], "Pad 5"]` | Tastenfolge. Array = gleichzeitig drücken, `"Pad n"` wird als leuchtendes Pad gezeichnet |
| `filter` | `titel?`, `typ: 'LPF' \| 'HPF' \| 'BPF'` oder `typen: ['LPF', 'HPF', 'BPF']`, `cutoff` (0–127), `text?` | Filterkurve: was durchkommt, was gefiltert wird. Mit `typen` mehrere klein nebeneinander |
| `loop` | `titel?`, `takte` (Standard 4), `items: [{ name, laenge, text? }]` | Sample-Länge gegen Pattern-Länge: passt / wird abgeschnitten / endet zu früh |
| `lektionen` | `ids: ['kick', …]` | Karten, die auf Lektionen verweisen (mit Mini-Pads) |
| `touchpad` | `titel?`, `x: [links, rechts]`, `xname?`, `y: [unten, oben]`, `yname?`, `punkt: [0–1, 0–1]`, `halten?`, `verlauf?`, `text?` | Touchpad der Electribe mit Achsen und Berührpunkt. `halten: true` = Punkt bleibt („gehalten“), `verlauf: true` = Farbverlauf tief→hoch |
| `glide` | `titel?`, `ohne?`, `mit?`, `text?` | Zwei Noten: Ton springt (ohne Glide) oder gleitet (mit Glide) |
| `anzeige` | `titel?`, `items: [['Chain Mode', 'On']]`, `text?` | Display-Anzeige(n) der Electribe |
| `kette` | `titel?`, `items: [{ name, text? }]`, `zurueck?`, `text?` | Abfolge mit Pfeilen (z. B. Chain Mode, Resampling). `zurueck: true` = Kreislauf-Symbol am Ende |
| `ueberlappung` | `titel?`, `toene?: ['A3', 'E4']`, `items: [{ name, mono?, text? }]` | Ein Ton zweimal ausgelöst: übereinander (Poly) oder der erste abgeschnitten (`mono: true`) |
| `zahlen` | `items: [{ wert, label }]` | Große Kennzahlen |
| `tipp` / `warnung` / `fakt` | `titel?`, `text` | Farbige Hinweis-Kästen |
| `bild` | `src`, `text?` | Eigenes Bild (z. B. `icons/handbuch/kick.jpg`); ohne `src` ein Platzhalter |

### Steps schreiben

`■` oder `X` = Schlag, `x` = leiserer Schlag, `□` oder `.` = Pause. Leerzeichen und `|` sind egal:

```
'■□□□ ■□□□ ■□□□ ■□□□'       Top Kick auf jedem Takt (wie auf den Pads)
'X...X...X...X...'           Kick auf jeder Zählzeit
'x.x. x.x. x.x. x.x.'        8tel
```

### Noten schreiben

Ein Eintrag pro 16tel, getrennt durch Leerzeichen: Note (`A1`, `C#2`, `Eb3`, `H2`), `-` = vorherige Note halten, `.` = Pause.

```
'A1 - . A1 C2 - . . G1 - - - . . . .'
```

### Sounds für die Hörbeispiele

`kick`, `snare`, `clap`, `hat`, `offenehat`, `bass`, `lead` (= `melo`). Optionale `params`:

| Sound | params |
|---|---|
| kick | `start` (Hz), `ende` (Hz), `pitch` (s), `decay` (s), `drive` (0–1), `klick` (0–1) |
| snare | `ton` (Hz), `decay` (s), `rauschen` (0–1) |
| clap | `decay` (s) |
| hat / offenehat | `decay` (s) |
| bass | `note`, `laenge` (s), `cutoff` (Hz), `reso`, `drive` (0–1), `decay` (s), `welle` (`'saw'` oder `'sinus'` = verzerrter Sinus, tief und warm), `fall` (Pitch-Abfall am Anfang in Halbtönen) |
| lead | `note`, `laenge` (s), `cutoff` (Hz), `detune` (Cent), `decay` (s) |

Die Hörbeispiele sind synthetisch und dienen der Veranschaulichung – sie klingen nicht exakt wie die Electribe.

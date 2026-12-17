# Handbuch – Inhalte schreiben

Der Tab **Handbuch** zeigt das Anfänger-Handbuch „Hardtekk auf der Korg Electribe 2 Sampler“.
Der komplette Inhalt steht in [`js/handbuch-inhalt.js`](../js/handbuch-inhalt.js); Darstellung und
Hörbeispiele erledigt die App. `npm test` prüft den Inhalt auf Tippfehler (unbekannte Bausteine,
Sounds, Noten …).

## Aufbau

```
LEKTIONEN          Kick · Bass · Snare · Hi-Hat · Melo
 └─ artikel        z. B. „So legst du die Kick“ (art: legen | bauen | wissen)
     └─ bloecke    Text, Pattern, Regler, Hüllkurve, Sound-Vergleich …
```

```js
{
  id: 'kick', titel: 'Kick', untertitel: 'Das Fundament', farbe: '#ff5a52', icon: 'kick',
  vorschau: { bpm: 180, spuren: [{ name: 'Kick', sound: 'kick', steps: 'X...X...X...X...' }] },
  artikel: [
    { id: 'legen', art: 'legen', titel: 'So legst du die Kick', kurz: 'Untertitel', bloecke: [ … ] },
  ],
}
```

`entwurf: true` an einem Artikel zeigt den Hinweis „Entwurf · Text folgt“ – entfernen, sobald der Text fertig ist.

## Bausteine

| `t` | Felder | Darstellung |
|---|---|---|
| `text` | `text` | Fließtext. Leerzeile = neuer Absatz, `**fett**`, `*kursiv*`, Zeilen mit `- ` = Liste, `## ` = Zwischentitel |
| `pattern` | `bpm`, `spuren: [{ name, sound, steps \| noten, params }]`, `titel?`, `text?` | 16tel-Raster wie ein Step-Sequencer, umschaltbar auf die 16 Electribe-Pads, mit Abspielen und Laufpunkt. Mehr als 16 Steps = mehrere Takte |
| `rolle` | `bpm`, `sound`, `noten`, `params?`, `titel?`, `text?` | Pianorolle für Bass/Melo mit Abspielen |
| `regler` | `titel?`, `regler: [{ name, wert, min?, max?, hl?, info? }]` | Drehregler mit Wert. Standard 0–127, `min: -63, max: 63` = Mittelstellung. `hl: true` hebt hervor, `info` = kleine Notiz |
| `huelle` | `titel?`, `a`, `d`, `s`, `r` (0–127) | Gezeichnete Hüllkurve |
| `sound` | `titel?`, `varianten: [{ name, sound, params?, text? }]` | Wellenformen nebeneinander zum Anhören (z. B. vorher/nachher) |
| `schritte` | `titel?`, `items: ["Text", { text, tasten: [...] }]` | Nummerierte Anleitung, optional mit Tasten |
| `tasten` | `titel?`, `folge: ["PLAY", ["SHIFT", "PART"], "Pad 5"]` | Tastenfolge. Array = gleichzeitig drücken, `"Pad n"` wird als leuchtendes Pad gezeichnet |
| `zahlen` | `items: [{ wert, label }]` | Große Kennzahlen |
| `tipp` / `warnung` / `fakt` | `titel?`, `text` | Farbige Hinweis-Kästen |
| `bild` | `src`, `text?` | Eigenes Bild (z. B. `icons/handbuch/kick.jpg`); ohne `src` ein Platzhalter |

### Steps schreiben

`X` = Schlag mit Akzent, `x` = Schlag, `.` = Pause. Leerzeichen und `|` sind egal:

```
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
| bass | `note`, `laenge` (s), `cutoff` (Hz), `reso`, `drive` (0–1), `decay` (s) |
| lead | `note`, `laenge` (s), `cutoff` (Hz), `detune` (Cent), `decay` (s) |

Die Hörbeispiele sind synthetisch und dienen der Veranschaulichung – sie klingen nicht exakt wie die Electribe.

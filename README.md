# Mobile Sample Manager

Web-App (PWA) für den **Korg Electribe 2 Sampler** – läuft im Browser auf Android, iPhone/iPad und am Rechner, auch offline. Alles passiert lokal im Browser, es wird nichts hochgeladen.

## Funktionen

**Bibliothek (`e2sSample.all`)**
- `e2sSample.all` öffnen, alle Slots & Samples anzeigen (optional inkl. leerer Slots), Suche
- Samples abspielen (mit +12 dB-Vorschau), Mini-Wellenform, Speicheranzeige (max. ~25 MB)
- Samples hinzufügen (WAV, MP3, M4A …) – werden automatisch ins Electribe-Format **Mono · 48 kHz · 16 Bit** umgewandelt (hochwertiges Resampling); optional Normalisieren, Stille kürzen
- Mehrfachauswahl (Tippen, lang drücken = Bereich, Shift-Klick)
- Neu anordnen: Drag & Drop am Griff ⋮⋮, ▲/▼, „Verschieben nach Slot …“ („Platz machen“: Auswahl als Block ab Ziel-Slot, dort liegende Samples weichen mit möglichst wenig Bewegung nach vorn oder hinten aus; außerdem „Nach hinten“ und „Tauschen“; mit Vorschau), Sortieren (Name, Kategorie, Länge; optional Lücken schließen)
- Umbenennen – auch mehrere: „Snare“ → Snare 1, Snare 2 … (von oben nach unten)
- +12 dB an/aus (Flag wie im Sample-Edit des Electribe), Loop/One-Shot, Kategorie
- Stille am Ende kürzen (mit Vorschau & Bestätigung, einzeln oder mehrere)
- **Speicher sparen:** Samples um eine Oktave hochpitchen (doppelt so schnell → halbe Länge). Am Electribe den Pitch des Parts auf **−48** stellen (48 Schritte = 12 Halbtöne), dann klingt es wie das Original. Bewusst nur diese eine Stufe: Die Pitch-Skala der Electribe ist nicht linear, nur −48 entspricht exakt 12 Halbtönen. Auch direkt beim Hinzufügen und bei der Übernahme aus dem Melodie-Cutter wählbar
- Speicher-Prüfung: passt ein Sample nicht mehr in die 273 s, erscheint „Sample ist zu groß für den Speicher“ – mit Angebot, es eine Oktave höher einzufügen
- Einzelne Samples als WAV (mehrere als ZIP) speichern
- Rückgängig/Wiederholen, automatisches Zwischenspeichern der Sitzung
- Export der fertigen `e2sSample.all`

**Melodie-Cutter (mehrspurig)**
- Mehrere Songs/Stems gleichzeitig laden (automatisch Mono · 48 kHz) – jede Datei wird eine Spur, BPM wird pro Datei erkannt (plus ÷2, ×2, Tap, manuell)
- Pro Spur 1, 2 oder 4 Takte ausschneiden – mit Beat-Raster, Feinjustierung und „Auf Transient“
- **Synchron schneiden:** Stems desselben Songs (z. B. Vocals + Melodie) verbinden, dann werden sie exakt an derselben Stelle geschnitten und bleiben auf dem Electribe im Takt
- **Nächster Abschnitt:** weitere Spur für die folgenden Takte (bei Sync-Gruppen für alle Stems)
- Time-Stretching auf Ziel-BPM ohne Tonhöhenänderung (Phase-Vocoder für Melodien, WSOLA für Drums)
- Vorhören: Original-Ausschnitt, Ergebnis oder alle ausgewählten Spuren zusammen – mit Metronom
- Sample-Name pro Spur eingebbar; einzeln oder gesammelt in die `.all` übernehmen oder als WAV/ZIP exportieren

## Benutzung

1. Am Electribe im Data-Utility-Menü **Export All Samples** auf die SD-Karte → `e2sSample.all`.
2. Datei in der App öffnen, bearbeiten, **Exportieren**.
3. Datei muss auf der SD-Karte wieder exakt `e2sSample.all` heißen, dann am Gerät **Import All Samples**.
   ⚠️ Das ersetzt alle Samples auf dem Gerät – vorher ein Backup der Originaldatei machen.

Slots: 19–421 (ersetzen Werks-Samples) und 501–999.

## Hosting mit GitHub Pages (kostenlos)

1. Diesen Stand in den Branch `main` mergen.
2. Im Repo: **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
3. Der Workflow `.github/workflows/pages.yml` veröffentlicht die App unter
   `https://<benutzername>.github.io/<repo-name>/`. Diesen Link kannst du an Freunde schicken.
4. Installation: iPhone (Safari) → Teilen → „Zum Home-Bildschirm“; Android (Chrome) → Menü → „App installieren“.

## Lokal starten / testen

```bash
python3 -m http.server 8000   # dann http://localhost:8000 öffnen
npm test                      # Format-, Slot- und DSP-Tests (Node 18+)
```

Kein Build-Schritt, keine Abhängigkeiten – reines HTML/CSS/JavaScript (ES-Module).

## Technik

- `js/e2s.js` – Lesen/Schreiben des `.all`-Formats (16-Byte-Header, 1020 Zeiger, RIFF/WAVE-Samples mit Korg-`esli`-Chunk). Unbekannte Bytes des `esli`-Chunks bleiben erhalten.
- `js/dsp.js` – BPM-Erkennung (Spectral Flux + Autokorrelation), Time-Stretch (Phase-Vocoder mit Phase-Locking, WSOLA), Stille-Erkennung, WAV.
- `js/pitch.js` – Speicher sparen durch Hochpitchen (Sinc-Resampling mit Anti-Aliasing, Marker/Slices werden mitskaliert) und Speicher-Prüfung.
- `js/ops.js` – Slot-Logik (Verschieben, Tauschen, Sortieren, Umbenennen).
- Formatbeschreibung abgeglichen mit der MIT-lizenzierten Bibliothek [e2s-tools](https://github.com/g-battaglia/e2s-tools).

Inoffizielles Fan-Projekt, nicht mit KORG verbunden.

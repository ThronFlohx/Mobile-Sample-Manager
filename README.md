# Mobile Sample Manager

Web-App (PWA) für den **Korg Electribe 2 Sampler** – läuft im Browser auf Android, iPhone/iPad und am Rechner, auch offline. Alles passiert lokal im Browser, es wird nichts hochgeladen.

## Funktionen

**Bibliothek (`e2sSample.all`)**
- `e2sSample.all` öffnen, alle Slots & Samples anzeigen (optional inkl. leerer Slots), Suche
- Samples abspielen (mit +12 dB-Vorschau), Mini-Wellenform, Speicheranzeige (max. ~25 MB)
- Samples hinzufügen (WAV, MP3, M4A …; optional Mono, Normalisieren, Stille kürzen) und löschen
- Mehrfachauswahl (Tippen, lang drücken = Bereich, Shift-Klick)
- Neu anordnen: Drag & Drop am Griff ⋮⋮, ▲/▼, „Verschieben nach Slot …“ (Einfügen mit automatischem Nachrücken oder Tauschen), Sortieren (Name, Kategorie, Länge; optional Lücken schließen)
- Umbenennen – auch mehrere: „Snare“ → Snare 1, Snare 2 … (von oben nach unten)
- +12 dB an/aus (Flag wie im Sample-Edit des Electribe), Loop/One-Shot, Kategorie
- Stille am Ende kürzen (mit Vorschau & Bestätigung, einzeln oder mehrere)
- Einzelne Samples als WAV (mehrere als ZIP) speichern
- Rückgängig/Wiederholen, automatisches Zwischenspeichern der Sitzung
- Export der fertigen `e2sSample.all`

**Loop-Werkstatt**
- Song/Ausschnitt importieren, BPM-Erkennung (plus ÷2, ×2, Tap-Tempo, manuelle Eingabe)
- 1, 2 oder 4 Takte ausschneiden – mit Beat-Raster, Feinjustierung, „Auf Transient“
- Time-Stretching auf Ziel-BPM ohne Tonhöhenänderung (Phase-Vocoder für Melodien, WSOLA für Drums)
- Loop-Vorschau (Original & Ergebnis) mit Metronom, Crossfade gegen Knackser am Loop-Punkt
- Direkt auf einen beliebigen Slot der `.all` übertragen oder als WAV speichern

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
- `js/ops.js` – Slot-Logik (Verschieben, Tauschen, Sortieren, Umbenennen).
- Formatbeschreibung abgeglichen mit der MIT-lizenzierten Bibliothek [e2s-tools](https://github.com/g-battaglia/e2s-tools).

Inoffizielles Fan-Projekt, nicht mit KORG verbunden.

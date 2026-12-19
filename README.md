# Mobile Sample Manager

Web-App (PWA) für den **Korg Electribe 2 Sampler** – läuft im Browser auf Android, iPhone/iPad und am Rechner, auch offline. Alles passiert lokal im Browser, es wird nichts hochgeladen.

## Funktionen

**Bibliothek (`e2sSample.all`)**
- `e2sSample.all` öffnen, alle Slots & Samples anzeigen (optional inkl. leerer Slots), Suche. Die Werks-Slots 19–421 sind eingeklappt – sichtbar sind zuerst die User-Samples ab 501
- Samples abspielen (mit +12 dB-Vorschau), Mini-Wellenform, Speicheranzeige (max. ~25 MB)
- Samples hinzufügen (WAV, MP3, M4A …) – werden automatisch ins Electribe-Format **Mono · 48 kHz · 16 Bit** umgewandelt (hochwertiges Resampling); optional Normalisieren, Stille kürzen
- Mehrfachauswahl (Tippen, lang drücken = Bereich, Shift-Klick)
- Neu anordnen: Drag & Drop am Griff ⋮⋮, ▲/▼, „Verschieben nach Slot …“ („Platz machen“: Auswahl als Block ab Ziel-Slot, dort liegende Samples weichen mit möglichst wenig Bewegung nach vorn oder hinten aus; außerdem „Nach hinten“ und „Tauschen“; mit Vorschau), Sortieren (Name, Kategorie, Länge; optional Lücken schließen)
- Umbenennen – auch mehrere: „Snare“ → Snare 1, Snare 2 … (von oben nach unten)
- +12 dB an/aus (Flag wie im Sample-Edit des Electribe), Loop/One-Shot, Kategorie
- Stille am Ende kürzen (mit Vorschau & Bestätigung, einzeln oder mehrere)
- **Speicher halbieren:** Samples um eine Oktave hochpitchen (doppelt so schnell → halbe Länge). Am Electribe den Pitch des Parts auf **−48** stellen (48 Schritte = 12 Halbtöne), dann klingt es wie das Original. Bewusst nur diese eine Stufe: Die Pitch-Skala der Electribe ist nicht linear, nur −48 entspricht exakt 12 Halbtönen. Auch direkt beim Hinzufügen und bei der Übernahme aus dem Melodie-Cutter wählbar
- Speicher-Prüfung: passt ein Sample nicht mehr in die 273 s, erscheint „Sample ist zu groß für den Speicher“ – mit Angebot, es eine Oktave höher einzufügen
- Einzelne Samples als WAV (mehrere als ZIP) speichern
- Rückgängig/Wiederholen
- **Speichern:** Die zuletzt bearbeitete `.all` (inkl. Pattern-Datei) bleibt in der App gespeichert und öffnet sich beim nächsten Start automatisch – kein erneutes Importieren. Am Computer (Chrome/Edge) überschreibt „Speichern“ zusätzlich die Originaldateien. „Änderungen verwerfen“ springt zum zuletzt gespeicherten Stand zurück
- Export der fertigen `e2sSample.all` (optional zusammen mit der angepassten Pattern-Datei)

**Menü ⋯**
- **Patterns mitziehen:** Pattern-Sicherung der Electribe (`.e2sallpat`) dazuladen. Verschiebst oder sortierst du Samples, zeigen die Patterns danach automatisch auf die neuen Slots. Zeigt außerdem, welche Samples in keinem Pattern verwendet werden („Ungenutzte auswählen“)
- **Stille am Ende kürzen (alle):** kürzt bei allen Samples nur die Stille am Ende – der Anfang bleibt unangetastet, damit alles im Sequencer im Takt bleibt
- **Duplikate finden:** gleiche Audiodaten in mehreren Slots erkennen, auswählen was bleibt, Rest löschen (Pattern-Verweise werden auf das behaltene Sample umgeleitet)
- **Alle Patterns leeren (Menü → Downloads):** lädt `ClearALL.e2sallpat` herunter (250 leere Patterns). Am Electribe importiert, sind alle Patterns auf einmal zurückgesetzt statt einzeln per „Initialize Pattern“. Liegt gzip-komprimiert als `assets/ClearALL.e2sallpat.gz` (24 KB statt 4 MB) in der App und wird bitgenau entpackt – funktioniert auch offline
- **Zweite .all durchstöbern:** kleines schwebendes Fenster (verschiebbar, minimierbar) mit einer anderen `.all` – Samples anhören und per ＋, Mehrfachauswahl oder Ziehen auf einen Slot in die eigene Datei übernehmen
- **Samples teilen / empfangen:** Auswahl → Mehr → Teilen. **Per QR-Code**: Sender zeigt einen Code, der Freund scannt ihn und zeigt einen Antwort-Code, den der Sender scannt – dann werden die Samples direkt von Handy zu Handy übertragen (WebRTC, am besten im selben WLAN). Alternativ **als Kit-Datei** (`.msmkit`) per Messenger/AirDrop verschicken

**Sample Hub (Community)**
- Eigener Tab: Posts wie in einem Feed – oben der Name des Uploaders, darunter die Beschreibung, darunter alle Samples des Posts
- Samples anhören, einzelne auswählen oder **alle importieren** – sie landen auf den nächsten freien Slots deiner `.all` (mit Speicherprüfung)
- Posten mit beliebig vielen Samples (z. B. ganze Drumkits): vom Gerät (WAV/MP3 …, automatisch Mono 48 kHz), aus der eigenen `.all` oder aus dem Melodie-Cutter. Auch direkt über Auswahl → Mehr → „Im Sample Hub“ bzw. im Cutter „Im Sample Hub teilen“
- Suche nach Name und Beschreibung, eigene Posts löschen
- **Patterns teilen:** Beim Posten „Pattern“ wählen (aus der eigenen Pattern-Sicherung oder als `.e2spat`/`.e2sallpat`-Datei, bei einer Bank wird ein Pattern ausgewählt). Pflichtangabe **Firmware**: Stock Firmware, Hacktribe, Blechtribe oder Hacktribe + Blechtribe. Optional werden die **verwendeten Samples mitgeliefert** – nur die, auf die das Pattern zeigt (User-Slots ab 501; Samples auf Werks-Slots 19–421 nur auf Wunsch)
- **Pattern laden:** Die mitgelieferten Samples werden in die eigene `.all` eingefügt (Start-Slot wählbar, schon vorhandene identische Samples werden wiederverwendet). Danach schreibt die App die Slot-Nummern im Pattern auf die neuen Slots um und bietet es als `.e2spat` zum Download an – auf der Electribe zeigen alle Parts auf die richtigen Samples, egal auf welchen Slots sie beim Uploader lagen. Anschließend die `.all` speichern und beides auf die SD-Karte
- **Sortieren & filtern:** Neu → Alt, Alt → Neu, Meiste Likes; nur Samples oder nur Patterns; Patterns nach Firmware
- **Likes:** Herz unter jedem Post. Anonym über den Hub-Schlüssel (gleiche Kennung auf allen Geräten mit demselben Schlüssel), ein Like pro Schlüssel und Post
- **Hub-Schlüssel** (Schlüssel-Symbol im Hub): Daran erkennt die App die eigenen Posts. Wird er auf einem neuen Handy, in einem anderen Browser oder nach dem Löschen der App-Daten eingegeben, lassen sich die eigenen Posts dort wieder löschen. Technisch: Post-ID = Zufall + HMAC(Schlüssel, Zufall), Lösch-Token = HMAC(Schlüssel, ID); der Server speichert nur einen Hash des Tokens
- **Verlustfreie Kompression:** Jedes Sample wird vor dem Hochladen bitgenau komprimiert (eigener Codec nach dem FLAC-Prinzip: Vorhersage + Rice-Codierung). Typisch 30–60 % kleiner, Drums oft noch mehr, ohne jeden Qualitätsverlust. Marker, Loop, Kategorie und +12 dB bleiben erhalten
- Jedes Sample liegt als eigene Datei im Speicher: Beim Anhören wird nur dieses eine Sample geladen, das spart Datenvolumen

**Handbuch (Hardtekk auf der Electribe 2 Sampler)**
- Anfänger-Handbuch mit den Lektionen Kick, Bass, Snare, Hi-Hat und Melo, jeweils mit Artikeln zum Legen, Bauen und Wissenswertem
- Stark visuell: abspielbare Step-Patterns (umschaltbar auf die 16 Electribe-Pads), Pianorollen, Drehregler, Hüllkurven, Wellenform-Vergleiche zum Anhören, Tastenfolgen, nummerierte Anleitungen
- Lesefortschritt pro Lektion, Zurück-Geste, Weiter zum nächsten Artikel
- Inhalte stehen in `js/handbuch-inhalt.js` – Format siehe [docs/HANDBUCH.md](docs/HANDBUCH.md)

**Melodie-Cutter (mehrspurig)**
- Mehrere Songs/Stems gleichzeitig laden (automatisch Mono · 48 kHz) – jede Datei wird eine Spur, BPM wird pro Datei auf ±0,05 BPM genau erkannt, das Beat-Raster sitzt auf ±5 ms an den Schlägen (plus ÷2, ×2, Tap, manuell)
- **Übersicht + Editor:** kompakte Spurliste (Name, Länge, Position, Tempo, Mini-Wellenform, Anhören) mit Ziel-Tempo, Mix und Export; Antippen öffnet den Editor für genau eine Spur. Zwischen Spuren per Chips oder ‹ › wechseln, zurück per Button oder Zurück-Geste
- Pro Spur 1, 2, 4, 8 oder 16 Takte ausschneiden – mit Beat-Raster, Feinjustierung und „Auf Transient“
- **8 und 16 Takte für Pattern-Ketten** (z. B. Blechtribe Sync Groups): Der Ausschnitt wird am Stück gestretcht und beim Speichern in Dateien à 4 Takte geteilt (je ein eigenes Sample bzw. eine eigene WAV, Namen „Name 1“, „Name 2“ …, im Editor als gelbe Grenzen markiert). Jede Datei kommt auf ein Pattern der Kette; weil alle Teile aus einem durchgehenden Stretch stammen, sind die Übergänge nahtlos
- **Synchron schneiden:** Stems desselben Songs (z. B. Vocals + Melodie) verbinden, dann werden sie exakt an derselben Stelle geschnitten und bleiben auf dem Electribe im Takt. In der Liste stehen sie als farbiger Sync-Block zusammen
- **Nächster Abschnitt:** weitere Spur für die folgenden Takte (bei Sync-Gruppen für alle Stems)
- Time-Stretching auf Ziel-BPM ohne Tonhöhenänderung (Phase-Vocoder für Melodien, WSOLA für Drums)
- Vorhören: Original-Ausschnitt, Ergebnis oder alle ausgewählten Spuren zusammen – mit Metronom
- Sample-Name pro Spur eingebbar; einzeln oder gesammelt in die `.all` übernehmen oder als WAV/ZIP exportieren
- **Stem-Splitter (erst schneiden, dann trennen):** Im Editor bzw. im ⋯-Menü einer Spur „Stems trennen“ – getrennt wird nur der Ausschnitt (± 1 Takt Kontext), nicht der ganze Song. Ergebnis: **Vocals** und **Music** – Music auf Wunsch **ohne Drums** (für Remixe mit eigenen Drums) – als synchrone Spuren direkt unter dem Original (das abgewählt wird), an exakt derselben Stelle und mit Spielraum zum Nachschieben. Läuft komplett auf dem Gerät im Hintergrund (Web Worker), mit Fortschritt, Restzeit und Abbrechen. Qualität „Schnell“ (SCNet, ca. 3× Ausschnittlänge, ≈ 0,8 GB Arbeitsspeicher) oder „Beste“ (SCNet-large, ca. 12×, ≈ 1,2 GB – eher für neuere Handys, Tablets und PCs). Rechnet auf Handys und Tablets (auch iPad, das sich als Mac ausgibt) mit 2 Kernen, damit das Gerät bedienbar bleibt. Auf iPad/iPhone beendet Safari Seiten mit zu viel Speicher kommentarlos (weißer Bildschirm) – „Beste“ ist dort riskant; bricht eine Trennung so ab, meldet die App das beim nächsten Start und stellt auf „Schnell“ um. Einmalig 26 bzw. 58 MB Download, danach offline
- **Videos und Teilen:** Videodateien (MP4, MOV, WebM …) werden wie Audio geladen (Tonspur). Auf Android erscheint die installierte App im Teilen-Menü anderer Apps – geteilte Audio-/Videodateien öffnen sich direkt im Cutter (Web Share Target)

### FX-Generator

Effekte für Hardtekk – roh, dreckig, im Takt. Drei Bereiche: **Würfeln**, **Baukasten**, **Gemerkt**.

- **28 Sounds:** Rave (Acid, Hoover, Rave-Stab, Sirene, Trillerpfeife, Air Horn, Rave-Ruf), Krach (Metall, Funk & Radio, Schredder, Laser, Screech, Hubschrauber, Glitch, Hochspannung), Übergänge (Riser, Downlifter, Platten-Stopp, Impact, Reverse-Crash, Sub-Drop, Noise-Sweep, Vorbeiflug, Snare-/Clap-Roll), Atmo (Ufo & Weltraum, Glocke, Sturm, Dröhnen). Kicks und Kickbässe gibt es im Kick-Builder
- **Klangweg:** jeder Sound läuft durch 7 Stationen – Quelle → Filter (8 Typen inkl. Acid-Ladder, Vokal, Kamm; Hüllkurve, Folgen) → Dreck (8 Verzerrer + Gerät) → Amp (Hüllkurve, 10 Zerhacker mit Swing, Rückwärts/Bumerang) → Mod (LFO im Takt auf Ton/Filter/Laut, Beschleunigung, Tonhöhen-Fahrt ±24) → Raum (Hall, Echo, eskalierendes Dub-Echo, Vorhall) → Ausgang (Druck, Bass, Höhen, Pumpen, Limiter). Signalweg-Leiste mit LEDs, eine Seite pro Station, Würfeln/Reset pro Station, 16 Klangfarben
- **Studio-Bedienung:** Drehregler (ziehen, Doppeltipp = Standard, Pfeiltasten, bipolare Regler von der Mitte aus) und Displays mit − / + statt Schieberegler
- **Würfeln** in drei Schritten (Sound → Einstellen → Würfeln): 6 Varianten, live regelbar, „Klang mitwürfeln“ (jede Variante mit eigenem Klangweg), FX-Kit (26 FX), „Mehr davon“ züchtet Ähnliche, ♥ merkt
- **Baukasten:** bis zu 6 Spuren, 1–8 Takte. Jede Spur ist ein Kanal (Filter, Lautstärke, M, S) mit eigenem Klangweg (kopieren/einfügen) und läuft einmal (Start per Tipp auf die Wellenform oder Display), als Schleife oder als 16-Schritt-Muster mit Akzenten, Ratschen, Chance und Swing. Darunter eine frei steckbare **Effektkette** mit bis zu 16 von 37 Effekten in 5 Gruppen (Dreck, Filter & Ton, Zeit & Raum, Dynamik, Verrückt) – u. a. Wavefolder, Lo-Fi-Box, Ringmodulator, Vokalfilter, Resonator, Phaser, Flanger, Dub-Echo, Vorhall, Körner (Granular), Vorbeiflug, Kompressor, Lautmacher, Glitch, Zerstückeln, Leiern, Tape-Start/-Stopp. Live-Player mit laufendem Schritt, Rückgängig/Wiederholen, 12 Vorlagen, Zufalls-Grundgerüst, Loop mit nahtlosem Hall/Echo über die Naht, Projekte speichern
- Direkt in die `.all` (einzeln, alle, oder im Baukasten jede Spur einzeln), als WAV oder in den Sample Hub
- Komplett prozedural auf dem Gerät berechnet (keine KI, kein Server, offline)

### Kick-Builder

Eigener Tab für Hardtekk-Kicks: **Top-Kick** (Anschlag) und **Kickbass** werden aufeinander abgestimmt gebaut und einzeln exportiert.

- **Schritt für Schritt:** Tempo & Grundton → Stil → Vorstellung (7 Fragen → Vorschlag) → Top-Kick → Kickbass → Druck-Kette → Abstimmen → Export, mit Rückgängig
- **16 Stile** als Ausgangspunkt – Druck & Bass: Hardtekk, Wupper-Kick, Acer-Kick, Oldschool, Brrr-Bass-Kick, Rumpel-Kick, Pappe, Schredder, Schwebe-Bass, Sub-Druck; Schrill & Höllisch: Höllen-Kick, Kreisch-Kick, Fiep-Kick, Hexenkessel, Schrill-Tok, Piuu-Kick
- **Abgestimmt:** Kickbass fällt per Pitch-Hüllkurve auf den Grundton (41–82 Hz), der Körper des Tops auf ein Vielfaches davon, phasengleicher Start, Linkwitz-Riley-Übergabe, Länge im 16tel-Raster des Tempos
- **Top-Kick:** 10 Vorlagen + Würfeln (ändern nur den Top), Mixer und 6 Schicht-Editoren: Klick (4 Arten), Tok (Sprung, Wellenform), Körper (Vielfaches des Grundtons, Wellenform), Rauschen, Kreischer (Oberton 4×–32×, Gleiten, Dreck, Vibrato), Form → Transient → EQ (Pappe/Präsenz mit Frequenz, Luft) → Reso (gestimmt) → Verzerrer mit Mix → zweiter Verzerrer → Kompressor → Clipper → Limiter
- **Kickbass:** 11 Charaktere (Rund, Röhre, Brrr, Wupper, Schwebung, Hart, FM-Knurren, Rumpel, Kreischen, Fiepen, Hölle – die schrillen auf ganzzahligen Obertönen des Grundtons) → Sättigung → EQ → Kompressor → Reso (gestimmt) → Verzerrer → Sub-Verstärker (sauberer Sub unter der Verzerrung) → Transient-Platz → Parallel-Druck → Clipper → Limiter; Verzerrer/Clipper 4× überabgetastet, Gain-Reduction-Anzeigen pro Stufe
- **Abstimmen:** Wellenformen übereinander, Spektrum mit Grundton/Übergabe, Messwerte (Spitze, RMS, Crest, Sub-Anteil, gemessener Ton) und Prüfungen (Stimmung, Platz, Sub, Phase)
- **Export:** Top-Kick, Kickbass, Bass-Note (für Rollbass-Muster), Zusammen, Loop (1 Takt mit Muster) – in die `.all` (Kategorie Kick) oder als WAV; „Meine Kicks“ speichert Einstellungen

### Melo-Builder

Eigener Tab für Hardtekk-Melodien nach Stimmung. Alles wird auf dem Gerät berechnet, ohne KI-Dienst.

- **18 Stimmungen:** Düster, Böse, Hymne, Melancholie, Hypnose, Wahnsinn, Horror, Treibend, Euphorie, Acid, Mystisch, Ritual, Nachtfahrt, Gänsehaut, Alarm, Endzeit, Oldschool, Hammer – dazu „Zufall“. Jede bringt eigene Tonleitern, Akkordfolgen, Formen, Rhythmen, Lieblings-Stufen, Intervalle, Verzierungen und passende Klänge mit
- **Wie eine Melodie entsteht:** Akkordfolge → Form (A A′ B A, Frage – Antwort, A B A C …) → Motiv-Rhythmus → Tonhöhen. Die Tonhöhen werden nicht Ton für Ton gewürfelt: Jede mögliche Linie bekommt Kosten (Akkordtöne auf den Schlägen, Lieblings-Stufen der Stimmung, Verlauf der Phrase, Sprünge, die aufgefangen werden, Tonwiederholungen, Leitton, Pendeln) und eine Strahlsuche findet die günstigste Linie über die ganze Phrase. Kehrt ein Motiv auf anderen Akkorden zurück, behält es seine Form und passt sich an. Offene Phrasen enden auf einem Akkordton, die letzte auf dem Grundton
- **Alles auf einer Seite:** keine Schritte mehr. Die Bereiche Melodie, Noten, Klang und Live liegen untereinander und klappen auf und zu – mehrere gleichzeitig. Die Sprungleiste im Player springt zu jedem Bereich und öffnet ihn; welche offen sind, merkt sich die App
- **Ändern mit einem Tipp:** Neue Melodie, Neue Töne, Neuer Rhythmus, Andere Akkorde, Neues Ende, Dichter, Luftiger, Neue Form, Umkehren (Verlauf gespiegelt: steigt statt fällt), Andere Skala
- **Verlauf:** die letzten 10 Würfe als Mini-Vorschau – ein Tipp holt einen früheren zurück
- **Takte sperren:** Takt in der Melodie antippen sperrt ihn – er bleibt bei allen Änderungen, und die neue Linie schließt sauber an ihn an. Im Modus „Würfeln“ wird nur dieser eine Takt neu gebaut (passend zu den Nachbarn), im Modus „Bearbeiten“ geht er im Noten-Bereich auf
- **Klang & Begleitung:** Lead-Klänge der Stimmung als Chips (oder alle), Layer, Akkorde, Bass und Kick ein/aus. Unter „Mehr Optionen“: Länge (1–16 Takte), Lage, Groove (Swing, auch im MIDI), Pumpen (Sidechain auf die Kick – direkt in die Loops gerechnet, weil die Electribe kein Sidechain hat), Meine Patterns
- **Editor:** 6 Spuren mit Raster, Kick-Streifen, Velocity, Pitch-Kurve (±24 Halbtöne, 10 Vorlagen), 20 Bearbeitungen; pro Takt Neu würfeln, Wie Takt 1, Sperren
- **Live-Set:** das Riff in 7 Szenen zerlegt wie bei einem Live-Act – Intro, Riff, Druck, Halbes Pattern, Break, Eskalation, Absturz. Pads antippen, die Szene wechselt auf dem nächsten Takt oder am Pattern-Ende. Aus den Szenen ein **Ablauf** für einen ganzen Track (anhören, WAV, MIDI); Szenen einzeln in die `.all` (mit oder ohne Kick). **Aufnahme:** mit den Pads live spielen, daraus wird der Track (anhören, WAV, MIDI) – auch Wechsel mitten im Pattern
- **Klang:** pro Spur Synth (109 Klänge, neu u. a. gezupfte Saiten, Flöten, Hörner, Hoover-Wand, Heuler, Kristall-Arp, Gruft-Orgel), FX-Ton aus dem FX-Generator, Top-Kick aus dem Kick-Builder oder ein Sample aus der Bibliothek
- **Export:** jede Spur, Melo und Mix als nahtlose Loops in die `.all` (Kategorie Phrase) oder als WAV, Einzelton, MIDI (eine Spur pro Stimme, Pitchbend, Kick auf Kanal 10); „Meine Patterns“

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

## Sample Hub einrichten (einmalig, kostenlos)

Der Hub braucht einen Online-Speicher. Die App nutzt dafür [Supabase](https://supabase.com) (kostenloser Tarif: 500 MB Datenbank, 1 GB Dateien, 5 GB Download pro Monat). Die Datenbank enthält nur Texte (Name, Beschreibung, Sample-Liste), die Samples liegen komprimiert im 1-GB-Dateispeicher – das reicht für etwa 4–6 Stunden Sample-Material. Hinweis: Kostenlose Projekte pausieren nach einer Woche ohne Zugriffe und lassen sich im Dashboard mit einem Klick wieder starten.

1. Auf supabase.com ein Konto und ein neues Projekt anlegen (Region z. B. Frankfurt).
2. Im Projekt **SQL Editor** öffnen, den Inhalt von [`supabase/setup.sql`](supabase/setup.sql) einfügen und **Run** klicken. Das legt die Tabelle, den Speicher-Bucket „kits“ und die Zugriffsregeln an.
   **Update:** Bei neuen Hub-Funktionen (z. B. Patterns und Likes ab v1.14) die aktuelle `setup.sql` einfach noch einmal komplett ausführen – das Skript ändert nur, was fehlt, bestehende Posts bleiben erhalten. Bis dahin läuft der Hub ohne Patterns und Likes weiter.
3. Oben im Projekt auf **Connect** (oder **Project Settings → Data API / API Keys**): die „Project URL“ und den **Publishable key** (`sb_publishable_…`, alternativ der alte „anon public“-Key `eyJ…`) in [`js/hub-config.js`](js/hub-config.js) eintragen und nach `main` pushen. **Niemals** den „Secret key“ bzw. „service_role“ eintragen.

**Nicht einschlafen lassen:** Kostenlose Supabase-Projekte pausieren nach 7 Tagen ohne Datenbank-Zugriffe. Der Workflow [`keepalive.yml`](.github/workflows/keepalive.yml) („Sample Hub wach halten“) greift deshalb alle 3 Tage automatisch auf die Datenbank zu (Skript `scripts/keepalive.mjs`, schreibt über die Funktion `keepalive()` aus `setup.sql` einen Zeitstempel). Schlägt das fehl, schickt GitHub dir eine E-Mail – dann im Supabase-Dashboard „Restore project“ klicken.

Beide Werte sind öffentlich (das ist bei Supabase so vorgesehen). Geschützt wird über die Regeln aus `setup.sql`: Jeder darf lesen und posten, aber niemand kann fremde Posts ändern oder löschen. Unerwünschte Posts kannst du als Betreiber im Supabase-Dashboard unter **Table Editor → posts** löschen.

## Lokal starten / testen

```bash
python3 -m http.server 8000   # dann http://localhost:8000 öffnen
npm test                      # Format-, Slot- und DSP-Tests (Node 18+)
```

Kein Build-Schritt, keine Abhängigkeiten – reines HTML/CSS/JavaScript (ES-Module).

## Technik

- `js/e2s.js` – Lesen/Schreiben des `.all`-Formats (16-Byte-Header, 1020 Zeiger, RIFF/WAVE-Samples mit Korg-`esli`-Chunk). Unbekannte Bytes des `esli`-Chunks bleiben erhalten.
- `js/dsp.js` – BPM-Erkennung (Spectral Flux, Autokorrelation für das grobe Tempo, Oktavwahl über Kick/Snare-Band, Kamm-Filter über den ganzen Song für die Feinbestimmung, Raster an echten Transienten ausgerichtet), Time-Stretch (Phase-Vocoder mit Phase-Locking, WSOLA), Stille-Erkennung, WAV.
- `js/pitch.js` – Speicher halbieren durch Hochpitchen (Sinc-Resampling mit Anti-Aliasing, Marker/Slices werden mitskaliert) und Speicher-Prüfung.
- `js/ops.js` – Slot-Logik (Verschieben, Tauschen, Sortieren, Umbenennen, Duplikate).
- `js/pattern.js` – Pattern-Dateien lesen/schreiben (Parts ab 0x800, Oszillator-Nummer an Part+0x08); Verweise sind mit den Samples verknüpft und folgen ihnen. Ob die Werte 0- oder 1-basiert sind, wird beim Laden anhand der vorhandenen Samples geprüft.
- `js/state.js` – Bibliothek, Rückgängig, Speichern/Wiederherstellen (IndexedDB).
- `js/hub.js` – Sample Hub (Supabase REST + Storage, ohne Bibliothek). Jeder Post ist eine Zeile in `posts` plus ein Ordner im Bucket `kits` mit einer `.msz`-Datei pro Sample. Pattern-Posts haben zusätzlich `pattern.e2spat` im Ordner und die Spalte `pattern` (Name, BPM, Takte, Firmware, Parts mit Slot und Sample-Index). Likes liegen in der Tabelle `likes` und werden nur über die Funktionen `like_post`/`my_likes` geändert bzw. gelesen.
- `js/codec.js` – verlustfreier Audio-Codec (feste Prädiktoren + LPC bis Ordnung 16, Rice-Codierung, Kopf per Deflate) für das `.msz`-Format
- `js/share.js` – Kit-Format (eine kleine `.all`), QR-Codes, Scanner, WebRTC-Übertragung ohne Server (nur STUN für die Verbindung).
- `js/stems.js`, `js/stems-worker.js` – Stem-Splitter: SCNet bzw. SCNet-large (Tong et al., ICASSP 2024; Gewichte MIT, [starrytong/SCNet](https://github.com/starrytong/SCNet)) als ONNX mit int8-Gewichten von [huggingface.co/audiojs](https://huggingface.co/audiojs) in `models/` – umgebaut auf kürzere Stücke (SCNet 120 statt 476 STFT-Frames, SCNet-large 96; nur feste Formen und die Fourier-Matrizen über die Zeit neu berechnet, Gewichte unverändert). Das senkt den Speicherbedarf von über 1,3 GB auf ≈ 0,4 bzw. 0,8 GB im Rechenkern bei ≈ 0,3 dB weniger SDR (geprüft auf MUSDB18-Ausschnitten). Der Worker wird nach jedem Song beendet, damit der Browser den Speicher wieder freigibt; ausgeführt mit [onnxruntime-web](https://github.com/microsoft/onnxruntime) (MIT, CPU/WebAssembly) in `js/vendor/ort/`. STFT/iSTFT, Segmentierung und Überblendung wie `demix()` aus ZFTurbo/Music-Source-Separation-Training (MIT) in der Fassung von [@audio/neural-separate](https://github.com/audiojs/neural) (MIT). Music = Mix − Vocals (− Drums). Modell und Rechenkern liegen dauerhaft im Cache `msm-models`. Für mehrere Prozessorkerne (SharedArrayBuffer) setzt der Service Worker COOP/COEP-Header (Cross-Origin-Isolation).
- `js/fxsynth.js`, `js/fxvoice.js`, `js/fxbuild.js`, `js/fx-worker.js`, `js/fxcore.js`, `js/fx.js`, `js/fxbau.js`, `js/fxui.js`, `js/knob.js` – FX-Generator (Klangweg mit 7 Stationen in `fxvoice.js`, Signalweg-Rack in `fxui.js`, Drehregler in `knob.js`): eigene DSP in reinem JS (48 kHz mono: SVF- und Kaskaden-Filter mit Resonanz für die 303, PolyBLEP-Oszillatoren, PWM, Chorus, modale Metall-Synthese, Formanten, Rauschen, Sättigung, Freeverb, Band-Echo; Geräte-Nachbildung mit Sample-&-Hold, Bit-Reduktion, Leiern und Knistern). Jede Variante ist ein „Rezept“ aus Typ, 32 Zufalls-Genen und Reglern – deterministisch, daher live neu berechenbar und mutierbar. Der Baukasten (`fxbuild.js`) legt Spuren im 16tel-Raster an, mischt sie und schickt den Mix durch die Effektkette; im Loop-Modus läuft die Kette zweimal hintereinander, damit Hall und Echo nahtlos über die Naht klingen. Gerechnet wird im Worker, mit Spuren-Cache – beim Drehen wird nur die geänderte Spur neu berechnet.
- `js/kicksynth.js`, `js/kick-worker.js`, `js/kick.js` – Kick-Builder: Biquad-EQ (RBJ), Linkwitz-Riley-Weichen, 4× überabgetastete Verzerrer/Clipper (linearphasiger FIR, Verzögerung ausgeglichen), Feed-Forward-Kompressor mit weichem Knie, Limiter mit 1,5 ms Vorausschau, Transient-Former, Analyse (FFT-Spektrum, RMS, Crest, Sub-Anteil, Grundton über Nulldurchgänge). Gerechnet im Worker, Tests in `tests/kick.test.mjs`.
- `js/melotheory.js`, `js/melogen.js`, `js/riff.js`, `js/liveset.js`, `js/melosynth.js`, `js/melorender.js`, `js/melo-worker.js`, `js/melo.js` – Melo-Builder: Datenmodell, Skalen, Kick-Muster, Pitch-Kurven, Bearbeitungen und MIDI-Export (`melotheory.js`); Melodie-Generator mit Stimmungen, Formen, Motiven, Kosten-Strahlsuche für die Tonhöhen, Sperren und Begleitung (`melogen.js`); Riff-Regeln mit Takt-Skalen (Akkordtöne erzwungen), Riff-Formen, Rhythmen, Phrasen-Enden, Reibung, Begleitung und Vorschlägen (`riff.js`); Szenen und Ablauf des Live-Sets (`liveset.js`); Synth-Engine und Sampler (`melosynth.js`); Rendering im Worker (`melorender.js`, `melo-worker.js`)
- Mitgeliefert: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) und [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0) in `js/vendor/`.
- Formatbeschreibung abgeglichen mit der MIT-lizenzierten Bibliothek [e2s-tools](https://github.com/g-battaglia/e2s-tools).

Inoffizielles Fan-Projekt, nicht mit KORG verbunden.

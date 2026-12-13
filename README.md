# HomeDarts for Autodarts - X01 bis 12 Spieler

Privater Fork von [HomeDarts for Autodarts](https://github.com/Dennis-Otto/homedarts-for-autodarts)
von Dennis Otto. Er übernimmt jedes Release des Originals unverändert und spielt
nur die Änderungen aus [`patches/`](patches/) ein.

Unofficial community project, not affiliated with Autodarts. Not an official release of HomeDarts.

## Was der Fork ändert

| Bereich | Original | Fork |
|---|---|---|
| Spieler in X01 und Cricket | 4 | einstellbar 4-12, Standard 4 (Entität „Übungsspiel maximale Spieler“) |
| Spieler in Party-Spielen | 8 | wie die Einstellung, aber mindestens 8 |
| Namensfelder „Übungsspiel Spieler N“ | 1-8 | 1-12 |
| Scoreboard mit 9-12 Spielern | - | zwei Reihen, große Punkte |
| Aufnahme über den Spielern | - | Schalter `visit_on_top` im Karten-Editor des Scoreboards und in den Einstellungen des HomeDarts-Dashboards |
| Schalter in der Live-Ansicht | - | Einstellung „Schalter in der Live-Ansicht“ des HomeDarts-Dashboards, z. B. Strom des Boards |
| Knopf „Pfeile sind raus“ | - | in der Anzeigetafel, solange das Board auf die Entnahme wartet (Schalter `takeout_button`) |
| Sprachausgabe über Home Assistant | - | Einstellung `caller_tts`, z. B. Piper, für Tablets ohne Browser-Stimme |
| In-/Out-Modus pro Spieler | - | Plätze 1-4 je „Übungsspiel In-Modus/Out-Modus Spieler N“, Standard „Wie Spiel“ |
| Out-Modus in der Spielerliste | - | Knopf „OUT / wie Spiel“ neben den Startpunkten, Tippen wechselt Straight, Double, Master |
| Namen in der Spielerliste | - | Feld „Name suchen oder neu“ filtert bekannte Spieler beim Tippen |
| Nur das Voice-Pack | `caller_pack_only` | Nur die Aufnahmen des Packs sprechen, fehlende Ansagen bleiben stumm |
| Rückgängig über mehrere Aufnahmen | eine Aufnahme | Aufnahme für Aufnahme zurück, auch zu früheren Spielern; einzelnen Dart antippen und entfernen (`homedarts.remove_dart`) |
| Dart nachtragen | nur mit „Übungsspiel manuelle Eingabe“ | „+“ im ersten leeren Dart der Aufnahme, `homedarts.throw_dart` ohne den Schalter |
| Status beim Herausziehen | springt sofort zurück | „Bereit“ erst nach 1,5 s ohne Hand am Board, kein Flackern |
| Fehlwurf beim Herausziehen | zählt | „Miss“ ohne Position bei Hand am Board oder bis 3 s nach dem Herausziehen (als erster Dart) wird verworfen |
| Reihenfolge mischen | - | Knopf in der Spielerliste, Modi wandern mit |
| Ansicht „Kameras“ | - | Live-Bild je Kamera, Kalibrierung und Erkennungs-Schalter im HomeDarts-Dashboard |
| Statusanzeige | „Bereit - wirf!“ | „Bereit“ (alle Sprachen) |

Unverändert: Trainingsspiele (eine Person spielt), Turniere, Teams nur 2 gegen 2.
Eigene Startpunkte und der faire Start gelten nur für die Plätze 1-4; ab Platz 5
spielt jeder vom Startwert des Spiels. Der Bot nimmt den letzten Platz.

Ohne die neue Einstellung verhält sich der Fork wie das Original.

## Installation (Marketplace, Home Assistant ab 2026.11)

1. *Einstellungen → Marketplace → Aus Link hinzufügen*, GitHub-Link
   `https://github.com/MiDniGG/homedarts-x01-10`, Typ *Integration*
   ([Doku: Custom repositories](https://www.home-assistant.io/integrations/marketplace/)).
2. Repository öffnen, *Installieren*, Home Assistant neu starten.
3. Am Board die Entität *Übungsspiel maximale Spieler* auf z. B. 10 stellen.

Die Domain bleibt `homedarts`. Wer das Original schon installiert hat: Der Fork
ersetzt dieselben Dateien; das Original lässt sich im Marketplace nicht
deinstallieren, solange die Integration eingerichtet ist (Deinstallieren würde
Board, Entitäten und Statistiken löschen). Vor dem Umstieg ein Backup anlegen.

Bedienung, Karten und alles Weitere: [Dokumentation des Originals](https://dennis-otto.github.io/homedarts-for-autodarts/).

## Versionen

Version = Version des Originals + Revision der Patches, z. B. `2.6.0.1`.
Der Workflow [`build.yml`](.github/workflows/build.yml) prüft täglich, ob es ein
neues Release des Originals gibt, spielt die Patches ein, lässt alle Tests des
Originals laufen und veröffentlicht ein Release mit `homedarts.zip`.
Passt ein Patch nicht mehr, schlägt der Lauf fehl.

Patch ändern: im Original-Klon (`upstream/`, Branch `x01-spieler`) committen,
`git format-patch` nach `patches/`, `patches/REVISION` um 1 erhöhen, pushen.
Lokal bauen: `scripts/build.sh v2.5.1 /tmp/homedarts-build`.

## Lizenz

[AGPL-3.0](LICENSE), wie das Original ab Version 2.5.1. Die Änderungen dieses
Forks stehen in [`patches/`](patches/); `custom_components/homedarts/` ist das
gebaute Ergebnis (Original + Patches).

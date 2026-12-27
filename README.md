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
| Spieler in Trainingsspielen (Around the Clock, Bob's 27, ...) | 1 | wie Party-Spiele: alle reihum, eigener Stand je Spieler, Sieger; Gleichstand wird am Bull ausgeworfen |
| Nächstes Ziel in Round the World, Around the Clock und Doppeltraining | nur beim Spieler am Board | bei allen Spielern |
| Board hängt nach der Entnahme, weil es noch eine Hand sieht | bleibt hängen | wird nach 5 Sekunden von selbst zurückgesetzt |
| Offene Dashboards nach einem Update | alte Karten bis zum Neuladen | laden sich nach dem HA-Neustart selbst neu |
| Namensfelder „Übungsspiel Spieler N“ | 1-8 | 1-12 |
| Scoreboard mit 9-12 Spielern | - | zwei Reihen, große Punkte |
| Aufnahme über den Spielern | - | Schalter `visit_on_top` im Karten-Editor des Scoreboards und in den Einstellungen des HomeDarts-Dashboards |
| Schalter in der Live-Ansicht | - | Einstellung „Schalter in der Live-Ansicht“ des HomeDarts-Dashboards, z. B. Strom des Boards |
| Knopf „Nächster Spieler“ / „Pfeile sind raus“ | - | in der Anzeigetafel während eines Spiels, ein Tipp, und der nächste Spieler ist dran, egal ob Darts erkannt wurden oder das Board noch auf die Entnahme wartet; hängt das Board, setzt er es zurück. Ein Tipp in der ersten Sekunde nach einem Wechsel zählt nicht (Schalter `takeout_button`, `homedarts.next_player` mit `darts_out`) |
| Sprachausgabe über Home Assistant | - | Einstellung `caller_tts`, z. B. Piper, für Tablets ohne Browser-Stimme |
| In-/Out-Modus pro Spieler | - | Plätze 1-4 je „Übungsspiel In-Modus/Out-Modus Spieler N“, Standard „Wie Spiel“ |
| Out-Modus in der Spielerliste | - | Knopf „OUT / wie Spiel“ neben den Startpunkten, Tippen wechselt Straight, Double, Master |
| Namen in der Spielerliste | - | Feld „Name suchen oder neu“ filtert bekannte Spieler beim Tippen |
| Nur das Voice-Pack | `caller_pack_only` | Nur die Aufnahmen des Packs sprechen, fehlende Ansagen bleiben stumm |
| Einzelnen Dart entfernen | - | Dart antippen und entfernen (`homedarts.remove_dart`) |
| Dart nachtragen | nur mit „Übungsspiel manuelle Eingabe“ | „+“ im ersten leeren Dart der Aufnahme, `homedarts.throw_dart` ohne den Schalter |
| Status beim Herausziehen | springt sofort zurück | „Bereit“ erst nach 1,5 s ohne Hand am Board, kein Flackern |
| Aufnahme mit nachgetragenen Darts | endet nur, wenn das Board Darts sah | volle Aufnahme endet mit dem Herausziehen oder dem nächsten Dart, nie mehr als 3 Darts |
| Hand am Board | „Miss“ zählt | verworfen werden: „Miss“ ohne Position bei Hand am Board oder als erster Dart bis 3 s danach, jeder „Miss“ bis 1 s und jeder Dart bis 0,5 s nach der Hand sowie ein Dart, auf den in 0,7 s eine Hand folgt |
| Reihenfolge mischen | - | Knopf in der Spielerliste, Modi wandern mit |
| Ansicht „Kameras“ | - | Live-Bild je Kamera, Kalibrierung und Erkennungs-Schalter im HomeDarts-Dashboard |
| Statusanzeige | „Bereit - wirf!“ | „Bereit“ (alle Sprachen) |

Unverändert: Trainingspläne (nur Spieler 1), Turniere, Teams nur 2 gegen 2.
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

Version = Version des Originals + Revision der Patches, z. B. `2.14.0.2`.
Der Workflow [`build.yml`](.github/workflows/build.yml) prüft täglich, ob es ein
neues Release des Originals gibt, spielt die Patches ein, lässt alle Tests des
Originals laufen und veröffentlicht ein Release mit `homedarts.zip`.
Passt ein Patch nicht mehr, legt der tägliche Lauf ein einziges Issue an und bleibt
grün; nur angestoßene Läufe (Push, manuell) werden rot.

Patch ändern: im Original-Klon (`upstream/`, Branch `x01-spieler`) committen,
`git format-patch` nach `patches/`, `patches/REVISION` um 1 erhöhen (neue Version
des Originals: 1), pushen. Lokal bauen: `scripts/build.sh v2.14.0 /tmp/homedarts-build`.

## Lizenz

[AGPL-3.0](LICENSE), wie das Original ab Version 2.5.1. Die Änderungen dieses
Forks stehen in [`patches/`](patches/); `custom_components/homedarts/` ist das
gebaute Ergebnis (Original + Patches).

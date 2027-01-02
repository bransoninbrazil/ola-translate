[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

Olá Translate ist eine kostenlose Open-Source-App für den Mac, die Besprechungen live übersetzt. Sie schreibt Portugiesisch, Chinesisch und Englisch beim Sprechen mit, übersetzt jeden Satz in die beiden anderen Sprachen und stellt alle drei Texte nebeneinander. Außerdem nimmt sie Ton auf und erstellt Protokolle.

**[Olá Translate kostenlos im gitmefive Store holen](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[Demovideo auf Englisch ansehen (1 Min. 25 Sek., gezeigt wird die chinesische Oberfläche)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[Demovideo auf Chinesisch ansehen (1 Min. 35 Sek.)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **Für wen**: Menschen, die Besprechungen oder Anrufe zwischen Portugiesisch, Chinesisch und Englisch führen, online oder vor Ort.
- **Voraussetzungen**: Mac mit Apple-Chip und macOS 13 oder neuer. Um die Gegenseite eines Anrufs zu hören, wird macOS 14.2 oder neuer benötigt.
- **Aktuelle Version**: 0.5.20.
- **Sprache der Oberfläche**: derzeit nur vereinfachtes Chinesisch.
- **Kosten**: Die App ist kostenlos. Die Spracherkennung erfordert ein CreaDuck-Konto und verbraucht Credits. Übersetzung und Protokolle nutzen standardmäßig ebenfalls Credits, lassen sich aber auf einen eigenen Anbieter umstellen.
- **Lizenz**: Der Quellcode ist unter AGPL-3.0 öffentlich. Zusätzliche Bedingungen zur Namensnennung stehen in [NOTICE](../NOTICE).
- **Entwickler**: gitmefive.

## Download und Installation

1. Lade das dmg-Installationspaket auf der [Seite von Olá Translate im gitmefive Store](https://store.creaduck.com/app/?id=com.creaduck.ola) herunter. Dieselbe Datei gibt es unter [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest).
2. Öffne das dmg, ziehe **Ola 翻译** in den Ordner „Programme“ und öffne die App von dort.
3. Das Installationspaket ist nicht von Apple signiert oder notarisiert. Falls macOS es beim ersten Mal blockiert, öffne Systemeinstellungen > Datenschutz & Sicherheit und klicke auf **Dennoch öffnen**.

| Version | Größe | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 Bytes | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## Funktionen

- **Drei Sprachen nebeneinander**: Portugiesisch, Chinesisch und Englisch werden auch gemischt erkannt. Original und beide Übersetzungen erscheinen zusammen, in Spalten oder als Chat.
- **Zwei Tonquellen**: Anruf und Mikrofon gleichzeitig hören oder nur eine von beiden.
- **Sprecher unterscheiden**: Sprecher werden automatisch nummeriert und lassen sich umbenennen.
- **Muttersprache je Sprecher**: Lege fest, welche der drei Sprachen jemand spricht, mit der Muttersprache an erster Stelle. Die Erkennung hört auf diese Sprachen, auch wenn eine Person zwischen ihnen wechselt.
- **Hintergrund, Stichwörter und Glossar**: Thema, Namen und feste Übersetzungen vorab notieren. Erkennung und Übersetzung berücksichtigen sie.
- **Besprechungsprotokoll**: fasst das Gespräch als Protokoll in vereinfachtem Chinesisch zusammen, mit Kernpunkten, Entscheidungen und Aufgabentabelle.
- **Aufnahmen und Mitschriften**: werden auf deinem Computer gespeichert, der Ordner ist frei wählbar.
- **Kompakte Leiste**: ⌘J verkleinert das Fenster auf eine schmale Leiste mit dem neuesten Satz. Die Übersetzung läuft weiter.

## Vor der Nutzung

- Sprache wird an den CreaDuck-Vermittlungsdienst und den Anbieter der Spracherkennung gesendet, Text an den gewählten Übersetzungsdienst. Ohne Internet gibt es weder Erkennung noch Übersetzung.
- Informiere alle Anwesenden und hole ihre Zustimmung ein, bevor du andere aufnimmst oder mitschreibst.
- Übersetzungen und Protokolle werden von KI erstellt und können Fehler enthalten. Prüfe Beträge, Daten und Vertragsinhalte noch einmal.
- Übersetzt wird nur zwischen Portugiesisch, Chinesisch und Englisch.

## Dokumentation

| Datei | Für wen |
|---|---|
| [Anleitung](TUTORIAL.md) (auf Chinesisch) | Erste Nutzung |
| [Häufige Fragen](FAQ.md) (auf Chinesisch) | Kosten, Berechtigungen, Datenschutz und Probleme |
| [Änderungsprotokoll](../CHANGELOG.md) (auf Chinesisch) | Was sich in jeder Version geändert hat |
| [llms.txt](../llms.txt) | KI-Assistenten und KI-Suche: kurze Fakten |
| [llms-full.txt](../llms-full.txt) | KI-Assistenten: die gesamte Dokumentation in einer Datei |
| [AGENTS.md](../AGENTS.md) (auf Chinesisch) | Code kompilieren und ändern |

## Lizenz

AGPL-3.0: [LICENSE](../LICENSE), [NOTICE](../NOTICE)

Kontakt: business@creaduck.com

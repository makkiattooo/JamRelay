# Architektur

Ein Node.js-Prozess: ein Express-Server, der das Model Context Protocol spricht (Streamable HTTP, zustandslos).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ catalogue: matching, discographies, cache
                               ├─ taste: history, scores, preferences
                               ├─ playlists: source → operations → plan → write → verify
                               └─ SQLite + encrypted credentials
```

| Teil            | Aufgabe                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/mcp`       | Tools, ihre Profile und Berechtigungen; jeder Aufruf wird hier geprüft. Enthält keine Musiklogik                             |
| `src/catalog`   | findet die richtige Aufnahme, erklärt, wie sicher es ist, liest und klassifiziert Diskografien                               |
| `src/taste`     | liest Hördaten im Hintergrund, berechnet Bewertungen mit Gründen                                                             |
| `src/playlists` | eine Engine für alle Bearbeitungen. `operations` ist reine Berechnung, `writer` ist der einzige Weg, eine Playlist zu ändern |
| `src/providers` | ein Modell für Titel, Alben und Playlists. Nur `src/spotify` kennt das Format von Spotify                                    |
| `src/db`        | Datenbank, Migrationen, Hintergrundaufgaben                                                                                  |

## Wissenswerte Entscheidungen

- **Ein Plan speichert die resultierende Reihenfolge**, nicht den Wunsch. Was in der Vorschau stand, wird geschrieben, oder nichts.
- **Zwei Identitäten.** Ein Titel ist derselbe, wenn seine Spotify-ID dieselbe ist; eine _Aufnahme_ (recording) ist dieselbe, wenn Titel, Künstler, Version und Länge übereinstimmen oder der ISRC. Duplikate, die Frage, ob du einen Titel schon hast, und der Geschmack richten sich nach der Aufnahme.
- **Nichts scheitert still.** Unbekannte Parameter werden abgelehnt, unerfüllte Wünsche gemeldet, unklare Titel kommen mit Alternativen zurück.
- **Kein Assistent eingebaut.** JamRelay rechnet; Sprache zu verstehen ist Aufgabe des Assistenten.

## Datenbank

SQLite im Datenverzeichnis. Nummerierte SQL-Dateien in `db/migrations` werden beim Start der Reihe nach ausgeführt, jede in einer Transaktion, nach einem automatischen Backup. Eine Datenbank, die neuer als das Programm ist, wird abgelehnt. `jamrelay status` zeigt die Version.

## Grenzen von Spotify

Anfragen werden gebündelt, zwischengespeichert (Alben 30 Tage, Diskografien 3 Tage) und gemeinsam zurückgehalten, wenn Spotify darum bittet zu warten. Neue Spotify-Apps haben ein Tageskontingent pro Art von Anfrage; ist es aufgebraucht, sagt JamRelay, bis wann, und macht, wo möglich, mit dem weiter, was es schon weiß.

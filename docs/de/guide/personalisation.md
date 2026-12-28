# Personalisierung

JamRelay ordnet Musik danach, was es von deinem Hören gesehen hat. Alles bleibt in der Datenbank auf deinem Server, und jede Bewertung kommt mit ihren Gründen.

## Was es weiß

| Quelle                                                                   | Aktualisiert         |
| ------------------------------------------------------------------------ | -------------------- |
| Kürzlich gespielte Titel                                                 | etwa alle 20 Minuten |
| Top-Titel und Top-Künstler (4 Wochen, 6 Monate, langfristig)             | täglich              |
| Gespeicherte Titel und Alben, gefolgte Künstler, deine eigenen Playlists | täglich              |
| Was du als gemocht, nicht gemocht oder ausgeschlossen angegeben hast     | sofort               |

Spotify liefert bis zu 50 Wiedergaben pro Seite. JamRelay liest weitere Seiten (bis zu 25 pro Durchlauf) und prüft die Überlappung mit gespeicherten Wiedergaben. Der erste Durchlauf nach einem Upgrade versucht auch, verfügbare ältere Daten nachzuholen. Die Aufbewahrungsdauer des Anbieters kann die Vollständigkeit weiterhin begrenzen. Das Intervall stellst du mit `JAMRELAY_SYNC_MINUTES` ein; `0` schaltet das Lesen im Hintergrund ab.

## Hörstatistik

Version 2.4 nutzt lokale Daten ohne ständige Abfragen der Wiedergabe. Verwende `get_listening_history` mit `view: analytics`, `analytics_source: combined|history|imported`, `analytics_sort: plays|time` und Datumsfiltern. Gruppen: track, artist, album, artist_pair, day, week, month, year, hour, weekday, platform, playlist, duration, decade. Berichte enthalten eindeutige Titel, Entdeckungen, Rekorde, Serien, Konzentration, Monatstrends und eine Stundenkarte von Montag bis Sonntag. `listened_ms` ist die gemessene Exportzeit. `estimated_listened_ms` nimmt vollständige Titel für API-Einträge an; `total_listened_ms` kombiniert beide ohne Doppelzählung. Unbekannte Zeiten werden unter `unknown_time_plays` gezählt. Die Zeitsortierung nutzt die Summe. `min_imported_ms` filtert nur importierte Einträge. `JAMRELAY_ANALYTICS_TIME_ZONE` setzt die IANA-Zeitzone.

Lade den erweiterten Spotify-Verlauf herunter und importiere jede Audio-JSON lokal (im Docker-Container muss der Pfad verfügbar sein). Kontonamen, IPs, User-Agents und Skip-Flags werden nicht gespeichert.

```bash
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --dry-run
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --authoritative --yes
jamrelay history analytics spotify-default artist 30 Europe/Berlin combined plays
```

`--authoritative` nur für vollständige, ungefilterte Exportdateien verwenden: deren Zeiträume ersetzen im Bericht überlappende API-Einträge, ohne sie zu löschen. Abgelehnte Musikeinträge verhindern die Registrierung des Zeitraums; sonst bleibt die Datei in imported sichtbar. Wiederholte Importe sind sicher; maximal 128 MiB pro Datei. Kurze Einträge zählen, sofern nicht gefiltert. `--json` oder `jamrelay onboard` → Hörstatistik sind verfügbar. Die Live-Telemetrie wurde eingestellt; alte Daten bleiben lesbar.

## Wie eine Bewertung entsteht

Eine Bewertung von 0 bis 1 kombiniert Top-Listen (30 %), Vorliebe für den Künstler (25 %), erfasste Wiedergaben (20 %, ältere zählen weniger, nach 90 Tagen halb), gespeichert (15 %) und Vorkommen in deinen Playlists (10 %). Nicht verfügbare Quellen werden weggelassen und senken die angegebene Sicherheit statt der Bewertung.

- **Vertraut** bedeutet, dass JamRelay den Titel erfasst hat. **Neu** bedeutet, dass es nichts dazu hat; du kennst ihn vielleicht trotzdem.
- Ein ausgeschlossener Titel, ein ausgeschlossenes Album oder ein ausgeschlossener Künstler erscheint nie in einer Rangliste, einer neuen Playlist oder einem Vorschlag. Was du nicht magst, rutscht weit nach unten.
- Künstler, die du nie gespielt hast, bekommen null Punkte. JamRelay erfindet keine Meinung.

## Nächster Titel

`smart_next` betrachtet den aktuellen Titel, was gerade gespielt und in die Warteschlange gestellt wurde, deinen Geschmack und welche Künstler du in deinen eigenen Playlists zusammenbringst. Es nennt seine Gründe und ändert nichts, bis du zustimmst.

## Was es nicht wissen kann

Spotify meldet übersprungene Titel nicht direkt und gibt neuen Apps weder Genres noch ähnliche Künstler oder Empfehlungen. JamRelay tut nicht so, als hätte es sie. Tempo, Tonart und Stimmung stammen von ReccoBeats und gehören nicht zum Geschmacksprofil.

## Löschen

Entferne eine Vorliebe, indem du darum bittest. Um alles zu vergessen, stoppe den Server und lösche die Datenbank, oder lass das Lesen im Hintergrund von Anfang an ausgeschaltet.

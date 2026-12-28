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

## Wiedergabetelemetrie

JamRelay erfasst während der Wiedergabe alle 5 Sekunden den Fortschritt, bei Pause oder Inaktivität seltener. Erfasst werden geschätzte Hörzeit, Sitzungen, wahrscheinliche Übersprünge und Abschlüsse, Wiederholungen, Pausen, Fortsetzungen, Sprünge, Gerätewechsel und Messlücken. Die Telemetrie verändert den Spotify-Wiedergabezähler nicht. Gerätekennungen werden pro Konto gehasht, Gerätenamen nicht gespeichert.

Mit `get_listening_history` und `view: telemetry` lassen sich Sitzungen bzw. Gruppen (`group_by: track`, `artist`, `album`, `day`, `month`, `hour`, `device`) abfragen. `listened_ms` ist eine Schätzung, keine Titellänge. Offline-Aktivität und unbeobachtete Ereignisse bleiben unbekannt. Die Messung gilt erst ab Aktivierung; `JAMRELAY_TELEMETRY_SECONDS=0` deaktiviert sie, 5–60 Sekunden sind einstellbar. Vorhandene Daten bleiben abrufbar.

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

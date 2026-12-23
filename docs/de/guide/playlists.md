# Playlists

## Erst Vorschau, dann anwenden

Jede Änderung am Inhalt einer Playlist geschieht in zwei Schritten:

1. Ein **plan**-Tool berechnet das genaue Ergebnis, sagt, was hinzugefügt, entfernt und verschoben wird und welche Wünsche nicht erfüllt werden können. Es schreibt nichts.
2. `apply_plan` schreibt genau dieses Ergebnis.

Ein Plan gilt 24 Stunden und kann einmal angewendet werden. Wenn jemand die Playlist zwischendurch ändert, wird nichts geschrieben und der Assistent muss erneut eine Vorschau erstellen.

Wird ein Plan angewendet, speichert JamRelay die aktuelle Version, schreibt möglichst nur die Unterschiede (damit „Hinzugefügt am“ erhalten bleibt), liest die Playlist erneut und vergleicht sie. Spotify kennt keine Transaktionen: Eine große Änderung braucht mehrere Anfragen. Schlägt eine fehl, stellt JamRelay die gespeicherte Version wieder her und sagt dir, falls auch das fehlgeschlagen ist.

## Operationen

`plan_playlist_edit` führt eine Liste von Operationen **in der angegebenen Reihenfolge** aus. Die nächste arbeitet mit dem Ergebnis der vorherigen, spätere Operationen haben also Vorrang: erst sortieren, dann Abstände setzen.

| Operation            | Was sie tut                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `dedupe`             | entfernt Duplikate: den `exact` gleichen Titel, dieselbe Aufnahme (`recording`) auf beliebigem Release oder den `song` in jeder Version |
| `remove`, `keep`     | nach Künstler, Album, Titel, Version, Jahr, Länge, Hinzufügedatum, letzter Wiedergabe oder Geschmack                                    |
| `limit`              | höchstens so viele Titel, oder ein solcher Anteil, pro Künstler oder Album                                                              |
| `sort`               | nach Geschmack, Titel, Künstler, Album, Release, Hinzufügedatum, Länge, letzter Wiedergabe oder Anzahl der Wiedergaben                  |
| `shuffle`            | zufällige Reihenfolge; derselbe `seed` ergibt dieselbe Reihenfolge                                                                      |
| `space`              | hält Titel eines Künstlers oder Albums auseinander, kann die ersten und letzten Titel unberührt lassen                                  |
| `move`, `move_range` | verschiebt passende Titel oder einen Bereich                                                                                            |
| `add`, `set`         | fügt Titel aus einer Quelle hinzu oder ersetzt alles damit                                                                              |
| `trim`, `extend`     | kürzt oder füllt auf eine Länge oder Anzahl von Titeln                                                                                  |
| `refresh`            | tauscht einen Anteil der Playlist gegen Titel aus einer Quelle                                                                          |

Ein Wunsch, der nicht vollständig erfüllt werden kann, zum Beispiel ein Abstand in einer Playlist mit nur zwei Künstlern, wird als nicht erfüllt gemeldet. Mit `strict` wird der Plan stattdessen blockiert. Speichere Operationen, die du oft brauchst, als **Rezept**.

## Quellen

`add`, `set`, `extend`, `refresh` und neue Playlists nehmen Titel aus: angegebenen Titeln, Playlists, Alben, der Diskografie eines Künstlers, gespeicherten Titeln, gespeicherten Alben, Top-Titeln, dem Hörverlauf, Lieblingskünstlern oder Neuerscheinungen.

## Neue Playlists

`plan_playlist_build` sammelt Titel aus Quellen, entfernt, was du ausschließt, ordnet den Rest nach Rang, wählt innerhalb deiner Grenzen aus und bringt das Ergebnis in eine Reihenfolge. Die Vorschau zeigt, wie viele Titel nach jeder Stufe übrig waren. Voreinstellungen geben einen Ausgangspunkt; jede Einstellung kann geändert werden:

| Voreinstellung | Idee                                                            |
| -------------- | --------------------------------------------------------------- |
| `daily_mix`    | 90 Minuten, meist Vertrautes, etwas Neues, nichts von heute     |
| `favorites`    | was du am meisten hörst                                         |
| `discovery`    | Titel, zu denen nichts erfasst ist, von Künstlern, die du magst |
| `rediscover`   | Lieblingstitel, die du seit 60 Tagen nicht gehört hast          |
| `deep_cuts`    | unbekannte Titel deiner zehn Lieblingskünstler                  |
| `new_releases` | die letzten 60 Tage von Künstlern, die du magst                 |

## Versionen und Rückgängig {#versions-and-undo}

JamRelay speichert vor und nach jeder eigenen Änderung eine Version. Bitte darum, die letzte Änderung rückgängig zu machen, zu einer beliebigen gespeicherten Version zurückzukehren oder eine Version mit der heutigen Playlist zu vergleichen. Lokale Dateien und Podcast-Folgen können über Spotify nicht erneut hinzugefügt werden; enthielt eine Version solche, die nicht mehr da sind, sagt der Plan das.

## Lange Listen

Das Hinzufügen vieler Titel läuft im Hintergrund. Es wird von selbst abgeschlossen, wenn jeder Titel eindeutig ist, übersteht einen Neustart und hält nur an, um nachzufragen, wenn ein Titel mehrdeutig ist. `get_operation` zeigt den Fortschritt; `manage_operation` bricht ab oder setzt fort.

# Sicherheit und deine Daten

## Wer was darf

- **Inhaber**: du. Meldet sich mit dem Inhaberpasswort an, um Assistenten freizugeben und Spotify zu verbinden.
- **Assistent**: nur die Berechtigungen, die du freigegeben hast. Daten zu ändern oder zu entfernen braucht eigene Berechtigungen.
- **Alle anderen**: sehen nur den Health-Check und die Anmeldeseiten.

## Was gespeichert wird

| Daten                                                                                 | Ort                         | Schutz                           |
| ------------------------------------------------------------------------------------- | --------------------------- | -------------------------------- |
| Spotify-Tokens                                                                        | `provider-credentials.json` | AES-256-GCM mit deinem Schlüssel |
| Tokens der Assistenten                                                                | `mcp-oauth.json`            | nur Hashes                       |
| Hörverlauf, Geschmacksdaten, Vorlieben, Playlist-Versionen, Aufgaben, Audit-Protokoll | `jamrelay.db`               | Dateiberechtigungen              |

Nichts wird irgendwohin gesendet außer an Spotify und, wenn du die Update-Prüfung aktivierst, an GitHub. Lösche das Datenverzeichnis und widerrufe die App in deinem Spotify-Konto, um alles zu entfernen.

## Grenzen

Namen und Beschreibungen von Playlists und Titeln stammen von anderen Menschen. JamRelay entfernt unsichtbare Zeichen und kürzt sie, aber dein Assistent liest sie trotzdem: Lass zerstörende Berechtigungen ausgeschaltet, wenn du sie nicht brauchst. Eine große Änderung braucht mehrere Anfragen; bricht der Prozess mittendrin ab, gehe zu der davor gespeicherten Version zurück.

Melde Sicherheitslücken vertraulich, wie in [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md) beschrieben.

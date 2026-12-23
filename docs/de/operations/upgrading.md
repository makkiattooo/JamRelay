# Upgrade-Anleitung

## Von 2.0 auf 2.1

```bash
jamrelay update
```

Oder in einem Docker-Checkout: sichern, `git pull`, `docker compose build`, `docker compose up -d --wait`.

Die Datenbank wird beim ersten Start nach einem automatischen Backup migriert. Spotify-Anmeldung, freigegebene Assistenten, Einstellungen, gespeicherte Versionen, Rezepte und der Änderungsverlauf bleiben erhalten. Der Hörverlauf beginnt sich ab diesem Moment zu füllen.

### Verbinde deinen Assistenten neu {#reconnect-your-assistant}

2.1 ersetzt 96 Tools durch 43. Assistenten behalten eine Kopie der alten Liste, erneuere sie also:

- **ChatGPT**: Öffne die Einstellungen der App und aktualisiere ihre Tools, oder entferne sie und füge sie wieder hinzu.
- **Claude**: Trenne den Connector und verbinde ihn neu.
- **Claude Code**, Cursor, VS Code: neu starten.

Ein Aufruf eines alten Tools ändert nichts und antwortet mit dem Namen des neuen. Die [vollständige Liste](../reference/tools.md#old-tool-names) steht in der Tool-Referenz.

### Was sonst anders ist

| Änderung                                                                                                                       | Was zu tun ist                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Änderungen an einer Playlist werden mit `plan_…` in der Vorschau gezeigt und mit `apply_plan` geschrieben                      | gespeicherte Prompts anpassen, die Tools oder `dry_run` nennen |
| Unbekannte Parameter werden abgelehnt statt ignoriert                                                                          | korrigieren; die Meldung nennt den Parameter                   |
| Antworten sind kurz; bitte um `detail: "full"`, wo es angeboten wird                                                           | Skripte anpassen, die die alten Felder lesen                   |
| Assistenten, die auf ausgewählte Tools beschränkt sind, bekommen ein neues Tool nur, wenn jedes ersetzte alte Tool erlaubt war | mit `jamrelay clients list` prüfen                             |
| Gefolgte Künstler und Coverbilder brauchen zwei neue Spotify-Berechtigungen                                                    | optional: `/auth/providers/spotify/start` erneut öffnen        |
| `trim`, `dedupe` und Ähnliche tun jetzt, was ihre Optionen sagen                                                               | die Vorschau ansehen; Ergebnisse können von 2.0 abweichen      |

Um zurückzugehen, nutze `jamrelay rollback --restore-data`: 2.0 kann eine 2.1-Datenbank nicht lesen. Änderungen seit dem Update gehen in JamRelay verloren, nicht in Spotify.

## Von 1.x

1. Sichere das Datenverzeichnis oder Docker-Volume und `TOKEN_ENCRYPTION_KEY`.
2. Hole die neue Version (`git pull`, dann `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` ändert nichts und listet auf, was passieren wird.
4. `docker compose up -d`, dann folge den Schritten für 2.1 oben.

Beim ersten Start sichert JamRelay die Datenbank, importiert eine von 1.0 oder 1.1 gespeicherte Spotify-Anmeldung und behält den Zugriff bereits freigegebener Assistenten bei.

| Änderung seit 1.x                                                                                                 | Was zu tun ist                     |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Nur Spotify wird unterstützt; Einstellungen für andere Dienste werden ignoriert, ihre gespeicherten Daten bleiben | nichts                             |
| Das Überschreiben einer Playlist braucht `playlist.destructive`                                                   | dort erteilen, wo gewünscht        |
| Das Verbinden von Spotify verlangt die Anmeldung des Inhabers                                                     | `/owner/login` verwenden           |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` werden nicht gelesen                                            | `mcp-oauth-clients.json` verwenden |
| `TRUST_PROXY=true` bedeutet genau einen Proxy                                                                     | für mehr eine Zahl angeben         |

Um zurückzugehen, führe die alte Version aus **und** stelle die Datenkopie aus Schritt 1 wieder her.

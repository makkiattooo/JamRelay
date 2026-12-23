# Sichern und wiederherstellen

Ein Backup enthält die Datenbank, die verschlüsselten Spotify-Zugangsdaten und die Freigaben der Assistenten. Es enthält **nicht** `TOKEN_ENCRYPTION_KEY` und nicht deine Einstellungsdatei: Bewahre davon separat eine Kopie auf, sonst können die Zugangsdaten nicht gelesen werden.

```bash
docker compose exec jamrelay node dist/cli.js backup create
docker compose exec jamrelay node dist/cli.js backup list
```

Stelle bei gestopptem Server wieder her:

```bash
docker compose stop jamrelay
docker compose run --rm jamrelay restore <name> --yes
docker compose up -d
```

Ohne Docker lauten die Befehle `jamrelay backup create`, `jamrelay backup list` und `jamrelay restore <name> --yes`. Der ersetzte Stand wird zuerst gesichert, und vor jeder Datenbankmigration wird automatisch ein Backup erstellt.

`jamrelay backup verify <name>` prüft, ob sich eine Sicherung wiederherstellen lässt, und `jamrelay restore <name> --dry-run` zeigt, was ersetzt würde. Auf einem Docker-Host mit dem Befehl `jamrelay` fragt `jamrelay restore <name>` nach, stoppt den Server, stellt wieder her und startet ihn neu.

## Eine Playlist zurückholen

Bitte deinen Assistenten, _die letzte Änderung an dieser Playlist rückgängig zu machen_ oder _ihre gespeicherten Versionen zu zeigen_. Siehe [Versionen und Rückgängig](../guide/playlists.md#versions-and-undo).

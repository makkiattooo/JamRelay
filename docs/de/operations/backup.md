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

## Eine Playlist zurückholen

Bitte deinen Assistenten, _die letzte Änderung an dieser Playlist rückgängig zu machen_ oder _ihre gespeicherten Versionen zu zeigen_. Siehe [Versionen und Rückgängig](../guide/playlists.md#versions-and-undo).

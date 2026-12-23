# Backup and restore

A backup holds the database, encrypted Spotify credentials and assistant approvals. It does **not** contain `TOKEN_ENCRYPTION_KEY` or your settings file: keep a copy of those separately, or the credentials cannot be read.

```bash
docker compose exec jamrelay node dist/cli.js backup create
docker compose exec jamrelay node dist/cli.js backup list
```

Restore with the server stopped:

```bash
docker compose stop jamrelay
docker compose run --rm jamrelay restore <name> --yes
docker compose up -d
```

Without Docker the commands are `jamrelay backup create`, `jamrelay backup list` and `jamrelay restore <name> --yes`. The replaced state is saved first, and a backup is made automatically before every database migration.

`jamrelay backup verify <name>` checks that a backup can be restored, and `jamrelay restore <name> --dry-run` shows what a restore would replace. On a Docker host with the `jamrelay` command, `jamrelay restore <name>` asks, stops the server, restores and starts it again.

## Get a playlist back

Ask your assistant to _undo the last change to this playlist_ or to _show its saved versions_. See [Versions and undo](../guide/playlists.md#versions-and-undo).

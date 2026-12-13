# Upgrading, backup and recovery

## Before you upgrade

1. Note the running version (`/health`).
2. Stop the server and copy the whole data directory or Docker volume. Keep `TOKEN_ENCRYPTION_KEY`
   separately: backups never contain it, and encrypted provider accounts cannot be read without it.
3. With the new version installed, run `jamrelay upgrade check`. It lists pending migrations and
   checks the owner secret and encryption key without changing anything.

## What happens on the first start

- If the database needs migrations, JamRelay first writes `backups/pre-migration-<time>` next to it.
- A Spotify authorization stored by 1.0 or 1.1 (`spotify-token.json`, or the file named by
  `SPOTIFY_TOKEN_STORE_PATH`) is imported into the encrypted credential store. The old file is kept.
- Clients authorized before per-client permissions existed keep the full access they had. Review them
  with `jamrelay clients list` and `jamrelay clients permissions set <client-id>`.
- Those clients' old access tokens may be rejected once; their refresh tokens keep working.
- Installations created with an owner secret of 16 to 31 characters still start, with a warning.
  Rotate it to 32 or more.

## Changes that need action

| Change                                                                          | Action                                              |
| ------------------------------------------------------------------------------- | --------------------------------------------------- |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` are not read                  | move the client to `mcp-oauth-clients.json`         |
| Provider callbacks live under `/auth/providers/<name>/callback`                 | `/auth/spotify/callback` still works                |
| Provider authorization requires the owner to sign in at `/owner/login`          | none                                                |
| `TRUST_PROXY=true` now means exactly one proxy hop                              | set a hop count or proxy addresses if you have more |
| Invalid `TRUST_PROXY` or `LOG_LEVEL` stops startup                              | fix the value                                       |
| Browser origins other than `PUBLIC_BASE_URL` and loopback are refused on `/mcp` | list them in `MCP_ALLOWED_ORIGINS`                  |
| 20 placeholder tools present in 1.3.0 and older were removed                    | update saved prompts                                |

## Backup and restore

```powershell
jamrelay backup create
```

```powershell
jamrelay backup list
```

Stop the server, then restore by the name shown in the list:

```powershell
jamrelay restore <name> --yes
```

The state that was replaced is saved as `backups/pre-restore-<time>`.

## Rolling back

Run the previous release **and** restore the data copy taken before the upgrade. Starting an older
release on upgraded data is not supported.

## Recovering a playlist

Every rewrite stores a snapshot and returns `safety_snapshot_id`. Call `restore_playlist_snapshot`
with that ID, or `undo_last_playlist_change` for the latest completed change.

## Safe mode

Set `JAMRELAY_SAFE_MODE=true` and restart to disable every change while you investigate a problem.
`jamrelay audit list` shows which client ran which changing tool.

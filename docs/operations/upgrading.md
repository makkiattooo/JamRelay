# Upgrade guide

## From 2.0 to 2.1

```bash
jamrelay update
```

Or in a Docker checkout: back up, `git pull`, `docker compose build`, `docker compose up -d --wait`.

The database is migrated on first start after an automatic backup. Spotify login, approved assistants, settings, saved versions, recipes and history of changes are kept. Listening history starts to fill from this moment.

### Reconnect your assistant {#reconnect-your-assistant}

2.1 replaces 96 tools with 43. Assistants keep a copy of the old list, so refresh it:

- **ChatGPT**: open the app's settings and refresh its tools, or remove and add it.
- **Claude**: disconnect and connect the connector.
- **Claude Code**, Cursor, VS Code: restart.

A call to an old tool changes nothing and answers with the name of the new one. The [full list](../reference/tools.md#old-tool-names) is in the tool reference.

### What else is different

| Change                                                                                           | What to do                                           |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Changes to a playlist are previewed with `plan_…` and written with `apply_plan`                  | update saved prompts that name tools or `dry_run`    |
| Unknown parameters are refused instead of ignored                                                | correct them; the message names the parameter        |
| Answers are short; ask for `detail: "full"` where offered                                        | adapt scripts that read the old fields               |
| Assistants limited to chosen tools get a new tool only if every old tool it replaces was allowed | check with `jamrelay clients list`                   |
| Followed artists and cover images need two new Spotify permissions                               | optional: open `/auth/providers/spotify/start` again |
| `trim`, `dedupe` and similar now do what their options say                                       | look at the preview; results can differ from 2.0     |

To go back, use `jamrelay rollback --restore-data`: 2.0 cannot read a 2.1 database. Changes made since the update are lost in JamRelay, not in Spotify.

## From 1.x

1. Back up the data directory or Docker volume and `TOKEN_ENCRYPTION_KEY`.
2. Get the new version (`git pull`, then `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` changes nothing and lists what will happen.
4. `docker compose up -d`, then follow the steps for 2.1 above.

On first start JamRelay backs up the database, imports a Spotify login stored by 1.0 or 1.1 and keeps the access of already approved assistants.

| Change since 1.x                                                                                 | What to do                   |
| ------------------------------------------------------------------------------------------------ | ---------------------------- |
| Only Spotify is supported; settings for other services are ignored and their stored data is kept | nothing                      |
| Overwriting a playlist needs `playlist.destructive`                                              | grant it where wanted        |
| Connecting Spotify requires the owner to sign in                                                 | use `/owner/login`           |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` are not read                                   | use `mcp-oauth-clients.json` |
| `TRUST_PROXY=true` means exactly one proxy                                                       | set a number for more        |

To go back, run the old version **and** restore the data copy from step 1.

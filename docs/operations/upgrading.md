# Upgrade from 1.x

1. Back up the data directory or Docker volume and `TOKEN_ENCRYPTION_KEY`.
2. Get the new version (`git pull`, then `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` changes nothing and lists what will happen.
4. `docker compose up -d`.

On first start JamRelay backs up the database, imports a Spotify login stored by 1.0 or 1.1 and keeps the access of already approved assistants.

## What changed

| Change                                                                                           | What to do                   |
| ------------------------------------------------------------------------------------------------ | ---------------------------- |
| Only Spotify is supported; settings for other services are ignored and their stored data is kept | nothing                      |
| 20 placeholder tools were removed                                                                | update saved prompts         |
| Overwriting a playlist needs `playlist.destructive`                                              | grant it where wanted        |
| Connecting Spotify requires the owner to sign in                                                 | use `/owner/login`           |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` are not read                                   | use `mcp-oauth-clients.json` |
| `TRUST_PROXY=true` means exactly one proxy                                                       | set a number for more        |

To go back, run the old version **and** restore the data copy from step 1.

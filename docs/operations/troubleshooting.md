# Troubleshooting

Start with `jamrelay doctor` and `jamrelay status`; in Docker also `docker compose logs --tail 50 jamrelay`.

| You see                            | Meaning and fix                                                                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Spotify "redirect URI mismatch"    | the URI in the Spotify app must equal `PUBLIC_BASE_URL` plus `/auth/providers/spotify/callback`                |
| `OWNER_AUTH_REQUIRED`              | sign in at `/owner/login` first, on the same address as the redirect URI                                       |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`      | approve Spotify access again                                                                                   |
| `PERMISSION_NOT_GRANTED`           | `jamrelay clients permissions set <client-id>`                                                                 |
| `RATE_LIMIT_EXCEEDED`              | Spotify limit; wait the stated time                                                                            |
| `QUOTA_EXCEEDED`                   | the daily allowance of your Spotify app for this kind of request is used up; the message says until when       |
| `RECONNECT_REQUIRED`               | a new permission is needed: open `/auth/providers/spotify/start` again                                         |
| `TOOL_REPLACED`                    | the assistant uses an old tool list; [reconnect it](upgrading.md#reconnect-your-assistant)                     |
| `PLAYLIST_CHANGED`                 | the playlist changed after the preview; nothing was written, preview again                                     |
| Taste profile or history is empty  | wait for the first background read, or ask to refresh the taste profile; `jamrelay status` shows the last read |
| `NETWORK_ERROR`                    | the server cannot reach Spotify; check network and DNS                                                         |
| `SAFE_MODE`                        | changes are switched off with `JAMRELAY_SAFE_MODE`                                                             |
| `ORIGIN_NOT_ALLOWED`               | add the web app's origin to `MCP_ALLOWED_ORIGINS`                                                              |
| Cloudflare error 1033              | the address points to a tunnel that is not running or no longer exists                                         |
| Assistant sees few tools           | set `JAMRELAY_TOOLSET=all` and reconnect                                                                       |
| "A previous update did not finish" | `jamrelay rollback`                                                                                            |

Report problems on [GitHub](https://github.com/makkiattooo/JamRelay/issues). Never paste secrets or tokens.

# Docker and settings

The Compose file runs one container with a read-only file system and without extra privileges. Everything that must survive is in the volume `jamrelay_data`: settings, database, encrypted credentials.

```bash
docker compose up -d --wait          # start
docker compose logs --tail 50 jamrelay
docker compose restart jamrelay      # apply changed settings
docker compose stop jamrelay
docker compose exec jamrelay node dist/cli.js status
```

::: danger
`docker compose down -v` deletes the volume with all your data.
:::

## Port and address

Set these before `docker compose up`:

| Variable                | Default         | Meaning                                          |
| ----------------------- | --------------- | ------------------------------------------------ |
| `JAMRELAY_PORT`         | `5267`          | port on your computer                            |
| `JAMRELAY_BIND_ADDRESS` | `127.0.0.1`     | leave it unless a proxy on another host needs it |
| `JAMRELAY_VOLUME_NAME`  | `jamrelay_data` | name of the volume                               |

## Change a setting

```bash
docker compose run --rm -it jamrelay config
docker compose run --rm jamrelay config validate
docker compose restart jamrelay
```

The settings most people touch:

| Setting                 | Effect                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `PUBLIC_BASE_URL`       | the address assistants and Spotify use                                                     |
| `JAMRELAY_TOOLSET`      | which tools are offered: `essential`, `all` or a [profile](../reference/tools.md#profiles) |
| `JAMRELAY_SAFE_MODE`    | `true` switches off every change                                                           |
| `JAMRELAY_SYNC_MINUTES` | how often listening history is read, `0` for never                                         |

All of them are in [Environment variables](../reference/environment.md).

## Ready image

Releases are published as `ghcr.io/makkiattooo/jamrelay:<version>` for x86-64 and ARM64. Pin a version; do not follow `main`.

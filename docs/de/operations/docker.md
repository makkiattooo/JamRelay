# Docker und Einstellungen

Die Compose-Datei startet einen Container mit schreibgeschütztem Dateisystem und ohne zusätzliche Rechte. Alles, was erhalten bleiben muss, liegt im Volume `jamrelay_data`: Einstellungen, Datenbank, verschlüsselte Zugangsdaten.

```bash
docker compose up -d --wait          # starten
docker compose logs --tail 50 jamrelay
docker compose restart jamrelay      # geänderte Einstellungen übernehmen
docker compose stop jamrelay
docker compose exec jamrelay node dist/cli.js status
```

::: danger
`docker compose down -v` löscht das Volume mit all deinen Daten.
:::

## Port und Adresse

Setze diese vor `docker compose up`:

| Variable                | Standard        | Bedeutung                                                    |
| ----------------------- | --------------- | ------------------------------------------------------------ |
| `JAMRELAY_PORT`         | `5267`          | Port auf deinem Computer                                     |
| `JAMRELAY_BIND_ADDRESS` | `127.0.0.1`     | so lassen, außer ein Proxy auf einem anderen Host braucht es |
| `JAMRELAY_VOLUME_NAME`  | `jamrelay_data` | Name des Volumes                                             |

## Eine Einstellung ändern

```bash
docker compose run --rm -it jamrelay config
docker compose run --rm jamrelay config validate
docker compose restart jamrelay
```

Die Einstellungen, die die meisten anfassen:

| Einstellung             | Wirkung                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| `PUBLIC_BASE_URL`       | die Adresse, die Assistenten und Spotify verwenden                                                  |
| `JAMRELAY_TOOLSET`      | welche Tools angeboten werden: `essential`, `all` oder ein [Profil](../reference/tools.md#profiles) |
| `JAMRELAY_SAFE_MODE`    | `true` schaltet jede Änderung ab                                                                    |
| `JAMRELAY_SYNC_MINUTES` | wie oft der Hörverlauf gelesen wird, `0` für nie                                                    |

Alle stehen unter [Umgebungsvariablen](../reference/environment.md).

## Fertiges Image

Releases werden als `ghcr.io/makkiattooo/jamrelay:<version>` für x86-64 und ARM64 veröffentlicht. Lege eine feste Version fest; folge nicht `main`.

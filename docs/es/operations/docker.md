# Docker y configuración

El archivo Compose ejecuta un contenedor con el sistema de archivos de solo lectura y sin privilegios adicionales. Todo lo que debe conservarse está en el volumen `jamrelay_data`: configuración, base de datos y credenciales cifradas.

```bash
docker compose up -d --wait          # arrancar
docker compose logs --tail 50 jamrelay
docker compose restart jamrelay      # aplicar la configuración modificada
docker compose stop jamrelay
docker compose exec jamrelay node dist/cli.js status
```

::: danger
`docker compose down -v` borra el volumen con todos tus datos.
:::

## Puerto y dirección

Define estas variables antes de `docker compose up`:

| Variable                | Por defecto     | Significado                                            |
| ----------------------- | --------------- | ------------------------------------------------------ |
| `JAMRELAY_PORT`         | `5267`          | puerto en tu ordenador                                 |
| `JAMRELAY_BIND_ADDRESS` | `127.0.0.1`     | déjala así salvo que la necesite un proxy en otro host |
| `JAMRELAY_VOLUME_NAME`  | `jamrelay_data` | nombre del volumen                                     |

## Cambiar un ajuste

```bash
docker compose run --rm -it jamrelay config
docker compose run --rm jamrelay config validate
docker compose restart jamrelay
```

Los ajustes que más se tocan:

| Ajuste                  | Efecto                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `PUBLIC_BASE_URL`       | la dirección que usan los asistentes y Spotify                                                |
| `JAMRELAY_TOOLSET`      | qué herramientas se ofrecen: `essential`, `all` o un [perfil](../reference/tools.md#profiles) |
| `JAMRELAY_SAFE_MODE`    | `true` desactiva todos los cambios                                                            |
| `JAMRELAY_SYNC_MINUTES` | cada cuánto se lee el historial de reproducción, `0` para nunca                               |

Todos están en [Variables de entorno](../reference/environment.md).

## Imagen lista para usar

Las versiones se publican como `ghcr.io/makkiattooo/jamrelay:<version>` para x86-64 y ARM64. Fija una versión; no sigas `main`.

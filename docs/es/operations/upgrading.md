# Guía de actualización

## De 2.0 a 2.1

```bash
jamrelay update
```

O en una copia del repositorio con Docker: haz una copia de seguridad, `git pull`, `docker compose build`, `docker compose up -d --wait`.

La base de datos se migra en el primer arranque, después de una copia de seguridad automática. Se conservan el inicio de sesión de Spotify, los asistentes aprobados, la configuración, las versiones guardadas, las recetas y el historial de cambios. El historial de reproducción empieza a llenarse a partir de este momento.

### Vuelve a conectar tu asistente {#reconnect-your-assistant}

La 2.1 sustituye 96 herramientas por 43. Los asistentes guardan una copia de la lista antigua, así que actualízala:

- **ChatGPT**: abre los ajustes de la aplicación y actualiza sus herramientas, o quítala y vuelve a añadirla.
- **Claude**: desconecta y vuelve a conectar el conector.
- **Claude Code**, Cursor, VS Code: reinicia.

Una llamada a una herramienta antigua no cambia nada y responde con el nombre de la nueva. La [lista completa](../reference/tools.md#old-tool-names) está en la referencia de herramientas.

### Qué más cambia

| Cambio                                                                                                                   | Qué hacer                                                            |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Los cambios en una playlist se previsualizan con `plan_…` y se escriben con `apply_plan`                                 | actualiza los prompts guardados que nombran herramientas o `dry_run` |
| Los parámetros desconocidos se rechazan en lugar de ignorarse                                                            | corrígelos; el mensaje indica el parámetro                           |
| Las respuestas son breves; pide `detail: "full"` donde se ofrezca                                                        | adapta los scripts que leen los campos antiguos                      |
| Los asistentes limitados a herramientas elegidas reciben una nueva solo si se permitían todas las antiguas que sustituye | compruébalo con `jamrelay clients list`                              |
| Los artistas que sigues y las imágenes de portada necesitan dos permisos nuevos de Spotify                               | opcional: abre de nuevo `/auth/providers/spotify/start`              |
| `trim`, `dedupe` y similares ahora hacen lo que dicen sus opciones                                                       | revisa la vista previa; los resultados pueden diferir de la 2.0      |

Para volver atrás, usa `jamrelay rollback --restore-data`: la 2.0 no puede leer una base de datos de la 2.1. Los cambios hechos desde la actualización se pierden en JamRelay, no en Spotify.

## Desde 1.x

1. Haz una copia de seguridad del directorio de datos o del volumen de Docker y de `TOKEN_ENCRYPTION_KEY`.
2. Obtén la versión nueva (`git pull` y después `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` no cambia nada y enumera lo que va a pasar.
4. `docker compose up -d` y después sigue los pasos para la 2.1 de arriba.

En el primer arranque, JamRelay hace una copia de la base de datos, importa el inicio de sesión de Spotify guardado por la 1.0 o la 1.1 y conserva el acceso de los asistentes ya aprobados.

| Cambio desde 1.x                                                                                         | Qué hacer                    |
| -------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Solo se admite Spotify; la configuración de otros servicios se ignora y sus datos guardados se conservan | nada                         |
| Sobrescribir una playlist requiere `playlist.destructive`                                                | concédelo donde lo quieras   |
| Conectar Spotify exige que el propietario inicie sesión                                                  | usa `/owner/login`           |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` no se leen                                             | usa `mcp-oauth-clients.json` |
| `TRUST_PROXY=true` significa exactamente un proxy                                                        | define un número si hay más  |

Para volver atrás, ejecuta la versión antigua **y** restaura la copia de los datos del paso 1.

# Solución de problemas

Empieza con `jamrelay doctor` y `jamrelay status`; en Docker, también `docker compose logs --tail 50 jamrelay`.

| Ves                                       | Significado y solución                                                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| "redirect URI mismatch" de Spotify        | la URI de la aplicación de Spotify debe ser igual a `PUBLIC_BASE_URL` más `/auth/providers/spotify/callback`                     |
| `OWNER_AUTH_REQUIRED`                     | inicia sesión primero en `/owner/login`, en la misma dirección que la URI de redirección                                         |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`             | vuelve a aprobar el acceso a Spotify                                                                                             |
| `PERMISSION_NOT_GRANTED`                  | `jamrelay clients permissions set <client-id>`                                                                                   |
| `RATE_LIMIT_EXCEEDED`                     | límite de Spotify; espera el tiempo indicado                                                                                     |
| `QUOTA_EXCEEDED`                          | se ha agotado el límite diario de tu aplicación de Spotify para este tipo de petición; el mensaje indica hasta cuándo            |
| `RECONNECT_REQUIRED`                      | se necesita un permiso nuevo: abre de nuevo `/auth/providers/spotify/start`                                                      |
| `TOOL_REPLACED`                           | el asistente usa una lista de herramientas antigua; [vuelve a conectarlo](upgrading.md#reconnect-your-assistant)                 |
| `PLAYLIST_CHANGED`                        | la playlist cambió después de la vista previa; no se escribió nada, haz otra vista previa                                        |
| El perfil de gustos o el historial vacíos | espera a la primera lectura en segundo plano, o pide actualizar el perfil de gustos; `jamrelay status` muestra la última lectura |
| `NETWORK_ERROR`                           | el servidor no puede conectar con Spotify; revisa la red y el DNS                                                                |
| `SAFE_MODE`                               | los cambios están desactivados con `JAMRELAY_SAFE_MODE`                                                                          |
| `ORIGIN_NOT_ALLOWED`                      | añade el origen de la aplicación web a `MCP_ALLOWED_ORIGINS`                                                                     |
| Error 1033 de Cloudflare                  | la dirección apunta a un túnel que no está en ejecución o que ya no existe                                                       |
| El asistente ve pocas herramientas        | define `JAMRELAY_TOOLSET=all` y vuelve a conectar                                                                                |
| "A previous update did not finish"        | `jamrelay rollback`                                                                                                              |

Informa de los problemas en [GitHub](https://github.com/makkiattooo/JamRelay/issues). No pegues nunca secretos ni tokens.

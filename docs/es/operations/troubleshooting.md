# Solución de problemas

Empieza con `jamrelay doctor` y `jamrelay status`; en Docker, también `docker compose logs --tail 50 jamrelay`.

| Ves                                                 | Significado y solución                                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| "redirect URI mismatch" de Spotify                  | la URI de la aplicación de Spotify debe ser igual a `PUBLIC_BASE_URL` más `/auth/providers/spotify/callback`                     |
| `OWNER_AUTH_REQUIRED`                               | inicia sesión primero en `/owner/login`, en la misma dirección que la URI de redirección                                         |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`                       | vuelve a aprobar el acceso a Spotify                                                                                             |
| `PERMISSION_NOT_GRANTED`                            | `jamrelay clients permissions set <client-id>`                                                                                   |
| `RATE_LIMIT_EXCEEDED`                               | límite de Spotify; espera el tiempo indicado                                                                                     |
| `QUOTA_EXCEEDED`                                    | se ha agotado el límite diario de tu aplicación de Spotify para este tipo de petición; el mensaje indica hasta cuándo            |
| `RECONNECT_REQUIRED`                                | se necesita un permiso nuevo: abre de nuevo `/auth/providers/spotify/start`                                                      |
| `TOOL_REPLACED`                                     | el asistente usa una lista de herramientas antigua; [vuelve a conectarlo](upgrading.md#reconnect-your-assistant)                 |
| `PLAYLIST_CHANGED`                                  | la playlist cambió después de la vista previa; no se escribió nada, haz otra vista previa                                        |
| El perfil de gustos o el historial vacíos           | espera a la primera lectura en segundo plano, o pide actualizar el perfil de gustos; `jamrelay status` muestra la última lectura |
| `NETWORK_ERROR`                                     | el servidor no puede conectar con Spotify; revisa la red y el DNS                                                                |
| `SAFE_MODE`                                         | los cambios están desactivados con `JAMRELAY_SAFE_MODE`                                                                          |
| `ORIGIN_NOT_ALLOWED`                                | añade el origen de la aplicación web a `MCP_ALLOWED_ORIGINS`                                                                     |
| Error 1033 de Cloudflare                            | la dirección apunta a un túnel que no está en ejecución o que ya no existe                                                       |
| El asistente ve pocas herramientas                  | define `JAMRELAY_TOOLSET=all` y vuelve a conectar                                                                                |
| "A previous update did not finish"                  | `jamrelay rollback`                                                                                                              |
| No se encuentra "jamrelay" tras instalar            | abre una terminal nueva o ejecuta la línea `export PATH` que mostró el instalador                                                |
| La instalación está dañada                          | ejecuta el instalador con `--repair` (`-Repair`); datos y ajustes se conservan                                                   |
| "Ya se está ejecutando otro instalador de JamRelay" | espera a que termine; tras un fallo, ejecuta de nuevo el instalador                                                              |
| Otro programa usa el puerto 5267                    | `bash install.sh --port 5300` (`-Port 5300`)                                                                                     |

## Ajustes e idioma

Las variables de entorno (por ejemplo, el archivo `.env` de Docker Compose) tienen prioridad sobre el archivo guardado `jamrelay.env`. Una instalación configurada solo con ellas está completa: `jamrelay setup` y `jamrelay config` ofrecen diagnóstico, ajustes actuales, menú de gestión y contraseña de propietario, sin pedir credenciales.

La línea de comandos habla inglés, polaco, alemán, francés y español. Usa `JAMRELAY_LANGUAGE` del entorno, después el valor guardado y después el idioma de la terminal. Para cambiarlo: `jamrelay config set JAMRELAY_LANGUAGE es`. La salida `--json` siempre está en inglés.

## Cómo leer jamrelay doctor

Los errores impiden el funcionamiento. Los avisos lo permiten, pero requieren atención. Las líneas con `·` son información, como un proveedor opcional o un permiso de Spotify no concedido. Para concederlo: `jamrelay connect provider spotify`, elige las credenciales guardadas y abre el enlace; la conexión actual sigue funcionando hasta que apruebes.

Informa de los problemas en [GitHub](https://github.com/makkiattooo/JamRelay/issues). No pegues nunca secretos ni tokens.

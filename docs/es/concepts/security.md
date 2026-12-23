# Seguridad y tus datos

## Quién puede hacer qué

- **Propietario**: tú. Inicia sesión con la contraseña de propietario para aprobar asistentes y conectar Spotify.
- **Asistente**: solo los permisos que aprobaste. Cambiar o eliminar datos requiere permisos aparte.
- **Los demás**: solo ven la comprobación de estado y las páginas de inicio de sesión.

## Qué se guarda

| Datos                                                                                                           | Dónde                       | Protección               |
| --------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------ |
| Tokens de Spotify                                                                                               | `provider-credentials.json` | AES-256-GCM con tu clave |
| Tokens de asistentes                                                                                            | `mcp-oauth.json`            | solo hashes              |
| Historial de reproducción, datos de gustos, preferencias, versiones de playlists, tareas, registro de auditoría | `jamrelay.db`               | permisos de archivo      |

No se envía nada a ningún sitio salvo a Spotify y, si activas la comprobación de actualizaciones, a GitHub. Borra el directorio de datos y revoca la aplicación en tu cuenta de Spotify para eliminarlo todo.

## Límites

Los títulos y las descripciones de playlists y pistas los escriben otras personas. JamRelay quita los caracteres invisibles y los acorta, pero tu asistente igualmente los lee: mantén desactivados los permisos destructivos salvo que los necesites. Un cambio grande necesita varias peticiones; si el proceso muere a mitad, vuelve a la versión guardada antes.

Comunica las vulnerabilidades en privado como se describe en [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md).

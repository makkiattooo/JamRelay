# Copia de seguridad y restauración

Una copia de seguridad contiene la base de datos, las credenciales cifradas de Spotify y las aprobaciones de asistentes. **No** contiene `TOKEN_ENCRYPTION_KEY` ni tu archivo de configuración: guarda una copia de ellos aparte, o no se podrán leer las credenciales.

```bash
docker compose exec jamrelay node dist/cli.js backup create
docker compose exec jamrelay node dist/cli.js backup list
```

Restaura con el servidor detenido:

```bash
docker compose stop jamrelay
docker compose run --rm jamrelay restore <name> --yes
docker compose up -d
```

Sin Docker, los comandos son `jamrelay backup create`, `jamrelay backup list` y `jamrelay restore <name> --yes`. El estado que se sustituye se guarda primero, y antes de cada migración de la base de datos se hace una copia automáticamente.

`jamrelay backup verify <nombre>` comprueba que una copia se puede restaurar y `jamrelay restore <nombre> --dry-run` muestra qué se sustituiría. En un servidor con Docker y el comando `jamrelay`, `jamrelay restore <nombre>` pregunta, detiene el servidor, restaura y lo vuelve a arrancar.

## Recuperar una playlist

Pide a tu asistente que _deshaga el último cambio de esta playlist_ o que _muestre sus versiones guardadas_. Consulta [Versiones y deshacer](../guide/playlists.md#versions-and-undo).

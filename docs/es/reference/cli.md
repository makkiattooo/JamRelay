# Línea de comandos

Todos los comandos empiezan por `jamrelay`. En Docker: `docker compose exec jamrelay node dist/cli.js <command>`. Añade `--json` a los comandos de operador para obtener una salida legible por máquina.

| Comando                                      | Para qué sirve                                |
| -------------------------------------------- | --------------------------------------------- |
| `setup [--yes]`                              | primera configuración                         |
| `config`                                     | cambiar ajustes de forma segura               |
| `config validate`                            | comprobar la configuración sin arrancar       |
| `owner password`                             | definir la contraseña de propietario          |
| `onboard`                                    | menú de gestión                               |
| `connect provider spotify`                   | guardar las credenciales de la app de Spotify |
| `connect client NAME`                        | instrucciones para un asistente               |
| `connectivity`                               | configurar y comprobar la dirección pública   |
| `start`                                      | ejecutar el servidor                          |
| `status / doctor / diagnostics`              | estado y problemas                            |
| `connections list`                           | cuentas de música                             |
| `clients list / show / permissions / revoke` | asistentes y su acceso                        |
| `tools list`                                 | herramientas del perfil activo                |
| `jobs list / inspect / cancel / resume`      | tareas en segundo plano                       |
| `audit list`                                 | quién cambió qué                              |
| `backup create / list, restore NAME --yes`   | copias de seguridad                           |
| `upgrade check`                              | qué haría una actualización                   |
| `update, rollback`                           | actualizaciones firmadas                      |
| `version, --help`                            | versión y ayuda                               |

`status` muestra la versión del comando y del servidor en ejecución, el commit, la versión de la base de datos, las cuentas de música y cuánto historial de reproducción hay registrado. `doctor` comprueba la configuración, el puerto, la base de datos y la dirección pública y dice qué hacer con cada problema. `doctor` termina con un código de error cuando algo va mal, así que sirve para scripts.

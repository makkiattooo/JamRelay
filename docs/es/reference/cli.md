# Línea de comandos

Todos los comandos empiezan por `jamrelay`. Esta página se genera a partir de la misma lista que usa el programa, por lo que coincide con `jamrelay --help`.

## Instalación y configuración {#setup}

| Comando                         | Función                                       | Opciones |
| ------------------------------- | --------------------------------------------- | -------- |
| `jamrelay setup`                | Instalar o revisar la instalación (repetible) | `--yes`  |
| `jamrelay config`               | Edición guiada (igual que `config edit`)      |          |
| `jamrelay config show`          | Todos los ajustes; secretos ocultos           |          |
| `jamrelay config get KEY`       | Mostrar un ajuste                             |          |
| `jamrelay config set KEY VALUE` | Cambiar un ajuste tras validarlo              |          |
| `jamrelay config edit`          | Edición guiada                                |          |
| `jamrelay config validate`      | Validar la configuración                      |          |
| `jamrelay owner password`       | Definir la contraseña del propietario         |          |
| `jamrelay onboard`              | Menú de gestión                               |          |
| `jamrelay connectivity`         | Configurar o comprobar el acceso público      |          |

## Servicio y diagnóstico {#service}

| Comando                       | Función                                      | Opciones                                                |
| ----------------------------- | -------------------------------------------- | ------------------------------------------------------- |
| `jamrelay start`              | Iniciar el servidor                          |                                                         |
| `jamrelay stop`               | Detener el servidor                          |                                                         |
| `jamrelay restart`            | Reiniciar y esperar a que esté listo         |                                                         |
| `jamrelay status`             | Estado general                               |                                                         |
| `jamrelay health`             | ¿Está listo el servidor? Código 0 o 1        |                                                         |
| `jamrelay logs`               | Registros del servidor                       | `--tail …` `--since …` `--follow` `--errors` `--grep …` |
| `jamrelay doctor`             | Buscar problemas; `--fix` repara los seguros | `--fix`                                                 |
| `jamrelay diagnostics`        | Detalles del estado                          |                                                         |
| `jamrelay audit list [COUNT]` | Cambios recientes de los clientes            |                                                         |
| `jamrelay jobs list`          | Tareas en segundo plano                      |                                                         |
| `jamrelay jobs inspect ID`    | Una tarea                                    |                                                         |
| `jamrelay jobs cancel ID`     | Cancelar una tarea                           |                                                         |
| `jamrelay jobs resume ID`     | Reanudar una tarea                           |                                                         |

## Servicios de música y clientes MCP {#connections}

| Comando                                 | Función                                    | Opciones                                        |
| --------------------------------------- | ------------------------------------------ | ----------------------------------------------- |
| `jamrelay connect provider spotify`     | Conectar o reautorizar Spotify             |                                                 |
| `jamrelay connect client NAME`          | Instrucciones para ChatGPT, Claude y otros | `--verify`                                      |
| `jamrelay connections list`             | Cuentas conectadas                         |                                                 |
| `jamrelay connections inspect [ID]`     | Permisos y límites                         |                                                 |
| `jamrelay clients list`                 | Clientes MCP registrados                   |                                                 |
| `jamrelay clients show ID`              | Un cliente                                 |                                                 |
| `jamrelay clients permissions [set] ID` | Permisos de un cliente                     | `--permissions …` `--connections …` `--tools …` |
| `jamrelay clients policy [set]`         | Permisos predeterminados                   | `--permissions …` `--tools …`                   |
| `jamrelay clients revoke ID`            | Retirar el acceso                          |                                                 |
| `jamrelay tools list`                   | Herramientas MCP ofrecidas                 |                                                 |

## Actualizaciones {#updates}

| Comando                                           | Función                                | Opciones                                                                                                                                    |
| ------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jamrelay update`                                 | Instalar la última versión (con copia) | `--check` `--dry-run` `--channel …` `--version …` `--docker` `--npm` `--source` `--stop …` `--start …` `--health …` `--refresh` `--offline` |
| `jamrelay update history`                         | Historial de actualizaciones           |                                                                                                                                             |
| `jamrelay update register`                        | Indicar la instalación a gestionar     | `--docker` `--npm` `--source` `--stop …` `--start …` `--health …`                                                                           |
| `jamrelay update channel [stable\|beta\|nightly]` | Canal de versiones                     |                                                                                                                                             |
| `jamrelay rollback`                               | Volver a la versión anterior           | `--restore-data`                                                                                                                            |
| `jamrelay upgrade check`                          | Migraciones pendientes                 |                                                                                                                                             |

## Copias y datos {#data}

| Comando                                                                      | Función                                              | Opciones                      |
| ---------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------- |
| `jamrelay backup create`                                                     | Copiar base y credenciales                           |                               |
| `jamrelay backup list`                                                       | Lista de copias                                      |                               |
| `jamrelay backup inspect NAME`                                               | Contenido de una copia                               |                               |
| `jamrelay backup verify [NAME]`                                              | Comprobar que se puede restaurar                     |                               |
| `jamrelay restore NAME`                                                      | Restaurar desde una copia                            | `--dry-run`                   |
| `jamrelay history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]` | Estadísticas locales y clasificaciones               |                               |
| `jamrelay history import ACCOUNT FILE`                                       | Importar localmente el historial ampliado de Spotify | `--dry-run` `--authoritative` |
| `jamrelay history status`                                                    | Historial de escucha                                 |                               |
| `jamrelay cache status`                                                      | Datos en caché                                       |                               |

## Información {#information}

| Comando                                           | Función                    | Opciones                                         |
| ------------------------------------------------- | -------------------------- | ------------------------------------------------ |
| `jamrelay info`                                   | Detalles de la instalación |                                                  |
| `jamrelay version`                                | Versión                    |                                                  |
| `jamrelay changelog`                              | Notas de versión           | `--latest` `--version …` `--refresh` `--offline` |
| `jamrelay notices [read\|dismiss ID]`             | Avisos del proyecto        | `--all` `--refresh` `--offline`                  |
| `jamrelay notifications status\|enable\|disable`  | Avisos de actualización    |                                                  |
| `jamrelay completion bash\|zsh\|fish\|powershell` | Autocompletado del shell   |                                                  |
| `jamrelay help [COMMAND]`                         | Ayuda de un comando        |                                                  |

## Opciones comunes {#global}

`--help`, `--json` (resultado legible por máquina en stdout), `--quiet` (solo errores), `--verbose`, `--debug` (traza en caso de fallo), `--no-color`, `--yes` (confirma de antemano).

## En un servidor con Docker {#host}

Instale el comando una vez (Node.js 22.13+ en el servidor). Gestiona `start`, `stop`, `restart`, `logs`, `status`, `doctor` y `update`, y ejecuta el resto dentro del contenedor. Volver a ejecutar el instalador lo repara.

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

Si la consola responde `command not found`, el comando no está instalado o su carpeta no está en `PATH`; el instalador indica dónde lo dejó. En una máquina sin JamRelay, `jamrelay setup` crea un despliegue con Docker.

## Instalación {#running-setup}

`jamrelay setup` reconoce una instalación nueva, incompleta, dañada u operativa. La operativa solo cambia si usted lo elige. `Esc` retrocede un paso y `Ctrl+C` cancela sin guardar. Para automatizar use `jamrelay setup --yes` con variables de entorno.

## Códigos de salida y scripts {#codes}

`0` correcto, `1` fallo o servidor no sano, `2` comando u opción incorrectos, `130` cancelado. Los resultados van a stdout; el progreso y los errores, a stderr. Sin terminal no se pregunta nada: añada `--yes` cuando haga falta confirmar.

## Si algo falla {#diagnose}

`jamrelay doctor` revisa ajustes, archivos, base de datos, servidor, dirección pública, Spotify y copias, y dice qué hacer. No cambia nada; `doctor --fix` aplica reparaciones seguras y las indica. `jamrelay logs --errors` muestra los errores recientes.

## Desde la 2.1 {#migrate}

- `jamrelay config` sigue abriendo la edición guiada; `config show`, `get` y `set` son nuevos.
- Los comandos ya no borran la pantalla.
- La salida de los comandos de administración es ahora texto formateado. Los scripts deben usar `--json`.
- Tras actualizar un servidor con Docker, ejecute una vez el instalador anterior para que el comando coincida con el servidor.

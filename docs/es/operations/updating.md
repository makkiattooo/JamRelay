# Actualizar y revertir

`jamrelay update` instala **versiones publicadas en GitHub** que incluyen un manifiesto firmado con la clave de publicación de JamRelay. Nunca compila desde `main` y nunca se actualiza por sí solo.

| Comando                          | Efecto                                                     |
| -------------------------------- | ---------------------------------------------------------- |
| `jamrelay update --check`        | ¿hay una versión más reciente?                             |
| `jamrelay update --dry-run`      | comprueba además la compatibilidad y el espacio en disco   |
| `jamrelay update`                | muestra los cambios, pregunta e instala                    |
| `jamrelay update --channel beta` | incluye versiones preliminares                             |
| `jamrelay update history`        | qué ha pasado en este equipo                               |
| `jamrelay rollback`              | deshace la última actualización o termina una interrumpida |

Antes de sustituir nada, descarga y verifica la versión, detiene el servidor, hace una copia de seguridad de los datos y prueba la migración de la base de datos sobre una copia. Si la versión nueva no funciona correctamente, se vuelve a arrancar la anterior. `jamrelay rollback --restore-data` restaura además la copia de los datos; los cambios hechos desde entonces se pierden.

## Docker

Ejecuta el comando **en el host**, no en el contenedor; JamRelay nunca recibe el socket de Docker.

El [instalador](../guide/installation.md) prepara este comando. Si el despliegue se hizo sin él, ejecuta el instalador una vez en el host: encuentra el contenedor y añade el comando correspondiente. La forma anterior sigue funcionando (Node.js 22.13 o posterior):

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
jamrelay update register --docker
```

Antes de que se publique una imagen, compila el comando desde una copia del repositorio: `npm ci && npm run build && npm link`. Después de actualizar no ejecutes `docker compose up --build`; reconstruiría el código antiguo encima de la versión instalada.

## Versiones sin firma

La 2.0.0 y las versiones anteriores no tienen manifiesto firmado y no se pueden instalar así. Sigue la [guía de actualización](upgrading.md).

## Para mantenedores {#for-maintainers}

Sube una etiqueta `v<version>` que coincida con `package.json`. El flujo de trabajo ejecuta las pruebas, compila la imagen multiplataforma y el paquete y crea un **borrador**. En el equipo que tiene la clave de firma:

```bash
git checkout v<version> && npm ci && npm run release:sign -- v<version>
```

Revisa y publica el borrador. Haz público el paquete del contenedor una vez, o los hosts no podrán descargarlo. Guarda una copia cifrada de la clave con `npm run release:backup-key -- <directory>`.

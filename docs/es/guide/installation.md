# Instalar JamRelay

Un comando instala JamRelay, hace unas preguntas y lo inicia. No hacen falta Git, compilador ni permisos de administrador. Si lo repites más tarde, actualiza, repara o solo comprueba lo que hay y nunca crea una segunda instalación.

## Un comando

### Windows

En PowerShell:

```powershell
irm https://jamrelay.com/i | iex
```

### Linux y macOS

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

## Qué ocurre

1. El instalador examina el sistema, Node.js, Docker, los puertos y las instalaciones existentes; después muestra su plan y pregunta.
2. Si falta Node.js 22.13 o posterior, ofrece una copia privada de nodejs.org dentro de la carpeta del programa. No se instala nada sin tu consentimiento.
3. Descarga la última versión estable, comprueba la firma Ed25519, el tamaño y el SHA-256, y solo entonces la descomprime. Las imágenes de contenedor se obtienen por su digest firmado.
4. El asistente pregunta el idioma, la dirección, el puerto, la carpeta de datos, la contraseña de propietario, la aplicación de Spotify y las preferencias. El servidor solo escucha en este ordenador hasta que lo [publiques](public-access.md).

El comando `jamrelay` funciona en las terminales nuevas; en Windows, también en la actual. Continúa con `jamrelay onboard` o [Conectar Spotify](spotify.md).

## Sistemas

| Sistema                                    | Notas                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| Windows 10, 11                             | PowerShell 5.1 y 7; x64 y ARM64                                                      |
| Ubuntu, Debian, Fedora, RHEL 9, Arch Linux | glibc 2.28 o posterior; x86-64 y ARM de 64 bits, incluido Raspberry Pi OS de 64 bits |
| macOS                                      | 13.5 o posterior; Apple silicon e Intel                                              |
| Alpine (musl)                              | la copia privada de Node.js no funciona aquí: instala antes Node.js y npm            |

## Opciones

Guarda el script para usar opciones. En PowerShell se escriben `-Mode docker` y `-NoStart`; `-ShowVersion` muestra la versión del instalador.

| Opción                               | Efecto                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `--mode auto`                        | Docker si funciona en Linux; si no, Node.js (predeterminado)                     |
| `--mode docker`                      | en un contenedor; recomendado en servidores, vuelve a iniciarse tras un reinicio |
| `--mode native`                      | directamente con Node.js                                                         |
| `--mode cli-only`                    | solo el comando, sin servidor                                                    |
| `--channel beta`, `--version 2.5.0`  | otro canal o una versión concreta                                                |
| `--install-dir DIR`, `--port 5300`   | otra carpeta de programa u otro puerto                                           |
| `--no-start`, `--no-setup`           | instalar sin iniciar o sin el asistente                                          |
| `--dry-run`                          | mostrar el plan sin cambiar nada                                                 |
| `--yes`                              | responde sí a las preguntas normales, para scripts y CI                          |
| `--no-modify-path`                   | no tocar los archivos del shell ni el `PATH`                                     |
| `--verbose`, `--debug`; `--no-color` | más detalle; salida sin colores                                                  |

`--yes` nunca borra datos, ni instala Docker, ni eleva permisos. Sin Docker, el servidor no arranca solo tras un reinicio; usa Docker o tu gestor de servicios.

## Actualizar, reparar y volver atrás

| Objetivo     | Windows                             | En todas partes            |
| ------------ | ----------------------------------- | -------------------------- |
| actualizar   | `irm https://jamrelay.com/u \| iex` | `jamrelay update`          |
| volver atrás | `irm https://jamrelay.com/r \| iex` | `jamrelay rollback`        |
| reparar      | `.\install.ps1 -Repair`             | `bash install.sh --repair` |

Todas usan el mismo [mecanismo de actualización](../operations/updating.md), con copia de seguridad y vuelta atrás automática. Una reparación repone los archivos del programa de la versión instalada y conserva datos y ajustes.

## Sin internet

En un ordenador con conexión, descarga en una carpeta el instalador, `manifest.json`, `manifest.json.sig` y `jamrelay-<version>.tgz` de una misma versión. La firma y las sumas también se comprueban sin conexión. Funciona con versiones posteriores a 2.4.0, cuyo paquete contiene sus dependencias. Si el destino no tiene Node.js, añade el archivo que indique el instalador; el modo Docker necesita la imagen ya cargada.

```bash
bash install.sh --offline .
```

## Comprobar antes de ejecutar

`irm … | iex` ejecuta un script que no has visto. El instalador comprueba todo lo que descarga, pero nada comprueba el propio instalador: en ese momento confías en HTTPS, jamrelay.com y GitHub. Para evitarlo, descárgalo, compruébalo y léelo antes. El manifiesto firmado de cada versión posterior a 2.4.0 incluye el SHA-256 de sus instaladores. Con OpenSSL 3 (en Windows, en Git Bash):

```bash
base=https://github.com/makkiattooo/JamRelay/releases/latest/download
curl -fsSLO "$base/install.sh" -O "$base/manifest.json" -O "$base/manifest.json.sig"
printf '%s\n' '-----BEGIN PUBLIC KEY-----' 'MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=' '-----END PUBLIC KEY-----' > key.pem
openssl base64 -d -A -in manifest.json.sig -out manifest.sig
openssl pkeyutl -verify -pubin -inkey key.pem -rawin -in manifest.json -sigfile manifest.sig
grep "$(openssl dgst -sha256 -r install.sh | cut -d ' ' -f 1)" manifest.json
```

Continúa solo tras `Signature Verified Successfully` y una línea con tu suma; si no hay línea, el archivo fue modificado. En Windows usa `install.ps1` en lugar de `install.sh` y después `powershell -ExecutionPolicy Bypass -File install.ps1`.

## Desinstalar

```bash
curl -fsSL https://jamrelay.com/uninstall.sh -o uninstall.sh && bash uninstall.sh
```

```powershell
irm https://jamrelay.com/uninstall.ps1 -OutFile uninstall.ps1; powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

Elimina el programa y el comando. Los ajustes, datos, copias y el volumen de Docker se conservan y se reutilizan en otra instalación. Node.js y Docker nunca se eliminan. Para borrar también los datos, añade `--purge` (`-Purge`); se pregunta aparte, y los scripts necesitan además `--confirm-purge`.

## Instalación manual

Con Git y Docker Compose puedes ejecutar JamRelay desde una copia del repositorio, por ejemplo para modificarlo. Usa entonces la forma `docker compose` de los comandos de esta documentación.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```

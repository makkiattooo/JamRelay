# Inicio rápido

En unos quince minutos, JamRelay funciona en tu ordenador y está conectado a tu cuenta de Spotify.

## Qué necesitas

|                                                                                               |                                                                        |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Un ordenador o servidor                                                                       | Windows, macOS o Linux, unos 200 MB de memoria libre                   |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) o Docker Engine con Compose | ejecuta JamRelay por ti                                                |
| [Git](https://git-scm.com/downloads)                                                          | descarga JamRelay                                                      |
| Una cuenta de Spotify con Premium                                                             | Spotify lo exige para la aplicación de desarrollador y la reproducción |

Abre una terminal (en Windows: PowerShell) y ejecuta los comandos uno tras otro.

## 1. Descargar

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
```

## 2. Configurar

```bash
docker compose run --rm -it jamrelay setup
```

Elige tu idioma y una contraseña de propietario. Protege las aprobaciones, así que usa una que no uses en otro sitio.

## 3. Añadir tu aplicación de Spotify

Crea la aplicación como se describe en [Conectar Spotify](spotify.md) y después:

```bash
docker compose run --rm -it jamrelay connect provider spotify
```

## 4. Arrancar

```bash
docker compose up -d --wait
```

## 5. Permitir que JamRelay use tu cuenta

1. Abre `http://127.0.0.1:5267/owner/login` e inicia sesión con la contraseña de propietario.
2. Abre `http://127.0.0.1:5267/auth/providers/spotify/start` y aprueba el acceso.

Comprueba que funciona:

```bash
docker compose exec jamrelay node dist/cli.js connections list
```

## Siguientes pasos

1. [Conecta un asistente de IA](clients.md). Los asistentes en la nube, como ChatGPT, necesitan antes una [dirección HTTPS pública](public-access.md).
2. Mira [qué puedes pedir](examples.md).

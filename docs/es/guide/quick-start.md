# Inicio rápido

En unos quince minutos, JamRelay funciona en tu ordenador y está conectado a tu cuenta de Spotify.

## Qué necesitas

|                                                                                               |                                                                                           |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Un ordenador o servidor                                                                       | Windows, macOS o Linux, unos 200 MB de memoria libre                                      |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) o Docker Engine con Compose | ejecuta JamRelay en un contenedor; recomendado en servidores, opcional en los demás casos |
| Una cuenta de Spotify con Premium                                                             | Spotify lo exige para la aplicación de desarrollador y la reproducción                    |

Abre una terminal (en Windows: PowerShell) y ejecuta los comandos uno tras otro.

## 1. Instalar

Windows:

```powershell
irm https://jamrelay.com/i | iex
```

Linux y macOS:

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

Más opciones, sistemas compatibles y cómo comprobar antes el script: [Instalar JamRelay](installation.md). El asistente pregunta el idioma y una contraseña de propietario. Protege las aprobaciones, así que usa una que no uses en otro sitio.

## 2. Añadir tu aplicación de Spotify

Crea la aplicación como se describe en [Conectar Spotify](spotify.md) y después:

```bash
jamrelay connect provider spotify
```

## 3. Permitir que JamRelay use tu cuenta

1. Abre `http://127.0.0.1:5267/owner/login` e inicia sesión con la contraseña de propietario.
2. Abre `http://127.0.0.1:5267/auth/providers/spotify/start` y aprueba el acceso.

Comprueba que funciona:

```bash
jamrelay connections list
```

## Siguientes pasos

1. [Conecta un asistente de IA](clients.md). Los asistentes en la nube, como ChatGPT, necesitan antes una [dirección HTTPS pública](public-access.md).
2. Mira [qué puedes pedir](examples.md).

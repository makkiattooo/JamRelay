# Démarrage rapide

En une quinzaine de minutes, JamRelay fonctionne sur votre ordinateur et est connecté à votre compte Spotify.

## Ce qu’il vous faut

|                                                                                                 |                                                                                         |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Un ordinateur ou un serveur                                                                     | Windows, macOS ou Linux, environ 200 Mo de mémoire libre                                |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) ou Docker Engine avec Compose | fait tourner JamRelay dans un conteneur ; conseillé sur un serveur, facultatif ailleurs |
| Un compte Spotify avec Premium                                                                  | Spotify l’exige pour l’application développeur et pour la lecture                       |

Ouvrez un terminal (sous Windows : PowerShell) et exécutez les commandes l’une après l’autre.

## 1. Installer

Windows :

```powershell
irm https://jamrelay.com/i | iex
```

Linux et macOS :

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

Autres options, systèmes pris en charge et vérification préalable du script : [Installer JamRelay](installation.md). L’assistant demande la langue et un mot de passe propriétaire. Il protège les approbations ; utilisez donc un mot de passe que vous n’employez nulle part ailleurs.

## 2. Ajouter votre application Spotify

Créez l’application comme décrit dans [Connecter Spotify](spotify.md), puis :

```bash
jamrelay connect provider spotify
```

## 3. Autoriser JamRelay à utiliser votre compte

1. Ouvrez `http://127.0.0.1:5267/owner/login` et connectez-vous avec le mot de passe propriétaire.
2. Ouvrez `http://127.0.0.1:5267/auth/providers/spotify/start` et approuvez.

Vérifiez que tout fonctionne :

```bash
jamrelay connections list
```

## Et ensuite

1. [Connectez un assistant IA](clients.md). Les assistants dans le cloud, comme ChatGPT, ont d’abord besoin d’une [adresse HTTPS publique](public-access.md).
2. Voyez [quoi demander](examples.md).

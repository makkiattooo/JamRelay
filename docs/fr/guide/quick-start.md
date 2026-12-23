# Démarrage rapide

En une quinzaine de minutes, JamRelay fonctionne sur votre ordinateur et est connecté à votre compte Spotify.

## Ce qu’il vous faut

|                                                                                                 |                                                                   |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Un ordinateur ou un serveur                                                                     | Windows, macOS ou Linux, environ 200 Mo de mémoire libre          |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) ou Docker Engine avec Compose | fait tourner JamRelay pour vous                                   |
| [Git](https://git-scm.com/downloads)                                                            | télécharge JamRelay                                               |
| Un compte Spotify avec Premium                                                                  | Spotify l’exige pour l’application développeur et pour la lecture |

Ouvrez un terminal (sous Windows : PowerShell) et exécutez les commandes l’une après l’autre.

## 1. Télécharger

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
```

## 2. Configurer

```bash
docker compose run --rm -it jamrelay setup
```

Choisissez votre langue et un mot de passe propriétaire. Il protège les approbations ; utilisez donc un mot de passe que vous n’employez nulle part ailleurs.

## 3. Ajouter votre application Spotify

Créez l’application comme décrit dans [Connecter Spotify](spotify.md), puis :

```bash
docker compose run --rm -it jamrelay connect provider spotify
```

## 4. Démarrer

```bash
docker compose up -d --wait
```

## 5. Autoriser JamRelay à utiliser votre compte

1. Ouvrez `http://127.0.0.1:5267/owner/login` et connectez-vous avec le mot de passe propriétaire.
2. Ouvrez `http://127.0.0.1:5267/auth/providers/spotify/start` et approuvez.

Vérifiez que tout fonctionne :

```bash
docker compose exec jamrelay node dist/cli.js connections list
```

## Et ensuite

1. [Connectez un assistant IA](clients.md). Les assistants dans le cloud, comme ChatGPT, ont d’abord besoin d’une [adresse HTTPS publique](public-access.md).
2. Voyez [quoi demander](examples.md).

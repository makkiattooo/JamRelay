# Schnellstart

In etwa fünfzehn Minuten läuft JamRelay auf deinem Computer und ist mit deinem Spotify-Konto verbunden.

## Was du brauchst

|                                                                                                  |                                                               |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Ein Computer oder Server                                                                         | Windows, macOS oder Linux, etwa 200 MB freier Arbeitsspeicher |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) oder Docker Engine mit Compose | führt JamRelay für dich aus                                   |
| [Git](https://git-scm.com/downloads)                                                             | lädt JamRelay herunter                                        |
| Ein Spotify-Konto mit Premium                                                                    | Spotify verlangt es für die Entwickler-App und die Wiedergabe |

Öffne ein Terminal (unter Windows: PowerShell) und führe die Befehle nacheinander aus.

## 1. Herunterladen

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
```

## 2. Einrichten

```bash
docker compose run --rm -it jamrelay setup
```

Wähle deine Sprache und ein Inhaberpasswort. Es schützt die Freigaben, nimm also eines, das du sonst nirgends verwendest.

## 3. Deine Spotify-App hinzufügen

Erstelle die App wie in [Spotify verbinden](spotify.md) beschrieben und dann:

```bash
docker compose run --rm -it jamrelay connect provider spotify
```

## 4. Starten

```bash
docker compose up -d --wait
```

## 5. JamRelay dein Konto nutzen lassen

1. Öffne `http://127.0.0.1:5267/owner/login` und melde dich mit dem Inhaberpasswort an.
2. Öffne `http://127.0.0.1:5267/auth/providers/spotify/start` und stimme zu.

Prüfe, ob es funktioniert:

```bash
docker compose exec jamrelay node dist/cli.js connections list
```

## Weiter

1. [Verbinde einen KI-Assistenten](clients.md). Cloud-Assistenten wie ChatGPT brauchen zuerst eine [öffentliche HTTPS-Adresse](public-access.md).
2. Sieh dir an, [worum du bitten kannst](examples.md).

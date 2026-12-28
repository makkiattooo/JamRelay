# Schnellstart

In etwa fünfzehn Minuten läuft JamRelay auf deinem Computer und ist mit deinem Spotify-Konto verbunden.

## Was du brauchst

|                                                                                                  |                                                                              |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Ein Computer oder Server                                                                         | Windows, macOS oder Linux, etwa 200 MB freier Arbeitsspeicher                |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) oder Docker Engine mit Compose | führt JamRelay in einem Container aus; auf Servern empfohlen, sonst optional |
| Ein Spotify-Konto mit Premium                                                                    | Spotify verlangt es für die Entwickler-App und die Wiedergabe                |

Öffne ein Terminal (unter Windows: PowerShell) und führe die Befehle nacheinander aus.

## 1. Installieren

Windows:

```powershell
irm https://jamrelay.com/i | iex
```

Linux und macOS:

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

Weitere Optionen, unterstützte Systeme und wie du das Skript vorher prüfst: [JamRelay installieren](installation.md). Die Einrichtung fragt nach Sprache und Inhaberpasswort. Es schützt die Freigaben, nimm also eines, das du sonst nirgends verwendest.

## 2. Deine Spotify-App hinzufügen

Erstelle die App wie in [Spotify verbinden](spotify.md) beschrieben und dann:

```bash
jamrelay connect provider spotify
```

## 3. JamRelay dein Konto nutzen lassen

1. Öffne `http://127.0.0.1:5267/owner/login` und melde dich mit dem Inhaberpasswort an.
2. Öffne `http://127.0.0.1:5267/auth/providers/spotify/start` und stimme zu.

Prüfe, ob es funktioniert:

```bash
jamrelay connections list
```

## Weiter

1. [Verbinde einen KI-Assistenten](clients.md). Cloud-Assistenten wie ChatGPT brauchen zuerst eine [öffentliche HTTPS-Adresse](public-access.md).
2. Sieh dir an, [worum du bitten kannst](examples.md).

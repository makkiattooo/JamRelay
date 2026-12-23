# Szybki start

W około piętnaście minut uruchomisz JamRelay na swoim komputerze i połączysz go ze Spotify.

## Czego potrzebujesz

|                                                                                               |                                                              |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Komputer lub serwer                                                                           | Windows, macOS albo Linux, około 200 MB wolnej pamięci       |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) lub Docker Engine z Compose | uruchamia JamRelay za Ciebie                                 |
| [Git](https://git-scm.com/downloads)                                                          | pobiera JamRelay                                             |
| Konto Spotify z Premium                                                                       | Spotify wymaga go dla aplikacji deweloperskiej i odtwarzania |

Otwórz terminal (w Windows: PowerShell) i wpisuj polecenia po kolei.

## 1. Pobierz

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
```

## 2. Skonfiguruj

```bash
docker compose run --rm -it jamrelay setup
```

Wybierz język i ustaw hasło właściciela. Chroni ono zatwierdzanie dostępu, więc użyj takiego, którego nie masz nigdzie indziej.

## 3. Dodaj aplikację Spotify

Utwórz ją według instrukcji [Połącz Spotify](spotify.md), a potem:

```bash
docker compose run --rm -it jamrelay connect provider spotify
```

## 4. Uruchom

```bash
docker compose up -d --wait
```

## 5. Zezwól JamRelay na dostęp do konta

1. Otwórz `http://127.0.0.1:5267/owner/login` i zaloguj się hasłem właściciela.
2. Otwórz `http://127.0.0.1:5267/auth/providers/spotify/start` i zatwierdź.

Sprawdź, czy działa:

```bash
docker compose exec jamrelay node dist/cli.js connections list
```

## Dalej

1. [Połącz asystenta AI](clients.md). Asystenci w chmurze, np. ChatGPT, potrzebują najpierw [publicznego adresu HTTPS](public-access.md).
2. Zobacz, [o co możesz prosić](examples.md).

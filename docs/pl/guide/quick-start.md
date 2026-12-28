# Szybki start

W około piętnaście minut uruchomisz JamRelay na swoim komputerze i połączysz go ze Spotify.

## Czego potrzebujesz

|                                                                                               |                                                                                  |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Komputer lub serwer                                                                           | Windows, macOS albo Linux, około 200 MB wolnej pamięci                           |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) lub Docker Engine z Compose | uruchamia JamRelay w kontenerze; zalecany na serwerach, gdzie indziej opcjonalny |
| Konto Spotify z Premium                                                                       | Spotify wymaga go dla aplikacji deweloperskiej i odtwarzania                     |

Otwórz terminal (w Windows: PowerShell) i wpisuj polecenia po kolei.

## 1. Zainstaluj

Windows:

```powershell
irm https://jamrelay.com/i | iex
```

Linux i macOS:

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

Więcej opcji, obsługiwane systemy i sprawdzenie skryptu przed uruchomieniem: [Zainstaluj JamRelay](installation.md). Kreator pyta o język i hasło właściciela. Chroni ono zatwierdzanie dostępu, więc użyj takiego, którego nie masz nigdzie indziej.

## 2. Dodaj aplikację Spotify

Utwórz ją według instrukcji [Połącz Spotify](spotify.md), a potem:

```bash
jamrelay connect provider spotify
```

## 3. Zezwól JamRelay na dostęp do konta

1. Otwórz `http://127.0.0.1:5267/owner/login` i zaloguj się hasłem właściciela.
2. Otwórz `http://127.0.0.1:5267/auth/providers/spotify/start` i zatwierdź.

Sprawdź, czy działa:

```bash
jamrelay connections list
```

## Dalej

1. [Połącz asystenta AI](clients.md). Asystenci w chmurze, np. ChatGPT, potrzebują najpierw [publicznego adresu HTTPS](public-access.md).
2. Zobacz, [o co możesz prosić](examples.md).

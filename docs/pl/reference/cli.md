# Wiersz poleceń

Każde polecenie zaczyna się od `jamrelay`. W Dockerze: `docker compose exec jamrelay node dist/cli.js <polecenie>`. `--json` daje wynik dla programów.

| Polecenie                                    | Do czego                        |
| -------------------------------------------- | ------------------------------- |
| `setup [--yes]`                              | pierwsza konfiguracja           |
| `config`                                     | bezpieczna zmiana ustawień      |
| `config validate`                            | sprawdzenie ustawień bez startu |
| `owner password`                             | ustawienie hasła właściciela    |
| `onboard`                                    | menu zarządzania                |
| `connect provider spotify`                   | zapis danych aplikacji Spotify  |
| `connect client NAME`                        | instrukcja dla asystenta        |
| `connectivity`                               | publiczny adres i test          |
| `start`                                      | uruchomienie serwera            |
| `status / doctor / diagnostics`              | stan i problemy                 |
| `connections list`                           | konta muzyczne                  |
| `clients list / show / permissions / revoke` | asystenci i ich dostęp          |
| `tools list`                                 | narzędzia aktywnego profilu     |
| `jobs list / inspect / cancel / resume`      | zadania w tle                   |
| `audit list`                                 | kto co zmienił                  |
| `backup create / list, restore NAME --yes`   | kopie zapasowe                  |
| `upgrade check`                              | co zrobi aktualizacja           |
| `update, rollback`                           | podpisane aktualizacje          |
| `version, --help`                            | wersja i pomoc                  |

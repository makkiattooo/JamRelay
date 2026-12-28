# Wiersz poleceń

Każda komenda zaczyna się od `jamrelay`. Stronę generuje ta sama lista komend, której używa program, więc zgadza się z `jamrelay --help`.

## Instalacja i konfiguracja {#setup}

| Komenda                         | Do czego służy                                        | Opcje   |
| ------------------------------- | ----------------------------------------------------- | ------- |
| `jamrelay setup`                | Instalacja lub przegląd instalacji (można powtarzać)  | `--yes` |
| `jamrelay config`               | Edycja konfiguracji krok po kroku (jak `config edit`) |         |
| `jamrelay config show`          | Wszystkie ustawienia; sekrety są ukryte               |         |
| `jamrelay config get KEY`       | Wypisz jedno ustawienie                               |         |
| `jamrelay config set KEY VALUE` | Zmień jedno ustawienie po walidacji                   |         |
| `jamrelay config edit`          | Edycja konfiguracji krok po kroku                     |         |
| `jamrelay config validate`      | Sprawdź konfigurację                                  |         |
| `jamrelay owner password`       | Ustaw lub zmień hasło właściciela                     |         |
| `jamrelay onboard`              | Menu zarządzania                                      |         |
| `jamrelay connectivity`         | Konfiguracja lub test dostępu z sieci                 |         |

## Usługa i diagnostyka {#service}

| Komenda                       | Do czego służy                               | Opcje                                                   |
| ----------------------------- | -------------------------------------------- | ------------------------------------------------------- |
| `jamrelay start`              | Uruchom serwer                               |                                                         |
| `jamrelay stop`               | Zatrzymaj serwer                             |                                                         |
| `jamrelay restart`            | Restart serwera z czekaniem na gotowość      |                                                         |
| `jamrelay status`             | Stan instalacji                              |                                                         |
| `jamrelay health`             | Czy serwer jest gotowy? Kod wyjścia 0 lub 1  |                                                         |
| `jamrelay logs`               | Logi serwera                                 | `--tail …` `--since …` `--follow` `--errors` `--grep …` |
| `jamrelay doctor`             | Znajdź problemy; `--fix` naprawia bezpieczne | `--fix`                                                 |
| `jamrelay diagnostics`        | Szczegóły stanu do diagnozy                  |                                                         |
| `jamrelay audit list [COUNT]` | Ostatnie zmiany wykonane przez klientów      |                                                         |
| `jamrelay jobs list`          | Zadania w tle                                |                                                         |
| `jamrelay jobs inspect ID`    | Jedno zadanie                                |                                                         |
| `jamrelay jobs cancel ID`     | Anuluj zadanie                               |                                                         |
| `jamrelay jobs resume ID`     | Wznów zadanie                                |                                                         |

## Serwisy muzyczne i klienci MCP {#connections}

| Komenda                                 | Do czego służy                          | Opcje                                           |
| --------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| `jamrelay connect provider spotify`     | Połącz lub autoryzuj ponownie Spotify   |                                                 |
| `jamrelay connect client NAME`          | Instrukcja dla ChatGPT, Claude i innych | `--verify`                                      |
| `jamrelay connections list`             | Połączone konta muzyczne                |                                                 |
| `jamrelay connections inspect [ID]`     | Zakresy, brakujące uprawnienia i limity |                                                 |
| `jamrelay clients list`                 | Zarejestrowani klienci MCP              |                                                 |
| `jamrelay clients show ID`              | Jeden klient                            |                                                 |
| `jamrelay clients permissions [set] ID` | Uprawnienia klienta                     | `--permissions …` `--connections …` `--tools …` |
| `jamrelay clients policy [set]`         | Domyślne uprawnienia nowych klientów    | `--permissions …` `--tools …`                   |
| `jamrelay clients revoke ID`            | Odbierz dostęp klientowi                |                                                 |
| `jamrelay tools list`                   | Narzędzia MCP dla klientów              |                                                 |

## Aktualizacje {#updates}

| Komenda                                           | Do czego służy                              | Opcje                                                                                                                                       |
| ------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jamrelay update`                                 | Zainstaluj nową wersję (z kopią i powrotem) | `--check` `--dry-run` `--channel …` `--version …` `--docker` `--npm` `--source` `--stop …` `--start …` `--health …` `--refresh` `--offline` |
| `jamrelay update history`                         | Historia aktualizacji                       |                                                                                                                                             |
| `jamrelay update register`                        | Wskaż instalację do aktualizacji            | `--docker` `--npm` `--source` `--stop …` `--start …` `--health …`                                                                           |
| `jamrelay update channel [stable\|beta\|nightly]` | Kanał wydań                                 |                                                                                                                                             |
| `jamrelay rollback`                               | Wróć do poprzedniej wersji                  | `--restore-data`                                                                                                                            |
| `jamrelay upgrade check`                          | Oczekujące migracje bazy                    |                                                                                                                                             |

## Kopie i dane {#data}

| Komenda                                                                      | Do czego służy                                      | Opcje                         |
| ---------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------- |
| `jamrelay backup create`                                                     | Kopia bazy i poświadczeń                            |                               |
| `jamrelay backup list`                                                       | Lista kopii                                         |                               |
| `jamrelay backup inspect NAME`                                               | Zawartość kopii                                     |                               |
| `jamrelay backup verify [NAME]`                                              | Sprawdź, czy kopię da się przywrócić                |                               |
| `jamrelay restore NAME`                                                      | Przywróć dane z kopii                               | `--dry-run`                   |
| `jamrelay history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]` | Lokalna analityka słuchania i rankingi              |                               |
| `jamrelay history import ACCOUNT FILE`                                       | Importuj lokalny JSON rozszerzonej historii Spotify | `--dry-run` `--authoritative` |
| `jamrelay history status`                                                    | Historia odsłuchów: zakres i świeżość               |                               |
| `jamrelay cache status`                                                      | Zapisane dane katalogu                              |                               |

## Informacje {#information}

| Komenda                                           | Do czego służy                 | Opcje                                            |
| ------------------------------------------------- | ------------------------------ | ------------------------------------------------ |
| `jamrelay info`                                   | Szczegóły instalacji           |                                                  |
| `jamrelay version`                                | Wersja                         |                                                  |
| `jamrelay changelog`                              | Lista zmian                    | `--latest` `--version …` `--refresh` `--offline` |
| `jamrelay notices [read\|dismiss ID]`             | Komunikaty projektu            | `--all` `--refresh` `--offline`                  |
| `jamrelay notifications status\|enable\|disable`  | Powiadomienia o aktualizacjach |                                                  |
| `jamrelay completion bash\|zsh\|fish\|powershell` | Uzupełnianie w powłoce         |                                                  |
| `jamrelay help [COMMAND]`                         | Pomoc dla komendy              |                                                  |

## Opcje wszystkich komend {#global}

`--help`, `--json` (wynik dla programów na stdout), `--quiet` (tylko błędy), `--verbose`, `--debug` (ślad stosu przy błędzie), `--no-color`, `--yes` (potwierdzenie z góry).

## Na serwerze z Dockerem {#host}

Zainstaluj komendę raz (na serwerze potrzebny Node.js 22.13+). Sama obsługuje `start`, `stop`, `restart`, `logs`, `status`, `doctor` i `update`, a pozostałe komendy uruchamia w kontenerze. Ponowne uruchomienie instalatora ją naprawia.

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

Jeśli powłoka odpowiada `command not found`, komenda nie jest zainstalowana albo jej katalog nie jest w `PATH`; instalator wypisuje, gdzie ją umieścił. Na maszynie bez JamRelay `jamrelay setup` tworzy wdrożenie Docker.

## Instalacja {#running-setup}

`jamrelay setup` rozpoznaje instalację nową, niedokończoną, uszkodzoną i działającą. Działającą zmienia tylko na Twoje życzenie. `Esc` cofa o krok, `Ctrl+C` przerywa bez zapisu. W automatyzacji użyj `jamrelay setup --yes` z ustawieniami w zmiennych środowiskowych.

## Kody wyjścia i skrypty {#codes}

`0` sukces, `1` błąd lub serwer niesprawny, `2` zła komenda lub opcja, `130` anulowano. Wyniki trafiają na stdout, postęp i błędy na stderr. Bez terminala program o nic nie pyta: dodaj `--yes`, gdy potrzebne jest potwierdzenie.

## Gdy coś nie działa {#diagnose}

`jamrelay doctor` sprawdza ustawienia, pliki, bazę, serwer, adres publiczny, Spotify i kopie i podpowiada rozwiązanie. Niczego nie zmienia; `doctor --fix` wykonuje bezpieczne naprawy i je wypisuje. `jamrelay logs --errors` pokazuje ostatnie błędy.

## Przejście z 2.1 {#migrate}

- Samo `jamrelay config` nadal otwiera edycję krok po kroku; nowe są `config show`, `get` i `set`.
- Komendy nie czyszczą już ekranu.
- Wynik komend operatorskich to teraz czytelny tekst. Skrypty muszą dodać `--json`.
- Po aktualizacji serwera z Dockerem uruchom raz powyższy instalator, aby komenda na hoście pasowała do serwera.

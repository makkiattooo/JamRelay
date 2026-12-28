# Rozwiązywanie problemów

Zacznij od `jamrelay doctor` i `jamrelay status`; w Dockerze także `docker compose logs --tail 50 jamrelay`.

| Widzisz                                   | Znaczenie i rozwiązanie                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Spotify: „redirect URI mismatch”          | URI w aplikacji Spotify musi być równy `PUBLIC_BASE_URL` + `/auth/providers/spotify/callback`                  |
| `OWNER_AUTH_REQUIRED`                     | najpierw zaloguj się na `/owner/login`, pod tym samym adresem co redirect URI                                  |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`             | zatwierdź ponownie dostęp do Spotify                                                                           |
| `PERMISSION_NOT_GRANTED`                  | `jamrelay clients permissions set <id-klienta>`                                                                |
| `RATE_LIMIT_EXCEEDED`                     | limit Spotify; poczekaj podany czas                                                                            |
| `QUOTA_EXCEEDED`                          | dzienny limit Twojej aplikacji Spotify dla tego rodzaju zapytań jest wyczerpany; komunikat mówi, do kiedy      |
| `RECONNECT_REQUIRED`                      | potrzebne jest nowe uprawnienie: otwórz ponownie `/auth/providers/spotify/start`                               |
| `TOOL_REPLACED`                           | asystent używa starej listy narzędzi; [połącz go ponownie](upgrading.md#reconnect-your-assistant)              |
| `PLAYLIST_CHANGED`                        | playlista zmieniła się po podglądzie; nic nie zapisano, zrób podgląd od nowa                                   |
| Profil gustu lub historia są puste        | poczekaj na pierwszy odczyt w tle albo poproś o odświeżenie profilu; `jamrelay status` pokazuje ostatni odczyt |
| `NETWORK_ERROR`                           | serwer nie łączy się ze Spotify; sprawdź sieć i DNS                                                            |
| `SAFE_MODE`                               | zmiany wyłącza `JAMRELAY_SAFE_MODE`                                                                            |
| `ORIGIN_NOT_ALLOWED`                      | dodaj origin aplikacji webowej do `MCP_ALLOWED_ORIGINS`                                                        |
| Błąd Cloudflare 1033                      | adres wskazuje tunel, który nie działa lub już nie istnieje                                                    |
| Asystent widzi mało narzędzi              | ustaw `JAMRELAY_TOOLSET=all` i połącz ponownie                                                                 |
| „A previous update did not finish”        | `jamrelay rollback`                                                                                            |
| Po instalacji nie ma polecenia „jamrelay” | otwórz nowy terminal albo wykonaj wiersz `export PATH`, który wypisał instalator                               |
| Instalacja jest uszkodzona                | uruchom instalator z `--repair` (`-Repair`); dane i ustawienia zostają                                         |
| „Inny instalator JamRelay już działa”     | poczekaj, aż skończy; po awarii po prostu uruchom instalator ponownie                                          |
| Port 5267 zajmuje inny program            | `bash install.sh --port 5300` (`-Port 5300`)                                                                   |

## Ustawienia i język

Zmienne środowiskowe (np. plik `.env` Docker Compose) mają pierwszeństwo przed zapisanym plikiem `jamrelay.env`. Instalacja skonfigurowana tylko nimi jest kompletna: `jamrelay setup` i `jamrelay config` proponują diagnostykę, obecne ustawienia, menu zarządzania i hasło właściciela, bez pytania o poświadczenia.

Wiersz poleceń obsługuje angielski, polski, niemiecki, francuski i hiszpański. Używa `JAMRELAY_LANGUAGE` ze środowiska, potem zapisanej wartości, potem języka terminala. Zmiana: `jamrelay config set JAMRELAY_LANGUAGE pl`. Wynik `--json` jest zawsze po angielsku.

## Jak czytać jamrelay doctor

Błędy uniemożliwiają działanie. Ostrzeżenia nie zatrzymują działania, ale wymagają uwagi. Wiersze z `·` to informacje, np. opcjonalny dostawca albo nieprzyznane uprawnienie Spotify. Aby przyznać brakujące uprawnienia, uruchom `jamrelay connect provider spotify`, wybierz zapisane poświadczenia i otwórz pokazany link; obecne połączenie działa do czasu akceptacji.

Problemy zgłaszaj na [GitHubie](https://github.com/makkiattooo/JamRelay/issues). Nie wklejaj sekretów ani tokenów.

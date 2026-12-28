# Bezpieczeństwo i dane

## Kto co może

- **Właściciel**: Ty. Logujesz się hasłem właściciela, żeby zatwierdzać asystentów i podłączać Spotify.
- **Asystent**: tylko to, na co się zgodziłeś. Zmiany i usuwanie to osobne uprawnienia.
- **Pozostali**: widzą tylko test działania i strony logowania.

## Co jest przechowywane

| Dane                                                                                     | Gdzie                       | Ochrona                   |
| ---------------------------------------------------------------------------------------- | --------------------------- | ------------------------- |
| Tokeny Spotify                                                                           | `provider-credentials.json` | AES-256-GCM Twoim kluczem |
| Tokeny asystentów                                                                        | `mcp-oauth.json`            | tylko skróty              |
| Historia słuchania, dane o guście, preferencje, wersje playlist, zadania, dziennik zmian | `jamrelay.db`               | uprawnienia plików        |

Nic nie trafia nigdzie poza Spotify, dwie usługi opisane niżej, gdy używasz ich narzędzi, i, jeśli włączysz sprawdzanie aktualizacji, GitHub.

Spotify nie udostępnia tempa, tonacji ani tekstów, więc narzędzia, które ich potrzebują, pytają dwie inne darmowe usługi: [ReccoBeats](https://reccobeats.com) dostaje kody ISRC lub identyfikatory utworów Spotify, a [LRCLIB](https://lrclib.net) wykonawcę, tytuł i długość. Nie trafiają tam dane konta ani tokeny, nic nie jest wysyłane, dopóki takie narzędzie nie zostanie użyte, a odpowiedzi są zapamiętywane w `jamrelay.db`. Aby usunąć wszystko, skasuj katalog danych i cofnij dostęp aplikacji na koncie Spotify.

## Ograniczenia

Nazwy i opisy playlist oraz utworów piszą inni ludzie. JamRelay usuwa z nich niewidoczne znaki i je skraca, ale asystent nadal je czyta: nie włączaj uprawnień do usuwania bez potrzeby. Duża zmiana to kilka żądań; jeśli proces padnie w połowie, wróć do wersji zapisanej przed zmianą.

Instalator przyjmuje tylko opublikowane wydania podpisane kluczem JamRelay i nic o Tobie nie wysyła. Sam skrypt chroni wyłącznie HTTPS; jeśli to za mało, [sprawdź go przed uruchomieniem](../guide/installation.md).

Luki zgłaszaj prywatnie, jak opisano w [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md).

# Architektura

Jeden proces Node.js: serwer Express mówiący protokołem Model Context Protocol (Streamable HTTP, bez stanu).

```text
Asystent AI ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                              │
                              ├─ uprawnienia, tryb bezpieczny, dziennik zmian
                              ├─ katalog: dopasowanie, dyskografie, pamięć podręczna
                              ├─ gust: historia, oceny, preferencje
                              ├─ playlisty: źródło → operacje → plan → zapis → sprawdzenie
                              └─ SQLite + zaszyfrowane dane logowania
```

| Część           | Zadanie                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `src/mcp`       | narzędzia, profile i uprawnienia; tu sprawdzane jest każde wywołanie. Bez logiki muzycznej               |
| `src/catalog`   | znajduje właściwe nagranie, wyjaśnia pewność, czyta i klasyfikuje dyskografie                            |
| `src/taste`     | czyta w tle dane o słuchaniu, liczy oceny z powodami                                                     |
| `src/playlists` | jeden silnik dla wszystkich zmian. `operations` tylko liczy, a `writer` to jedyna droga zmiany playlisty |
| `src/providers` | jeden model utworów, albumów i playlist. Format Spotify zna tylko `src/spotify`                          |
| `src/db`        | baza, migracje, zadania w tle                                                                            |

## Decyzje, które warto znać

- **Plan przechowuje gotową kolejność**, a nie życzenie. Zapisane zostaje to, co było w podglądzie, albo nic.
- **Dwie tożsamości.** Utwór jest ten sam, gdy zgadza się identyfikator Spotify; _nagranie_ jest to samo, gdy zgadzają się tytuł, artyści, wersja i długość albo kod ISRC. Duplikaty, posiadanie i gust korzystają z nagrania.
- **Nic nie zawodzi po cichu.** Nieznane parametry są odrzucane, niespełnione życzenia zgłaszane, a niejasne tytuły wracają z propozycjami.
- **W środku nie ma asystenta.** JamRelay liczy; rozumienie języka to zadanie asystenta.

## Baza danych

SQLite w katalogu danych. Numerowane pliki SQL z `db/migrations` wykonują się po kolei przy starcie, każdy w transakcji, po automatycznej kopii. Baza nowsza niż program jest odrzucana. Wersję pokazuje `jamrelay status`.

## Ograniczenia Spotify

Zapytania są grupowane, zapamiętywane (albumy 30 dni, dyskografie 3 dni) i wspólnie wstrzymywane, gdy Spotify każe czekać. Nowe aplikacje Spotify mają dzienny limit dla każdego rodzaju zapytań; po jego wyczerpaniu JamRelay mówi, do kiedy trwa przerwa, i tam, gdzie to możliwe, pracuje na tym, co już wie.

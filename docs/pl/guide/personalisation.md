# Personalizacja

JamRelay układa ranking muzyki na podstawie tego, co zaobserwował. Wszystko zostaje w bazie na Twoim serwerze, a każda ocena ma podane powody.

## Co wie

| Źródło                                                                      | Odświeżanie              |
| --------------------------------------------------------------------------- | ------------------------ |
| Ostatnio odtwarzane utwory                                                  | mniej więcej co 20 minut |
| Najczęściej słuchane utwory i artyści (4 tygodnie, 6 miesięcy, długi okres) | codziennie               |
| Zapisane utwory i albumy, obserwowani artyści, własne playlisty             | codziennie               |
| To, co lubisz, czego nie lubisz lub co wykluczasz                           | od razu                  |

Spotify zwraca maksymalnie 50 odtworzeń na stronę. JamRelay pobiera kolejne strony (do 25 na skan) i sprawdza ich pokrycie z zapisaną historią. Pierwszy skan po aktualizacji próbuje również odzyskać dostępną starszą historię. Retencja dostawcy i niewykryte luki nadal mogą ograniczyć kompletność. Odstęp ustawia `JAMRELAY_SYNC_MINUTES`; `0` wyłącza odczyt w tle.

W `get_listening_history` użyj `since` (włącznie), `until` (wyłącznie) i `time_zone` dla lokalnych dni, miesięcy i godzin doby. Ranking artystów domyślnie przypisuje odsłuch każdemu współwykonawcy raz; `artist_credit: primary` liczy tylko głównego artystę. Utwory są łączone według znanego ISRC lub identyfikatora kanonicznego; `track_grouping: release` rozdziela wydania. Pole window dotyczy filtrów, coverage całej bazy. API historii nie zwraca faktycznego czasu słuchania ani pominięć.

## Analityka słuchania

Wersja 2.4 korzysta z lokalnej bazy, zamiast stale odpytywać odtwarzacz. W `get_listening_history` wybierz `view: analytics`, `analytics_source: combined|history|imported`, `analytics_sort: plays|time` oraz zwykłe filtry dat, utworów i artystów. Grupy: track, artist, album, artist_pair, day, week, month, year, hour, weekday, platform, playlist, duration (przedziały minutowe oznaczone sekundami), decade. Raporty pokazują unikalne pozycje, nowe odkrycia w zebranej historii, rekordy dzienne, serie, koncentrację, trendy miesięczne i mapę godzin tygodnia od poniedziałku. Platforma i dekada zależą od dostępnych metadanych. `listened_ms` to zmierzony czas z eksportu. `estimated_listened_ms` zakłada pełne odtworzenie wpisów API, a `total_listened_ms` łączy obie wartości bez dublowania. Brak czasu jest wykazywany w `unknown_time_plays`. Sortowanie według czasu używa sumy. Szacunek nie jest pomiarem. Liczba zdarzeń nie jest liczbą rozliczanych streamów. `min_imported_ms` filtruje tylko importowane wpisy. Ustaw `JAMRELAY_ANALYTICS_TIME_ZONE` na strefę IANA; jawna strefa zapytania ma pierwszeństwo.

Zamów rozszerzoną historię odtwarzania na stronie prywatności Spotify, rozpakuj JSON na swoim komputerze i importuj każdy plik audio lokalnie. Dane logowania, nazwy kont, adresy IP, user agenty i flagi skipów nie są zapisywane, nic nie jest wysyłane do Spotify. W Dockerze użyj ścieżki wewnątrz kontenera, np. na jego wolumenie danych. Podgląd, import i raport:

```bash
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --dry-run
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --authoritative --yes
jamrelay history analytics spotify-default artist 30 Europe/Warsaw combined plays
```

Używaj `--authoritative` tylko dla pełnych, niefiltrowanych plików eksportu. Widok combined preferuje ich zakresy czasowe względem nakładających się wpisów API i raportuje liczbę wyłączonych wpisów. Zapobiega dublowaniu źródeł, lecz nie gwarantuje kompletności. Plik z odrzuconymi wpisami muzycznymi nie rejestruje zakresu. Bez tej flagi dane są dostępne w widoku imported. Żadne źródło nie jest usuwane. Powtarzanie identycznego importu jest bezpieczne. Limit pliku wynosi 128 MiB. Import obejmuje także krótkie zdarzenia, chyba że je odfiltrujesz. Użyj `--json` do integracji lub `jamrelay onboard` → Analityka słuchania.

Stałe monitorowanie odtwarzacza zostało wycofane. Stare dane `view: telemetry` są nadal dostępne; dawny interwał jest ignorowany.

## Jak powstaje ocena

Ocena od 0 do 1 łączy listy najczęściej słuchanych (30%), sympatię do artysty (25%), zapisane odtworzenia (20%, starsze liczą się mniej, po 90 dniach o połowę), zapisanie w bibliotece (15%) i obecność na Twoich playlistach (10%). Niedostępne źródła są pomijane i obniżają podaną pewność, a nie ocenę.

- **Znany** oznacza, że JamRelay ma ślad tego utworu. **Nowy** oznacza, że nie ma żadnego; Ty możesz go mimo to znać.
- Wykluczony utwór, album lub artysta nigdy nie pojawi się w rankingu, nowej playliście ani propozycji. Nielubiany spada bardzo nisko.
- Artyści bez żadnego śladu słuchania mają zero. JamRelay nie wymyśla opinii.

## Następny utwór

`smart_next` bierze pod uwagę bieżący utwór, to, co przed chwilą grało i co jest w kolejce, Twój gust oraz to, których artystów łączysz na własnych playlistach. Podaje powody i niczego nie zmienia bez Twojej zgody.

## Czego nie może wiedzieć

Spotify nie zgłasza bezpośrednio pominięć, a nowym aplikacjom nie daje gatunków, podobnych artystów ani rekomendacji. JamRelay nie udaje, że je ma. Tempo, tonacja i nastrój pochodzą z ReccoBeats i nie są częścią profilu gustu.

## Usuwanie

Preferencję usuniesz, prosząc o to. Aby zapomnieć wszystko, zatrzymaj serwer i usuń bazę albo od początku wyłącz odczyt w tle.

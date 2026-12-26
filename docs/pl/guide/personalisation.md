# Personalizacja

JamRelay układa ranking muzyki na podstawie tego, co zaobserwował. Wszystko zostaje w bazie na Twoim serwerze, a każda ocena ma podane powody.

## Co wie

| Źródło                                                                      | Odświeżanie              |
| --------------------------------------------------------------------------- | ------------------------ |
| Ostatnio odtwarzane utwory                                                  | mniej więcej co 20 minut |
| Najczęściej słuchane utwory i artyści (4 tygodnie, 6 miesięcy, długi okres) | codziennie               |
| Zapisane utwory i albumy, obserwowani artyści, własne playlisty             | codziennie               |
| To, co lubisz, czego nie lubisz lub co wykluczasz                           | od razu                  |

Spotify ujawnia tylko 50 ostatnich odtworzeń. Historia zaczyna się więc wtedy, gdy JamRelay zaczyna ją śledzić, i rośnie od tego momentu. Jeśli między sprawdzeniami zagrało ponad 50 utworów, zobaczysz informację o możliwej luce. Odstęp ustawia `JAMRELAY_SYNC_MINUTES`; `0` wyłącza odczyt w tle.

## Jak powstaje ocena

Ocena od 0 do 1 łączy listy najczęściej słuchanych (30%), sympatię do artysty (25%), zapisane odtworzenia (20%, starsze liczą się mniej, po 90 dniach o połowę), zapisanie w bibliotece (15%) i obecność na Twoich playlistach (10%). Niedostępne źródła są pomijane i obniżają podaną pewność, a nie ocenę.

- **Znany** oznacza, że JamRelay ma ślad tego utworu. **Nowy** oznacza, że nie ma żadnego; Ty możesz go mimo to znać.
- Wykluczony utwór, album lub artysta nigdy nie pojawi się w rankingu, nowej playliście ani propozycji. Nielubiany spada bardzo nisko.
- Artyści bez żadnego śladu słuchania mają zero. JamRelay nie wymyśla opinii.

## Następny utwór

`smart_next` bierze pod uwagę bieżący utwór, to, co przed chwilą grało i co jest w kolejce, Twój gust oraz to, których artystów łączysz na własnych playlistach. Podaje powody i niczego nie zmienia bez Twojej zgody.

## Czego nie może wiedzieć

Spotify nie zgłasza pominięć, a nowym aplikacjom nie daje gatunków, podobnych artystów ani rekomendacji. JamRelay nie udaje, że je ma. Tempo, tonacja i nastrój pochodzą z ReccoBeats i nie są częścią profilu gustu.

## Usuwanie

Preferencję usuniesz, prosząc o to. Aby zapomnieć wszystko, zatrzymaj serwer i usuń bazę albo od początku wyłącz odczyt w tle.

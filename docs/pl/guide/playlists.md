# Playlisty

## Najpierw podgląd, potem zapis

Każda zmiana zawartości playlisty ma dwa kroki:

1. Narzędzie **planujące** oblicza dokładny wynik: co dojdzie, co zniknie, co się przesunie i których życzeń nie da się spełnić. Niczego nie zapisuje.
2. `apply_plan` zapisuje dokładnie ten wynik.

Plan jest ważny 24 godziny i można go wykonać raz. Jeśli ktoś w tym czasie zmieni playlistę, nic nie zostanie zapisane i asystent musi przygotować podgląd od nowa.

Przy zapisie JamRelay zachowuje obecną wersję, zapisuje w miarę możliwości tylko różnicę (dzięki temu zostają daty dodania), odczytuje playlistę ponownie i porównuje. Spotify nie ma transakcji, więc duża zmiana to kilka zapytań. Jeśli któreś się nie uda, JamRelay przywraca zachowaną wersję, a gdy i to się nie powiedzie, mówi o tym wprost.

## Operacje

`plan_playlist_edit` wykonuje listę operacji **w podanej kolejności**. Każda pracuje na wyniku poprzedniej, więc późniejsze wygrywają: najpierw sortuj, potem rozsuwaj.

| Operacja             | Co robi                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `dedupe`             | usuwa duplikaty: ten sam utwór (`exact`), to samo nagranie z dowolnego wydania (`recording`) albo piosenkę w każdej wersji (`song`) |
| `remove`, `keep`     | według artysty, albumu, tytułu, wersji, roku, długości, daty dodania, ostatniego odtworzenia lub gustu                              |
| `limit`              | najwyżej tyle utworów albo taki udział jednego artysty lub albumu                                                                   |
| `sort`               | według gustu, tytułu, artysty, albumu, premiery, daty dodania, długości, ostatniego odtworzenia, liczby odtworzeń                   |
| `shuffle`            | kolejność losowa; ten sam `seed` daje tę samą kolejność                                                                             |
| `space`              | rozsuwa utwory jednego artysty lub albumu; początek i koniec mogą zostać nietknięte                                                 |
| `move`, `move_range` | przesuwa pasujące utwory albo fragment                                                                                              |
| `add`, `set`         | dodaje utwory ze źródła albo zastępuje nimi wszystko                                                                                |
| `trim`, `extend`     | skraca lub uzupełnia do podanej długości albo liczby utworów                                                                        |
| `refresh`            | wymienia część playlisty na utwory ze źródła                                                                                        |

Życzenie, którego nie da się w pełni spełnić, na przykład odstęp przy dwóch artystach na playliście, jest oznaczone jako niespełnione. Z opcją `strict` plan zostaje wtedy zablokowany. Często używany zestaw operacji można zapisać jako **przepis** (recipe).

## Źródła

`add`, `set`, `extend`, `refresh` i nowe playlisty biorą utwory z: podanej listy, playlist, albumów, dyskografii artysty, zapisanych utworów, zapisanych albumów, najczęściej słuchanych, historii słuchania, ulubionych artystów lub nowości.

## Nowe playlisty

`plan_playlist_build` zbiera utwory ze źródeł, usuwa to, co wykluczasz, układa resztę w ranking, wybiera w granicach limitów i ustala kolejność. Podgląd pokazuje, ile utworów zostało po każdym etapie. Gotowe zestawy ustawień to punkt wyjścia, każde z nich można zmienić:

| Zestaw         | Pomysł                                                   |
| -------------- | -------------------------------------------------------- |
| `daily_mix`    | 90 minut, głównie znane, trochę nowych, nic z dzisiaj    |
| `favorites`    | to, czego słuchasz najczęściej                           |
| `discovery`    | utwory, o których nic nie wiadomo, od lubianych artystów |
| `rediscover`   | ulubione, nieodtwarzane od 60 dni                        |
| `deep_cuts`    | nieznane utwory dziesięciu ulubionych artystów           |
| `new_releases` | ostatnie 60 dni od lubianych artystów                    |

## Wersje i cofanie {#versions-and-undo}

JamRelay zapisuje wersję przed każdą swoją zmianą i po niej. Możesz poprosić o cofnięcie ostatniej zmiany, powrót do dowolnej zapisanej wersji albo porównanie jej z dzisiejszą playlistą. Plików lokalnych i odcinków podcastów nie da się dodać ponownie przez Spotify; jeśli wersja zawierała takie, których już nie ma, plan o tym powie.

## Długie listy

Dodawanie wielu tytułów działa w tle. Kończy się samo, gdy każdy tytuł jest jednoznaczny, przeżywa restart i pyta tylko wtedy, gdy tytuł jest niejasny. `get_operation` pokazuje postęp, a `manage_operation` anuluje lub wznawia.

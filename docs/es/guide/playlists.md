# Playlists

## Vista previa y después aplicar

Todo cambio en el contenido de una playlist se hace en dos pasos:

1. Una herramienta **plan** calcula el resultado exacto, dice qué se añadirá, se quitará y se moverá, y qué deseos no se pueden cumplir. No escribe nada.
2. `apply_plan` escribe exactamente ese resultado.

Un plan dura 24 horas y se puede aplicar una vez. Si alguien cambia la playlist entretanto, no se escribe nada y el asistente tiene que volver a hacer la vista previa.

Cuando se aplica un plan, JamRelay guarda la versión actual, escribe solo la diferencia cuando es posible (así se conserva la fecha en que se añadió cada pista), vuelve a leer la playlist y la compara. Spotify no tiene transacciones: un cambio grande necesita varias peticiones. Si una falla, JamRelay restaura la versión guardada, y te avisa si eso también falla.

## Operaciones

`plan_playlist_edit` ejecuta una lista de operaciones **en el orden indicado**. Cada una trabaja sobre el resultado de la anterior, así que las posteriores mandan: primero ordena y después separa.

| Operación            | Qué hace                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `dedupe`             | quita duplicados: la pista exacta (`exact`), la misma grabación (`recording`) en cualquier edición, o la canción (`song`) en cualquier versión |
| `remove`, `keep`     | por artista, álbum, título, versión, año, duración, fecha en que se añadió, última reproducción o gusto                                        |
| `limit`              | como máximo un número de pistas, o una proporción, por artista o álbum                                                                         |
| `sort`               | por gusto, título, artista, álbum, lanzamiento, fecha en que se añadió, duración, última reproducción o número de reproducciones               |
| `shuffle`            | orden aleatorio; la misma `seed` da el mismo orden                                                                                             |
| `space`              | separa las pistas de un mismo artista o álbum, puede dejar intactas las primeras y las últimas                                                 |
| `move`, `move_range` | mueve las pistas que coinciden, o un rango                                                                                                     |
| `add`, `set`         | añade pistas de una fuente, o sustituye todo por ellas                                                                                         |
| `trim`, `extend`     | acorta o completa hasta una duración o un número de pistas                                                                                     |
| `refresh`            | cambia una parte de la playlist por pistas de una fuente                                                                                       |

Un deseo que no se puede cumplir del todo, por ejemplo una separación en una playlist con solo dos artistas, se indica como no satisfecho. Con `strict`, el plan se bloquea. Guarda como **receta** las operaciones que usas a menudo.

## Fuentes

`add`, `set`, `extend`, `refresh` y las playlists nuevas toman pistas de: pistas concretas, playlists, álbumes, la discografía de un artista, pistas guardadas, álbumes guardados, pistas más escuchadas, historial de reproducción, artistas favoritos o novedades.

## Playlists nuevas

`plan_playlist_build` reúne pistas de las fuentes, quita lo que excluyes, clasifica el resto, elige dentro de tus límites y ordena el resultado. La vista previa muestra cuántas pistas quedaban en cada etapa. Los preajustes dan un punto de partida; todos los parámetros se pueden cambiar:

| Preajuste      | Idea                                                            |
| -------------- | --------------------------------------------------------------- |
| `daily_mix`    | 90 minutos, sobre todo música conocida, algo nuevo, nada de hoy |
| `favorites`    | lo que más escuchas                                             |
| `discovery`    | pistas de las que no tienes registro, de artistas que te gustan |
| `rediscover`   | favoritas que no has escuchado en 60 días                       |
| `deep_cuts`    | pistas desconocidas de tus diez artistas favoritos              |
| `new_releases` | los últimos 60 días de artistas que te gustan                   |

## Versiones y deshacer {#versions-and-undo}

JamRelay guarda una versión antes y después de cada uno de sus cambios. Pide deshacer el último cambio, volver a cualquier versión guardada o comparar una versión con la playlist de hoy. Los archivos locales y los episodios de pódcast no se pueden volver a añadir a través de Spotify; si una versión contenía algunos que ya no están, el plan lo indica.

## Listas largas

Añadir muchos títulos se ejecuta en segundo plano. Termina solo cuando todos los títulos están claros, sobrevive a un reinicio y solo se detiene a preguntar cuando un título es ambiguo. `get_operation` muestra el progreso; `manage_operation` cancela o reanuda.

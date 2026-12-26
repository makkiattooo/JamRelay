# Personalización

JamRelay clasifica la música según lo que ha visto de lo que escuchas. Todo se queda en la base de datos de tu servidor, y cada puntuación viene con sus razones.

## Qué sabe

| Fuente                                                                 | Se actualiza                |
| ---------------------------------------------------------------------- | --------------------------- |
| Pistas reproducidas recientemente                                      | aproximadamente cada 20 min |
| Pistas y artistas más escuchados (4 semanas, 6 meses, largo plazo)     | cada día                    |
| Pistas y álbumes guardados, artistas que sigues, tus propias playlists | cada día                    |
| Lo que dijiste que te gusta, no te gusta o quieres excluir             | al momento                  |

Spotify solo muestra las últimas 50 reproducciones. Por eso el historial empieza cuando JamRelay comienza a observar y crece a partir de ahí. Si se reprodujeron más de 50 pistas entre dos comprobaciones, se avisa de un posible hueco. Ajusta el intervalo con `JAMRELAY_SYNC_MINUTES`; `0` desactiva la lectura en segundo plano.

## Cómo se calcula una puntuación

Una puntuación de 0 a 1 combina las listas de lo más escuchado (30 %), cuánto te gusta el artista (25 %), las reproducciones registradas (20 %, las antiguas cuentan menos, la mitad pasados 90 días), si está guardada (15 %) y su presencia en tus playlists (10 %). Las fuentes que no están disponibles se dejan fuera y reducen la confianza indicada en lugar de la puntuación.

- **Conocida** significa que JamRelay tiene un registro de la pista. **Nueva** significa que no lo tiene; puede que aun así la conozcas.
- Una pista, un álbum o un artista excluido no aparece nunca en una clasificación, una playlist nueva ni una sugerencia. Lo que no te gusta baja mucho.
- Los artistas que nunca has escuchado puntúan cero. JamRelay no se inventa una opinión.

## Siguiente pista

`smart_next` mira la pista actual, lo que acaba de sonar y lo que está en cola, tu gusto y qué artistas juntas en tus propias playlists. Indica sus razones y no cambia nada hasta que aceptes.

## Qué no puede saber

Spotify no informa de las canciones que saltas, y no da a las aplicaciones nuevas géneros, artistas similares ni recomendaciones. JamRelay no finge tenerlos. El tempo, la tonalidad y el estado de ánimo vienen de ReccoBeats y no forman parte del perfil de gustos.

## Borrarlo

Elimina una preferencia pidiéndolo. Para olvidarlo todo, detén el servidor y borra la base de datos, o mantén desactivada la lectura en segundo plano desde el principio.

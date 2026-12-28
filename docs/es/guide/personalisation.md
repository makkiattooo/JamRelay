# Personalización

JamRelay clasifica la música según lo que ha visto de lo que escuchas. Todo se queda en la base de datos de tu servidor, y cada puntuación viene con sus razones.

## Qué sabe

| Fuente                                                                 | Se actualiza                |
| ---------------------------------------------------------------------- | --------------------------- |
| Pistas reproducidas recientemente                                      | aproximadamente cada 20 min |
| Pistas y artistas más escuchados (4 semanas, 6 meses, largo plazo)     | cada día                    |
| Pistas y álbumes guardados, artistas que sigues, tus propias playlists | cada día                    |
| Lo que dijiste que te gusta, no te gusta o quieres excluir             | al momento                  |

Spotify devuelve hasta 50 reproducciones por página. JamRelay recorre otras páginas (hasta 25 por consulta) y comprueba la coincidencia con el historial guardado. La primera consulta tras actualizar también intenta recuperar datos anteriores disponibles. La retención del proveedor puede impedir un historial completo. Ajusta el intervalo con `JAMRELAY_SYNC_MINUTES`; `0` desactiva la lectura en segundo plano.

## Estadísticas de escucha

La versión 2.4 utiliza datos locales sin consultar el reproductor continuamente. Usa `get_listening_history` con `view: analytics`, `analytics_source: combined|history|imported`, `analytics_sort: plays|time` y los filtros habituales. Grupos: track, artist, album, artist_pair, day, week, month, year, hour, weekday, platform, playlist, duration, decade. Informes: pistas únicas, descubrimientos, récords, rachas, concentración, tendencias mensuales y mapa horario de lunes a domingo. `listened_ms` es el tiempo medido de la exportación. `estimated_listened_ms` supone pistas completas para registros de API; `total_listened_ms` combina ambos sin duplicados. `unknown_time_plays` cuenta registros sin duración conocida. La clasificación temporal usa el total. `min_imported_ms` filtra entradas importadas. `JAMRELAY_ANALYTICS_TIME_ZONE` define la zona IANA.

Descarga el historial ampliado de Spotify e importa cada JSON de audio localmente (ruta accesible en el contenedor Docker). No se guardan nombres de cuenta, IP, agentes de usuario ni indicadores de salto.

```bash
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --dry-run
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --authoritative --yes
jamrelay history analytics spotify-default artist 30 Europe/Madrid combined plays
```

Usa `--authoritative` solo para archivos completos sin filtrar: sus intervalos sustituyen los registros API solapados en el informe sin borrarlos. Una entrada musical rechazada impide registrar su intervalo. En otro caso, consulta imported. Repetir importaciones es seguro; máximo 128 MiB por archivo. Los eventos cortos cuentan salvo filtrado. Usa `--json` o `jamrelay onboard` → Estadísticas de escucha. La telemetría continua se ha retirado y los datos anteriores siguen accesibles.

## Cómo se calcula una puntuación

Una puntuación de 0 a 1 combina las listas de lo más escuchado (30 %), cuánto te gusta el artista (25 %), las reproducciones registradas (20 %, las antiguas cuentan menos, la mitad pasados 90 días), si está guardada (15 %) y su presencia en tus playlists (10 %). Las fuentes que no están disponibles se dejan fuera y reducen la confianza indicada en lugar de la puntuación.

- **Conocida** significa que JamRelay tiene un registro de la pista. **Nueva** significa que no lo tiene; puede que aun así la conozcas.
- Una pista, un álbum o un artista excluido no aparece nunca en una clasificación, una playlist nueva ni una sugerencia. Lo que no te gusta baja mucho.
- Los artistas que nunca has escuchado puntúan cero. JamRelay no se inventa una opinión.

## Siguiente pista

`smart_next` mira la pista actual, lo que acaba de sonar y lo que está en cola, tu gusto y qué artistas juntas en tus propias playlists. Indica sus razones y no cambia nada hasta que aceptes.

## Qué no puede saber

Spotify no informa directamente de las canciones que saltas, y no da a las aplicaciones nuevas géneros, artistas similares ni recomendaciones. JamRelay no finge tenerlos. El tempo, la tonalidad y el estado de ánimo vienen de ReccoBeats y no forman parte del perfil de gustos.

## Borrarlo

Elimina una preferencia pidiéndolo. Para olvidarlo todo, detén el servidor y borra la base de datos, o mantén desactivada la lectura en segundo plano desde el principio.

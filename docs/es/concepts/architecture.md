# Arquitectura

Un solo proceso de Node.js: un servidor Express que habla Model Context Protocol (Streamable HTTP, sin estado).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ catalogue: matching, discographies, cache
                               ├─ taste: history, scores, preferences
                               ├─ playlists: source → operations → plan → write → verify
                               └─ SQLite + encrypted credentials
```

| Parte           | Función                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `src/mcp`       | herramientas, sus perfiles y permisos; cada llamada se comprueba aquí. No contiene lógica musical                      |
| `src/catalog`   | encuentra la grabación correcta, explica su confianza, lee y clasifica discografías                                    |
| `src/taste`     | lee los datos de reproducción en segundo plano, calcula puntuaciones con sus razones                                   |
| `src/playlists` | un solo motor para todas las ediciones. `operations` es cálculo puro, `writer` es la única vía que cambia una playlist |
| `src/providers` | un modelo común para pistas, álbumes y playlists. Solo `src/spotify` conoce el formato de Spotify                      |
| `src/db`        | base de datos, migraciones, tareas en segundo plano                                                                    |

## Decisiones que conviene conocer

- **Un plan guarda el orden resultante**, no el deseo. Se escribe lo que se previsualizó, o no se escribe nada.
- **Dos identidades.** Una pista es la misma si su ID de Spotify es el mismo; una _grabación_ es la misma si coinciden el título, los artistas, la versión y la duración, o coincide el ISRC. Los duplicados, saber si ya tienes una pista y el gusto usan la grabación.
- **Nada falla en silencio.** Los parámetros desconocidos se rechazan, los deseos no cumplidos se comunican y los títulos dudosos vuelven con alternativas.
- **Sin asistente dentro.** JamRelay calcula; entender el lenguaje es tarea del asistente.

## Base de datos

SQLite en el directorio de datos. Los archivos SQL numerados de `db/migrations` se ejecutan en orden al arrancar, cada uno en una transacción, después de una copia de seguridad automática. Se rechaza una base de datos más nueva que el programa. `jamrelay status` muestra la versión.

## Límites de Spotify

Las peticiones se agrupan, se guardan en caché (álbumes 30 días, discografías 3 días) y se retienen todas juntas cuando Spotify pide esperar. Las aplicaciones nuevas de Spotify tienen un límite diario por tipo de petición; cuando se agota, JamRelay dice hasta cuándo y continúa con lo que ya sabe donde es posible.

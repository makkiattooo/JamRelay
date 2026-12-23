# Desarrollo

Necesitas Node.js 22.13 o posterior y Git.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
npm ci
cp .env.example .env     # rellena la app de Spotify y TOKEN_ENCRYPTION_KEY
npm run dev
```

Lee [CONTRIBUTING.md](https://github.com/makkiattooo/JamRelay/blob/main/CONTRIBUTING.md) antes de una pull request.

## Comprobaciones

| Comando                | Qué hace                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `npm test`             | todas las pruebas, contra un Spotify simulado; no se necesita cuenta                  |
| `npm run smoke:local`  | arranca el servidor real y lo llama por HTTP                                          |
| `npm run soak -- 2000` | miles de llamadas; falla si hay errores o crece la memoria                            |
| `npm run check`        | todo lo que necesita la publicación: docs, formato, lint, tipos, pruebas, compilación |

`tests/fixtures/fake-spotify.ts` responde como Spotify, incluidos sus límites por petición. Las pruebas de herramientas pasan por la capa real de herramientas, así que detectan cuándo un parámetro no tiene efecto.

## Añadir o cambiar una herramienta

1. Defínela en `src/mcp/tools/` con `defineTool`; los objetos de entrada son estrictos.
2. Añádela con su permiso a `src/mcp/tool-manifest.ts`.
3. Prueba cada parámetro: el resultado debe ser distinto con él y sin él.
4. `npm run docs:generate` reescribe la referencia de herramientas en todos los idiomas.

Una herramienta renombrada o eliminada recibe una entrada en `src/mcp/legacy-tools.ts`, para que quien use el nombre antiguo conozca el nuevo.

## Cambiar la base de datos

`npm run db:migration:new -- <name>` crea el siguiente archivo. No cambies nunca uno que ya se haya publicado.

## Documentación

Las páginas existen en inglés, polaco, alemán, español y francés con la misma ruta. `npm run docs:check` falla cuando falta alguna o hay un enlace roto; `npm run docs:dev` muestra el sitio. Cambia todos los idiomas a la vez.

## Publicación

Consulta [Actualizar y revertir](../operations/updating.md#for-maintainers).

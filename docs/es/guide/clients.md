# Conectar un asistente de IA

Sustituye `URL` por `http://127.0.0.1:5267` para un asistente en el mismo ordenador, o por tu [dirección pública](public-access.md) para ChatGPT y Claude en la web.

La primera vez se abre una página de JamRelay. Inicia sesión como propietario y elige qué puede hacer este asistente. Los asistentes nuevos empiezan con acceso de solo lectura.

## Claude Code

```bash
claude mcp add --transport http jamrelay URL/mcp
```

Después ejecuta `/mcp` dentro de Claude Code para iniciar sesión.

## Claude (web y escritorio)

**Settings → Connectors → Add custom connector** (añadir conector personalizado), URL `URL/mcp`.

## ChatGPT

Añade una aplicación personalizada (modo de desarrollador; los nombres y la disponibilidad dependen de tu plan) con la URL de servidor `URL/mcp` y la autenticación **OAuth**.

## VS Code (GitHub Copilot)

`.vscode/mcp.json`:

```json
{ "servers": { "jamrelay": { "type": "http", "url": "URL/mcp" } } }
```

## Cursor

`~/.cursor/mcp.json`:

```json
{ "mcpServers": { "jamrelay": { "url": "URL/mcp" } } }
```

## Otros clientes MCP

Cualquier cliente que hable Streamable HTTP con OAuth 2.1 y PKCE. El registro dinámico de clientes está activado por defecto.

## Permisos y herramientas

```bash
jamrelay clients list
jamrelay clients permissions set <client-id>
```

Las instalaciones nuevas muestran 17 herramientas `essential`, suficientes para buscar, reproducir y crear playlists. Define `JAMRELAY_TOOLSET=all` para ver las 43, o elige un [perfil](../reference/tools.md#profiles). Vuelve a conectar el asistente después: guarda una copia de la lista.

`jamrelay connect client <name>` muestra las mismas instrucciones rellenadas para tu instalación.

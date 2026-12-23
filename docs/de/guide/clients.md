# Einen KI-Assistenten verbinden

Ersetze `URL` durch `http://127.0.0.1:5267` für einen Assistenten auf demselben Computer, oder durch deine [öffentliche Adresse](public-access.md) für ChatGPT und Claude im Web.

Beim ersten Mal öffnet sich eine Seite von JamRelay. Melde dich als Inhaber an und wähle, was dieser Assistent tun darf. Neue Assistenten starten mit reinem Lesezugriff.

## Claude Code

```bash
claude mcp add --transport http jamrelay URL/mcp
```

Führe dann `/mcp` in Claude Code aus, um dich anzumelden.

## Claude (Web und Desktop)

**Settings → Connectors → Add custom connector** (Einstellungen, eigenen Connector hinzufügen), URL `URL/mcp`.

## ChatGPT

Füge eine eigene App hinzu (Entwicklermodus; Namen und Verfügbarkeit hängen von deinem Tarif ab) mit der Server-URL `URL/mcp` und der Authentifizierung **OAuth**.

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

## Andere MCP-Clients

Jeder Client, der Streamable HTTP mit OAuth 2.1 und PKCE spricht. Die dynamische Client-Registrierung ist standardmäßig aktiviert.

## Berechtigungen und Tools

```bash
jamrelay clients list
jamrelay clients permissions set <client-id>
```

Neue Installationen zeigen 17 `essential`-Tools, genug, um zu suchen, abzuspielen und Playlists zu erstellen. Setze `JAMRELAY_TOOLSET=all` für alle 43, oder wähle ein [Profil](../reference/tools.md#profiles). Verbinde den Assistenten danach neu: Er behält eine Kopie der Liste.

`jamrelay connect client <name>` gibt dieselbe Anleitung aus, ausgefüllt für deine Installation.

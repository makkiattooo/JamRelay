# Connect an AI assistant

Replace `URL` with `http://127.0.0.1:5267` for an assistant on the same computer, or with your [public address](public-access.md) for ChatGPT and Claude on the web.

The first time, a JamRelay page opens. Sign in as owner and choose what this assistant may do. New assistants start with read-only access.

## Claude Code

```bash
claude mcp add --transport http jamrelay URL/mcp
```

Then run `/mcp` inside Claude Code to sign in.

## Claude (web and desktop)

**Settings → Connectors → Add custom connector**, URL `URL/mcp`.

## ChatGPT

Add a custom app (developer mode; names and availability depend on your plan) with server URL `URL/mcp` and authentication **OAuth**.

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

## Other MCP clients

Any client that speaks Streamable HTTP with OAuth 2.1 and PKCE. Dynamic client registration is enabled by default.

## Permissions and tools

```bash
jamrelay clients list
jamrelay clients permissions set <client-id>
```

New installations show a small `essential` tool set. Set `JAMRELAY_TOOLSET=all` for everything.

`jamrelay connect client <name>` prints the same instructions filled in for your installation.

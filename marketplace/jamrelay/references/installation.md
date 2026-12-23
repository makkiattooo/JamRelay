# Install your own JamRelay

Require Node.js >=22.13 (22 LTS is used by Docker/CI), or Docker Desktop/Engine with Compose. The user operates the server and brings their own provider credentials; the free skill includes no hosted endpoint.

## From source

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
npm ci
npm run build
node dist/cli.js setup
node dist/cli.js connect provider spotify
node dist/cli.js start
```

In another terminal from the same checkout run `node dist/cli.js onboard`. Create an owner password during interactive setup. For an existing installation, stop the server and run `jamrelay owner password`; preserve private configuration, the recovery secret, encryption key and data.

## Docker Compose

From the official source checkout:

```bash
docker compose run --rm jamrelay setup
docker compose run --rm jamrelay connect provider spotify
docker compose up -d --wait
docker compose run --rm jamrelay onboard
```

Set `JAMRELAY_PORT` in your host environment to change the published port. Use the exact host-facing MCP URL printed by the wizard. Compose probes the internal service separately; client configuration must use the host address. Persistent `/data` contains private configuration and encrypted credentials. Do not delete its volume during an upgrade.

Released images are `ghcr.io/makkiattooo/jamrelay:<version>`, for example `2.1.0`, with a persistent `/data` volume.

## Connect a client

For local Claude Code, run on the host (PowerShell on Windows), substituting the printed MCP URL:

```text
claude mcp add --transport http jamrelay <YOUR_MCP_URL>
claude mcp get jamrelay
```

Open Claude Code and run `/mcp`; authenticate in the browser with the JamRelay owner password, select the music account and least required permissions. Request the tool list. `jamrelay connect client claude-code --verify` checks server-observed authentication and actual tool discovery; registration alone is not verification.

For Cursor merge the `mcpServers.jamrelay.url` entry in `~/.cursor/mcp.json`. For VS Code merge `servers.jamrelay` with `type: http` and `url` in your project's `.vscode/mcp.json`. `jamrelay connect client cursor|vscode` can apply local JSON after confirmation and backup; JSONC requires manual editing. A Docker container prints host-side instructions and cannot edit the host's client files.

For Codex CLI or Desktop on the Windows host, run `codex mcp add jamrelay --url <YOUR_MCP_URL>` and verify registration with `codex mcp list`. Both applications share the user MCP configuration; complete OAuth and request the tool list before treating the connection as verified.

For ChatGPT and Claude Desktop remote Connectors, configure a public HTTPS endpoint using `jamrelay connectivity`. Local HTTP, Tailscale Funnel, ngrok, Cloudflare Quick Tunnel, custom Cloudflare Tunnel and an existing reverse proxy remain options as appropriate. Quick tunnels are temporary and must pass the actual endpoint checks. No purchased domain is required. ChatGPT uses a pre-registered confidential client per the official JamRelay guide; there is no one-click installation link. Claude Desktop remote Connectors are not local MCP extensions.

## Authorize music separately

Application credentials do not authorize a listener account. Sign in at `<YOUR_ORIGIN>/owner/login`, then open `<YOUR_ORIGIN>/auth/providers/spotify/start`, approve and complete Spotify OAuth. Register the exact callback printed by the wizard in Spotify's developer app. Authorize before granting the account to a new MCP client, or reconnect an existing client afterward. Start with reads, then explicitly grant playlist modifications/destructive operations only for a requested test playlist.

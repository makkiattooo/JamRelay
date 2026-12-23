# Connecter un assistant IA

Remplacez `URL` par `http://127.0.0.1:5267` pour un assistant sur le même ordinateur, ou par votre [adresse publique](public-access.md) pour ChatGPT et Claude sur le web.

La première fois, une page JamRelay s’ouvre. Connectez-vous en tant que propriétaire et choisissez ce que cet assistant a le droit de faire. Les nouveaux assistants commencent avec un accès en lecture seule.

## Claude Code

```bash
claude mcp add --transport http jamrelay URL/mcp
```

Exécutez ensuite `/mcp` dans Claude Code pour vous connecter.

## Claude (web et application de bureau)

**Settings → Connectors → Add custom connector** (Paramètres → Connecteurs → Ajouter un connecteur personnalisé), URL `URL/mcp`.

## ChatGPT

Ajoutez une application personnalisée (mode développeur ; les noms et la disponibilité dépendent de votre abonnement) avec l’URL de serveur `URL/mcp` et l’authentification **OAuth**.

## VS Code (GitHub Copilot)

`.vscode/mcp.json` :

```json
{ "servers": { "jamrelay": { "type": "http", "url": "URL/mcp" } } }
```

## Cursor

`~/.cursor/mcp.json` :

```json
{ "mcpServers": { "jamrelay": { "url": "URL/mcp" } } }
```

## Autres clients MCP

Tout client qui parle Streamable HTTP avec OAuth 2.1 et PKCE. L’enregistrement dynamique des clients est activé par défaut.

## Autorisations et outils

```bash
jamrelay clients list
jamrelay clients permissions set <client-id>
```

Les nouvelles installations affichent 17 outils `essential`, assez pour chercher, lire de la musique et créer des playlists. Définissez `JAMRELAY_TOOLSET=all` pour les 43, ou choisissez un [profil](../reference/tools.md#profiles). Reconnectez ensuite l’assistant : il garde une copie de la liste.

`jamrelay connect client <name>` affiche les mêmes instructions, remplies pour votre installation.

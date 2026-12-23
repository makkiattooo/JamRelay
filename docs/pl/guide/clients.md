# Połącz asystenta AI

Zamiast `URL` wpisz `http://127.0.0.1:5267` dla asystenta na tym samym komputerze albo swój [publiczny adres](public-access.md) dla ChatGPT i Claude w przeglądarce.

Za pierwszym razem otworzy się strona JamRelay. Zaloguj się jako właściciel i wybierz, co ten asystent może robić. Nowy asystent dostaje tylko odczyt.

## Claude Code

```bash
claude mcp add --transport http jamrelay URL/mcp
```

Potem w Claude Code wpisz `/mcp`, żeby się zalogować.

## Claude (przeglądarka i aplikacja)

**Ustawienia → Łączniki → Dodaj własny łącznik**, adres `URL/mcp`.

## ChatGPT

Dodaj własną aplikację (tryb deweloperski; nazwy i dostępność zależą od planu) z adresem `URL/mcp` i uwierzytelnianiem **OAuth**.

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

## Inne klienty MCP

Każdy klient obsługujący Streamable HTTP oraz OAuth 2.1 z PKCE. Dynamiczna rejestracja klientów jest domyślnie włączona.

## Uprawnienia i narzędzia

```bash
jamrelay clients list
jamrelay clients permissions set <id-klienta>
```

Nowe instalacje pokazują 17 narzędzi z zestawu `essential`: wystarczą do szukania, odtwarzania i układania playlist. Wszystkie 43 włączysz przez `JAMRELAY_TOOLSET=all`, możesz też wybrać inny [profil](../reference/tools.md#profiles). Potem połącz asystenta ponownie, bo zapamiętuje listę.

`jamrelay connect client <nazwa>` wypisuje tę samą instrukcję z Twoimi adresami.

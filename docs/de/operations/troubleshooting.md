# Fehlerbehebung

Beginne mit `jamrelay doctor` und `jamrelay status`; in Docker auch mit `docker compose logs --tail 50 jamrelay`.

| Du siehst                              | Bedeutung und Lösung                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Spotify "redirect URI mismatch"        | die URI in der Spotify-App muss `PUBLIC_BASE_URL` plus `/auth/providers/spotify/callback` entsprechen                                      |
| `OWNER_AUTH_REQUIRED`                  | melde dich zuerst unter `/owner/login` an, auf derselben Adresse wie die Redirect URI                                                      |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`          | erlaube den Spotify-Zugriff erneut                                                                                                         |
| `PERMISSION_NOT_GRANTED`               | `jamrelay clients permissions set <client-id>`                                                                                             |
| `RATE_LIMIT_EXCEEDED`                  | Spotify-Limit; warte die angegebene Zeit ab                                                                                                |
| `QUOTA_EXCEEDED`                       | das Tageskontingent deiner Spotify-App für diese Art von Anfrage ist aufgebraucht; die Meldung sagt, bis wann                              |
| `RECONNECT_REQUIRED`                   | eine neue Berechtigung ist nötig: öffne `/auth/providers/spotify/start` erneut                                                             |
| `TOOL_REPLACED`                        | der Assistent nutzt eine alte Tool-Liste; [verbinde ihn neu](upgrading.md#reconnect-your-assistant)                                        |
| `PLAYLIST_CHANGED`                     | die Playlist wurde nach der Vorschau geändert; nichts wurde geschrieben, erstelle die Vorschau neu                                         |
| Geschmacksprofil oder Verlauf ist leer | warte auf das erste Lesen im Hintergrund oder bitte darum, das Geschmacksprofil zu aktualisieren; `jamrelay status` zeigt das letzte Lesen |
| `NETWORK_ERROR`                        | der Server erreicht Spotify nicht; prüfe Netzwerk und DNS                                                                                  |
| `SAFE_MODE`                            | Änderungen sind mit `JAMRELAY_SAFE_MODE` abgeschaltet                                                                                      |
| `ORIGIN_NOT_ALLOWED`                   | füge den Origin der Web-App zu `MCP_ALLOWED_ORIGINS` hinzu                                                                                 |
| Cloudflare-Fehler 1033                 | die Adresse zeigt auf einen Tunnel, der nicht läuft oder nicht mehr existiert                                                              |
| Assistent sieht wenige Tools           | setze `JAMRELAY_TOOLSET=all` und verbinde neu                                                                                              |
| "A previous update did not finish"     | `jamrelay rollback`                                                                                                                        |

Melde Probleme auf [GitHub](https://github.com/makkiattooo/JamRelay/issues). Füge dort nie Geheimnisse oder Tokens ein.

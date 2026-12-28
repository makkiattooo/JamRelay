# Fehlerbehebung

Beginne mit `jamrelay doctor` und `jamrelay status`; in Docker auch mit `docker compose logs --tail 50 jamrelay`.

| Du siehst                                         | Bedeutung und Lösung                                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Spotify "redirect URI mismatch"                   | die URI in der Spotify-App muss `PUBLIC_BASE_URL` plus `/auth/providers/spotify/callback` entsprechen                                      |
| `OWNER_AUTH_REQUIRED`                             | melde dich zuerst unter `/owner/login` an, auf derselben Adresse wie die Redirect URI                                                      |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`                     | erlaube den Spotify-Zugriff erneut                                                                                                         |
| `PERMISSION_NOT_GRANTED`                          | `jamrelay clients permissions set <client-id>`                                                                                             |
| `RATE_LIMIT_EXCEEDED`                             | Spotify-Limit; warte die angegebene Zeit ab                                                                                                |
| `QUOTA_EXCEEDED`                                  | das Tageskontingent deiner Spotify-App für diese Art von Anfrage ist aufgebraucht; die Meldung sagt, bis wann                              |
| `RECONNECT_REQUIRED`                              | eine neue Berechtigung ist nötig: öffne `/auth/providers/spotify/start` erneut                                                             |
| `TOOL_REPLACED`                                   | der Assistent nutzt eine alte Tool-Liste; [verbinde ihn neu](upgrading.md#reconnect-your-assistant)                                        |
| `PLAYLIST_CHANGED`                                | die Playlist wurde nach der Vorschau geändert; nichts wurde geschrieben, erstelle die Vorschau neu                                         |
| Geschmacksprofil oder Verlauf ist leer            | warte auf das erste Lesen im Hintergrund oder bitte darum, das Geschmacksprofil zu aktualisieren; `jamrelay status` zeigt das letzte Lesen |
| `NETWORK_ERROR`                                   | der Server erreicht Spotify nicht; prüfe Netzwerk und DNS                                                                                  |
| `SAFE_MODE`                                       | Änderungen sind mit `JAMRELAY_SAFE_MODE` abgeschaltet                                                                                      |
| `ORIGIN_NOT_ALLOWED`                              | füge den Origin der Web-App zu `MCP_ALLOWED_ORIGINS` hinzu                                                                                 |
| Cloudflare-Fehler 1033                            | die Adresse zeigt auf einen Tunnel, der nicht läuft oder nicht mehr existiert                                                              |
| Assistent sieht wenige Tools                      | setze `JAMRELAY_TOOLSET=all` und verbinde neu                                                                                              |
| "A previous update did not finish"                | `jamrelay rollback`                                                                                                                        |
| Nach der Installation fehlt „jamrelay“            | neues Terminal öffnen oder die vom Installer gezeigte Zeile `export PATH` ausführen                                                        |
| Die Installation ist beschädigt                   | Installer mit `--repair` (`-Repair`) ausführen; Daten und Einstellungen bleiben                                                            |
| „Ein anderer JamRelay-Installer läuft bereits“    | warten, bis er fertig ist; nach einem Absturz den Installer einfach erneut starten                                                         |
| Port 5267 wird von einem anderen Programm benutzt | `bash install.sh --port 5300` (`-Port 5300`)                                                                                               |

## Einstellungen und Sprache

Umgebungsvariablen (z. B. die `.env`-Datei von Docker Compose) haben Vorrang vor der gespeicherten Datei `jamrelay.env`. Eine nur so konfigurierte Installation ist vollständig: `jamrelay setup` und `jamrelay config` bieten Diagnose, aktuelle Einstellungen, Verwaltungsmenü und Inhaberpasswort an und fragen keine Zugangsdaten ab.

Die Befehlszeile spricht Englisch, Polnisch, Deutsch, Französisch und Spanisch. Sie nutzt `JAMRELAY_LANGUAGE` aus der Umgebung, dann den gespeicherten Wert, dann die Sprache des Terminals. Ändern mit `jamrelay config set JAMRELAY_LANGUAGE de`. Die Ausgabe von `--json` ist immer englisch.

## jamrelay doctor lesen

Fehler verhindern den Betrieb. Warnungen lassen JamRelay laufen, verlangen aber Aufmerksamkeit. Zeilen mit `·` sind Hinweise, etwa ein optionaler Anbieter oder eine nicht erteilte Spotify-Berechtigung. Fehlende Berechtigungen erteilen: `jamrelay connect provider spotify`, gespeicherte Zugangsdaten wählen und den Link öffnen; die bestehende Verbindung funktioniert bis zur Zustimmung weiter.

Melde Probleme auf [GitHub](https://github.com/makkiattooo/JamRelay/issues). Füge dort nie Geheimnisse oder Tokens ein.

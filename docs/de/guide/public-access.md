# Öffentliche Adresse (HTTPS)

Cloud-Assistenten können deinen Computer nicht erreichen. Gib JamRelay eine HTTPS-Adresse über einen Tunnel oder Reverse-Proxy, den du selbst kontrollierst.

1. Führe `jamrelay connectivity` aus (in Docker: `docker compose run --rm -it jamrelay connectivity`). Der Befehl führt dich durch Cloudflare Tunnel, Tailscale Funnel, ngrok oder deinen eigenen Proxy und prüft das Ergebnis.
2. Setze `PUBLIC_BASE_URL=https://your-domain` und füge die passende Redirect URI in Spotify hinzu.
3. Hinter einem Proxy setze `TRUST_PROXY=1`.

Die Adresse für den Assistenten ist `https://your-domain/mcp`. Halte Port 5267 zum Internet hin geschlossen; nur der Tunnel oder Proxy soll ihn erreichen.

Für zusätzlichen Schutz kannst du `/auth/providers/*/start` an deinem Proxy sperren und die Sperre nur aufheben, während du ein Konto verbindest.

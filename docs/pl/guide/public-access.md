# Publiczny adres (HTTPS)

Asystenci w chmurze nie widzą Twojego komputera. Nadaj JamRelay adres HTTPS przez tunel albo reverse proxy, nad którym masz kontrolę.

1. Uruchom `jamrelay connectivity` (w Dockerze: `docker compose run --rm -it jamrelay connectivity`). Przeprowadzi Cię przez Cloudflare Tunnel, Tailscale Funnel, ngrok lub własne proxy i sprawdzi wynik.
2. Ustaw `PUBLIC_BASE_URL=https://twoja-domena` i dodaj pasujący redirect URI w Spotify.
3. Za jednym proxy ustaw `TRUST_PROXY=1`.

Adres dla asystenta to `https://twoja-domena/mcp`. Nie wystawiaj portu 5267 do internetu; powinien do niego sięgać tylko tunel lub proxy.

Dodatkowo możesz zablokować `/auth/providers/*/start` na proxy i zdejmować blokadę tylko na czas podłączania konta.

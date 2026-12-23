# Public address (HTTPS)

Cloud assistants cannot reach your computer. Give JamRelay an HTTPS address with a tunnel or reverse proxy that you control.

1. Run `jamrelay connectivity` (in Docker: `docker compose run --rm -it jamrelay connectivity`). It guides you through Cloudflare Tunnel, Tailscale Funnel, ngrok or your own proxy and checks the result.
2. Set `PUBLIC_BASE_URL=https://your-domain` and add the matching redirect URI in Spotify.
3. Behind one proxy set `TRUST_PROXY=1`.

The assistant address is `https://your-domain/mcp`. Keep port 5267 closed to the internet; only the tunnel or proxy should reach it.

For extra protection you can block `/auth/providers/*/start` at your proxy and lift the block only while connecting an account.

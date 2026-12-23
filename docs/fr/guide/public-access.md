# Adresse publique (HTTPS)

Les assistants dans le cloud ne peuvent pas atteindre votre ordinateur. Donnez à JamRelay une adresse HTTPS au moyen d’un tunnel ou d’un proxy inverse que vous contrôlez.

1. Exécutez `jamrelay connectivity` (avec Docker : `docker compose run --rm -it jamrelay connectivity`). La commande vous guide pour Cloudflare Tunnel, Tailscale Funnel, ngrok ou votre propre proxy, puis vérifie le résultat.
2. Définissez `PUBLIC_BASE_URL=https://your-domain` et ajoutez l’adresse de redirection correspondante dans Spotify.
3. Derrière un seul proxy, définissez `TRUST_PROXY=1`.

L’adresse pour l’assistant est `https://your-domain/mcp`. Gardez le port 5267 fermé à Internet ; seul le tunnel ou le proxy doit pouvoir l’atteindre.

Pour plus de protection, vous pouvez bloquer `/auth/providers/*/start` sur votre proxy et ne lever le blocage que le temps de connecter un compte.

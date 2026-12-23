# Dirección pública (HTTPS)

Los asistentes en la nube no pueden acceder a tu ordenador. Dale a JamRelay una dirección HTTPS con un túnel o un proxy inverso que tú controles.

1. Ejecuta `jamrelay connectivity` (en Docker: `docker compose run --rm -it jamrelay connectivity`). Te guía con Cloudflare Tunnel, Tailscale Funnel, ngrok o tu propio proxy y comprueba el resultado.
2. Define `PUBLIC_BASE_URL=https://your-domain` y añade la URI de redirección correspondiente en Spotify.
3. Detrás de un solo proxy, define `TRUST_PROXY=1`.

La dirección para el asistente es `https://your-domain/mcp`. Mantén el puerto 5267 cerrado a internet; solo el túnel o el proxy deben llegar a él.

Para más protección, puedes bloquear `/auth/providers/*/start` en tu proxy y quitar el bloqueo solo mientras conectas una cuenta.

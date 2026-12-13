#!/usr/bin/env bash
# Installs the jamrelay command on a Docker host by copying the program out of a JamRelay
# image. It does not touch the running deployment. Needs Docker and Node.js >= 22.13.
# Usage: install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
set -euo pipefail
image=${1:?usage: install-host-cli.sh IMAGE}
home=${JAMRELAY_CLI_HOME:-$HOME/.local/share/jamrelay/cli}
bin=${JAMRELAY_BIN_DIR:-$HOME/.local/bin}

node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || {
  echo 'Node.js 22.13 or newer is required on the host.' >&2
  exit 1
}

container=$(docker create "$image")
trap 'docker rm "$container" >/dev/null' EXIT
rm -rf "$home.new"
mkdir -p "$(dirname "$home")" "$bin"
docker cp "$container:/app" "$home.new"
rm -rf "$home"
mv "$home.new" "$home"
printf '#!/bin/sh\nexec node "%s/dist/cli.js" "$@"\n' "$home" >"$bin/jamrelay"
chmod 755 "$bin/jamrelay"
echo "Installed $bin/jamrelay. Next: jamrelay update register --docker"

#!/usr/bin/env node

import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPattern = /^(\d{4})_[a-z0-9][a-z0-9_-]*\.sql$/;

function expectedSchemaVersion() {
  const migrationsDir = path.join(repoRoot, 'db', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.sql'));
  const prefixes = new Set();
  const valid = files.map((file) => {
    const match = migrationPattern.exec(file);
    if (!match) throw new Error(`Invalid migration filename: ${file}`);
    if (prefixes.has(match[1])) throw new Error(`Duplicate migration numeric prefix: ${match[1]}`);
    prefixes.add(match[1]);
    return file;
  });
  if (!valid.length) throw new Error('No database migrations found');
  return valid.sort((a, b) => a.localeCompare(b, 'en')).at(-1);
}

// Target details stay out of the repository: environment or a git-ignored .deploy.env.
const localEnv = path.join(repoRoot, '.deploy.env');
if (fs.existsSync(localEnv)) process.loadEnvFile(localEnv);

const defaults = {
  host: process.env.JAMRELAY_VPS_HOST,

  user: process.env.JAMRELAY_VPS_USER ?? 'ubuntu',

  appPath: process.env.JAMRELAY_VPS_APP_PATH ?? '/srv/jamrelay',

  appEnvFile: process.env.JAMRELAY_VPS_APP_ENV_FILE ?? '/srv/jamrelay/.env',

  tunnelTokenFile: process.env.JAMRELAY_VPS_TUNNEL_TOKEN_FILE ?? '/etc/jamrelay/tunnel-token',

  localBaseUrl: process.env.JAMRELAY_LOCAL_BASE_URL ?? 'http://127.0.0.1:5267',

  publicBaseUrl: process.env.JAMRELAY_PUBLIC_BASE_URL ?? 'https://mcp.jamrelay.com',
};

export function isOperationalHealthPayload(payload, expectedSchemaVersion) {
  let body;
  try {
    body = typeof payload === 'string' ? JSON.parse(payload) : payload;
  } catch {
    return false;
  }

  return (
    body?.status === 'ok' &&
    body?.database?.status === 'ok' &&
    body?.database?.schemaVersion === expectedSchemaVersion
  );
}

function createStamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
}

function parseArgs(argv) {
  const options = {
    ...defaults,

    tag: `deploy-${createStamp()}`,

    skipCheck: false,
    fullCheck: false,
    skipPublicCheck: false,
    allowDirty: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === '--tag' && next) {
      options.tag = next;
      i += 1;
      continue;
    }

    if (arg === '--host' && next) {
      options.host = next;
      i += 1;
      continue;
    }

    if (arg === '--user' && next) {
      options.user = next;
      i += 1;
      continue;
    }

    if (arg === '--app-path' && next) {
      options.appPath = next;
      i += 1;
      continue;
    }

    if (arg === '--app-env-file' && next) {
      options.appEnvFile = next;
      i += 1;
      continue;
    }

    if (arg === '--tunnel-token-file' && next) {
      options.tunnelTokenFile = next;
      i += 1;
      continue;
    }

    if (arg === '--local-base-url' && next) {
      options.localBaseUrl = next.replace(/\/$/, '');

      i += 1;
      continue;
    }

    if (arg === '--public-base-url' && next) {
      options.publicBaseUrl = next.replace(/\/$/, '');

      i += 1;
      continue;
    }

    if (arg === '--skip-check') {
      options.skipCheck = true;
      continue;
    }

    if (arg === '--full-check') {
      options.fullCheck = true;
      continue;
    }

    if (arg === '--skip-public-check') {
      options.skipPublicCheck = true;
      continue;
    }

    if (arg === '--allow-dirty') {
      options.allowDirty = true;
      continue;
    }

    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      console.log(`
Usage:
  npm run deploy:vps -- [options]

Options:
  --tag <tag>
  --host <host>
  --user <user>
  --app-path <path>
  --app-env-file <path>
  --tunnel-token-file <path>
  --local-base-url <url>
  --public-base-url <url>
  --skip-check
  --full-check
  --skip-public-check
  --dry-run
  -h, --help
`);

      process.exit(0);
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(options.tag)) {
    throw new Error('Invalid deployment tag.');
  }

  if (!options.host) throw new Error('Set JAMRELAY_VPS_HOST (or .deploy.env) or pass --host.');

  new URL(options.localBaseUrl);
  new URL(options.publicBaseUrl);

  options.tarballPath = `/home/${options.user}/jamrelay-${options.tag}.tar.gz`;
  options.assetsTarballPath = `/home/${options.user}/jamrelay-assets-${options.tag}.tar.gz`;
  options.assetsManifestPath = `/home/${options.user}/jamrelay-assets-${options.tag}.manifest`;
  options.expectedSchemaVersion = expectedSchemaVersion();

  return options;
}

function runStep(label, command, args, options = {}) {
  console.log(`\n▶ ${label}`);

  const result = spawnSync(command, args, {
    cwd: repoRoot,

    stdio: options.input !== undefined ? ['pipe', 'inherit', 'inherit'] : 'inherit',

    ...options,
  });

  if (result.error) {
    throw new Error(`${label} failed: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}`);
  }

  console.log(`✓ ${label}`);
}

function runNpmStep(label, args) {
  if (process.platform === 'win32') {
    console.log(`\n▶ ${label}`);

    const result = spawnSync(
      process.env.ComSpec ?? 'cmd.exe',
      ['/d', '/s', '/c', `npm ${args.join(' ')}`],
      {
        cwd: repoRoot,
        stdio: 'inherit',
      },
    );

    if (result.error) {
      throw new Error(`${label} failed: ${result.error.message}`);
    }

    if (result.status !== 0) {
      throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}`);
    }

    console.log(`✓ ${label}`);
    return;
  }

  runStep(label, 'npm', args);
}

function assertTools() {
  for (const tool of ['tar', 'scp', 'ssh']) {
    const result = spawnSync(tool, ['--version'], {
      cwd: repoRoot,
      stdio: 'ignore',
    });

    if (result.error) {
      throw new Error(`Missing required tool: ${tool}`);
    }
  }
}

function assertLocalLayout() {
  for (const relative of [
    'package.json',
    'package-lock.json',
    'Dockerfile',
    '.dockerignore',
    'compose.legacy.yml',
    'tsconfig.json',
    'src',
    'db',
    'db/migrations',
    'db/migrations/0001_state_db.sql',
  ]) {
    const target = path.join(repoRoot, relative);

    if (!fs.existsSync(target)) {
      throw new Error(`Missing project path: ${relative}`);
    }
  }
}

function runLocalChecks(options) {
  if (options.skipCheck) {
    return;
  }

  if (options.fullCheck) {
    runNpmStep('Local lint', ['run', 'lint']);

    runNpmStep('Local tests', ['test']);
  }

  runNpmStep('Local build', ['run', 'build']);
}

function buildTarball(tarballPath, allowDirty) {
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (status.status !== 0) throw new Error('git is required to build the deployment archive.');
  if (status.stdout.trim() && !allowDirty)
    throw new Error(
      'Uncommitted changes would not be deployed. Commit them or pass --allow-dirty.',
    );

  if (fs.existsSync(tarballPath)) {
    fs.unlinkSync(tarballPath);
  }

  // The committed tree, not the working copy: line endings and local files cannot leak in.
  runStep('Build deployment tarball', 'git', [
    'archive',
    '--format=tar.gz',
    '-o',
    tarballPath,
    'HEAD',
    '--',
    '.',
    ':(exclude)assets',
    ':(exclude)docs/audit',
    ':(exclude)scripts/deploy.mjs',
  ]);
}

function assetManifest() {
  const root = path.join(repoRoot, 'assets');
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile()) {
        const relative = path.relative(root, absolute).split(path.sep).join('/');
        const hash = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
        files.push([relative, hash]);
      }
    }
  };
  visit(root);
  return new Map(files.sort(([a], [b]) => a.localeCompare(b, 'en')));
}

function shellQuote(value) {
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function readRemoteAssetManifest(remoteTarget, options) {
  const manifestPath = `${options.appPath}/.jamrelay-assets.manifest`;
  const assetsPath = `${options.appPath}/assets`;
  const result = spawnSync(
    'ssh',
    [
      remoteTarget,
      `if [ -f ${shellQuote(manifestPath)} ]; then cat -- ${shellQuote(manifestPath)}; elif [ -d ${shellQuote(assetsPath)} ]; then cd ${shellQuote(assetsPath)} && find . -type f -print0 | xargs -0 -r sha256sum; fi`,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  if (result.status !== 0) return new Map();
  const manifest = new Map();
  for (const line of result.stdout.split(/\r?\n/)) {
    const [hash, ...parts] = line.trim().split(/\s+/);
    if (hash && parts.length) {
      manifest.set(parts.join(' ').replace(/^\.\//, ''), hash);
    }
  }
  return manifest;
}

function prepareAssetSync(remoteTarget, options, localPaths) {
  const local = assetManifest();
  const remote = readRemoteAssetManifest(remoteTarget, options);
  const changed = [...local].filter(([relative, hash]) => remote.get(relative) !== hash);
  const manifestPath = path.resolve(os.tmpdir(), `jamrelay-assets-${options.tag}.manifest`);
  fs.writeFileSync(
    manifestPath,
    [...local].map(([relative, hash]) => `${hash}  ${relative}`).join('\n') + '\n',
    'utf8',
  );

  let patchPath;
  if (changed.length) {
    patchPath = path.resolve(os.tmpdir(), `jamrelay-assets-${options.tag}.tar.gz`);
    const listPath = path.resolve(os.tmpdir(), `jamrelay-assets-${options.tag}.list`);
    fs.writeFileSync(listPath, changed.map(([relative]) => `assets/${relative}`).join('\n') + '\n');
    runStep('Build changed assets archive', 'tar', [
      '-czf',
      patchPath,
      '-C',
      repoRoot,
      '--files-from',
      listPath,
    ]);
    localPaths.push(listPath);
  }

  return {
    localManifestPath: manifestPath,
    localPatchPath: patchPath,
    changed: changed.length > 0,
  };
}

function remoteScript(options) {
  return `set -euo pipefail

app_dir=${JSON.stringify(options.appPath)}
app_env_file=${JSON.stringify(options.appEnvFile)}
token_file=${JSON.stringify(options.tunnelTokenFile)}
tarball_path=${JSON.stringify(options.tarballPath)}
assets_tarball_path=${JSON.stringify(options.assetsTarballPath)}
assets_manifest_path=${JSON.stringify(options.assetsManifestPath)}
assets_changed=${options.assetsChanged ? '1' : '0'}

local_health_url=${JSON.stringify(`${options.localBaseUrl}/health`)}

public_health_url=${JSON.stringify(`${options.publicBaseUrl}/health`)}

skip_public_check=${options.skipPublicCheck ? '1' : '0'}

deploy_tag=${JSON.stringify(options.tag)}
expected_schema_version=${JSON.stringify(options.expectedSchemaVersion)}

project_name="jamrelay"

app_container="jamrelay_app"
tunnel_container="jamrelay_tunnel"

volume_name="jamrelay_data"
network_name="jamrelay_internal"

app_image="jamrelay-app:latest"
rollback_tag="jamrelay-app:rollback-$deploy_tag"

backup_path="/tmp/jamrelay-source-$deploy_tag.tar.gz"
lock_file="/tmp/jamrelay-deploy.lock"
data_backup_dir="/var/backups/jamrelay"

cloudflare_token=""

source_changed=0
source_backup_exists=0

old_app_exists=0
old_app_running=0
app_changed=0
rollback_image_saved=0

old_tunnel_exists=0
old_tunnel_running=0
tunnel_changed=0

deploy_ok=0


compose() {
  sudo env \\
    CLOUDFLARE_TUNNEL_TOKEN="$cloudflare_token" \\
    docker compose \\
      -p "$project_name" \\
      -f "$app_dir/compose.legacy.yml" \\
      "$@"
}


wait_new_release_health() {
  attempts=0

  while [ "$attempts" -lt 120 ]; do
    attempts=$((attempts + 1))

    docker_health="$(
      sudo docker inspect \\
        -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \\
        "$app_container" \\
        2>/dev/null || true
    )"

    if [ "$docker_health" = "healthy" ]; then
      body="$(
        curl \\
          -fsS \\
          --connect-timeout 3 \\
          --max-time 5 \\
          "$local_health_url" \\
          2>/dev/null || true
      )"

      if printf '%s' "$body" |
           grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' &&
         printf '%s' "$body" |
           grep -Eq '"database"[[:space:]]*:[[:space:]]*\{[^}]*"status"[[:space:]]*:[[:space:]]*"ok"' &&
         printf '%s' "$body" |
           grep -Fq '"schemaVersion":"'$expected_schema_version'"'; then

        return 0
      fi
    fi

    sleep 1
  done

  return 1
}


wait_rollback_health() {
  attempts=0

  while [ "$attempts" -lt 120 ]; do
    attempts=$((attempts + 1))

    docker_health="$(
      sudo docker inspect \
        -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \
        "$app_container" \
        2>/dev/null || true
    )"

    if [ "$docker_health" = "healthy" ]; then
      body="$(
        curl \
          -fsS \
          --connect-timeout 3 \
          --max-time 5 \
          "$local_health_url" \
          2>/dev/null || true
      )"

      if printf '%s' "$body" |
           grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' &&
         printf '%s' "$body" |
           grep -Eq '"database"[[:space:]]*:[[:space:]]*\{[^}]*"status"[[:space:]]*:[[:space:]]*"ok"'; then
        return 0
      fi
    fi

    sleep 1
  done

  return 1
}


wait_public_health() {
  attempts=0

  while [ "$attempts" -lt 60 ]; do
    attempts=$((attempts + 1))

    body="$(
      curl \\
        -fsS \\
        --connect-timeout 5 \\
        --max-time 10 \\
        "$public_health_url" \\
        2>/dev/null || true
    )"

    if printf '%s' "$body" |
         grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' &&
       printf '%s' "$body" |
         grep -Eq '"database"[[:space:]]*:[[:space:]]*\{[^}]*"status"[[:space:]]*:[[:space:]]*"ok"'; then

      return 0
    fi

    sleep 1
  done

  return 1
}


restore_source() {
  if [ "$source_changed" -ne 1 ]; then
    return 0
  fi

  echo "Restoring previous JamRelay source..." >&2

  sudo find "$app_dir" \\
    -mindepth 1 \\
    -maxdepth 1 \\
    ! -name '.env' \\
    ! -name 'assets' \\
    -exec rm -rf -- {} +

  if [ "$source_backup_exists" -eq 1 ]; then
    sudo tar \\
      -xzf "$backup_path" \\
      -C "$app_dir"
  fi

  source_changed=0
}


rollback_app() {
  if [ "$app_changed" -ne 1 ]; then
    return 0
  fi

  echo "Rolling back jamrelay_app..." >&2

  if [ "$old_app_exists" -eq 1 ] &&
     [ "$rollback_image_saved" -eq 1 ]; then

    sudo docker tag \\
      "$rollback_tag" \\
      "$app_image"

    compose up \\
      -d \\
      --no-build \\
      --no-deps \\
      --force-recreate \\
      app || {
        echo "ERROR: app rollback failed." >&2
        return 1
      }

    if ! wait_rollback_health; then
      echo "ERROR: rolled back app did not become healthy." >&2
      sudo docker logs \\
        --tail=100 \\
        "$app_container" \\
        >&2 || true
      return 1
    fi

    if [ "$old_app_running" -ne 1 ]; then
      compose stop app >/dev/null 2>&1 || true
    fi

    echo "jamrelay_app rollback OK." >&2
    return 0
  fi

  sudo docker rm \\
    -f "$app_container" \\
    >/dev/null 2>&1 || true

  return 0
}


rollback_tunnel() {
  if [ "$tunnel_changed" -ne 1 ]; then
    return 0
  fi

  echo "Rolling back jamrelay_tunnel..." >&2

  if [ "$old_tunnel_exists" -eq 1 ]; then
    compose up \\
      -d \\
      --no-deps \\
      --force-recreate \\
      tunnel || {
        echo "ERROR: tunnel rollback failed." >&2
        return 1
      }

    if [ "$old_tunnel_running" -ne 1 ]; then
      compose stop tunnel >/dev/null 2>&1 || true
    fi

    return 0
  fi

  sudo docker rm \\
    -f "$tunnel_container" \\
    >/dev/null 2>&1 || true
}


rollback() {
  echo "Deploy failed. Rolling back..." >&2

  restore_source || true

  rollback_app || true

  rollback_tunnel || true
}


cleanup() {
  status=$?

  trap - EXIT

  if [ "$status" -ne 0 ] &&
     [ "$deploy_ok" -ne 1 ]; then

    rollback || true
  fi

  rm -f "$tarball_path" \\
    >/dev/null 2>&1 || true

  rm -f "$assets_tarball_path" "$assets_manifest_path" \\
    >/dev/null 2>&1 || true

  sudo rm -f "$backup_path" \\
    >/dev/null 2>&1 || true

  rm -f "$lock_file" \\
    >/dev/null 2>&1 || true

  exit "$status"
}


trap cleanup EXIT


  for command in \\
  docker \\
  curl \\
  tar \\
  grep \\
  sort \\
  tr \\
  stat \\
  flock; do

  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Missing VPS tool: $command" >&2
    exit 1
  fi
done


exec 9>"$lock_file"

if ! flock -n 9; then
  echo "Another JamRelay deploy is already running." >&2
  exit 1
fi


if [ ! -f "$tarball_path" ]; then
  echo "Deployment tarball missing: $tarball_path" >&2
  exit 1
fi


if [ ! -d "$app_dir" ]; then
  echo "JamRelay directory missing: $app_dir" >&2
  exit 1
fi


if [ ! -f "$app_env_file" ]; then
  echo "App env missing: $app_env_file" >&2
  exit 1
fi


if ! sudo test -s "$token_file"; then
  echo "Tunnel token file missing or empty: $token_file" >&2
  exit 1
fi


token_mode="$(
  sudo stat \\
    -c '%U:%G %a' \\
    "$token_file"
)"


if [ "$token_mode" != "root:root 600" ]; then
  echo "Tunnel token file must be root:root 600." >&2
  exit 1
fi


if ! sudo grep -Eq \\
  '^PORT=5267$' \\
  "$app_env_file"; then

  echo "PORT=5267 missing from app env." >&2
  exit 1
fi


cloudflare_token="$(
  sudo cat "$token_file"
)"


if [ -z "$cloudflare_token" ]; then
  echo "Cloudflare tunnel token is empty." >&2
  exit 1
fi


sudo docker info >/dev/null
sudo docker compose version >/dev/null


if ! sudo docker volume inspect \\
  "$volume_name" \\
  >/dev/null 2>&1; then

  echo "Required volume missing: $volume_name" >&2
  exit 1
fi


if ! sudo docker network inspect \\
  "$network_name" \\
  >/dev/null 2>&1; then

  echo "Required network missing: $network_name" >&2
  exit 1
fi


if sudo docker inspect \\
  "$app_container" \\
  >/dev/null 2>&1; then

  old_app_exists=1

  app_state="$(
    sudo docker inspect \\
      -f '{{.State.Status}}' \\
      "$app_container"
  )"

  if [ "$app_state" = "running" ]; then
    old_app_running=1
  fi

  old_image_id="$(
    sudo docker inspect \\
      -f '{{.Image}}' \\
      "$app_container"
  )"

  sudo docker tag \\
    "$old_image_id" \\
    "$rollback_tag"

  rollback_image_saved=1
fi


if sudo docker inspect \\
  "$tunnel_container" \\
  >/dev/null 2>&1; then

  old_tunnel_exists=1

  tunnel_state="$(
    sudo docker inspect \\
      -f '{{.State.Status}}' \\
      "$tunnel_container"
  )"

  if [ "$tunnel_state" = "running" ]; then
    old_tunnel_running=1
  fi
fi


if [ -n "$(
  sudo find "$app_dir" \\
    -mindepth 1 \\
    -maxdepth 1 \\
    ! -name '.env' \\
    ! -name 'assets' \\
    -print -quit
)" ]; then

  sudo tar \\
    --exclude='./.env' \\
    --exclude='./assets' \\
    --exclude='./assets/**' \\
    -czf "$backup_path" \\
    -C "$app_dir" \\
    .

  sudo chmod 600 "$backup_path"

  source_backup_exists=1
fi


echo "Installing new JamRelay source..."

source_changed=1


sudo find "$app_dir" \\
  -mindepth 1 \\
  -maxdepth 1 \\
  ! -name '.env' \\
  ! -name 'assets' \\
  -exec rm -rf -- {} +


sudo tar \\
  -xzf "$tarball_path" \\
  -C "$app_dir"


if [ "$assets_changed" -eq 1 ]; then
  sudo tar \\
    -xzf "$assets_tarball_path" \\
    -C "$app_dir"

  sudo install \\
    -m 0644 \\
    "$assets_manifest_path" \\
    "$app_dir/.jamrelay-assets.manifest"

  while IFS= read -r -d '' asset_file; do
    relative="\${asset_file#"$app_dir/assets/"}"
    if ! grep -Fq "  $relative" "$assets_manifest_path"; then
      sudo rm -f -- "$asset_file"
    fi
  done < <(sudo find "$app_dir/assets" -type f -print0 2>/dev/null || true)
fi


if [ ! -f "$app_dir/compose.legacy.yml" ]; then
  echo "compose.legacy.yml missing after extraction." >&2
  exit 1
fi


echo "Validating Compose..."


services="$(
  compose config --services |
    sort |
    tr '\\n' ' '
)"


if [ "$services" != "app tunnel " ]; then
  echo "Compose must contain exactly: app tunnel" >&2
  exit 1
fi


volumes="$(
  compose config --volumes |
    sort |
    tr '\\n' ' '
)"


if [ "$volumes" != "jamrelay_data " ]; then
  echo "Compose must contain exactly jamrelay_data." >&2
  exit 1
fi


networks="$(
  compose config --networks |
    sort |
    tr '\\n' ' '
)"


if [ "$networks" != "jamrelay_internal " ]; then
  echo "Compose must contain exactly jamrelay_internal." >&2
  exit 1
fi


echo "Building JamRelay..."

compose build app


echo "Replacing jamrelay_app..."

# Data backup taken with the server stopped, so SQLite and the token stores are consistent.
if [ "$old_app_exists" -eq 1 ]; then
  compose stop app
  app_changed=1
  sudo mkdir -p "$data_backup_dir"
  sudo chmod 700 "$data_backup_dir"
  sudo docker run --rm --user 0 --entrypoint tar \\
    -v "$volume_name:/data:ro" -v "$data_backup_dir:/backup" \\
    "$rollback_tag" -czf "/backup/data-$deploy_tag.tar.gz" -C /data .
  echo "Data backup: $data_backup_dir/data-$deploy_tag.tar.gz"
fi

app_changed=1


compose up \\
  -d \\
  --no-deps \\
  --force-recreate \\
  app


if ! wait_new_release_health; then
  echo "New JamRelay app failed health check." >&2

  sudo docker logs \\
    --tail=100 \\
    "$app_container" \\
    >&2 || true

  exit 1
fi


echo "jamrelay_app healthy."


echo "Replacing jamrelay_tunnel..."

tunnel_changed=1


compose up \\
  -d \\
  --no-deps \\
  --force-recreate \\
  tunnel


tunnel_running=0


for attempt in $(seq 1 30); do
  state="$(
    sudo docker inspect \\
      -f '{{.State.Status}}' \\
      "$tunnel_container" \\
      2>/dev/null || true
  )"

  if [ "$state" = "running" ]; then
    tunnel_running=1
    break
  fi

  sleep 1
done


if [ "$tunnel_running" -ne 1 ]; then
  echo "jamrelay_tunnel failed to start." >&2

  sudo docker logs \\
    --tail=100 \\
    "$tunnel_container" \\
    >&2 || true

  exit 1
fi


echo "jamrelay_tunnel running."


if [ "$skip_public_check" -ne 1 ]; then
  echo "Checking public JamRelay health..."

  if ! wait_public_health; then
    echo "Public JamRelay health failed: $public_health_url" >&2

    sudo docker logs \\
      --tail=100 \\
      "$tunnel_container" \\
      >&2 || true

    exit 1
  fi

  echo "Public JamRelay health OK."
fi


deploy_ok=1

source_changed=0
app_changed=0
tunnel_changed=0


echo "JamRelay deploy completed successfully."
`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  assertTools();
  assertLocalLayout();

  const remoteTarget = `${options.user}@${options.host}`;

  const localTarballPath = path.resolve(os.tmpdir(), `jamrelay-${options.tag}.tar.gz`);
  const localTemporaryPaths = [localTarballPath];

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: 'dry-run',

          target: remoteTarget,

          appPath: options.appPath,

          appEnvFile: options.appEnvFile,

          tunnelTokenFile: options.tunnelTokenFile,

          remoteTarball: options.tarballPath,

          localHealth: `${options.localBaseUrl}/health`,

          publicHealth: `${options.publicBaseUrl}/health`,
        },

        null,
        2,
      ),
    );

    return;
  }

  try {
    runLocalChecks(options);

    buildTarball(localTarballPath, options.allowDirty);

    const assets = prepareAssetSync(remoteTarget, options, localTemporaryPaths);
    options.assetsChanged = assets.changed;
    localTemporaryPaths.push(assets.localManifestPath);

    runStep('Upload project', 'scp', [localTarballPath, `${remoteTarget}:${options.tarballPath}`]);

    runStep('Upload assets manifest', 'scp', [
      assets.localManifestPath,
      `${remoteTarget}:${options.assetsManifestPath}`,
    ]);
    if (assets.localPatchPath) {
      localTemporaryPaths.push(assets.localPatchPath);
      runStep('Upload changed assets', 'scp', [
        assets.localPatchPath,
        `${remoteTarget}:${options.assetsTarballPath}`,
      ]);
    } else {
      console.log('\n✓ Assets unchanged');
    }

    runStep('Deploy on VPS', 'ssh', [remoteTarget, 'bash', '-s'], {
      input: remoteScript(options),
    });

    console.log(`\n✓ JamRelay deployed: ${options.tag}`);
  } finally {
    for (const temporaryPath of localTemporaryPaths) {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    }
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((error) => {
    console.error(`\n✗ Deploy failed: ${error.message}`);

    process.exit(1);
  });
}

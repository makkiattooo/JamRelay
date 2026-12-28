#!/usr/bin/env node
// Stand-in for dist/cli.js: records calls, keeps settings and runs a small server.
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';

const args = process.argv.slice(2);
const config = process.env.JAMRELAY_CONFIG_PATH;
const settings = existsSync(config) ? parseEnv(readFileSync(config, 'utf8')) : {};
const data =
  settings.JAMRELAY_DATA_DIR ??
  (process.platform === 'linux'
    ? join(process.env.HOME, '.local/share/jamrelay')
    : join(dirname(config ?? '.'), 'data'));
const pidFile = join(data, 'jamrelay.pid');
const port = settings.PORT ?? process.env.PORT;
const health = () =>
  fetch(`http://127.0.0.1:${port}/health`).then(
    (r) => r.json(),
    () => undefined,
  );
if (args[0] !== '--version' && args[0] !== 'serve')
  appendFileSync(join(process.env.TMPDIR ?? process.env.TEMP, 'calls.txt'), `${args.join(' ')}\n`);

async function stop() {
  if (!existsSync(pidFile)) return;
  try {
    process.kill(Number(readFileSync(pidFile, 'utf8')));
  } catch {}
  rmSync(pidFile);
  while (await health()) await new Promise((resolve) => setTimeout(resolve, 50));
}

if (args[0] === '--version') console.log('@VERSION@');
else if (args[0] === 'completion') console.log(`# completion ${args[1]}`);
else if (args[0] === 'setup') {
  mkdirSync(data, { recursive: true });
  mkdirSync(dirname(config), { recursive: true });
  writeFileSync(
    config,
    `TOKEN_ENCRYPTION_KEY="secret-key"\nPORT="${process.env.PORT}"\nJAMRELAY_DATA_DIR="${data}"\n`,
  );
  writeFileSync(join(data, 'jamrelay.db'), 'listening history');
  writeFileSync(join(data, 'provider-credentials.json'), 'credentials');
} else if (args[0] === 'serve')
  createServer((_, response) =>
    response.end(JSON.stringify({ status: 'ok', version: '@VERSION@' })),
  ).listen(port, '127.0.0.1');
else if (args[0] === 'restart') {
  await stop();
  const child = spawn(process.execPath, [process.argv[1], 'serve'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  writeFileSync(pidFile, String(child.pid));
  while (!(await health())) await new Promise((resolve) => setTimeout(resolve, 50));
} else if (args[0] === 'stop') await stop();

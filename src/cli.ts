#!/usr/bin/env node
import { manageCliWarnings } from './runtime/warnings.js';
import { existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from './version.js';
import { translator, currentLanguage, knownMessage, errorLanguage } from './cli/i18n/index.js';
import {
  effectiveSettings,
  isInstallationConfigured,
  loadInstallation,
  lockInstallation,
  readSettings,
  saveSettings,
} from './runtime/installation.js';
import { badFlag, findCommand, suggest, withoutFlagValues, type Command } from './cli/commands.js';
import { completion, help } from './cli/help.js';
import { CancelledError, isInteractive, setOutputOptions } from './cli/ui/term.js';
import { fail, info, ok } from './cli/output.js';
import { isContainer } from './cli/browser.js';
import { attach } from './host/compose.js';

export const cliHelp = (topic: string[] = []) => help(currentLanguage(), topic);

function watchConfigurationRequests(configPath: string) {
  const dataPath = process.env.JAMRELAY_DATA_DIR ?? '/data';
  const requestPath = `${dataPath}/.jamrelay-reconfigure-request.json`;
  let processing = false;
  let restarting = false;
  let changed: string[] = [];
  const timer = setInterval(async () => {
    if (processing || !existsSync(requestPath)) return;
    processing = true;
    let request: { id?: string; config?: string; settings?: Record<string, string> } | undefined;
    try {
      const parsed = JSON.parse(readFileSync(requestPath, 'utf8')) as {
        id?: string;
        config?: string;
        settings?: Record<string, string>;
      };
      request = parsed;
      if (
        !parsed.id ||
        parsed.config !== configPath ||
        !parsed.settings ||
        typeof parsed.settings !== 'object'
      )
        throw new Error('Invalid configuration request.');
      const settings = { ...readSettings(configPath), ...parsed.settings };
      // Validate with the same schema used by setup before replacing the live file.
      const { validateSettings } = await import('./runtime/setup.js');
      // Values the environment provides are part of the configuration, not of the file.
      validateSettings(effectiveSettings(settings));
      saveSettings(configPath, settings);
      unlinkSync(requestPath);
      writeFileSync(
        `${dataPath}/.jamrelay-reconfigure-${parsed.id}.json`,
        JSON.stringify({ id: parsed.id, ok: true }),
        { mode: 0o600 },
      );
      clearInterval(timer);
      restarting = true;
      changed = Object.keys(parsed.settings);
      // The command that asked (often `docker compose exec` into this container) has to read
      // the answer before the restart takes it down.
      setTimeout(() => process.kill(process.pid, 'SIGTERM'), 2000);
    } catch (error) {
      try {
        if (request?.id) {
          unlinkSync(requestPath);
          writeFileSync(
            `${dataPath}/.jamrelay-reconfigure-${request.id}.json`,
            JSON.stringify({
              id: request.id,
              ok: false,
              message: error instanceof Error ? error.message : String(error),
            }),
            { mode: 0o600 },
          );
        }
      } catch {
        // Leave the running server untouched if request recovery also fails.
      }
      processing = false;
    }
  }, 500);
  timer.unref();
  return {
    stop: () => clearInterval(timer),
    isRestarting: () => restarting,
    changed: () => changed,
  };
}
/**
 * Commands that install or undo a release. They show the changes before asking and their
 * progress afterwards.
 */
const isInstall = ([command, option = '']: string[]) =>
  command === 'rollback' ||
  (command === 'update' && !['check', 'channel', '--refresh', '--offline'].includes(option));

export async function runCli(args: string[]) {
  const has = (flag: string) => args.includes(flag);
  setOutputOptions({
    json: has('--json'),
    quiet: has('--quiet'),
    verbose: has('--verbose'),
    debug: has('--debug'),
    yes: has('--yes'),
    noColor: has('--no-color'),
  });
  // `--quiet` leaves only errors; JSON output is the result itself and stays.
  const originalLog = console.log;
  if (has('--quiet') && !has('--json')) console.log = () => {};
  const restoreWarnings = manageCliWarnings(isInteractive() && !has('--debug'));
  try {
    return await dispatchCli(
      args.filter((arg) => !['--quiet', '--no-color', '--debug', '--verbose'].includes(arg)),
    );
  } catch (error) {
    return report(error, args);
  } finally {
    console.log = originalLog;
    restoreWarnings();
  }
}

/** Every failure says what happened and what to do; only safe messages are repeated. */
function report(error: unknown, args: string[]) {
  const json = args.includes('--json');
  const say = (message: string, code: number, id: string) => {
    if (json) console.log(JSON.stringify({ error: id, message }));
    else if (code === 130) console.error(knownMessage(message));
    else fail(message);
    if (args.includes('--debug') && error instanceof Error) console.error(error.stack);
    return code;
  };
  if (error instanceof CancelledError || (error as Error)?.message === 'Setup cancelled.')
    return say(
      json ? 'Cancelled. Nothing else was changed.' : 'Cancelled. Nothing else was changed.',
      130,
      'CANCELLED',
    );
  const language = json ? 'en' : errorLanguage(error);
  const t = translator(language);
  if (error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues))
    return say(
      t(
        'Invalid configuration fields: {0}. Run jamrelay config to correct them.',
        error.issues.map((issue: any) => issue.path.join('.')).join(', '),
      ),
      1,
      'INVALID_CONFIGURATION',
    );
  if ((error as Error)?.name === 'UpdateError')
    return say(
      json ? (error as Error).message : knownMessage((error as Error).message),
      1,
      (error as { code?: string }).code ?? 'FAILED',
    );
  // Never print validator input, env values, provider responses or stacks.
  const safe =
    error instanceof Error &&
    /^(JamRelay is running|JamRelay has not been set up|JamRelay setup is incomplete|Finish JamRelay setup|Setup did not save|Interactive setup requires|Run jamrelay setup|Existing encrypted credentials|Configured port |Remote access requires|Public URL must|Owner secret must|Encryption key must|Runtime |Choose local|Unknown provider|Configuration values|JamRelay (did not|restarted|a redémarré|a redemarre|nie |uruchomił)|Settings were saved|No response from the server|The server stopped responding|Ustawienia zapisano|Serwer |Der Server|Keine Antwort vom Server|Einstellungen gespeichert|JamRelay wurde|JamRelay hat|JamRelay a |JamRelay n’a pas|Aucune réponse du serveur|Le serveur|Paramètres enregistrés|El servidor|Ajustes guardados)/.test(
      error.message,
    );
  return say(
    safe
      ? knownMessage((error as Error).message, language)
      : t(
          'JamRelay failed. Check configuration, provider fields and local file permissions; run jamrelay doctor.',
        ),
    1,
    'FAILED',
  );
}

function usage(topic: string[], message: string) {
  fail(message);
  console.error(cliHelp(topic));
  return 2;
}

async function dispatchCli(args: string[]): Promise<number> {
  const words = args.filter((arg) => !arg.startsWith('-'));
  if (args[0] === '--version' || args[0] === '-v') {
    console.log(APP_VERSION);
    return 0;
  }
  if (!args.length || words[0] === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log(cliHelp(words[0] === 'help' ? words.slice(1) : words));
    return 0;
  }
  const found = findCommand(args);
  if (!found) {
    const t = translator(currentLanguage());
    // `jamrelay jobs` alone: show what the group offers.
    if (words.length === 1 && cliHelp(words).startsWith('  jamrelay ')) {
      console.error(cliHelp(words));
      return 2;
    }
    const near = words[0] && suggest(words.slice(0, 2).join(' '));
    fail(
      t(
        'Unknown command: {0}. Run jamrelay --help to see available commands.',
        words[0] ?? args[0],
      ) + (near ? ` (jamrelay ${near}?)` : ''),
    );
    return 2;
  }
  const { command } = found;
  const flag = badFlag(command, args);
  if (flag) return usage(command.name.split(' '), `Unknown or incomplete option: ${flag}`);
  const operands = findCommand(withoutFlagValues(command, args))!.operands;

  const [major, minor] = process.versions.node.split('.').map(Number) as [number, number];
  if (major < 22 || (major === 22 && minor < 13)) {
    fail(knownMessage('Node.js >=22.13.0 is required.'));
    return 1;
  }

  if (command.name === 'completion') {
    const script = completion(operands[0] ?? '');
    if (!script) return usage(['completion'], 'Choose a shell: bash, zsh, fish or powershell.');
    console.log(script);
    return 0;
  }
  const { isHost } = await import('./host/compose.js');
  if (isHost()) return (await import('./host/router.js')).runOnHost(command, args, operands);
  return runLocal(command, args, operands);
}

/** The command runs against the files of this installation (also inside the container). */
export async function runLocal(command: Command, args: string[], operands: string[]) {
  const json = args.includes('--json');
  const name = command.name;

  // `update check` and `update channel` stay informational; everything else installs.
  if (isInstall(args))
    return (await import('./update/cli.js')).runUpdateCommand(args[0]!, args.slice(1));
  if (
    [
      'info',
      'update',
      'update check',
      'update channel',
      'changelog',
      'notices',
      'notifications',
    ].includes(name)
  ) {
    const information = await import('./cli/information.js');
    const code = await information.runInformation(args.filter((arg) => arg !== '--yes'));
    if (code === 0) await information.passiveHint(args);
    return code;
  }
  if (name === 'version') {
    console.log(json ? JSON.stringify({ version: APP_VERSION }) : APP_VERSION);
    return 0;
  }
  if (name === 'owner password') {
    await (await import('./runtime/setup.js')).setOwnerPassword();
    return 0;
  }
  if (name === 'setup' || name === 'config' || name === 'config edit') {
    if (operands.length) return usage(name.split(' '), `Unexpected argument: ${operands[0]}`);
    return runSetup(name !== 'setup', args.includes('--yes'));
  }
  if (name === 'onboard') {
    await (await import('./cli/guided.js')).onboard();
    return 0;
  }
  if (name === 'connectivity') {
    const connectivity = await import('./cli/connectivity.js');
    if (json) return connectivity.showConnectivityStatus(true);
    if (!isInteractive()) return connectivity.showConnectivityStatus(false);
    await connectivity.configureConnectivity();
    return 0;
  }
  if (name === 'connect provider' || name === 'connect client') {
    const kind = name.split(' ')[1] as 'provider' | 'client';
    if (operands.length !== 1)
      return usage(name.split(' '), knownMessage('connect provider|client NAME'));
    const verify = args.includes('--verify');
    const verified = await (
      await import('./cli/guided.js')
    ).guidedConnect(kind, operands[0]!.toLowerCase(), verify);
    return verify && verified !== true ? 1 : 0;
  }

  const paths = loadInstallation();
  if (name === 'doctor') {
    const code = await (await import('./runtime/doctor.js')).doctor(args.includes('--fix'), json);
    if (code === 0) await (await import('./cli/information.js')).passiveHint(args);
    return code;
  }
  if (name === 'start') return startForeground(paths.config, args);
  if (name === 'stop' || name === 'restart' || name === 'logs')
    return (await import('./host/local.js')).localService(name, args);
  if (name === 'health') return (await import('./runtime/doctor.js')).health();
  const code = await (
    await import('./operator.js')
  ).runOperator(args.filter((arg) => arg !== '--quiet'));
  if (name === 'status' && code === 0)
    await (await import('./cli/information.js')).passiveHint(args);
  return code;
}

async function runSetup(reconfigure: boolean, yes: boolean) {
  const t = translator(currentLanguage());
  const configured = await (await import('./runtime/setup.js')).setup(yes, reconfigure);
  if (configured === null) return 0;
  if (configured === false) {
    info(
      t(
        'To finish Docker Compose setup, from the directory containing compose.yml run: docker compose run --rm -it jamrelay setup',
      ),
    );
    return 0;
  }
  const canStartHere =
    !reconfigure &&
    !yes &&
    process.env.JAMRELAY_NO_START !== '1' &&
    configured === undefined &&
    process.env.JAMRELAY_INSTALL_MODE !== 'docker' &&
    !(await import('./cli/browser.js')).isContainer() &&
    isInteractive();
  if (canStartHere) {
    const { promptConfirm } = await import('./cli/tui.js');
    if (await promptConfirm(t('Start JamRelay now in the background?'), t('yes'), t('no'), true)) {
      const { startInBackground, readBackgroundLogTail } = await import('./runtime/background.js');
      // A data directory chosen in the wizard also holds the log and the process number.
      loadInstallation();
      const started = await startInBackground();
      const details = `${t('Process ID')}: ${started.pid ?? '?'}\n${t('Log file')}: ${started.log}`;
      if (!started.healthy) {
        fail(`${t('JamRelay did not start. Check the log file below.')}\n${details}`);
        console.error(readBackgroundLogTail(started.log));
        return 1;
      }
      ok(t('JamRelay is running in the background.'));
      info(`${details}\n\n${t('Stop it with: jamrelay stop')}`);
      return 0;
    }
  }
  // The Docker host command and the installer start the server themselves and report it.
  if (process.env.JAMRELAY_INSTALL_MODE === 'docker' || process.env.JAMRELAY_INSTALLER === '1')
    return 0;
  ok(
    t(
      'Setup is complete. Run jamrelay start to launch the server, then jamrelay onboard to configure network access and open the management menu.',
    ),
  );
  return 0;
}

async function startForeground(config: string, args: string[]) {
  let paths = { config };
  if (!isInstallationConfigured(paths.config)) {
    if (!isInteractive() || process.env.JAMRELAY_INSTALL_MODE === 'docker')
      throw new Error(
        'JamRelay has not been set up. Run `jamrelay setup` first (Docker Compose: `docker compose run --rm -it jamrelay setup`).',
      );
    const configured = await (await import('./runtime/setup.js')).setup();
    if (configured !== undefined)
      throw new Error(
        'Finish JamRelay setup before starting the server. For Docker Compose, run `docker compose run --rm -it jamrelay setup`.',
      );
    paths = loadInstallation();
    if (!isInstallationConfigured(paths.config))
      throw new Error('Setup did not save the required server security settings.');
  }
  // A killed server leaves its lock for up to 30 s; a live one keeps refreshing it.
  const unlock = await lockInstallation(paths.config, process.stdin.isTTY ? 0 : 40_000);
  process.once('exit', unlock);
  try {
    if (isInteractive() && !args.includes('--yes'))
      console.error(knownMessage('Starting JamRelay. Logs follow; press Ctrl+C to stop.'));
    await (await import('./index.js')).startServer();
    const watcher = watchConfigurationRequests(paths.config);
    // In Docker the restart policy starts the server again; elsewhere nothing would.
    if (process.env.JAMRELAY_INSTALL_MODE !== 'docker' && !isContainer())
      process.once('beforeExit', async () => {
        if (!watcher.isRestarting()) return;
        process.off('exit', unlock);
        unlock();
        // The new process must read the changed values from the file, not inherit the old ones.
        for (const key of watcher.changed()) delete process.env[key];
        // ponytail: one parent process stays per restart; a service manager avoids the chain.
        process.exitCode = await attach(process.execPath, [process.argv[1]!, 'start', '--yes']);
      });
  } catch (error) {
    unlock();
    throw error;
  }
  return 0;
}

// This module is the executable; no server is imported until `start` is selected.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))
  // Not a top-level await: the host router imports this module back, which would deadlock.
  void runCli(process.argv.slice(2)).then((code) => (process.exitCode = code));

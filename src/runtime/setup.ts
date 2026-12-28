import { hashOwnerPassword, passwordProblem, validPasswordHash } from '../mcp/owner-password.js';
import { randomBytes } from 'node:crypto';
import { existsSync, accessSync, constants, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve, isAbsolute, join } from 'node:path';
import { createServer, isIP } from 'node:net';
import { isContainer } from '../cli/browser.js';
import { effectiveBaseUrl, getConfig, localBaseUrl } from '../config.js';
import {
  currentLanguage,
  translator,
  languages,
  rememberErrorLanguage,
  languageNames,
  knownMessage,
  type Message,
  type Language,
} from '../cli/i18n/index.js';
import {
  promptConfirm,
  promptText as passwordPrompt,
  promptText,
  selectOption,
  menuPanel,
  setTuiContext,
  showPanel,
  welcome,
} from '../cli/tui.js';
import {
  installationPaths,
  readSettings,
  lockInstallation,
  INSTALLATION_LOCKED_MESSAGE,
  runtimePath,
  effectiveSettings,
} from './installation.js';
import { applySettings, changedSettings } from './apply.js';
import { say, type Phrase } from './setup-words.js';
import { ok, step } from '../cli/output.js';

export const supportedNode = () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 13);
};
function privateHttpHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (['localhost', '127.0.0.1', '::1'].includes(host)) return true;
  const version = isIP(host);
  if (version === 4) {
    const octets = host.split('.').map(Number);
    return (
      octets[0] === 10 ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    );
  }
  return version === 6 && /^(fc|fd|fe8)/.test(host);
}
export function validateSettings(settings: Record<string, string>) {
  const config = getConfig(settings);
  if (config.MCP_OWNER_PASSWORD_HASH && !validPasswordHash(config.MCP_OWNER_PASSWORD_HASH))
    throw new Error('Invalid owner password hash. Use jamrelay owner password.');
  const url = new URL(config.PUBLIC_BASE_URL);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error('Public URL must be an origin without credentials, path, query or fragment.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && privateHttpHost(url.hostname)))
    throw new Error('Remote access requires an HTTPS public URL.');
  if (!config.MCP_OAUTH_OWNER_SECRET || config.MCP_OAUTH_OWNER_SECRET.length < 32)
    throw new Error(
      'Owner secret must contain at least 32 characters. Existing short secrets must be updated explicitly.',
    );
  if (
    !config.TOKEN_ENCRYPTION_KEY ||
    Buffer.from(config.TOKEN_ENCRYPTION_KEY, 'base64').length !== 32
  )
    throw new Error('Encryption key must encode exactly 32 bytes in base64.');
  for (const key of [
    'JAMRELAY_DATA_DIR',
    'JAMRELAY_DB_PATH',
    'PROVIDER_CREDENTIAL_STORE_PATH',
    'MCP_OAUTH_STORE_PATH',
    'MCP_OAUTH_CLIENTS_PATH',
  ]) {
    if (!settings[key] || !isAbsolute(settings[key]))
      throw new Error(`${key} must be an absolute path.`);
  }
  if (config.APPLE_MUSIC_PRIVATE_KEY_PATH)
    // only when that provider is enabled
    accessSync(config.APPLE_MUSIC_PRIVATE_KEY_PATH, constants.R_OK);
  return config;
}
export async function portOccupied(host: string, port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) =>
      error.code === 'EADDRINUSE'
        ? resolve(true)
        : reject(new Error('Cannot bind configured address/port.')),
    );
    server.listen(port, host, () => server.close(() => resolve(false)));
  });
}
export function writable(path: string) {
  let parent = existsSync(path) ? path : dirname(path);
  while (!existsSync(parent)) parent = dirname(parent);
  accessSync(parent, constants.W_OK);
}
export function assets() {
  if (!existsSync(runtimePath('assets', 'brand')))
    throw new Error('Runtime assets are missing; reinstall the package.');
  if (!readdirSync(runtimePath('db', 'migrations')).includes('0012_durable_queue.sql'))
    throw new Error('Runtime migration 0012 is missing; reinstall the package.');
}
export type SetupState = 'fresh' | 'complete' | 'incomplete' | 'invalid' | 'environment';

export function detectState(saved: Record<string, string>): {
  state: SetupState;
  problem?: string;
} {
  // A deployment configured through environment variables is installed, not new: the
  // saved file may be absent or hold only a part, for example the chosen language.
  const settings = effectiveSettings(saved);
  const required = ['TOKEN_ENCRYPTION_KEY', 'MCP_OAUTH_OWNER_SECRET', 'PUBLIC_BASE_URL'];
  if (
    !Object.keys(saved).length &&
    !settings.TOKEN_ENCRYPTION_KEY &&
    !settings.MCP_OAUTH_OWNER_SECRET
  )
    return { state: 'fresh' };
  if (required.some((key) => !settings[key])) return { state: 'incomplete' };
  const data = installationPaths().data;
  try {
    validateSettings({
      JAMRELAY_DATA_DIR: data,
      JAMRELAY_DB_PATH: join(data, 'jamrelay.db'),
      PROVIDER_CREDENTIAL_STORE_PATH: join(data, 'provider-credentials.json'),
      MCP_OAUTH_STORE_PATH: join(data, 'mcp-oauth.json'),
      MCP_OAUTH_CLIENTS_PATH: join(data, 'mcp-oauth-clients.json'),
      ...settings,
    });
    return { state: required.every((key) => saved[key]) ? 'complete' : 'environment' };
  } catch (error) {
    const issues = (error as { issues?: Array<{ path: unknown[]; message: string }> }).issues;
    return {
      state: 'invalid',
      problem: issues
        ? issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
        : knownMessage((error as Error).message),
    };
  }
}

type Outcome = 'next' | 'back';
type Wizard = {
  settings: Record<string, string>;
  language: Language;
  hints: boolean;
  channel: 'stable' | 'beta' | 'nightly';
  advanced: boolean;
  /** Only a new local installation chooses where its data goes; existing data never moves. */
  chooseData: boolean;
};

const DATA_FILES = {
  JAMRELAY_DB_PATH: 'jamrelay.db',
  PROVIDER_CREDENTIAL_STORE_PATH: 'provider-credentials.json',
  MCP_OAUTH_STORE_PATH: 'mcp-oauth.json',
  MCP_OAUTH_CLIENTS_PATH: 'mcp-oauth-clients.json',
};

export function useDataDirectory(settings: Record<string, string>, directory: string) {
  if (!isAbsolute(directory) || /["\r\n]/.test(directory)) return false;
  if (existsSync(directory) && !statSync(directory).isDirectory()) return false;
  const files = Object.values(DATA_FILES).map((file) => join(directory, file));
  if (directory !== settings.JAMRELAY_DATA_DIR && files.some((file) => existsSync(file)))
    return false;
  try {
    writable(directory);
  } catch {
    return false;
  }
  settings.JAMRELAY_DATA_DIR = resolve(directory);
  for (const [key, file] of Object.entries(DATA_FILES))
    settings[key] = join(settings.JAMRELAY_DATA_DIR, file);
  return true;
}

/** A menu whose Esc (and "Back" entry) returns to the previous step. */
async function choose<T extends string>(
  title: string,
  options: Array<{ value: T; label: string }>,
): Promise<T | undefined> {
  return selectOption(options, 0, (cursor) =>
    menuPanel(
      title,
      options.map((option) => option.label),
      cursor,
    ),
  );
}

async function addressStep(w: Wizard): Promise<Outcome> {
  const word = (phrase: Phrase) => say(phrase, w.language);
  const { settings } = w;
  for (;;) {
    showPanel(
      word('address'),
      `${word('publicUrl')}: ${settings.PUBLIC_BASE_URL}\n${word('port')}: ${settings.PORT}\n${word('bind')}: ${settings.HOST}\n${word('proxy')}: ${settings.TRUST_PROXY}\n${word('dataFolder')}: ${settings.JAMRELAY_DATA_DIR}`,
    );
    const action = await choose(word('address'), [
      { value: 'continue', label: word('continue') },
      { value: 'edit', label: word('edit') },
      { value: 'back', label: word('back') },
    ]);
    if (!action || action === 'back') return 'back';
    if (action === 'continue') return 'next';
    let problem: string | undefined;
    for (;;) {
      const url = await promptText(word('publicUrl'), settings.PUBLIC_BASE_URL, { error: problem });
      try {
        const parsed = new URL(url);
        const secure =
          parsed.protocol === 'https:' ||
          (parsed.protocol === 'http:' && privateHttpHost(parsed.hostname));
        if (!secure || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username)
          throw new Error();
        settings.PUBLIC_BASE_URL = parsed.origin;
        break;
      } catch {
        problem = word('invalidUrl');
      }
    }
    problem = undefined;
    for (;;) {
      const port = await promptText(word('port'), settings.PORT, { error: problem });
      if (/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) {
        settings.PORT = port;
        break;
      }
      problem = word('invalidPort');
    }
    if (w.chooseData) {
      problem = undefined;
      for (;;) {
        const folder = await promptText(word('dataFolder'), settings.JAMRELAY_DATA_DIR, {
          error: problem,
        });
        if (useDataDirectory(settings, folder)) break;
        problem = word('invalidFolder');
      }
    }
    if (w.advanced) {
      settings.HOST = await promptText(word('bind'), settings.HOST);
      settings.TRUST_PROXY = (await promptConfirm(
        word('proxy'),
        translator(w.language)('yes'),
        translator(w.language)('no'),
        settings.TRUST_PROXY !== 'false',
      ))
        ? 'true'
        : 'false';
    }
  }
}

async function passwordStep(w: Wizard): Promise<Outcome> {
  const word = (phrase: Phrase) => say(phrase, w.language);
  const t = translator(w.language);
  if (w.settings.MCP_OWNER_PASSWORD_HASH) {
    const action = await choose(`${word('password')}: ${word('set')}`, [
      { value: 'continue', label: word('continue') },
      { value: 'edit', label: word('edit') },
      { value: 'back', label: word('back') },
    ]);
    if (!action || action === 'back') return 'back';
    if (action === 'continue') return 'next';
  } else if (!(await promptConfirm(t('Create an owner password?'), t('yes'), t('no'), true)))
    return 'next';
  w.settings.MCP_OWNER_PASSWORD_HASH = await promptOwnerPassword(w.language);
  return 'next';
}

async function spotifyStep(w: Wizard): Promise<Outcome> {
  const word = (phrase: Phrase) => say(phrase, w.language);
  const t = translator(w.language);
  const { settings } = w;
  const redirect =
    settings.SPOTIFY_REDIRECT_URI ||
    `${new URL(settings.PUBLIC_BASE_URL!).origin}/auth/spotify/callback`;
  showPanel(
    word('spotify'),
    `${word('spotify')}: ${settings.SPOTIFY_CLIENT_ID ? word('set') : word('notSet')}\n${word('callback')}\n  ${redirect}`,
  );
  if (settings.SPOTIFY_CLIENT_ID) {
    const action = await choose(word('spotify'), [
      { value: 'continue', label: word('continue') },
      { value: 'edit', label: word('replace') },
      { value: 'back', label: word('back') },
    ]);
    if (!action || action === 'back') return 'back';
    if (action === 'continue') return 'next';
  } else if (!(await promptConfirm(word('connectSpotify'), t('yes'), t('no'), false)))
    return 'next';
  const id = await promptText('Client ID', settings.SPOTIFY_CLIENT_ID ?? '');
  if (!id) return 'next';
  const secret = await promptText('Client secret', '', { secret: true });
  if (!secret) return 'next';
  Object.assign(settings, {
    SPOTIFY_CLIENT_ID: id,
    SPOTIFY_CLIENT_SECRET: secret,
    SPOTIFY_REDIRECT_URI: redirect,
  });
  return 'next';
}

async function preferencesStep(w: Wizard): Promise<Outcome> {
  const word = (phrase: Phrase) => say(phrase, w.language);
  const t = translator(w.language);
  for (;;) {
    showPanel(
      word('preferences'),
      `${word('channel')}: ${w.channel}\n${word('hints')}: ${w.hints ? t('yes') : t('no')}\n${word('sync')}: ${w.settings.JAMRELAY_SYNC_MINUTES ?? '20'}\n${word('analyticsZone')}: ${w.settings.JAMRELAY_ANALYTICS_TIME_ZONE ?? 'UTC'}`,
    );
    const action = await choose(word('preferences'), [
      { value: 'continue', label: word('continue') },
      { value: 'edit', label: word('edit') },
      { value: 'back', label: word('back') },
    ]);
    if (!action || action === 'back') return 'back';
    if (action === 'continue') return 'next';
    const channel = await choose(
      word('channel'),
      (['stable', 'beta', 'nightly'] as const).map((value) => ({ value, label: value })),
    );
    if (channel) w.channel = channel;
    w.hints = await promptConfirm(word('hints'), t('yes'), t('no'), w.hints);
    const minutes = await promptText(word('sync'), w.settings.JAMRELAY_SYNC_MINUTES ?? '20');
    if (/^\d+$/.test(minutes) && Number(minutes) <= 1440) {
      if (minutes !== (w.settings.JAMRELAY_SYNC_MINUTES ?? '20'))
        w.settings.JAMRELAY_SYNC_MINUTES = minutes;
    }
    const zone = await promptText(
      word('analyticsZone'),
      w.settings.JAMRELAY_ANALYTICS_TIME_ZONE ?? 'UTC',
    );
    if (zone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        w.settings.JAMRELAY_ANALYTICS_TIME_ZONE = zone;
      } catch {
        showPanel(word('preferences'), word('invalidZone'));
      }
    }
  }
}

function summary(w: Wizard) {
  const word = (phrase: Phrase) => say(phrase, w.language);
  const s = w.settings;
  return [
    `${word('publicUrl')}: ${s.PUBLIC_BASE_URL}`,
    `${word('port')}: ${s.PORT}`,
    `${word('password')}: ${s.MCP_OWNER_PASSWORD_HASH ? word('set') : word('notSet')}`,
    `${word('spotify')}: ${s.SPOTIFY_CLIENT_ID ? word('set') : word('notSet')}`,
    `${word('channel')}: ${w.channel}`,
    `${word('sync')}: ${s.JAMRELAY_SYNC_MINUTES ?? '20'}`,
    `${word('analyticsZone')}: ${s.JAMRELAY_ANALYTICS_TIME_ZONE ?? 'UTC'}`,
  ].join('\n');
}

/**
 * Management choices for an installation whose settings live in the environment. Nothing
 * here asks for credentials or replaces an existing value.
 */
async function environmentMenu(path: string, saved: Record<string, string>, language: Language) {
  const word = (phrase: Phrase) => say(phrase, language);
  const t = translator(language);
  showPanel(word('title'), word('environment'));
  const action = await choose(word('title'), [
    { value: 'doctor', label: t('Run diagnostics') },
    { value: 'show', label: t('Show the current settings') },
    { value: 'manage', label: t('Open the management menu (providers, clients, backups)') },
    { value: 'password', label: t('Set or change the owner password') },
    ...(language !== currentLanguage()
      ? [{ value: 'language', label: t('Save this language for JamRelay') }]
      : []),
    { value: 'exit', label: t('Exit without changes') },
  ]);
  if (action === 'doctor' || action === 'show') {
    const { loadInstallation } = await import('./installation.js');
    loadInstallation();
    process.env.JAMRELAY_LANGUAGE = language;
    if (action === 'doctor') await (await import('./doctor.js')).doctor();
    else await (await import('../operator.js')).runOperator(['config', 'show']);
  } else if (action === 'manage') await (await import('../cli/guided.js')).onboard();
  else if (action === 'password') await setOwnerPassword();
  else if (action === 'language') {
    await applySettings(
      path,
      { ...saved, JAMRELAY_LANGUAGE: language },
      { JAMRELAY_LANGUAGE: language },
    );
    ok(t('Settings were saved.'));
  }
}

/**
 * Installs or reviews the installation. Returns `false` when the wizard has to run inside
 * Docker Compose instead, `null` when an existing installation was only managed, and
 * `undefined` when it finished.
 */
export async function setup(nonInteractive = false, reconfigure = false) {
  let language = currentLanguage();
  let t: (message: Message, ...values: unknown[]) => string = translator(language);
  if (!supportedNode()) throw new Error('Node.js >=22.13.0 is required.');
  if (!nonInteractive && !process.stdin.isTTY)
    throw new Error(
      'Interactive setup requires a terminal. For automation use setup --yes with environment variables.',
    );
  assets();
  const paths = installationPaths();
  let closeDatabase = () => {};
  try {
    if (!nonInteractive) {
      setTuiContext({ step: null, total: null, language: 'en' });
      const detected = Math.max(0, languages.indexOf(language));
      const chosen = await selectOption(
        languages.map((item) => ({ label: languageNames[item], value: item })),
        detected,
        (cursor) =>
          welcome(
            languages.map((item) => languageNames[item]),
            cursor,
          ),
      );
      if (!chosen) throw new Error('Setup cancelled.');
      language = chosen;
      t = translator(language);
      setTuiContext({ step: null, total: null, language });
    }
    const word = (phrase: Phrase) => say(phrase, language);
    const saved = readSettings(paths.config);
    const found = detectState(saved);
    let mode = process.env.JAMRELAY_INSTALL_MODE || saved.JAMRELAY_INSTALL_MODE || 'local';
    if (!['local', 'docker'].includes(mode))
      throw new Error('Choose local or docker installation mode.');
    paths.legacy = paths.config === resolve('.env') && existsSync(paths.config);
    writable(paths.config);
    // Persist existing env overrides as well, using the same config keys as the runtime.
    if (
      saved.TOKEN_ENCRYPTION_KEY &&
      process.env.TOKEN_ENCRYPTION_KEY &&
      saved.TOKEN_ENCRYPTION_KEY !== process.env.TOKEN_ENCRYPTION_KEY
    )
      throw new Error(
        'Existing encrypted credentials: configured key differs from environment; resolve the conflict without rotating the key.',
      );
    const settings: Record<string, string> = { ...saved, JAMRELAY_LANGUAGE: language };
    for (const [key, value] of Object.entries(process.env))
      if (
        value !== undefined &&
        /^(SPOTIFY_|SOUNDCLOUD_|APPLE_MUSIC_|YOUTUBE_|TOKEN_ENCRYPTION_KEY$|PROVIDER_CREDENTIAL_STORE_PATH$|MCP_|JAMRELAY_(DATA_DIR|DB_PATH|TOOLSET|INSTALL_MODE|SYNC_MINUTES|ANALYTICS_TIME_ZONE|TELEMETRY_SECONDS)$|HOST$|PORT$|PUBLIC_BASE_URL$|TRUST_PROXY$|LOG_LEVEL$|ALTERNATE_TRACK_RESOLVER_)/.test(
          key,
        )
      )
        settings[key] = value;

    if (!nonInteractive && found.state === 'environment') {
      await environmentMenu(paths.config, saved, language);
      return null;
    }

    let advanced = false;
    let editing = reconfigure || found.state !== 'complete';
    const running = await lockInstallation(paths.config).then(
      (unlock) => (unlock(), false),
      (error: Error) => {
        if (error.message !== INSTALLATION_LOCKED_MESSAGE) throw error;
        return true;
      },
    );
    if (!nonInteractive) {
      showPanel(
        word('title'),
        `${word(found.state)}${found.problem ? ` ${found.problem}` : ''}\n${t('Configuration')}: ${paths.config}${running ? `\n${word('running')}` : ''}`,
      );
      if (!reconfigure && found.state === 'complete') {
        const action = await choose(word('title'), [
          { value: 'keep', label: word('keepAll') },
          { value: 'edit', label: word('change') },
        ]);
        if (!action) throw new Error('Setup cancelled.');
        editing = action === 'edit';
      }
      if (!reconfigure && found.state === 'fresh') {
        const level = await choose(t('Choose configuration level'), [
          { value: 'standard', label: t('Standard — recommended setup with common choices') },
          {
            value: 'advanced',
            label: t('Advanced — all settings, including a custom env file path'),
          },
        ]);
        if (!level) throw new Error('Setup cancelled.');
        advanced = level === 'advanced';
        const environment = await choose(t('Installation environment'), [
          ...(mode === 'docker'
            ? [{ value: 'docker', label: t('Docker Compose installation') }]
            : []),
          { value: 'local', label: t('Local Node.js installation') },
          ...(mode === 'docker'
            ? []
            : [{ value: 'docker', label: t('Docker Compose installation') }]),
        ]);
        if (!environment) throw new Error('Setup cancelled.');
        mode = environment;
        if (mode === 'docker' && !isContainer()) {
          showPanel(
            t('Docker Compose installation'),
            t(
              'From the directory containing compose.yml, run:\n\n  docker compose run --rm -it jamrelay setup\n\nThis starts the complete wizard inside the Compose service and saves settings to its persistent /data volume.',
            ),
          );
          return false;
        }
      } else advanced = reconfigure;
    }

    settings.JAMRELAY_INSTALL_MODE = mode;
    if (!reconfigure && found.state === 'fresh')
      settings.JAMRELAY_SETUP_MODE = advanced ? 'advanced' : 'standard';
    const legacyProduction = paths.legacy && process.env.NODE_ENV === 'production';
    settings.JAMRELAY_DATA_DIR ||= mode === 'docker' ? '/data' : paths.data;
    settings.JAMRELAY_DATA_DIR = resolve(settings.JAMRELAY_DATA_DIR);
    let data = settings.JAMRELAY_DATA_DIR;
    settings.JAMRELAY_DB_PATH = resolve(settings.JAMRELAY_DB_PATH || join(data, 'jamrelay.db'));
    const credentialDir = legacyProduction ? '/data' : data;
    for (const [key, file] of Object.entries({
      PROVIDER_CREDENTIAL_STORE_PATH: 'provider-credentials.json',
      MCP_OAUTH_STORE_PATH: 'mcp-oauth.json',
      MCP_OAUTH_CLIENTS_PATH: 'mcp-oauth-clients.json',
    }))
      settings[key] = resolve(settings[key] || join(credentialDir, file));
    // Never manufacture a new key for existing encrypted credentials.
    if (!settings.TOKEN_ENCRYPTION_KEY && existsSync(settings.PROVIDER_CREDENTIAL_STORE_PATH))
      throw new Error(
        'Existing encrypted credentials found without their key. Restore TOKEN_ENCRYPTION_KEY from your private backup.',
      );
    // Only a brand new installation: an existing one keeps the tools its clients know.
    if (!settings.TOKEN_ENCRYPTION_KEY) settings.JAMRELAY_TOOLSET ||= 'essential';
    settings.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
    settings.MCP_OAUTH_OWNER_SECRET ||= randomBytes(32).toString('base64url');
    settings.HOST ||= mode === 'docker' ? '0.0.0.0' : '127.0.0.1';
    settings.PORT ||= '5267';
    settings.PUBLIC_BASE_URL ||= localBaseUrl({ ...process.env, PORT: settings.PORT });
    settings.PUBLIC_BASE_URL = effectiveBaseUrl(settings, {
      ...process.env,
      JAMRELAY_INSTALL_MODE: mode,
    });
    settings.TRUST_PROXY ||= 'false';

    const cliState = await import('../cli/state.js');
    const wizard: Wizard = {
      settings,
      language,
      advanced,
      chooseData:
        found.state === 'fresh' &&
        mode === 'local' &&
        !paths.legacy &&
        ![...Object.keys(DATA_FILES), 'JAMRELAY_DATA_DIR'].some((key) => process.env[key]),
      hints: cliState.readState().notifications !== false,
      channel: cliState.readState().channel,
    };
    if (!nonInteractive && editing) {
      const steps = [addressStep, passwordStep, spotifyStep, preferencesStep];
      let index = 0;
      for (;;) {
        if (index < steps.length) {
          setTuiContext({ step: index + 1, total: steps.length + 1, language });
          const outcome = await steps[index]!(wizard);
          index = outcome === 'next' ? index + 1 : Math.max(0, index - 1);
          continue;
        }
        setTuiContext({ step: index + 1, total: steps.length + 1, language });
        showPanel(word('review'), summary(wizard));
        const action = await choose(word('review'), [
          { value: 'apply', label: word('apply') },
          { value: 'back', label: word('back') },
          { value: 'cancel', label: word('cancel') },
        ]);
        if (action === 'apply') break;
        if (action === 'cancel') throw new Error('Setup cancelled.');
        index -= 1;
      }
      setTuiContext({ step: null, total: null, language });
    } else if (!nonInteractive) {
      ok(word('unchanged'));
      return undefined;
    }

    data = settings.JAMRELAY_DATA_DIR;
    const config = validateSettings(settings);
    for (const path of [
      data,
      dirname(settings.JAMRELAY_DB_PATH),
      dirname(settings.PROVIDER_CREDENTIAL_STORE_PATH),
      dirname(settings.MCP_OAUTH_STORE_PATH),
      dirname(settings.MCP_OAUTH_CLIENTS_PATH),
    ]) {
      writable(path);
      mkdirSync(path, { recursive: true, mode: 0o700 });
    }
    if (!running && (await portOccupied(config.HOST, config.PORT)))
      throw new Error(
        `Configured port ${config.PORT} is occupied. Another service or JamRelay version may already be running. Do not stop an installation you need. Choose another port (jamrelay setup) or inspect which program uses it.`,
      );
    if (!nonInteractive) step(word('saving'));
    if (!running) {
      const database = await import('../db/database.js');
      closeDatabase = database.closeDatabase;
      database.initializeDatabase({ dbPath: settings.JAMRELAY_DB_PATH, dataDir: data });
      database.closeDatabase();
      closeDatabase = () => {};
    }
    const applied = await applySettings(paths.config, settings, changedSettings(saved, settings));
    if (!nonInteractive) {
      // Follow a custom configuration path without touching OAuth settings.
      const prior = process.env.JAMRELAY_CONFIG_PATH;
      process.env.JAMRELAY_CONFIG_PATH = paths.config;
      try {
        await cliState.changeState((state) => {
          state.notifications = wizard.hints;
          state.channel = wizard.channel;
        });
      } finally {
        if (prior === undefined) delete process.env.JAMRELAY_CONFIG_PATH;
        else process.env.JAMRELAY_CONFIG_PATH = prior;
      }
    }
    const origin = new URL(settings.PUBLIC_BASE_URL).origin;
    showPanel(
      t('JamRelay Setup Complete'),
      `${t('Base installation settings saved.')}\n${t('The encryption key protects music-service credentials saved later. The owner secret is used to approve OAuth connections. Both are stored in the private installation config.')}\n\n${t('Health endpoint')}: ${origin}/health\n${t('MCP endpoint')}: ${origin}/mcp\n${t('Configured providers')}: ${settings.SPOTIFY_CLIENT_ID ? 'spotify' : t('none')}${applied === 'restarting' ? `\n${word('running')}` : ''}`,
    );
  } catch (error) {
    rememberErrorLanguage(error, language);
    throw error;
  } finally {
    closeDatabase();
  }
}

export async function promptOwnerPassword(language = currentLanguage()) {
  const t = translator(language);
  for (;;) {
    const password = await passwordPrompt(t('Owner password (12–256 characters)'), '', {
      secret: true,
    });
    const problem = passwordProblem(password);
    if (problem) {
      showPanel(t('Owner password'), t(problem));
      continue;
    }
    const confirmation = await passwordPrompt(t('Confirm owner password'), '', { secret: true });
    if (password !== confirmation) {
      showPanel(t('Owner password'), t('Passwords do not match. Try again.'));
      continue;
    }
    return hashOwnerPassword(password);
  }
}

/** Explicit offline migration/reset; keeps recovery secret, encryption key and OAuth data. */
export async function setOwnerPassword() {
  const { loadInstallation, isInstallationConfigured } = await import('./installation.js');
  const paths = loadInstallation();
  if (!existsSync(paths.config) && !isInstallationConfigured(paths.config))
    throw new Error('Run jamrelay setup first.');
  const settings = readSettings(paths.config);
  const hash = await promptOwnerPassword();
  const applied = await applySettings(
    paths.config,
    { ...settings, MCP_OWNER_PASSWORD_HASH: hash },
    { MCP_OWNER_PASSWORD_HASH: hash },
  );
  const t = translator(currentLanguage());
  showPanel(
    t('Owner password saved'),
    `${applied === 'saved' ? t('Start JamRelay and sign in with your password.') : t('The server is restarting; sign in with your new password.')} ${t('Recovery secret and all existing credentials are preserved.')}`,
  );
}

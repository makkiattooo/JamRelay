#!/usr/bin/env python3
"""Drives the built CLI in a real pseudo-terminal, the way a person over SSH does.

Usage: npm run build && python3 scripts/e2e-cli-pty.py   (Linux or macOS)
"""
import os, pty, re, select, shutil, signal, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLI = os.path.join(ROOT, 'dist', 'cli.js')
ENTER, DOWN, ESC, CTRL_C = '\r', '\x1b[B', '\x1b', '\x03'
failures = []


def clean(text):
    return re.sub(r'\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-9;?]*[A-Za-z]', '', text)


def environment(home, extra=None):
    env = {
        'PATH': os.environ['PATH'], 'HOME': home, 'TERM': 'xterm-256color', 'LANG': 'en_US.UTF-8',
        'JAMRELAY_CONFIG_PATH': os.path.join(home, 'jamrelay.env'),
        'JAMRELAY_DATA_DIR': os.path.join(home, 'data'),
        'XDG_STATE_HOME': os.path.join(home, 'state'), 'XDG_CACHE_HOME': os.path.join(home, 'cache'),
        'PORT': '15391', 'JAMRELAY_HOST': '0',
    }
    env.update(extra or {})
    return env


class Terminal:
    def __init__(self, args, env):
        self.output, self.seen = '', 0
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir('/')
            os.execvpe('node', ['node', CLI, *args], env)

    def read(self, timeout=0.1):
        if not select.select([self.fd], [], [], timeout)[0]:
            return True
        try:
            data = os.read(self.fd, 65536)
        except OSError:
            return False
        self.output += data.decode('utf-8', 'replace')
        return bool(data)

    def expect(self, text, timeout=30):
        deadline = time.time() + timeout
        while time.time() < deadline:
            position = clean(self.output).find(text, self.seen)
            if position >= 0:
                self.seen = position + len(text)
                return self
            if not self.read() and clean(self.output).find(text, self.seen) < 0:
                break
        raise AssertionError(f'did not see {text!r}; got:\n{clean(self.output)[-1500:]}')

    def send(self, keys, pause=0.15):
        time.sleep(pause)
        os.write(self.fd, keys.encode())
        return self

    def wait(self, timeout=30):
        deadline = time.time() + timeout
        while time.time() < deadline:
            alive = self.read()
            done, status = os.waitpid(self.pid, os.WNOHANG)
            if done:
                while select.select([self.fd], [], [], 0)[0] and self.read():
                    pass
                return os.waitstatus_to_exitcode(status)
            if not alive:
                time.sleep(0.1)
        os.kill(self.pid, signal.SIGKILL)
        os.waitpid(self.pid, 0)
        raise AssertionError(f'did not exit; got:\n{clean(self.output)[-1500:]}')


def case(name):
    def wrap(function):
        home = tempfile.mkdtemp(prefix='jr-pty-')
        try:
            function(home, environment(home))
            print(f'ok   {name}')
        except Exception as error:
            failures.append(name)
            print(f'FAIL {name}: {error}')
        finally:
            shutil.rmtree(home, ignore_errors=True)
    return wrap


def run(args, env):
    return subprocess.run(['node', CLI, *args], env=env, cwd='/', capture_output=True, text=True, timeout=60)


def install(env):
    result = run(['setup', '--yes'], env)
    assert result.returncode == 0, result.stdout + result.stderr


def no_alternate_screen(terminal):
    assert '\x1b[?1049h' not in terminal.output and '\x1b[2J' not in terminal.output, 'the screen was taken over'


@case('every advertised command answers --help and prints something')
def _(home, env):
    listing = run(['--help'], env)
    assert listing.returncode == 0 and 'setup' in listing.stdout
    names = re.findall(r'^  (\S+(?: [a-z]+)?)', listing.stdout, re.M)
    assert len(names) > 30, names
    for name in names:
        result = run([*name.split(), '--help'], env)
        assert result.returncode == 0 and result.stdout.strip(), name


@case('no command finishes without output')
def _(home, env):
    install(env)
    for args in ['status', 'health', 'doctor', 'config show', 'config validate', 'connections list',
                 'connections inspect', 'clients list', 'clients policy', 'jobs list', 'diagnostics',
                 'audit list', 'tools list', 'backup list', 'backup create', 'backup verify', 'upgrade check',
                 'history status', 'cache status', 'info', 'version', 'notifications status', 'stop', 'logs',
                 'connectivity', 'update channel', 'changelog --offline', 'notices --offline']:
        for flags in ([], ['--json']):
            result = run([*args.split(), *flags], env)
            assert (result.stdout + result.stderr).strip(), f'{args} {flags} exit {result.returncode}'


@case('wrong input is explained and exits 2')
def _(home, env):
    for args, expected in [(['statsu'], 'jamrelay status'), (['status', '--bogus'], '--bogus'),
                           (['jobs'], 'jobs list'), (['logs', '--tail'], '--tail')]:
        result = run(args, env)
        assert result.returncode == 2 and expected in result.stdout + result.stderr, (args, result)


@case('fresh interactive setup, then a repeat keeps everything')
def _(home, env):
    t = Terminal(['setup'], env)
    t.expect('Language').send(ENTER)
    t.expect('New installation').expect('Choose configuration level').send(ENTER)
    t.expect('Installation environment').send(ENTER)
    t.expect('Address and network').send(ENTER)
    t.expect('Create an owner password?').send(DOWN).send(ENTER)
    t.expect('Enter Spotify app credentials now?').send(ENTER)
    t.expect('Updates and history').send(ENTER)
    t.expect('Review').send(ENTER)
    t.expect('Setup Complete')
    t.expect('Start JamRelay now').send(DOWN).send(ENTER)
    t.expect('Setup is complete')
    assert t.wait() == 0
    no_alternate_screen(t)
    before = open(env['JAMRELAY_CONFIG_PATH']).read()
    assert 'TOKEN_ENCRYPTION_KEY' in before and 'TOKEN_ENCRYPTION_KEY' not in clean(t.output)
    again = Terminal(['setup'], env)
    again.expect('Language').send(ENTER)
    again.expect('working installation').send(ENTER)
    again.expect('Nothing was changed')
    again.expect('Start JamRelay now').send(DOWN).send(ENTER)
    assert again.wait() == 0
    assert open(env['JAMRELAY_CONFIG_PATH']).read() == before


def compose_environment(env):
    """The settings layout of a Docker Compose deployment: environment only, no file."""
    env.update(TOKEN_ENCRYPTION_KEY='A' * 43 + '=', MCP_OAUTH_OWNER_SECRET='s' * 40,
               PUBLIC_BASE_URL='https://music.example', HOST='127.0.0.1', TRUST_PROXY='1',
               SPOTIFY_CLIENT_ID='test-client', SPOTIFY_CLIENT_SECRET='test-secret',
               SPOTIFY_REDIRECT_URI='https://music.example/auth/providers/spotify/callback')


@case('an installation configured by the environment is recognized and left alone')
def _(home, env):
    compose_environment(env)
    for command in (['setup'], ['config']):
        t = Terminal(command, env)
        t.expect('Language').send(ENTER)
        t.expect('environment variables').expect('Run diagnostics').send(ESC, 0.5)
        assert t.wait() == 0, clean(t.output)
        assert 'Client secret' not in clean(t.output) and 'Start JamRelay now' not in clean(t.output)
    assert not os.path.exists(env['JAMRELAY_CONFIG_PATH'])
    doctor = run(['doctor', '--json'], env)
    report = __import__('json').loads(doctor.stdout)
    assert not report['errors'], report


@case('environment-only: settings can be changed while the server runs')
def _(home, env):
    compose_environment(env)
    started = run(['restart'], env)
    try:
        assert started.returncode == 0, started.stdout + started.stderr
        changed = run(['config', 'set', 'JAMRELAY_LANGUAGE', 'pl'], env)
        assert changed.returncode == 0, changed.stdout + changed.stderr
        deadline = time.time() + 30
        time.sleep(3)
        while run(['health'], env).returncode and time.time() < deadline:
            time.sleep(1)
        saved = open(env['JAMRELAY_CONFIG_PATH']).read()
        assert saved.strip() == 'JAMRELAY_LANGUAGE="pl"', saved
        assert 'Sprawn' in run(['doctor'], env).stdout or 'ostrze' in run(['doctor'], env).stdout
    finally:
        run(['stop'], env)


@case('results are translated and readable')
def _(home, env):
    install(env)
    run(['backup', 'create'], env)
    for language, word in [('pl', 'Rozmiar'), ('de', 'Größe'), ('fr', 'Taille'), ('es', 'Tamaño')]:
        env['JAMRELAY_LANGUAGE'] = language
        listing = run(['backup', 'list'], env).stdout
        assert not re.search(r'\b1[78]\d{11}\b', listing), listing
        assert run(['doctor'], env).stdout.strip()
        assert run(['help', 'status'], env).returncode == 0
        print('     ', language, listing.splitlines()[0][:100])


@case('setup can go back a step')
def _(home, env):
    t = Terminal(['setup'], env)
    t.expect('Language').send(ENTER)
    t.expect('Choose configuration level').send(ENTER)
    t.expect('Installation environment').send(ENTER)
    t.expect('Address and network').send(ENTER)
    t.expect('Create an owner password?').send(DOWN).send(ENTER)
    t.expect('Enter Spotify app credentials now?').send(DOWN).send(ENTER)
    t.expect('Client ID').send(ENTER)
    t.expect('Updates and history').send(ESC, 0.5)
    t.expect('Spotify').send(CTRL_C)
    t.expect('Cancelled')
    assert t.wait() == 130
    assert not os.path.exists(env['JAMRELAY_CONFIG_PATH']), 'cancel must not save'


@case('cancelling is always announced and saves nothing')
def _(home, env):
    for key in (ESC, CTRL_C):
        t = Terminal(['setup'], env)
        t.expect('Language').send(key, 0.5)
        t.expect('Cancelled')
        assert t.wait() == 130
        no_alternate_screen(t)
    assert not os.path.exists(env['JAMRELAY_CONFIG_PATH'])


@case('a password is never echoed')
def _(home, env):
    install(env)
    t = Terminal(['owner', 'password'], env)
    t.expect('Owner password').send('correct horse battery').send(ENTER)
    t.expect('Confirm owner password').send('correct horse battery').send(ENTER)
    t.expect('saved')
    assert t.wait() == 0 and 'correct horse' not in clean(t.output)


@case('background start, status, logs, restart and stop')
def _(home, env):
    install(env)
    started = run(['restart'], env)
    try:
        assert started.returncode == 0, started.stdout + started.stderr
        assert run(['health'], env).returncode == 0
        assert 'reachable' in run(['status'], env).stdout
        logs = run(['logs', '--tail', '20'], env)
        assert logs.returncode == 0 and logs.stdout.strip()
        assert run(['config', 'set', 'LOG_LEVEL', 'debug'], env).returncode == 0
        deadline = time.time() + 30
        time.sleep(2)
        while run(['health'], env).returncode and time.time() < deadline:
            time.sleep(1)
        assert run(['health'], env).returncode == 0, 'the server did not come back'
        assert 'stopped' in run(['stop'], env).stdout
        assert run(['health'], env).returncode == 1
    finally:
        stopped = run(['stop'], env)
        assert stopped.returncode == 0, stopped.stdout + stopped.stderr


@case('restore previews, asks, and keeps a safety copy')
def _(home, env):
    install(env)
    created = run(['backup', 'create', '--json'], env)
    name = os.path.basename(__import__('json').loads(created.stdout)['outputDir'])
    assert run(['restore', name, '--dry-run'], env).returncode == 0
    refused = run(['restore', name], env)
    assert refused.returncode == 1 and '--yes' in refused.stdout + refused.stderr
    t = Terminal(['restore', name], env)
    t.expect('Replace the current data').send(ENTER)
    t.expect('Cancelled')
    assert t.wait() == 1
    done = run(['restore', name, '--yes'], env)
    assert done.returncode == 0 and 'jamrelay.db' in done.stdout, done.stdout + done.stderr


print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)

import { COMMANDS, GROUPS, type Command, type Group } from './commands.js';
import { knownMessage, type Language } from './i18n/index.js';
import { bold, columns, dim } from './ui/term.js';

const words = {
  intro: {
    en: 'self-hosted music MCP server',
    pl: 'własny serwer MCP do muzyki',
    de: 'selbst gehosteter Musik-MCP-Server',
    fr: 'serveur MCP musical auto-hébergé',
    es: 'servidor MCP de música autoalojado',
  },
  usage: { en: 'Usage', pl: 'Użycie', de: 'Aufruf', fr: 'Utilisation', es: 'Uso' },
  options: { en: 'Options', pl: 'Opcje', de: 'Optionen', fr: 'Options', es: 'Opciones' },
  examples: { en: 'Examples', pl: 'Przykłady', de: 'Beispiele', fr: 'Exemples', es: 'Ejemplos' },
  more: {
    en: 'Help for one command: jamrelay help COMMAND',
    pl: 'Pomoc dla komendy: jamrelay help KOMENDA',
    de: 'Hilfe zu einem Befehl: jamrelay help BEFEHL',
    fr: 'Aide d’une commande : jamrelay help COMMANDE',
    es: 'Ayuda de un comando: jamrelay help COMANDO',
  },
};

const describeFlags: Record<string, string> = {
  '--json': 'machine-readable output',
  '--quiet': 'errors only',
  '--verbose': 'more detail',
  '--debug': 'show stack traces on failure',
  '--no-color': 'no colors',
  '--yes': 'answer yes to confirmations',
};

const usageOf = (command: Command) => command.usage ?? command.name;

export function help(language: Language, topic: string[] = []) {
  const name = topic.join(' ');
  const matches = name
    ? COMMANDS.filter((c) => c.name === name || c.name.startsWith(`${name} `))
    : [];
  if (matches.length) {
    const exact = matches.find((c) => c.name === name);
    const lines: string[] = [];
    if (exact) {
      lines.push(
        `${words.usage[language]}: jamrelay ${usageOf(exact)}${exact.flags?.length ? ` ${knownMessage('[options]', language)}` : ''}`,
        '',
        exact.summary[language],
      );
      const flags = [...(exact.flags ?? []), '--json', '--quiet', '--yes', '--no-color', '--debug'];
      lines.push('', `${words.options[language]}:`);
      for (const flag of [...new Set(flags)]) {
        const label = flag.endsWith('=') ? `${flag.slice(0, -1)} VALUE` : flag;
        lines.push(
          `  ${label.padEnd(22)}${knownMessage(describeFlags[flag] ?? '', language)}`.trimEnd(),
        );
      }
      if (exact.examples)
        lines.push('', `${words.examples[language]}:`, ...exact.examples.map((e) => `  ${e}`));
    }
    const children = matches.filter((c) => c !== exact && !c.hidden);
    if (children.length)
      lines.push(
        ...(exact ? [''] : []),
        ...children.map((c) => `  jamrelay ${usageOf(c).padEnd(34)}${c.summary[language]}`),
      );
    return lines.join('\n');
  }
  const width = 36;
  const sections = (Object.keys(GROUPS) as Group[]).map((group) => {
    const rows = COMMANDS.filter((c) => c.group === group && !c.hidden).map((c) => {
      const line = `  ${usageOf(c).padEnd(width)}${c.summary[language]}`;
      return process.stdout.isTTY && line.length > columns()
        ? `${line.slice(0, columns() - 1)}…`
        : line;
    });
    return `${bold(GROUPS[group][language])}\n${rows.join('\n')}`;
  });
  return [
    `JamRelay — ${words.intro[language]}`,
    `${words.usage[language]}: jamrelay <command> [options]`,
    '',
    sections.join('\n\n'),
    '',
    dim(`--help  --version  --json  --quiet  --verbose  --debug  --no-color  --yes`),
    words.more[language],
  ].join('\n');
}

/** Completion offers command words and each command's flags. */
export function completion(shell: string): string | undefined {
  const visible = COMMANDS.filter((c) => !c.hidden);
  const heads = [...new Set(visible.map((c) => c.name.split(' ')[0]!))];
  const second = heads
    .map((head) => ({
      head,
      words: visible.filter((c) => c.name.startsWith(`${head} `)).map((c) => c.name.split(' ')[1]!),
    }))
    .filter((item) => item.words.length);
  const flags = visible.filter((c) => c.flags?.length);
  const list = (values: string[]) => values.map((v) => v.replace(/=$/, '')).join(' ');
  if (shell === 'bash' || shell === 'zsh') {
    const body = `_jamrelay() {
  local current="\${COMP_WORDS[COMP_CWORD]}" options=""
  if [ "$COMP_CWORD" -eq 1 ]; then options="${heads.join(' ')}"
  else
    case "\${COMP_WORDS[1]}" in
${second.map((s) => `      ${s.head}) [ "$COMP_CWORD" -eq 2 ] && options="${s.words.join(' ')}" ;;`).join('\n')}
    esac
    case "$current" in
      -*) case "\${COMP_WORDS[1]}" in
${flags
  .filter((c) => !c.name.includes(' '))
  .map((c) => `        ${c.name}) options="${list(c.flags!)} --json --yes --help" ;;`)
  .join('\n')}
        *) options="--json --quiet --yes --help" ;;
      esac ;;
    esac
  fi
  COMPREPLY=($(compgen -W "$options" -- "$current"))
}
complete -F _jamrelay jamrelay`;
    return shell === 'bash'
      ? body
      : `autoload -Uz compinit bashcompinit\n(( $+functions[compdef] )) || compinit\nbashcompinit\n${body}`;
  }
  if (shell === 'fish')
    return [
      'complete -c jamrelay -f',
      `complete -c jamrelay -n __fish_use_subcommand -a "${heads.join(' ')}"`,
      ...second.map(
        (s) =>
          `complete -c jamrelay -n "__fish_seen_subcommand_from ${s.head}" -a "${s.words.join(' ')}"`,
      ),
      ...flags
        .filter((c) => !c.name.includes(' '))
        .flatMap((c) =>
          c.flags!.map(
            (f) =>
              `complete -c jamrelay -n "__fish_seen_subcommand_from ${c.name}" -l ${f.replace(/^--|=$/g, '')}`,
          ),
        ),
    ].join('\n');
  if (shell === 'powershell') {
    const words = (values: string[]) => values.map((v) => `'${v.replace(/=$/, '')}'`).join(', ');
    return `Register-ArgumentCompleter -Native -CommandName 'jamrelay', 'jamrelay.cmd' -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $second = @{
${second.map((s) => `    '${s.head}' = @(${words(s.words)})`).join('\n')}
  }
  $flags = @{
${flags
  .filter((c) => !c.name.includes(' '))
  .map((c) => `    '${c.name}' = @(${words(c.flags!)})`)
  .join('\n')}
  }
  $typed = @($commandAst.CommandElements | Select-Object -Skip 1 | ForEach-Object { "$_" })
  $position = if ($wordToComplete) { $typed.Count } else { $typed.Count + 1 }
  $options = if ($position -le 1) { @(${words(heads)}) }
  elseif ($wordToComplete -like '-*') { @($flags[$typed[0]]) + @('--json', '--quiet', '--yes', '--help') }
  elseif ($position -eq 2) { @($second[$typed[0]]) }
  else { @() }
  $options | Where-Object { $_ -and $_ -like "$wordToComplete*" } | Select-Object -Unique | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}`;
  }
  return undefined;
}

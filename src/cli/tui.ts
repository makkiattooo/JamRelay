/**
 * Interactive building blocks. Everything is written to the normal scrollback: nothing is
 * cleared and no alternate screen is used, so what a command printed stays readable after it
 * ends. Menus and input lines redraw only themselves and leave one line with the answer.
 */
import { currentLanguage, knownMessage } from './i18n/index.js';
import { emitKeypressEvents } from 'node:readline';
import {
  CancelledError,
  bold,
  canRedraw,
  columns,
  cyan,
  dim,
  green,
  isInteractive,
  plainText,
  wrap,
  yellow,
} from './ui/term.js';

type Key = { name?: string; ctrl?: boolean; meta?: boolean; sequence?: string };
type TuiContext = { step?: number | null; total?: number | null; language?: string };
type PromptOptions = {
  secret?: boolean;
  fieldLabel?: string;
  placeholder?: string;
  context?: string | ((value: string) => string);
  error?: string;
};

const words = {
  choose: {
    en: 'Choose an option',
    pl: 'Wybierz opcję',
    de: 'Option auswählen',
    fr: 'Choisir une option',
    es: 'Elige una opción',
  },
  menuHint: {
    en: '↑↓ move · Enter select · type to filter · Esc back · Ctrl+C cancel',
    pl: '↑↓ ruch · Enter wybór · pisz, aby filtrować · Esc wstecz · Ctrl+C anuluj',
    de: '↑↓ bewegen · Enter wählen · tippen filtert · Esc zurück · Ctrl+C abbrechen',
    fr: '↑↓ déplacer · Entrée choisir · taper pour filtrer · Échap retour · Ctrl+C annuler',
    es: '↑↓ mover · Enter elegir · escribe para filtrar · Esc volver · Ctrl+C cancelar',
  },
  inputHint: {
    en: 'Enter continue · Esc cancel',
    pl: 'Enter dalej · Esc anuluj',
    de: 'Enter weiter · Esc abbrechen',
    fr: 'Entrée continuer · Échap annuler',
    es: 'Enter continuar · Esc cancelar',
  },
  number: {
    en: 'Type a number and press Enter',
    pl: 'Wpisz numer i naciśnij Enter',
    de: 'Nummer eingeben und Enter drücken',
    fr: 'Saisissez un numéro puis Entrée',
    es: 'Escribe un número y pulsa Enter',
  },
  noMatch: {
    en: 'No matching option',
    pl: 'Brak pasującej opcji',
    de: 'Keine passende Option',
    fr: 'Aucune option correspondante',
    es: 'Ninguna opción coincide',
  },
  back: { en: 'back', pl: 'wstecz', de: 'zurück', fr: 'retour', es: 'volver' },
} as const;

let context: TuiContext = {};
let lastPanel = '';
type Menu = { title: string; labels: readonly string[]; details?: string };
let menu: Menu | undefined;

const word = (key: keyof typeof words) =>
  words[key][(context.language ?? currentLanguage()) as 'en'] ?? words[key].en;
const out = (value: string) => process.stdout.write(value);

export function setTuiContext(next: TuiContext) {
  context = { ...context, ...next };
}
/** Forget the last text block so that the same one may be printed again. */
export function clearPanelContext() {
  lastPanel = '';
}
/** Kept for callers: the user's terminal is never cleared. */
export function clearScreen() {}
export function beginTuiSession() {
  return () => {};
}

export function terminalLink(url: string, label = url) {
  return canRedraw() ? `\u001b]8;;${url}\u001b\\${label}\u001b]8;;\u001b\\` : `${label} (${url})`;
}

const stepMarker = () =>
  context.step && context.total ? `${dim(`[${context.step}/${context.total}]`)} ` : '';

/** A titled block of text. */
export function showPanel(title: string, body: string, subtitle?: string) {
  [title, body] = [knownMessage(title), knownMessage(body)];
  const key = `${title}\n${body}`;
  if (key === lastPanel) return;
  lastPanel = key;
  const lines = [...wrap(body, columns() - 4), ...(subtitle ? wrap(subtitle, columns() - 4) : [])];
  out(`\n${stepMarker()}${bold(title)}\n${lines.map((line) => `  ${line}`).join('\n')}\n`);
}

export function showLoadingPanel(title: string, message: string) {
  const text = `${title}: ${message.replace(/\s+/g, ' ')}`;
  if (!canRedraw()) {
    out(`${text}\n`);
    return () => {};
  }
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let index = 0;
  const draw = () =>
    out(`\r\u001b[2K${cyan(frames[index++ % frames.length]!)} ${text.slice(0, columns() - 4)}`);
  draw();
  const timer = setInterval(draw, 100);
  timer.unref();
  return () => {
    clearInterval(timer);
    out('\r\u001b[2K');
  };
}

/** Raw-mode key loop shared by every prompt; restores the terminal however it ends. */
function keys<T>(
  onKey: (text: string | undefined, key: Key, done: (value: T) => void) => void,
): Promise<T> {
  emitKeypressEvents(process.stdin);
  const input = process.stdin;
  const wasRaw = input.isRaw;
  input.setRawMode(true);
  input.resume();
  return new Promise<T>((resolve, reject) => {
    const finish = (value?: T, error?: Error) => {
      input.off('keypress', listener);
      input.off('end', onEnd);
      try {
        input.setRawMode(wasRaw ?? false);
      } catch {
        // The terminal is already gone.
      }
      input.pause();
      if (error) reject(error);
      else resolve(value as T);
    };
    const cancel = () => {
      out(canRedraw() ? '\u001b[?25h\n' : '\n');
      finish(undefined, new CancelledError());
    };
    const onEnd = () => cancel();
    const listener = (text: string | undefined, key: Key = {}) => {
      if (key.ctrl && (key.name === 'c' || key.name === 'd')) return cancel();
      try {
        onKey(text, key, (value) => finish(value));
      } catch (error) {
        finish(undefined, error as Error);
      }
    };
    input.on('keypress', listener);
    input.once('end', onEnd);
  });
}

/** Returns the title of a menu; selectOption draws the options themselves. */
export function menuPanel(
  title: string,
  labels: readonly string[],
  _selected?: number,
  details?: string,
) {
  menu = { title: knownMessage(title), labels: labels.map((l) => knownMessage(l)), details };
  return title;
}

export function welcome(languageNames: readonly string[], selected: number) {
  return menuPanel('Language · Język · Sprache · Langue · Idioma', languageNames, selected);
}

/** One choice from a list. Returns undefined for Esc (back) and without a terminal. */
export async function selectOption<T>(
  options: readonly { label: string; value: T }[],
  initial = 0,
  screen?: string | ((cursor: number) => string),
  details?: string,
): Promise<T | undefined> {
  if (!isInteractive() || !options.length) return undefined;
  options = options.map((option) => ({ ...option, label: knownMessage(option.label) }));
  menu = undefined;
  const titled = typeof screen === 'function' ? screen(initial) : screen;
  const shown = menu as Menu | undefined;
  const title = shown?.title ?? titled ?? word('choose');
  const labels = (
    shown && shown.labels.length === options.length
      ? shown.labels
      : options.map((option) => option.label)
  ).map((label) => plainText(label).replace(/\s+/g, ' '));
  if (details) out(`\n${wrap(details).join('\n')}\n`);
  out(`\n${stepMarker()}${bold(title)}\n`);
  let cursor = Math.max(0, Math.min(initial, options.length - 1));
  const answer = (index: number) => out(`  ${green('✓')} ${labels[index]}\n`);

  if (!canRedraw()) {
    if (shown?.details) out(`${wrap(shown.details).join('\n')}\n`);
    labels.forEach((label, index) => out(`  ${index + 1}. ${label}\n`));
    out(`${word('number')} [${cursor + 1}]: `);
    let typed = '';
    const picked = await keys<number>((text, key, done) => {
      if (key.name === 'escape') done(-1);
      else if (key.name === 'return' || key.name === 'enter') {
        const index = typed ? Number(typed) - 1 : cursor;
        if (index >= 0 && index < options.length) done(index);
      } else if (key.name === 'backspace') {
        if (typed) out('\b \b');
        typed = typed.slice(0, -1);
      } else if (text && /^\d$/.test(text)) {
        // With at most nine options one digit is already unambiguous.
        if (options.length <= 9 && Number(text) >= 1 && Number(text) <= options.length) {
          out(text);
          return done(Number(text) - 1);
        }
        typed += text;
        out(text);
      }
    });
    out('\n');
    if (picked < 0) return undefined;
    answer(picked);
    return options[picked]!.value;
  }

  let filter = '';
  let drawn = 0;
  const visible = () =>
    labels
      .map((label, index) => ({ label, index }))
      .filter((item) => item.label.toLowerCase().includes(filter.toLowerCase()));
  const erase = () => {
    if (drawn) out(`\u001b[${drawn}A`);
    out('\r\u001b[J');
    drawn = 0;
  };
  const draw = () => {
    erase();
    const list = visible();
    if (list.length && !list.some((item) => item.index === cursor)) cursor = list[0]!.index;
    const height = Math.max(3, Math.min(list.length, (process.stdout.rows || 24) - 6));
    const position = list.findIndex((item) => item.index === cursor);
    const start = Math.max(0, Math.min(position - (height >> 1), list.length - height));
    const width = columns() - 8;
    const lines = list.slice(start, start + height).map((item) => {
      const text = `${item.index + 1}. ${item.label}`;
      const cut = text.length > width ? `${text.slice(0, width - 1)}…` : text;
      return item.index === cursor ? `${cyan('❯')} ${cyan(cut)}` : `  ${cut}`;
    });
    if (!list.length) lines.push(`  ${yellow(word('noMatch'))}: ${filter}`);
    if (typeof screen === 'function') {
      menu = undefined;
      screen(cursor);
      const about = (menu as Menu | undefined)?.details;
      if (about)
        lines.push(
          '',
          ...wrap(about, columns() - 4)
            .map((line) => `  ${dim(line)}`)
            .slice(0, 8),
        );
    }
    const more = list.length > height ? ` · ${position + 1}/${list.length}` : '';
    const hint = `${filter ? `/${filter} · ` : ''}${word('menuHint')}${more}`;
    lines.push(dim(hint.slice(0, columns() - 2)));
    out(`${lines.join('\n')}\n`);
    drawn = lines.length;
  };
  out('\u001b[?25l');
  process.stdout.on('resize', draw);
  draw();
  try {
    const picked = await keys<number>((text, key, done) => {
      const list = visible();
      const position = list.findIndex((item) => item.index === cursor);
      const move = (step: number) => {
        if (list.length) cursor = list[(position + step + list.length) % list.length]!.index;
      };
      if (key.name === 'up') move(-1);
      else if (key.name === 'down') move(1);
      else if (key.name === 'escape') {
        if (!filter) return done(-1);
        filter = '';
      } else if (key.name === 'return' || key.name === 'enter') {
        if (list.length) return done(cursor);
      } else if (key.name === 'backspace') filter = filter.slice(0, -1);
      else if (!filter && text && /^[1-9]$/.test(text) && options.length <= 9) {
        const index = Number(text) - 1;
        if (index < options.length) return done(index);
      } else if (text && !key.ctrl && !key.meta && /^[\p{L}\p{N} ._-]$/u.test(text)) filter += text;
      draw();
    });
    erase();
    if (picked < 0) {
      out(`  ${dim(`← ${word('back')}`)}\n`);
      return undefined;
    }
    answer(picked);
    return options[picked]!.value;
  } finally {
    process.stdout.off('resize', draw);
    out('\u001b[?25h');
  }
}

export async function promptText(label: string, fallback = '', options: PromptOptions = {}) {
  if (!isInteractive()) throw new Error('Interactive setup requires a terminal.');
  label = knownMessage(label);
  const about = typeof options.context === 'function' ? options.context(fallback) : options.context;
  if (about) out(`\n${wrap(about).join('\n')}\n`);
  if (options.error) out(`${yellow('!')} ${options.error}\n`);
  const hint = fallback && !options.secret ? ` ${dim(`[${fallback}]`)}` : '';
  out(`\n${stepMarker()}${bold(options.fieldLabel ?? label)}${hint} ${dim(word('inputHint'))}\n`);
  let value = '';
  let cursor = 0;
  const redraw = canRedraw();
  const draw = () => {
    if (!redraw) return;
    const width = columns() - 4;
    const shown = options.secret ? '•'.repeat(value.length) : value;
    const start = Math.max(0, cursor - width + 1);
    const text = shown || dim(options.placeholder ?? '');
    out(`\r\u001b[2K${cyan('›')} ${shown ? shown.slice(start, start + width) : text}`);
    out(`\r\u001b[${2 + cursor - start}C`);
  };
  if (!redraw) out('> ');
  draw();
  await keys<void>((text, key, done) => {
    if (key.name === 'escape') throw new CancelledError();
    if (key.name === 'return' || key.name === 'enter') return done();
    if (key.name === 'backspace') {
      if (!cursor) return;
      value = value.slice(0, cursor - 1) + value.slice(cursor);
      cursor -= 1;
      if (!redraw) out('\b \b');
    } else if (key.name === 'delete') value = value.slice(0, cursor) + value.slice(cursor + 1);
    else if (key.name === 'left') cursor = Math.max(0, cursor - 1);
    else if (key.name === 'right') cursor = Math.min(value.length, cursor + 1);
    else if (key.name === 'home') cursor = 0;
    else if (key.name === 'end') cursor = value.length;
    else if (text && !key.ctrl && !key.meta && !key.sequence?.startsWith('\u001b')) {
      // A paste arrives in chunks; control characters never belong to a value.
      const clean = text.replace(/[\u0000-\u001f\u007f]/g, '');
      value = value.slice(0, cursor) + clean + value.slice(cursor);
      cursor += clean.length;
      if (!redraw) out(options.secret ? '•'.repeat(clean.length) : clean);
    } else return;
    draw();
  });
  out('\n');
  return value.trim() || fallback;
}

export async function promptConfirm(
  label: string,
  yesLabel: string,
  noLabel: string,
  initial = true,
) {
  const choice = await selectOption(
    [
      { value: true, label: yesLabel },
      { value: false, label: noLabel },
    ],
    initial ? 0 : 1,
    label,
  );
  if (choice === undefined) throw new CancelledError();
  return choice;
}

/** A pause between a result and the next menu. */
export async function waitForEnter(label: string) {
  if (!isInteractive()) throw new Error('Interactive setup requires a terminal.');
  out(`\n${dim(label)}\n`);
  await keys<void>((_text, key, done) => {
    if (key.name === 'escape') throw new CancelledError();
    if (key.name === 'return' || key.name === 'enter') done();
  });
}

import { installationPaths, readSettings } from '../../runtime/installation.js';
import { messages } from './messages.js';

export const languages = ['pl', 'en', 'de', 'fr', 'es'] as const;
export type Language = (typeof languages)[number];
export const languageNames: Record<Language, string> = {
  pl: 'Polski',
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
};
export function localeLanguage(locale: string | undefined): Language {
  const code = locale
    ?.trim()
    .toLowerCase()
    .split(/[-_.@]/)[0];
  return languages.includes(code as Language) ? (code as Language) : 'en';
}
/** The host command has no settings file of its own; it follows the deployment's language. */
let deploymentLanguage: string | undefined;
export function setDeploymentLanguage(language: string | undefined) {
  deploymentLanguage = language;
}
export function currentLanguage(): Language {
  let saved: string | undefined;
  try {
    saved = readSettings(installationPaths().config).JAMRELAY_LANGUAGE;
  } catch {
    /* CLI remains usable with unreadable config. */
  }
  return localeLanguage(
    process.env.JAMRELAY_LANGUAGE ||
      deploymentLanguage ||
      saved ||
      process.env.LC_ALL ||
      process.env.LC_MESSAGES ||
      process.env.LANG ||
      Intl.DateTimeFormat().resolvedOptions().locale,
  );
}
export type Message = keyof typeof messages;
export function translate(
  message: Message,
  language = currentLanguage(),
  ...values: unknown[]
): string {
  const row = messages[message];
  const template = language === 'en' ? message : row[language];
  return template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)] ?? ''));
}
export function translator(language: Language) {
  return (message: Message, ...values: unknown[]) => translate(message, language, ...values);
}
/** Messages with placeholders, most specific first, as patterns over finished English text. */
let patterns: Array<{ key: Message; match: RegExp; order: number[] }> | undefined;
function templates() {
  return (patterns ??= (Object.keys(messages) as Message[])
    .map((key) => ({ key, literal: key.replace(/\{\d+\}/g, '').trim().length }))
    .filter(({ key, literal }) => /\{\d+\}/.test(key) && literal >= 6)
    .sort((a, b) => b.literal - a.literal)
    .map(({ key }) => ({
      key,
      order: [...key.matchAll(/\{(\d+)\}/g)].map((found) => Number(found[1])),
      match: new RegExp(
        `^${key
          .split(/\{\d+\}/)
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('([\\s\\S]*?)')}$`,
      ),
    })));
}
/**
 * Translates application prose at the point of printing, so that errors and results stay
 * English for scripts and logs. Text the catalogue does not know (provider data, names,
 * commands) is returned as it is.
 */
export function knownMessage(message: string, language = currentLanguage()): string {
  if (language === 'en' || !message) return message;
  const [, mark = '', body = ''] = /^(\s*(?:(?:✓|✗|!|·|›) )?)([\s\S]*)$/.exec(message) ?? [];
  // Some catalogue entries carry their mark, most do not: try the whole text first.
  const candidates: Array<[string, string]> = mark
    ? [
        ['', message],
        [mark, body],
      ]
    : [['', body]];
  for (const [prefix, text] of candidates) {
    if (Object.hasOwn(messages, text)) return prefix + translate(text as Message, language);
    if (text.startsWith('Usage: ')) return prefix + translate('Usage', language) + text.slice(5);
    for (const { key, match, order } of templates()) {
      const found = match.exec(text);
      if (!found) continue;
      const values: string[] = [];
      order.forEach((index, at) => (values[index] = knownMessage(found[at + 1]!, language)));
      return prefix + translate(key, language, ...values);
    }
  }
  return message.includes('\n')
    ? message
        .split('\n')
        .map((line) => knownMessage(line, language))
        .join('\n')
    : message;
}
const errorLanguages = new WeakMap<object, Language>();
export function rememberErrorLanguage(error: unknown, language: Language) {
  if (error && typeof error === 'object') errorLanguages.set(error, language);
}
export function errorLanguage(error: unknown) {
  return error && typeof error === 'object'
    ? (errorLanguages.get(error) ?? currentLanguage())
    : currentLanguage();
}
const affirmative: Record<Language, readonly string[]> = {
  en: ['y', 'yes'],
  pl: ['t', 'tak'],
  de: ['j', 'ja'],
  fr: ['o', 'oui'],
  es: ['s', 'sí', 'si'],
};
const negative: Record<Language, readonly string[]> = {
  en: ['n', 'no'],
  pl: ['n', 'nie'],
  de: ['n', 'nein'],
  fr: ['n', 'non'],
  es: ['n', 'no'],
};
export function yesNo(value: string, language: Language): boolean | undefined {
  const answer = value.trim().toLowerCase();
  if ([...affirmative.en, ...affirmative[language]].includes(answer)) return true;
  if ([...negative.en, ...negative[language]].includes(answer)) return false;
  return undefined;
}
export const languagePrompt = 'Język / Language / Sprache / Langue / Idioma (1–5)';
export function selectLanguage(value: string, fallback: Language): Language | undefined {
  if (!value.trim()) return fallback;
  return languages[languages.findIndex((_, index) => String(index + 1) === value.trim())];
}

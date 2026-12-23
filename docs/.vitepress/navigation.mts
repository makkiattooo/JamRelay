export const locales = ['en', 'pl'] as const;
export type Locale = (typeof locales)[number];

type Section = { en: string; pl: string; items: Array<{ page: string; en: string; pl: string }> };

export const sections: Section[] = [
  {
    en: 'Start here',
    pl: 'Zacznij tutaj',
    items: [
      { page: 'guide/quick-start', en: 'Quick start', pl: 'Szybki start' },
      { page: 'guide/spotify', en: 'Connect Spotify', pl: 'Połącz Spotify' },
      { page: 'guide/clients', en: 'Connect an AI assistant', pl: 'Połącz asystenta AI' },
      { page: 'guide/public-access', en: 'Public address (HTTPS)', pl: 'Publiczny adres (HTTPS)' },
    ],
  },
  {
    en: 'Operate',
    pl: 'Obsługa',
    items: [
      { page: 'operations/updating', en: 'Update and roll back', pl: 'Aktualizacje i rollback' },
      { page: 'operations/backup', en: 'Backup and restore', pl: 'Backup i przywracanie' },
      { page: 'operations/upgrading', en: 'Upgrade from 1.x', pl: 'Przejście z 1.x' },
      { page: 'operations/troubleshooting', en: 'Troubleshooting', pl: 'Rozwiązywanie problemów' },
    ],
  },
  {
    en: 'Reference',
    pl: 'Dokumentacja techniczna',
    items: [
      { page: 'reference/tools', en: 'MCP tools', pl: 'Narzędzia MCP' },
      { page: 'reference/cli', en: 'Command line', pl: 'Wiersz poleceń' },
      { page: 'reference/environment', en: 'Environment variables', pl: 'Zmienne środowiskowe' },
    ],
  },
  {
    en: 'How it works',
    pl: 'Jak to działa',
    items: [
      { page: 'concepts/architecture', en: 'Architecture', pl: 'Architektura' },
      { page: 'concepts/security', en: 'Security and your data', pl: 'Bezpieczeństwo i dane' },
      { page: 'concepts/versioning', en: 'Versions and changelog', pl: 'Wersje i lista zmian' },
    ],
  },
];

export const pages = ['index', ...sections.flatMap((section) => section.items.map((i) => i.page))];

const prefix = (locale: Locale) => (locale === 'en' ? '' : `/${locale}`);

export const sidebar = (locale: Locale) =>
  sections.map((section) => ({
    text: section[locale],
    items: section.items.map((item) => ({
      text: item[locale],
      link: `${prefix(locale)}/${item.page}`,
    })),
  }));

export const nav = (locale: Locale) => [
  {
    text: locale === 'en' ? 'Quick start' : 'Szybki start',
    link: `${prefix(locale)}/guide/quick-start`,
  },
  { text: locale === 'en' ? 'Tools' : 'Narzędzia', link: `${prefix(locale)}/reference/tools` },
  { text: 'Changelog', link: `${prefix(locale)}/concepts/versioning` },
];

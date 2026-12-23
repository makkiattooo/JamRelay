import { defineConfig } from 'vitepress';
import { nav, sidebar } from './navigation.mts';

const repo = process.env.GITHUB_REPOSITORY ?? 'makkiattooo/JamRelay';
const base =
  process.env.DOCS_BASE ??
  (process.env.GITHUB_ACTIONS === 'true' ? `/${repo.split('/').at(-1)}/` : '/');

export default defineConfig({
  // Internal audit reports describe weaknesses; they are never part of the public site.
  srcExclude: ['audit/**'],
  title: 'JamRelay',
  description: 'Your own server that lets AI assistants manage your Spotify.',
  base,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', href: `${base}favicon.ico` }],
    ['meta', { name: 'theme-color', content: '#168da2' }],
  ],
  locales: {
    root: { label: 'English', lang: 'en', themeConfig: { nav: nav('en'), sidebar: sidebar('en') } },
    pl: {
      label: 'Polski',
      lang: 'pl',
      themeConfig: {
        nav: nav('pl'),
        sidebar: sidebar('pl'),
        outline: { label: 'Na tej stronie' },
        docFooter: { prev: 'Poprzednia', next: 'Następna' },
        lastUpdated: { text: 'Zaktualizowano' },
      },
    },
  },
  themeConfig: {
    logo: '/brand/jamrelay-icon-256.webp',
    outline: [2, 3],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: `https://github.com/${repo}` }],
    footer: {
      message: 'Unofficial community project. Not affiliated with Spotify or AI platform vendors.',
      copyright: 'AGPL-3.0-only',
    },
  },
});

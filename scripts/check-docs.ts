// Fails when a page in the navigation or a relative link does not exist, or a language lags.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { locales, pages } from '../docs/.vitepress/navigation.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const problems: string[] = [];

for (const locale of locales)
  for (const page of pages) {
    const file = join(docs, locale === 'en' ? '' : locale, `${page}.md`);
    if (!existsSync(file)) problems.push(`missing page ${relative(root, file)}`);
  }

async function markdown(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['.vitepress', 'audit', 'public', 'node_modules'].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await markdown(path)));
    else if (entry.name.endsWith('.md')) found.push(path);
  }
  return found;
}

for (const file of [...(await markdown(docs)), join(root, 'README.md')]) {
  const content = (await readFile(file, 'utf8')).replace(/```[\s\S]*?```/g, '');
  for (const [, target] of content.matchAll(/\]\((?!https?:|mailto:|#)([^)#]+)(?:#[^)]*)?\)/g)) {
    const base = target!.startsWith('/') ? join(docs, target!) : join(dirname(file), target!);
    const candidates = [base, `${base}.md`, join(base, 'index.md')];
    if (!candidates.some((candidate) => existsSync(candidate)))
      problems.push(`${relative(root, file)}: broken link ${target}`);
  }
}

// Headings are the skeleton of a page: a translation that lost one has fallen behind.
const headings = async (file: string) =>
  (await readFile(file, 'utf8'))
    .replace(/```[\s\S]*?```/g, '')
    .match(/^#{2,3} /gm)
    ?.join('') ?? '';
for (const locale of locales.slice(1))
  for (const page of pages) {
    const [original, translated] = [join(docs, `${page}.md`), join(docs, locale, `${page}.md`)];
    if (!existsSync(original) || !existsSync(translated)) continue;
    if ((await headings(original)) !== (await headings(translated)))
      problems.push(`${relative(root, translated)}: headings differ from the English page`);
  }

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Documentation OK: ${pages.length} pages in ${locales.length} languages.`);

// Generates the tool and environment references from the code, so they cannot go stale.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import * as z from 'zod/v4';
import { getToolSecurityMetadata } from '../src/mcp/tool-manifest.js';
import { registerTools, toolsetIncludes } from '../src/mcp/tools.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = resolve(root, 'docs');

type Tool = { name: string; description: string; inputSchema: Record<string, z.ZodType> };
const tools: Tool[] = [];
registerTools(
  {
    registerTool(name: string, config: { description?: string; inputSchema?: unknown }) {
      tools.push({
        name,
        description: config.description ?? '',
        inputSchema: (config.inputSchema ?? {}) as Record<string, z.ZodType>,
      });
      return undefined;
    },
  } as never,
  {} as never,
  undefined,
  true,
);

const text = {
  en: {
    title: 'MCP tools',
    intro:
      'Every tool the server can offer. A client only sees the tools its profile and permissions allow. Tools that change data default to a preview where `dry_run` exists.',
    groups: ['Read', 'Change', 'Remove or reorder'],
    head: '| Parameter | Type | Required |\n| --- | --- | --- |',
    permission: 'Permission',
    essential: 'Also in the `essential` profile.',
    yes: 'yes',
    no: 'no',
    none: 'No parameters.',
  },
  pl: {
    title: 'Narzędzia MCP',
    intro:
      'Wszystkie narzędzia, które serwer może udostępnić. Klient widzi tylko te, na które pozwala profil i jego uprawnienia. Narzędzia zmieniające dane domyślnie pokazują podgląd, jeśli mają `dry_run`. Opisy narzędzi są po angielsku, tak jak widzi je asystent AI.',
    groups: ['Odczyt', 'Zmiany', 'Usuwanie i przestawianie'],
    head: '| Parametr | Typ | Wymagany |\n| --- | --- | --- |',
    permission: 'Uprawnienie',
    essential: 'Dostępne także w profilu `essential`.',
    yes: 'tak',
    no: 'nie',
    none: 'Bez parametrów.',
  },
} as const;

const typeOf = (schema: any): string => {
  if (schema.enum) return schema.enum.map((value: unknown) => `\`${value}\``).join(', ');
  if (schema.type === 'array') return `list of ${typeOf(schema.items ?? {})}`;
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(' or ');
  return schema.type ?? 'object';
};

const escape = (value: string) => value.replace(/\|/g, '\\|').replace(/</g, '&lt;');

function toolPage(locale: keyof typeof text) {
  const t = text[locale];
  const lines = [`# ${t.title}`, '', t.intro, ''];
  const groups = [
    tools.filter((tool) => getToolSecurityMetadata(tool.name)!.readOnly),
    tools.filter((tool) => {
      const meta = getToolSecurityMetadata(tool.name)!;
      return !meta.readOnly && !meta.destructive;
    }),
    tools.filter((tool) => getToolSecurityMetadata(tool.name)!.destructive),
  ];
  groups.forEach((group, index) => {
    lines.push(`## ${t.groups[index]}`, '');
    for (const tool of [...group].sort((a, b) => a.name.localeCompare(b.name))) {
      const meta = getToolSecurityMetadata(tool.name)!;
      const schema = z.toJSONSchema(
        // Some tools pass a shape, others a ready object schema.
        (tool.inputSchema as any)._zod ? (tool.inputSchema as never) : z.object(tool.inputSchema),
        {
          io: 'input',
          unrepresentable: 'any',
        },
      ) as { properties?: Record<string, unknown>; required?: string[] };
      const rows = Object.entries(schema.properties ?? {}).map(
        ([name, property]) =>
          `| \`${name}\` | ${escape(typeOf(property))} | ${schema.required?.includes(name) ? t.yes : t.no} |`,
      );
      lines.push(
        `### ${tool.name}`,
        '',
        escape(tool.description),
        '',
        `${t.permission}: \`${meta.permission}\`.${toolsetIncludes('essential', tool.name) ? ' ' + t.essential : ''}`,
        '',
        ...(rows.length ? [t.head, ...rows] : [t.none]),
        '',
      );
    }
  });
  return lines.join('\n');
}

async function environmentPage(locale: 'en' | 'pl') {
  const example = await readFile(resolve(root, '.env.example'), 'utf8');
  const rows: string[] = [];
  let notes: string[] = [];
  for (const line of example.split(/\r?\n/)) {
    const variable = /^([A-Z][A-Z0-9_]+)=(.*)$/.exec(line);
    if (variable) {
      const [, name, value] = variable;
      const secret = /(SECRET|PASSWORD|TOKEN_ENCRYPTION_KEY|API_KEY$|_TOKEN$|_HASH)/.test(name!);
      rows.push(
        `| \`${name}\`${secret ? ' 🔒' : ''} | ${value ? `\`${value}\`` : ''} | ${escape(notes.join(' '))} |`,
      );
      notes = [];
    } else if (line.startsWith('#') && !/^#\s*=+/.test(line)) notes.push(line.slice(1).trim());
    else if (!line.trim()) notes = [];
  }
  const head =
    locale === 'en'
      ? '# Environment variables\n\nGenerated from `.env.example`. 🔒 marks a secret. A restart applies changes.\n\n| Variable | Example | Meaning |'
      : '# Zmienne środowiskowe\n\nGenerowane z `.env.example` (opisy po angielsku). 🔒 oznacza sekret. Zmiany działają po restarcie.\n\n| Zmienna | Przykład | Znaczenie |';
  return [head, '| --- | --- | --- |', ...rows, ''].join('\n');
}

for (const locale of ['en', 'pl'] as const) {
  const base = locale === 'en' ? docs : resolve(docs, locale);
  await mkdir(resolve(base, 'reference'), { recursive: true });
  for (const [name, content] of [
    ['tools', toolPage(locale)],
    ['environment', await environmentPage(locale)],
  ] as const) {
    const path = resolve(base, 'reference', `${name}.md`);
    await writeFile(
      path,
      await format(content, { ...(await resolveConfig(path)), filepath: path }),
    );
  }
}
console.log(`Documented ${tools.length} tools.`);

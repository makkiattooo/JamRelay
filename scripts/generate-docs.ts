// Generates the tool and environment references from the code, so they cannot go stale.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import * as z from 'zod/v4';
import { locales, type Locale } from '../docs/.vitepress/navigation.mts';
import { COMMANDS, GROUPS, type Group } from '../src/cli/commands.js';
import { LEGACY_TOOLS } from '../src/mcp/legacy-tools.js';
import {
  getToolSecurityMetadata,
  TOOLSETS,
  toolsetIncludes,
  type ToolsetProfile,
} from '../src/mcp/tool-manifest.js';
import { TOOL_DEFINITIONS } from '../src/mcp/tools/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = resolve(root, 'docs');

const text: Record<Locale, Record<string, string>> = {
  en: {
    title: 'MCP tools',
    intro:
      'Every tool the server can offer. A client sees only what its profile and permissions allow. Tools named `plan_…` never write; `apply_plan` carries out what they planned.',
    read: 'Read',
    change: 'Change',
    remove: 'Can remove or overwrite',
    head: 'Parameter | Type | Meaning',
    required: 'required',
    byDefault: 'default',
    permission: 'Permission',
    essential: 'In the `essential` profile.',
    none: 'No parameters.',
    list: 'list of',
    or: 'or',
    shared: 'Shared types',
    operations: 'Playlist operations',
    operationsIntro: 'For `operations` of `plan_playlist_edit` and `manage_recipes`.',
    profiles: 'Profiles',
    profilesIntro: 'Choose one with `JAMRELAY_TOOLSET`.',
    profilesHead: 'Profile | Number | Tools',
    all: 'all tools',
    old: 'Old tool names',
    oldIntro: 'Tools of 2.0 and earlier, and what replaces them.',
    oldHead: 'Old | New',
    envTitle: 'Environment variables',
    envIntro: 'Generated from `.env.example`. 🔒 marks a secret. A restart applies changes.',
    envHead: 'Variable | Example | Meaning',
  },
  pl: {
    title: 'Narzędzia MCP',
    intro:
      'Wszystkie narzędzia, które serwer może udostępnić. Klient widzi tylko te, na które pozwala profil i jego uprawnienia. Narzędzia `plan_…` niczego nie zapisują; zaplanowaną zmianę wykonuje `apply_plan`. Opisy są po angielsku, tak jak widzi je asystent.',
    read: 'Odczyt',
    change: 'Zmiany',
    remove: 'Mogą usuwać lub nadpisywać',
    head: 'Parametr | Typ | Znaczenie',
    required: 'wymagany',
    byDefault: 'domyślnie',
    permission: 'Uprawnienie',
    essential: 'W profilu `essential`.',
    none: 'Bez parametrów.',
    list: 'lista:',
    or: 'lub',
    shared: 'Wspólne typy',
    operations: 'Operacje na playliście',
    operationsIntro: 'Do pola `operations` w `plan_playlist_edit` i `manage_recipes`.',
    profiles: 'Profile',
    profilesIntro: 'Profil wybiera zmienna `JAMRELAY_TOOLSET`.',
    profilesHead: 'Profil | Liczba | Narzędzia',
    all: 'wszystkie narzędzia',
    old: 'Dawne nazwy narzędzi',
    oldIntro: 'Narzędzia z wersji 2.0 i starszych oraz to, co je zastępuje.',
    oldHead: 'Dawniej | Teraz',
    envTitle: 'Zmienne środowiskowe',
    envIntro:
      'Generowane z `.env.example`, opisy po angielsku. 🔒 oznacza sekret. Zmiany działają po restarcie.',
    envHead: 'Zmienna | Przykład | Znaczenie',
  },
  de: {
    title: 'MCP-Werkzeuge',
    intro:
      'Alle Werkzeuge, die der Server anbieten kann. Ein Client sieht nur, was sein Profil und seine Berechtigungen erlauben. Werkzeuge mit `plan_…` schreiben nie; `apply_plan` führt den Plan aus. Die Beschreibungen sind englisch, so wie der Assistent sie sieht.',
    read: 'Lesen',
    change: 'Ändern',
    remove: 'Können entfernen oder überschreiben',
    head: 'Parameter | Typ | Bedeutung',
    required: 'erforderlich',
    byDefault: 'Standard',
    permission: 'Berechtigung',
    essential: 'Im Profil `essential`.',
    none: 'Keine Parameter.',
    list: 'Liste von',
    or: 'oder',
    shared: 'Gemeinsame Typen',
    operations: 'Playlist-Operationen',
    operationsIntro: 'Für `operations` in `plan_playlist_edit` und `manage_recipes`.',
    profiles: 'Profile',
    profilesIntro: 'Die Auswahl erfolgt mit `JAMRELAY_TOOLSET`.',
    profilesHead: 'Profil | Anzahl | Werkzeuge',
    all: 'alle Werkzeuge',
    old: 'Frühere Namen',
    oldIntro: 'Werkzeuge aus 2.0 und älter und ihr Ersatz.',
    oldHead: 'Früher | Jetzt',
    envTitle: 'Umgebungsvariablen',
    envIntro:
      'Erzeugt aus `.env.example`, Beschreibungen auf Englisch. 🔒 kennzeichnet ein Geheimnis. Änderungen gelten nach einem Neustart.',
    envHead: 'Variable | Beispiel | Bedeutung',
  },
  es: {
    title: 'Herramientas MCP',
    intro:
      'Todas las herramientas que puede ofrecer el servidor. Un cliente solo ve lo que permiten su perfil y sus permisos. Las herramientas `plan_…` nunca escriben; `apply_plan` ejecuta lo planeado. Las descripciones están en inglés, tal como las ve el asistente.',
    read: 'Lectura',
    change: 'Cambios',
    remove: 'Pueden eliminar o sobrescribir',
    head: 'Parámetro | Tipo | Significado',
    required: 'obligatorio',
    byDefault: 'por defecto',
    permission: 'Permiso',
    essential: 'En el perfil `essential`.',
    none: 'Sin parámetros.',
    list: 'lista de',
    or: 'o',
    shared: 'Tipos compartidos',
    operations: 'Operaciones de playlist',
    operationsIntro: 'Para `operations` en `plan_playlist_edit` y `manage_recipes`.',
    profiles: 'Perfiles',
    profilesIntro: 'Se elige con `JAMRELAY_TOOLSET`.',
    profilesHead: 'Perfil | Número | Herramientas',
    all: 'todas las herramientas',
    old: 'Nombres antiguos',
    oldIntro: 'Herramientas de 2.0 y anteriores, y lo que las sustituye.',
    oldHead: 'Antes | Ahora',
    envTitle: 'Variables de entorno',
    envIntro:
      'Generado a partir de `.env.example`, descripciones en inglés. 🔒 marca un secreto. Los cambios se aplican al reiniciar.',
    envHead: 'Variable | Ejemplo | Significado',
  },
  fr: {
    title: 'Outils MCP',
    intro:
      'Tous les outils que le serveur peut proposer. Un client ne voit que ce que permettent son profil et ses autorisations. Les outils `plan_…` n’écrivent jamais ; `apply_plan` exécute ce qui est prévu. Les descriptions sont en anglais, telles que l’assistant les voit.',
    read: 'Lecture',
    change: 'Modification',
    remove: 'Peuvent supprimer ou écraser',
    head: 'Paramètre | Type | Signification',
    required: 'obligatoire',
    byDefault: 'par défaut',
    permission: 'Autorisation',
    essential: 'Dans le profil `essential`.',
    none: 'Aucun paramètre.',
    list: 'liste de',
    or: 'ou',
    shared: 'Types partagés',
    operations: 'Opérations de playlist',
    operationsIntro: 'Pour `operations` dans `plan_playlist_edit` et `manage_recipes`.',
    profiles: 'Profils',
    profilesIntro: 'Le choix se fait avec `JAMRELAY_TOOLSET`.',
    profilesHead: 'Profil | Nombre | Outils',
    all: 'tous les outils',
    old: 'Anciens noms',
    oldIntro: 'Outils de la version 2.0 et antérieures, et leurs remplaçants.',
    oldHead: 'Avant | Maintenant',
    envTitle: 'Variables d’environnement',
    envIntro:
      'Généré à partir de `.env.example`, descriptions en anglais. 🔒 signale un secret. Les changements s’appliquent au redémarrage.',
    envHead: 'Variable | Exemple | Signification',
  },
};

type Schema = Record<string, any>;
const shared = new Map<string, Schema>();
let operations: Schema[] = [];

const schemaOf = (input: any): Schema => {
  const { $defs, ...schema } = z.toJSONSchema(input._zod ? input : z.strictObject(input), {
    io: 'input',
    unrepresentable: 'any',
  }) as Schema;
  for (const [name, definition] of Object.entries($defs ?? {}))
    shared.set(name, definition as Schema);
  return schema;
};
const tools = TOOL_DEFINITIONS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  schema: schemaOf(tool.input),
  security: getToolSecurityMetadata(tool.name)!,
}));
const isOperations = (schema: Schema) => Boolean(schema.oneOf?.[0]?.properties?.op);
operations = tools
  .flatMap((tool) => Object.values<Schema>(tool.schema.properties ?? {}))
  .find((property) => property.items && isOperations(property.items))!.items.oneOf;

const escape = (value: string) =>
  value.replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/\{\{/g, '{ {');
const table = (head: string, rows: string[]) => [
  `| ${head} |`,
  `|${' --- |'.repeat(head.split(' | ').length)}`,
  ...rows,
  '',
];

function toolPage(locale: Locale) {
  const t = text[locale];
  const anchor = (title: string) => title.toLowerCase().replace(/ /g, '-');
  const typeOf = (schema: Schema): string => {
    if (schema.$ref) {
      const name = schema.$ref.split('/').at(-1);
      return `[${name}](#${name.toLowerCase()})`;
    }
    if (isOperations(schema)) return `[${t.operations}](#operations)`;
    if (schema.const !== undefined) return `\`${schema.const}\``;
    if (schema.enum) return schema.enum.map((value: unknown) => `\`${value}\``).join(', ');
    if (schema.type === 'array') return `${t.list} ${typeOf(schema.items ?? {})}`;
    const choices = schema.anyOf ?? schema.oneOf;
    if (choices) return [...new Set(choices.map(typeOf))].join(` ${t.or} `);
    if (schema.type === 'object' && schema.properties)
      return Object.entries<Schema>(schema.properties)
        .map(([name, value]) => `\`${name}\`: ${typeOf(value)}`)
        .join('; ');
    return schema.type ?? 'object';
  };
  const parameters = (schema: Schema, skip: string[] = []) => {
    const rows = Object.entries<Schema>(schema.properties ?? {})
      .filter(([name]) => !skip.includes(name))
      .map(([name, property]) => {
        const notes = [
          schema.required?.includes(name) ? `**${t.required}**` : '',
          property.description ? escape(property.description).replace(/\.$/, '') : '',
          property.default !== undefined && property.default !== null
            ? `${t.byDefault}: \`${JSON.stringify(property.default).replaceAll('"', '')}\``
            : '',
        ].filter(Boolean);
        return `| \`${name}\` | ${escape(typeOf(property)).replaceAll('&lt;', '<')} | ${notes.join('. ')} |`;
      });
    return rows.length ? table(t.head!, rows) : [t.none!, ''];
  };

  const lines = [`# ${t.title}`, '', t.intro!, ''];
  const groups: Array<[string, typeof tools]> = [
    [t.read!, tools.filter((tool) => tool.security.readOnly)],
    [t.change!, tools.filter((tool) => !tool.security.readOnly && !tool.security.destructive)],
    [t.remove!, tools.filter((tool) => tool.security.destructive)],
  ];
  for (const [title, group] of groups) {
    lines.push(`## ${title}`, '');
    for (const tool of group)
      lines.push(
        `### ${tool.name}`,
        '',
        escape(tool.description),
        '',
        `${t.permission}: \`${tool.security.permission}\`.${toolsetIncludes('essential', tool.name) ? ` ${t.essential}` : ''}`,
        '',
        ...parameters(tool.schema),
      );
  }
  lines.push(`## ${t.operations} {#operations}`, '', t.operationsIntro!, '');
  for (const operation of operations)
    lines.push(
      `### ${typeOf(operation.properties.op).replaceAll('`', '')} {#op-${anchor(typeOf(operation.properties.op).replace(/[`,]/g, ''))}}`,
      '',
      ...parameters(operation, ['op']),
    );
  lines.push(`## ${t.shared}`, '');
  for (const [name, definition] of [...shared].sort(([a], [b]) => a.localeCompare(b)))
    lines.push(
      `### ${name}`,
      '',
      escape(definition.description ?? ''),
      '',
      ...parameters(definition),
    );
  lines.push(
    `## ${t.profiles} {#profiles}`,
    '',
    t.profilesIntro!,
    '',
    ...table(
      t.profilesHead!,
      (Object.keys(TOOLSETS) as ToolsetProfile[]).map((name) => {
        const names = TOOLSETS[name] as readonly string[];
        return `| \`${name}\` | ${names.length} | ${names.length === tools.length ? t.all : names.map((x) => `\`${x}\``).join(', ')} |`;
      }),
    ),
    `## ${t.old} {#old-tool-names}`,
    '',
    t.oldIntro!,
    '',
    ...table(
      t.oldHead!,
      Object.entries(LEGACY_TOOLS).map(
        ([name, { how }]) =>
          `| \`${name}\` | ${escape(how.replace(/^Call /, '').replace(/\.$/, ''))} |`,
      ),
    ),
  );
  return lines.join('\n');
}

async function environmentPage(locale: Locale) {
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
  const t = text[locale];
  return [`# ${t.envTitle}`, '', t.envIntro, '', ...table(t.envHead!, rows)].join('\n');
}

const cliText = JSON.parse(await readFile(resolve(root, 'scripts/cli-doc-text.json'), 'utf8')) as {
  title: Record<Locale, string>;
  intro: Record<Locale, string>;
  head: Record<Locale, string>;
  sections: Array<{ id: string; title: Record<Locale, string>; body: Record<Locale, string> }>;
};

function cliPage(locale: Locale) {
  const lines = [`# ${cliText.title[locale]}`, '', cliText.intro[locale], ''];
  for (const group of Object.keys(GROUPS) as Group[])
    lines.push(
      `## ${GROUPS[group][locale]} {#${group}}`,
      '',
      ...table(
        cliText.head[locale],
        COMMANDS.filter((command) => command.group === group && !command.hidden).map(
          (command) =>
            `| \`jamrelay ${escape(command.usage ?? command.name).replaceAll('&lt;', '<')}\` | ${escape(command.summary[locale]).replaceAll('&lt;', '<')} | ${(command.flags ?? []).map((flag) => `\`${flag.replace(/=$/, ' …')}\``).join(' ')} |`,
        ),
      ),
    );
  for (const section of cliText.sections)
    lines.push(`## ${section.title[locale]} {#${section.id}}`, '', section.body[locale], '');
  return lines.join('\n');
}

for (const locale of locales) {
  const base = locale === 'en' ? docs : resolve(docs, locale);
  await mkdir(resolve(base, 'reference'), { recursive: true });
  for (const [name, content] of [
    ['tools', toolPage(locale)],
    ['environment', await environmentPage(locale)],
    ['cli', cliPage(locale)],
  ] as const) {
    const path = resolve(base, 'reference', `${name}.md`);
    await writeFile(
      path,
      await format(content, { ...(await resolveConfig(path)), filepath: path }),
    );
  }
}
console.log(`Documented ${tools.length} tools in ${locales.length} languages.`);

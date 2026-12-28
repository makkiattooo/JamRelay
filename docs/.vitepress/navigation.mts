export const locales = ['en', 'pl', 'de', 'es', 'fr'] as const;
export type Locale = (typeof locales)[number];
/** One text per language, in the order of `locales`. */
type Text = [en: string, pl: string, de: string, es: string, fr: string];
const pick = (text: Text, locale: Locale) => text[locales.indexOf(locale)]!;

const sections: Array<{ title: Text; items: Array<[page: string, title: Text]> }> = [
  {
    title: ['Start here', 'Zacznij tutaj', 'Erste Schritte', 'Primeros pasos', 'Pour commencer'],
    items: [
      [
        'guide/quick-start',
        ['Quick start', 'Szybki start', 'Schnellstart', 'Inicio rápido', 'Démarrage rapide'],
      ],
      [
        'guide/installation',
        [
          'Install JamRelay',
          'Zainstaluj JamRelay',
          'JamRelay installieren',
          'Instalar JamRelay',
          'Installer JamRelay',
        ],
      ],
      [
        'guide/spotify',
        [
          'Connect Spotify',
          'Połącz Spotify',
          'Spotify verbinden',
          'Conectar Spotify',
          'Connecter Spotify',
        ],
      ],
      [
        'guide/clients',
        [
          'Connect an AI assistant',
          'Połącz asystenta AI',
          'KI-Assistenten verbinden',
          'Conectar un asistente de IA',
          'Connecter un assistant IA',
        ],
      ],
      [
        'guide/public-access',
        [
          'Public address (HTTPS)',
          'Publiczny adres (HTTPS)',
          'Öffentliche Adresse (HTTPS)',
          'Dirección pública (HTTPS)',
          'Adresse publique (HTTPS)',
        ],
      ],
    ],
  },
  {
    title: ['Use it', 'Korzystanie', 'Benutzen', 'Uso', 'Utilisation'],
    items: [
      [
        'guide/examples',
        [
          'What to ask for',
          'O co prosić',
          'Was du fragen kannst',
          'Qué puedes pedir',
          'Que demander',
        ],
      ],
      ['guide/playlists', ['Playlists', 'Playlisty', 'Playlists', 'Playlists', 'Playlists']],
      [
        'guide/personalisation',
        [
          'Personalisation',
          'Personalizacja',
          'Personalisierung',
          'Personalización',
          'Personnalisation',
        ],
      ],
    ],
  },
  {
    title: ['Operate', 'Obsługa', 'Betrieb', 'Administración', 'Exploitation'],
    items: [
      [
        'operations/docker',
        [
          'Docker and settings',
          'Docker i ustawienia',
          'Docker und Einstellungen',
          'Docker y ajustes',
          'Docker et réglages',
        ],
      ],
      [
        'operations/updating',
        [
          'Update and roll back',
          'Aktualizacje i rollback',
          'Aktualisieren und zurückkehren',
          'Actualizar y volver atrás',
          'Mettre à jour et revenir en arrière',
        ],
      ],
      [
        'operations/backup',
        [
          'Backup and restore',
          'Backup i przywracanie',
          'Sichern und wiederherstellen',
          'Copia y restauración',
          'Sauvegarde et restauration',
        ],
      ],
      [
        'operations/upgrading',
        [
          'Upgrade guide',
          'Przejście na nową wersję',
          'Umstieg auf eine neue Version',
          'Guía de migración',
          'Guide de migration',
        ],
      ],
      [
        'operations/troubleshooting',
        [
          'Troubleshooting',
          'Rozwiązywanie problemów',
          'Fehlerbehebung',
          'Solución de problemas',
          'Dépannage',
        ],
      ],
    ],
  },
  {
    title: ['Reference', 'Dokumentacja techniczna', 'Referenz', 'Referencia', 'Référence'],
    items: [
      [
        'reference/tools',
        ['MCP tools', 'Narzędzia MCP', 'MCP-Werkzeuge', 'Herramientas MCP', 'Outils MCP'],
      ],
      [
        'reference/cli',
        [
          'Command line',
          'Wiersz poleceń',
          'Befehlszeile',
          'Línea de comandos',
          'Ligne de commande',
        ],
      ],
      [
        'reference/environment',
        [
          'Environment variables',
          'Zmienne środowiskowe',
          'Umgebungsvariablen',
          'Variables de entorno',
          'Variables d’environnement',
        ],
      ],
    ],
  },
  {
    title: [
      'How it works',
      'Jak to działa',
      'Wie es funktioniert',
      'Cómo funciona',
      'Fonctionnement',
    ],
    items: [
      [
        'concepts/architecture',
        ['Architecture', 'Architektura', 'Architektur', 'Arquitectura', 'Architecture'],
      ],
      [
        'concepts/security',
        [
          'Security and your data',
          'Bezpieczeństwo i dane',
          'Sicherheit und deine Daten',
          'Seguridad y tus datos',
          'Sécurité et vos données',
        ],
      ],
      [
        'concepts/development',
        ['Development', 'Rozwój projektu', 'Entwicklung', 'Desarrollo', 'Développement'],
      ],
      [
        'concepts/versioning',
        [
          'Versions and changelog',
          'Wersje i lista zmian',
          'Versionen und Änderungen',
          'Versiones y cambios',
          'Versions et changements',
        ],
      ],
    ],
  },
];

export const pages = ['index', ...sections.flatMap(({ items }) => items.map(([page]) => page))];

const prefix = (locale: Locale) => (locale === 'en' ? '' : `/${locale}`);

const sidebar = (locale: Locale) =>
  sections.map(({ title, items }) => ({
    text: pick(title, locale),
    items: items.map(([page, text]) => ({
      text: pick(text, locale),
      link: `${prefix(locale)}/${page}`,
    })),
  }));

const nav = (locale: Locale) =>
  (
    [
      ['guide/quick-start', sections[0]!.items[0]![1]],
      ['guide/examples', sections[1]!.items[0]![1]],
      ['reference/tools', ['Tools', 'Narzędzia', 'Werkzeuge', 'Herramientas', 'Outils']],
      ['concepts/versioning', ['Changelog', 'Lista zmian', 'Änderungen', 'Cambios', 'Changements']],
    ] as Array<[string, Text]>
  ).map(([page, text]) => ({ text: pick(text, locale), link: `${prefix(locale)}/${page}` }));

const labels: Text = ['English', 'Polski', 'Deutsch', 'Español', 'Français'];
const texts: Record<string, Text> = {
  outline: [
    'On this page',
    'Na tej stronie',
    'Auf dieser Seite',
    'En esta página',
    'Sur cette page',
  ],
  prev: ['Previous page', 'Poprzednia', 'Vorherige Seite', 'Anterior', 'Page précédente'],
  next: ['Next page', 'Następna', 'Nächste Seite', 'Siguiente', 'Page suivante'],
  updated: [
    'Last updated',
    'Zaktualizowano',
    'Zuletzt geändert',
    'Última actualización',
    'Dernière mise à jour',
  ],
  menu: ['Menu', 'Menu', 'Menü', 'Menú', 'Menu'],
  top: ['Return to top', 'Do góry', 'Nach oben', 'Volver arriba', 'Retour en haut'],
  language: [
    'Change language',
    'Zmień język',
    'Sprache ändern',
    'Cambiar idioma',
    'Changer de langue',
  ],
};

/** The `locales` block of the site configuration. */
export const siteLocales = Object.fromEntries(
  locales.map((locale) => {
    const text = (key: string) => pick(texts[key]!, locale);
    return [
      locale === 'en' ? 'root' : locale,
      {
        label: pick(labels, locale),
        lang: locale,
        themeConfig: {
          nav: nav(locale),
          sidebar: sidebar(locale),
          outline: { level: [2, 3] as [number, number], label: text('outline') },
          docFooter: { prev: text('prev'), next: text('next') },
          lastUpdated: { text: text('updated') },
          sidebarMenuLabel: text('menu'),
          returnToTopLabel: text('top'),
          langMenuLabel: text('language'),
        },
      },
    ];
  }),
);

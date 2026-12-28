/**
 * Every command the CLI offers. Parsing, help, shell completion and the documented command
 * reference all come from this list, so they cannot disagree with each other.
 */
import type { Language } from './i18n/index.js';

export type Text = Record<Language, string>;
export type Group = 'setup' | 'service' | 'connections' | 'updates' | 'data' | 'information';

export type Command = {
  name: string;
  group: Group;
  usage?: string;
  summary: Text;
  /** Flags besides the global ones. A trailing `=` means the flag takes a value. */
  flags?: string[];
  /** The server must not be running while this changes its files. */
  offline?: boolean;
  /** Runs on the machine that hosts the container, not inside it. */
  host?: boolean;
  hidden?: boolean;
  examples?: string[];
};

export const GLOBAL_FLAGS = [
  '--help',
  '--json',
  '--quiet',
  '--verbose',
  '--debug',
  '--no-color',
  '--yes',
];

export const GROUPS: Record<Group, Text> = {
  setup: {
    en: 'Setup and configuration',
    pl: 'Instalacja i konfiguracja',
    de: 'Einrichtung und Konfiguration',
    fr: 'Installation et configuration',
    es: 'Instalación y configuración',
  },
  service: {
    en: 'Service and diagnostics',
    pl: 'Usługa i diagnostyka',
    de: 'Dienst und Diagnose',
    fr: 'Service et diagnostic',
    es: 'Servicio y diagnóstico',
  },
  connections: {
    en: 'Music services and MCP clients',
    pl: 'Serwisy muzyczne i klienci MCP',
    de: 'Musikdienste und MCP-Clients',
    fr: 'Services musicaux et clients MCP',
    es: 'Servicios de música y clientes MCP',
  },
  updates: {
    en: 'Updates',
    pl: 'Aktualizacje',
    de: 'Updates',
    fr: 'Mises à jour',
    es: 'Actualizaciones',
  },
  data: {
    en: 'Backups and data',
    pl: 'Kopie i dane',
    de: 'Sicherungen und Daten',
    fr: 'Sauvegardes et données',
    es: 'Copias y datos',
  },
  information: {
    en: 'Information',
    pl: 'Informacje',
    de: 'Informationen',
    fr: 'Informations',
    es: 'Información',
  },
};

const t = (en: string, pl: string, de: string, fr: string, es: string): Text => ({
  en,
  pl,
  de,
  fr,
  es,
});

export const COMMANDS: Command[] = [
  {
    name: 'setup',
    group: 'setup',
    flags: ['--yes'],
    offline: true,
    summary: t(
      'Install or review the installation (safe to repeat)',
      'Instalacja lub przegląd instalacji (można powtarzać)',
      'Installieren oder prüfen (wiederholbar)',
      'Installer ou vérifier l’installation (répétable)',
      'Instalar o revisar la instalación (repetible)',
    ),
    examples: ['jamrelay setup', 'jamrelay setup --yes'],
  },
  {
    name: 'config',
    group: 'setup',
    offline: true,
    summary: t(
      'Guided editing of the configuration (same as `config edit`)',
      'Edycja konfiguracji krok po kroku (jak `config edit`)',
      'Geführte Bearbeitung (wie `config edit`)',
      'Modification guidée (comme `config edit`)',
      'Edición guiada (igual que `config edit`)',
    ),
  },
  {
    name: 'config show',
    group: 'setup',
    summary: t(
      'All settings; secrets are masked',
      'Wszystkie ustawienia; sekrety są ukryte',
      'Alle Einstellungen; Geheimnisse verdeckt',
      'Tous les réglages ; secrets masqués',
      'Todos los ajustes; secretos ocultos',
    ),
  },
  {
    name: 'config get',
    group: 'setup',
    usage: 'config get KEY',
    summary: t(
      'Print one setting',
      'Wypisz jedno ustawienie',
      'Eine Einstellung ausgeben',
      'Afficher un réglage',
      'Mostrar un ajuste',
    ),
    examples: ['jamrelay config get PUBLIC_BASE_URL'],
  },
  {
    name: 'config set',
    group: 'setup',
    usage: 'config set KEY VALUE',
    summary: t(
      'Change one setting after validating it',
      'Zmień jedno ustawienie po walidacji',
      'Eine Einstellung nach Prüfung ändern',
      'Modifier un réglage après validation',
      'Cambiar un ajuste tras validarlo',
    ),
    examples: ['jamrelay config set LOG_LEVEL debug'],
  },
  {
    name: 'config edit',
    group: 'setup',
    offline: true,
    summary: t(
      'Guided editing of the configuration',
      'Edycja konfiguracji krok po kroku',
      'Geführte Bearbeitung',
      'Modification guidée',
      'Edición guiada',
    ),
  },
  {
    name: 'config validate',
    group: 'setup',
    summary: t(
      'Check the configuration',
      'Sprawdź konfigurację',
      'Konfiguration prüfen',
      'Vérifier la configuration',
      'Validar la configuración',
    ),
  },
  {
    name: 'owner password',
    group: 'setup',
    offline: true,
    summary: t(
      'Set or change the owner password',
      'Ustaw lub zmień hasło właściciela',
      'Besitzerpasswort festlegen',
      'Définir le mot de passe propriétaire',
      'Definir la contraseña del propietario',
    ),
  },
  {
    name: 'onboard',
    group: 'setup',
    summary: t(
      'Management menu',
      'Menu zarządzania',
      'Verwaltungsmenü',
      'Menu de gestion',
      'Menú de gestión',
    ),
  },
  {
    name: 'connectivity',
    group: 'setup',
    summary: t(
      'Configure or check public access',
      'Konfiguracja lub test dostępu z sieci',
      'Öffentlichen Zugriff einrichten oder prüfen',
      'Configurer ou tester l’accès public',
      'Configurar o comprobar el acceso público',
    ),
  },
  {
    name: 'start',
    group: 'service',
    summary: t(
      'Start the server',
      'Uruchom serwer',
      'Server starten',
      'Démarrer le serveur',
      'Iniciar el servidor',
    ),
  },
  {
    name: 'stop',
    group: 'service',
    host: true,
    summary: t(
      'Stop the server',
      'Zatrzymaj serwer',
      'Server stoppen',
      'Arrêter le serveur',
      'Detener el servidor',
    ),
  },
  {
    name: 'restart',
    group: 'service',
    host: true,
    summary: t(
      'Restart the server and wait until it is healthy',
      'Restart serwera z czekaniem na gotowość',
      'Neu starten und auf Bereitschaft warten',
      'Redémarrer et attendre que tout soit prêt',
      'Reiniciar y esperar a que esté listo',
    ),
  },
  {
    name: 'status',
    group: 'service',
    summary: t(
      'Operational overview',
      'Stan instalacji',
      'Betriebsübersicht',
      'Vue d’ensemble',
      'Estado general',
    ),
  },
  {
    name: 'health',
    group: 'service',
    summary: t(
      'Is the server ready? Exit code 0 or 1',
      'Czy serwer jest gotowy? Kod wyjścia 0 lub 1',
      'Ist der Server bereit? Exit-Code 0 oder 1',
      'Le serveur est-il prêt ? Code 0 ou 1',
      '¿Está listo el servidor? Código 0 o 1',
    ),
  },
  {
    name: 'logs',
    group: 'service',
    host: true,
    flags: ['--tail=', '--since=', '--follow', '--errors', '--grep='],
    summary: t(
      'Server logs',
      'Logi serwera',
      'Serverprotokolle',
      'Journaux du serveur',
      'Registros del servidor',
    ),
    examples: ['jamrelay logs --tail 100 --follow', 'jamrelay logs --since 1h --errors'],
  },
  {
    name: 'doctor',
    group: 'service',
    flags: ['--fix'],
    summary: t(
      'Find problems; `--fix` repairs the safe ones',
      'Znajdź problemy; `--fix` naprawia bezpieczne',
      'Probleme finden; `--fix` behebt sichere',
      'Trouver les problèmes ; `--fix` répare les sûrs',
      'Buscar problemas; `--fix` repara los seguros',
    ),
  },
  {
    name: 'diagnostics',
    group: 'service',
    summary: t(
      'State details for troubleshooting',
      'Szczegóły stanu do diagnozy',
      'Zustandsdetails',
      'Détails de l’état',
      'Detalles del estado',
    ),
  },
  {
    name: 'audit list',
    group: 'service',
    usage: 'audit list [COUNT]',
    summary: t(
      'Recent changes made by clients',
      'Ostatnie zmiany wykonane przez klientów',
      'Letzte Änderungen der Clients',
      'Modifications récentes des clients',
      'Cambios recientes de los clientes',
    ),
  },
  {
    name: 'jobs list',
    group: 'service',
    summary: t(
      'Background tasks',
      'Zadania w tle',
      'Hintergrundaufgaben',
      'Tâches de fond',
      'Tareas en segundo plano',
    ),
  },
  {
    name: 'jobs inspect',
    group: 'service',
    usage: 'jobs inspect ID',
    summary: t('One task', 'Jedno zadanie', 'Eine Aufgabe', 'Une tâche', 'Una tarea'),
  },
  {
    name: 'jobs cancel',
    group: 'service',
    usage: 'jobs cancel ID',
    summary: t(
      'Cancel a task',
      'Anuluj zadanie',
      'Aufgabe abbrechen',
      'Annuler une tâche',
      'Cancelar una tarea',
    ),
  },
  {
    name: 'jobs resume',
    group: 'service',
    usage: 'jobs resume ID',
    summary: t(
      'Resume a task',
      'Wznów zadanie',
      'Aufgabe fortsetzen',
      'Reprendre une tâche',
      'Reanudar una tarea',
    ),
  },
  {
    name: 'connect provider',
    group: 'connections',
    usage: 'connect provider spotify',
    summary: t(
      'Connect or re-authorize Spotify',
      'Połącz lub autoryzuj ponownie Spotify',
      'Spotify verbinden oder neu autorisieren',
      'Connecter ou réautoriser Spotify',
      'Conectar o reautorizar Spotify',
    ),
  },
  {
    name: 'connect client',
    group: 'connections',
    usage: 'connect client NAME',
    flags: ['--verify'],
    summary: t(
      'Instructions for ChatGPT, Claude and others',
      'Instrukcja dla ChatGPT, Claude i innych',
      'Anleitung für ChatGPT, Claude u. a.',
      'Instructions pour ChatGPT, Claude, etc.',
      'Instrucciones para ChatGPT, Claude y otros',
    ),
    examples: ['jamrelay connect client chatgpt', 'jamrelay connect client claude --verify'],
  },
  {
    name: 'connections list',
    group: 'connections',
    summary: t(
      'Connected music accounts',
      'Połączone konta muzyczne',
      'Verbundene Konten',
      'Comptes connectés',
      'Cuentas conectadas',
    ),
  },
  {
    name: 'connections inspect',
    group: 'connections',
    usage: 'connections inspect [ID]',
    summary: t(
      'Scopes, missing permissions and rate limits',
      'Zakresy, brakujące uprawnienia i limity',
      'Berechtigungen und Limits',
      'Autorisations et quotas',
      'Permisos y límites',
    ),
  },
  {
    name: 'clients list',
    group: 'connections',
    summary: t(
      'Registered MCP clients',
      'Zarejestrowani klienci MCP',
      'Registrierte MCP-Clients',
      'Clients MCP enregistrés',
      'Clientes MCP registrados',
    ),
  },
  {
    name: 'clients show',
    group: 'connections',
    usage: 'clients show ID',
    summary: t('One client', 'Jeden klient', 'Ein Client', 'Un client', 'Un cliente'),
  },
  {
    name: 'clients permissions',
    group: 'connections',
    usage: 'clients permissions [set] ID',
    flags: ['--permissions=', '--connections=', '--tools='],
    summary: t(
      'See or change what a client may do',
      'Uprawnienia klienta',
      'Rechte eines Clients',
      'Droits d’un client',
      'Permisos de un cliente',
    ),
  },
  {
    name: 'clients policy',
    group: 'connections',
    usage: 'clients policy [set]',
    flags: ['--permissions=', '--tools='],
    summary: t(
      'Default permissions for new clients',
      'Domyślne uprawnienia nowych klientów',
      'Standardrechte neuer Clients',
      'Droits par défaut',
      'Permisos predeterminados',
    ),
  },
  {
    name: 'clients revoke',
    group: 'connections',
    usage: 'clients revoke ID',
    summary: t(
      'Remove a client’s access',
      'Odbierz dostęp klientowi',
      'Zugriff entziehen',
      'Retirer l’accès',
      'Retirar el acceso',
    ),
  },
  {
    name: 'tools list',
    group: 'connections',
    summary: t(
      'MCP tools offered to clients',
      'Narzędzia MCP dla klientów',
      'Angebotene MCP-Werkzeuge',
      'Outils MCP proposés',
      'Herramientas MCP ofrecidas',
    ),
  },
  {
    name: 'update',
    group: 'updates',
    host: true,
    flags: [
      '--check',
      '--dry-run',
      '--channel=',
      '--version=',
      '--docker',
      '--npm',
      '--source',
      '--stop=',
      '--start=',
      '--health=',
      '--refresh',
      '--offline',
    ],
    summary: t(
      'Install the latest release, with backup and rollback',
      'Zainstaluj nową wersję (z kopią i powrotem)',
      'Neue Version installieren (mit Sicherung)',
      'Installer la dernière version (avec sauvegarde)',
      'Instalar la última versión (con copia)',
    ),
    examples: ['jamrelay update --check', 'jamrelay update --yes'],
  },
  {
    name: 'update history',
    group: 'updates',
    host: true,
    summary: t(
      'Past updates and rollbacks',
      'Historia aktualizacji',
      'Update-Verlauf',
      'Historique des mises à jour',
      'Historial de actualizaciones',
    ),
  },
  {
    name: 'update register',
    group: 'updates',
    host: true,
    flags: ['--docker', '--npm', '--source', '--stop=', '--start=', '--health='],
    summary: t(
      'Tell the updater which installation to manage',
      'Wskaż instalację do aktualizacji',
      'Zu verwaltende Installation angeben',
      'Indiquer l’installation à gérer',
      'Indicar la instalación a gestionar',
    ),
  },
  {
    name: 'update channel',
    group: 'updates',
    usage: 'update channel [stable|beta|nightly]',
    host: true,
    summary: t(
      'Show or choose the release channel',
      'Kanał wydań',
      'Release-Kanal',
      'Canal de version',
      'Canal de versiones',
    ),
  },
  {
    name: 'update check',
    group: 'updates',
    host: true,
    hidden: true,
    flags: ['--refresh', '--offline'],
    summary: t(
      'Same as `update --check`',
      'To samo co `update --check`',
      'Wie `update --check`',
      'Comme `update --check`',
      'Igual que `update --check`',
    ),
  },
  {
    name: 'rollback',
    group: 'updates',
    host: true,
    flags: ['--restore-data'],
    summary: t(
      'Return to the previous version',
      'Wróć do poprzedniej wersji',
      'Zur vorherigen Version zurück',
      'Revenir à la version précédente',
      'Volver a la versión anterior',
    ),
  },
  {
    name: 'upgrade check',
    group: 'updates',
    summary: t(
      'Database migrations waiting to run',
      'Oczekujące migracje bazy',
      'Ausstehende Migrationen',
      'Migrations en attente',
      'Migraciones pendientes',
    ),
  },
  {
    name: 'backup create',
    group: 'data',
    summary: t(
      'Back up the database and credentials',
      'Kopia bazy i poświadczeń',
      'Datenbank und Zugangsdaten sichern',
      'Sauvegarder base et identifiants',
      'Copiar base y credenciales',
    ),
  },
  {
    name: 'backup list',
    group: 'data',
    summary: t(
      'Backups with size and state',
      'Lista kopii',
      'Sicherungen auflisten',
      'Liste des sauvegardes',
      'Lista de copias',
    ),
  },
  {
    name: 'backup inspect',
    group: 'data',
    usage: 'backup inspect NAME',
    summary: t(
      'Contents of one backup',
      'Zawartość kopii',
      'Inhalt einer Sicherung',
      'Contenu d’une sauvegarde',
      'Contenido de una copia',
    ),
  },
  {
    name: 'backup verify',
    group: 'data',
    usage: 'backup verify [NAME]',
    summary: t(
      'Check that a backup can be restored',
      'Sprawdź, czy kopię da się przywrócić',
      'Wiederherstellbarkeit prüfen',
      'Vérifier qu’une sauvegarde est restaurable',
      'Comprobar que se puede restaurar',
    ),
  },
  {
    name: 'restore',
    group: 'data',
    usage: 'restore NAME',
    flags: ['--dry-run'],
    offline: true,
    summary: t(
      'Replace the data with a backup',
      'Przywróć dane z kopii',
      'Daten aus Sicherung wiederherstellen',
      'Restaurer depuis une sauvegarde',
      'Restaurar desde una copia',
    ),
  },
  {
    name: 'history analytics',
    group: 'data',
    usage: 'history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]',
    summary: t(
      'Local listening analytics and rankings',
      'Lokalna analityka słuchania i rankingi',
      'Lokale Hörstatistik und Ranglisten',
      'Statistiques locales et classements',
      'Estadísticas locales y clasificaciones',
    ),
    examples: [
      'jamrelay history analytics spotify-default artist 30 Europe/Warsaw combined plays --json',
    ],
  },
  {
    name: 'history import',
    group: 'data',
    usage: 'history import ACCOUNT FILE',
    flags: ['--dry-run', '--authoritative'],
    summary: t(
      'Import a Spotify extended history JSON file locally',
      'Importuj lokalny JSON rozszerzonej historii Spotify',
      'Erweiterten Spotify-Verlauf lokal importieren',
      'Importer localement l’historique Spotify étendu',
      'Importar localmente el historial ampliado de Spotify',
    ),
    examples: [
      'jamrelay history import spotify-default Streaming_History_Audio_0.json --dry-run',
      'jamrelay history import spotify-default Streaming_History_Audio_0.json --authoritative --yes',
    ],
  },
  {
    name: 'history status',
    group: 'data',
    summary: t(
      'Listening history: coverage and freshness',
      'Historia odsłuchów: zakres i świeżość',
      'Hörverlauf: Abdeckung',
      'Historique d’écoute',
      'Historial de escucha',
    ),
  },
  {
    name: 'cache status',
    group: 'data',
    summary: t(
      'Cached catalogue data',
      'Zapisane dane katalogu',
      'Zwischengespeicherte Daten',
      'Données en cache',
      'Datos en caché',
    ),
  },
  {
    name: 'info',
    group: 'information',
    summary: t(
      'Installation details',
      'Szczegóły instalacji',
      'Installationsdetails',
      'Détails de l’installation',
      'Detalles de la instalación',
    ),
  },
  {
    name: 'version',
    group: 'information',
    summary: t('Installed version', 'Wersja', 'Version', 'Version', 'Versión'),
  },
  {
    name: 'changelog',
    group: 'information',
    flags: ['--latest', '--version=', '--refresh', '--offline'],
    summary: t(
      'Release notes',
      'Lista zmian',
      'Änderungen',
      'Notes de version',
      'Notas de versión',
    ),
  },
  {
    name: 'notices',
    group: 'information',
    usage: 'notices [read|dismiss ID]',
    flags: ['--all', '--refresh', '--offline'],
    summary: t(
      'Project notices',
      'Komunikaty projektu',
      'Projekthinweise',
      'Annonces du projet',
      'Avisos del proyecto',
    ),
  },
  {
    name: 'notifications',
    group: 'information',
    usage: 'notifications status|enable|disable',
    summary: t(
      'Optional update hints',
      'Powiadomienia o aktualizacjach',
      'Update-Hinweise',
      'Avis de mise à jour',
      'Avisos de actualización',
    ),
  },
  {
    name: 'completion',
    group: 'information',
    usage: 'completion bash|zsh|fish|powershell',
    host: true,
    summary: t(
      'Shell completion script',
      'Uzupełnianie w powłoce',
      'Shell-Vervollständigung',
      'Complétion du shell',
      'Autocompletado del shell',
    ),
    examples: ['jamrelay completion bash > /etc/bash_completion.d/jamrelay'],
  },
  {
    name: 'help',
    group: 'information',
    usage: 'help [COMMAND]',
    host: true,
    summary: t(
      'Help for a command',
      'Pomoc dla komendy',
      'Hilfe zu einem Befehl',
      'Aide d’une commande',
      'Ayuda de un comando',
    ),
  },
  {
    name: 'migrate',
    group: 'data',
    hidden: true,
    summary: t(
      'Used by the updater',
      'Używane przez aktualizator',
      'Für den Updater',
      'Utilisé par la mise à jour',
      'Usado por el actualizador',
    ),
  },
];

/** The longest command matching the first words, and the words after it. */
export function findCommand(args: string[]) {
  const words = args.filter((arg) => !arg.startsWith('-'));
  for (const size of [2, 1]) {
    const name = words.slice(0, size).join(' ');
    const command = words.length >= size && COMMANDS.find((item) => item.name === name);
    if (command) return { command, operands: words.slice(size) };
  }
  return undefined;
}

/** Returns the first flag the command does not have, or a flag missing its value. */
export function badFlag(command: Command, args: string[]): string | undefined {
  const known = new Map(
    [...GLOBAL_FLAGS, ...(command.flags ?? [])].map((flag) => [
      flag.replace(/=$/, ''),
      flag.endsWith('='),
    ]),
  );
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (!arg.startsWith('-')) continue;
    if (!known.has(arg)) return arg;
    if (known.get(arg)) {
      const value = args[index + 1];
      if (value === undefined || value.startsWith('--')) return arg;
      index++;
    }
  }
  return undefined;
}

/** Words that belong to a flag (`--tail 100`) must not be read as operands. */
export function withoutFlagValues(command: Command, args: string[]) {
  const valued = new Set(
    (command.flags ?? []).filter((flag) => flag.endsWith('=')).map((flag) => flag.slice(0, -1)),
  );
  return args.filter((arg, index) => !valued.has(args[index - 1] ?? ''));
}

export function suggest(input: string) {
  const distance = (a: string, b: string) => {
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++)
        row[j] = Math.min(
          previous[j]! + 1,
          row[j - 1]! + 1,
          previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
      previous = row;
    }
    return previous[b.length]!;
  };
  const names = COMMANDS.filter((command) => !command.hidden).map((command) => command.name);
  const heads = [...new Set(names.map((name) => name.split(' ')[0]!))];
  const best = [...names, ...heads]
    .map((name) => [name, distance(input, name)] as const)
    .sort((a, b) => a[1] - b[1])[0];
  return best && best[1] <= 2 ? best[0] : undefined;
}

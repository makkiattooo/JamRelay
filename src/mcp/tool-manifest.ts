import type { ProviderCapabilities } from '../providers/capabilities.js';

export type ToolGroup =
  'info' | 'catalog' | 'playback' | 'library' | 'listening' | 'playlists' | 'operations';

export type ToolSecurityMetadata = {
  group: ToolGroup;
  permission: string;
  readOnly: boolean;
  /**
   * May remove or reorder something. Taking apart a playlist also needs playlist.destructive,
   * which the writer checks at the moment it knows what would be lost.
   */
  destructive: boolean;
  /** Longer time budget: may need many provider requests. */
  heavy: boolean;
  /** What the account must be able to do. Without it the tool needs no account. */
  capability?: Exclude<keyof ProviderCapabilities, 'playlistOperations'>;
  providers?: readonly string[];
  /** Works on two accounts, so its access is not narrowed to one. */
  multiAccount?: boolean;
};

const read = (
  group: ToolGroup,
  permission: string,
  capability?: ToolSecurityMetadata['capability'],
  more: Partial<ToolSecurityMetadata> = {},
): ToolSecurityMetadata => ({
  group,
  permission,
  capability,
  readOnly: true,
  destructive: false,
  heavy: false,
  ...more,
});
const write = (...args: Parameters<typeof read>): ToolSecurityMetadata => ({
  ...read(...args),
  readOnly: false,
});
const heavy = { heavy: true };
const spotify = { providers: ['spotify'] };

/** The one list of tools: what each may do and what it needs. */
export const TOOLS: Record<string, ToolSecurityMetadata> = {
  get_server_info: read('info', 'diagnostics.read'),
  get_connections: read('info', 'diagnostics.read'),
  get_diagnostics: read('info', 'diagnostics.read'),

  search: read('catalog', 'catalog.read', 'catalog'),
  resolve_tracks: read('catalog', 'catalog.read', 'catalog', heavy),
  get_catalog_items: read('catalog', 'catalog.read', 'catalog', heavy),
  get_discography: read('catalog', 'catalog.read', 'catalog', { ...heavy, ...spotify }),
  check_collection: read('catalog', 'library.read', 'library', { ...heavy, ...spotify }),
  remember_track: write('catalog', 'library.write', 'catalog', spotify),

  get_audio_features: read('catalog', 'catalog.read', 'catalog', heavy),
  get_lyrics: read('catalog', 'catalog.read', 'catalog'),
  search_by_tempo: read('playlists', 'playlist.read', 'playlistRead', heavy),
  enrich_playlist: read('playlists', 'playlist.read', 'playlistRead', heavy),

  get_playback: read('playback', 'playback.read', 'playback'),
  control_playback: write('playback', 'playback.control', 'playback', spotify),
  add_to_queue: write('playback', 'playback.control', 'playback', spotify),

  get_library: read('library', 'library.read', 'library'),
  check_library: read('library', 'library.read', 'library'),
  update_library: write('library', 'library.write', 'library', { destructive: true }),

  get_listening_history: read('listening', 'library.read', 'history', heavy),
  get_top_items: read('listening', 'library.read', 'history'),
  get_taste_profile: read('listening', 'personalization.read', 'history', heavy),
  manage_preferences: write('listening', 'library.write', 'catalog'),
  smart_next: read('listening', 'personalization.read', 'playback', heavy),

  list_playlists: read('playlists', 'playlist.read', 'playlistRead', heavy),
  get_playlist: read('playlists', 'playlist.read', 'playlistRead', heavy),
  analyze_playlist: read('playlists', 'playlist.read', 'playlistRead', heavy),
  compare_playlists: read('playlists', 'playlist.read', 'playlistRead', heavy),
  create_playlist: write('playlists', 'playlist.write', 'playlistWrite', heavy),
  update_playlist_details: write('playlists', 'playlist.write', 'playlistWrite'),
  add_tracks_to_playlist: write('playlists', 'playlist.write', 'playlistWrite', heavy),
  plan_playlist_edit: read('playlists', 'playlist.read', 'playlistRead', heavy),
  plan_playlist_build: read('playlists', 'playlist.read', 'playlistRead', heavy),
  plan_playlist_split: read('playlists', 'playlist.read', 'playlistRead', heavy),
  plan_playlist_restore: read('playlists', 'playlist.read', 'playlistRead', heavy),
  plan_playlist_transfer: read('playlists', 'transfer.plan', undefined, {
    ...heavy,
    multiAccount: true,
  }),
  apply_plan: write('playlists', 'playlist.write', undefined, { ...heavy, destructive: true }),
  get_playlist_versions: read('playlists', 'playlist.read', 'playlistRead'),
  save_playlist_version: write('playlists', 'playlist.write', 'playlistRead', heavy),
  manage_recipes: write('playlists', 'playlist.write'),
  export_playlist: read('playlists', 'playlist.read', 'playlistRead', heavy),
  import_playlist: write('playlists', 'playlist.write', 'playlistWrite', heavy),
  chapterize_playlist: read('playlists', 'playlist.read', 'playlistRead', {
    ...heavy,
    ...spotify,
  }),
  get_playlist_chapters: read('playlists', 'playlist.read', 'playlistRead', {
    ...heavy,
    ...spotify,
  }),
  play_playlist_chapter: write('playlists', 'playback.control', 'playback', {
    ...heavy,
    ...spotify,
  }),

  get_operation: read('operations', 'playlist.read'),
  manage_operation: write('operations', 'playlist.write', undefined, {
    ...heavy,
    destructive: true,
  }),
};

export const getToolSecurityMetadata = (name: string): ToolSecurityMetadata | undefined =>
  Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
export const hasToolSecurityMetadata = (name: string) => Object.hasOwn(TOOLS, name);

const inGroup = (...groups: ToolGroup[]) =>
  Object.keys(TOOLS).filter(
    (name) => TOOLS[name]!.group === 'info' || groups.includes(TOOLS[name]!.group),
  );

const ESSENTIAL = [
  'get_server_info',
  'get_connections',
  'search',
  'resolve_tracks',
  'get_playback',
  'control_playback',
  'add_to_queue',
  'smart_next',
  'list_playlists',
  'get_playlist',
  'create_playlist',
  'add_tracks_to_playlist',
  'plan_playlist_edit',
  'plan_playlist_build',
  'plan_playlist_restore',
  'apply_plan',
  'get_operation',
];
const PLAYLIST_BASICS = [
  'list_playlists',
  'get_playlist',
  'create_playlist',
  'update_playlist_details',
  'add_tracks_to_playlist',
  'plan_playlist_edit',
  'plan_playlist_restore',
  'apply_plan',
  'get_operation',
];

/** Tool selections for JAMRELAY_TOOLSET. The names of 2.0 keep working. */
export const TOOLSETS = {
  all: Object.keys(TOOLS),
  advanced: Object.keys(TOOLS),
  dangerous: Object.keys(TOOLS),
  essential: ESSENTIAL,
  core: [...ESSENTIAL, 'export_playlist', 'import_playlist'],
  playback: inGroup('playback'),
  playlists: [...inGroup(), ...PLAYLIST_BASICS],
  playlist_power: inGroup('playlists', 'operations'),
  discovery: inGroup('catalog', 'listening'),
  personalization: inGroup('listening', 'playlists', 'operations'),
  transfer: [
    ...inGroup(),
    'list_playlists',
    'plan_playlist_transfer',
    'apply_plan',
    'get_operation',
  ],
  diagnostics: [...inGroup('operations')],
} as const satisfies Record<string, readonly string[]>;
export type ToolsetProfile = keyof typeof TOOLSETS;
export const toolsetIncludes = (profile: ToolsetProfile, name: string) =>
  (TOOLSETS[profile] as readonly string[]).includes(name);

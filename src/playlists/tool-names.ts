// Leaf module: the tool manifest needs these names without importing the implementations.
export const PLAYLIST_AUTOMATION_TOOL_NAMES = [
  'playlist_rules_engine',
  'playlist_recipe',
  'apply_playlist_recipe',
  'merge_playlists_smart',
  'split_playlist_balanced',
  'playlist_trim_to_duration',
  'extend_playlist_to_duration',
  'filter_playlist',
  'move_artist_tracks',
  'remove_artist_from_playlist',
  'clone_playlist',
  'sync_playlists',
  'estimate_operation_cost',
] as const;
export const PLAYLIST_PERSONALIZATION_TOOL_NAMES = [
  'session_history',
  'rank_playlist_tracks',
  'sort_by_personal_affinity',
  'personalize_playlist',
  'avoid_recently_played',
  'compare_playlists',
  'build_session_queue',
  'smart_next',
  'archive_playlist',
] as const;

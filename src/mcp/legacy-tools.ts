/**
 * Tools of JamRelay 2.0 and what replaces them. Used to answer calls from clients with an
 * old tool list, and to carry an owner's tool allowlist over to the new names.
 */
type Replacement = { tools: readonly string[]; how: string };

const edit = (how: string): Replacement => ({
  tools: ['plan_playlist_edit', 'apply_plan'],
  how: `Call plan_playlist_edit with ${how}, then apply_plan.`,
});
const build = (how: string): Replacement => ({
  tools: ['plan_playlist_build', 'apply_plan'],
  how: `Call plan_playlist_build with ${how}, then apply_plan.`,
});
const use = (tool: string, how = ''): Replacement => ({
  tools: [tool],
  how: `Call ${tool}${how ? ` ${how}` : ''}.`,
});

export const LEGACY_TOOLS: Record<string, Replacement> = {
  get_capabilities: use('get_connections'),
  get_state_diagnostics: use('get_diagnostics'),
  get_rate_limit_status: use('get_diagnostics'),
  get_recent_api_errors: use('get_diagnostics'),
  search_tracks: use('search', 'with types ["track"]'),
  search_artists: use('search', 'with types ["artist"]'),
  search_albums: use('search', 'with types ["album"]'),
  get_track: use('get_catalog_items'),
  get_artist: use('get_catalog_items'),
  find_track_exact: use('resolve_tracks'),
  get_currently_playing: use('get_playback'),
  get_playback_state: use('get_playback'),
  get_devices: use('get_playback', 'with include ["devices"]'),
  play: use('control_playback', 'with action play'),
  pause: use('control_playback', 'with action pause'),
  next_track: use('control_playback', 'with action next'),
  previous_track: use('control_playback', 'with action previous'),
  seek: use('control_playback', 'with action seek'),
  set_volume: use('control_playback', 'with action volume'),
  transfer_playback: use('control_playback', 'with action transfer'),
  get_saved_tracks: use('get_library', 'with type tracks'),
  check_saved_tracks: use('check_library'),
  save_tracks: use('update_library', 'with action save'),
  remove_saved_tracks: use('update_library', 'with action remove'),
  get_top_tracks: use('get_top_items', 'with type tracks'),
  get_top_artists: use('get_top_items', 'with type artists'),
  get_recently_played: use('get_listening_history'),
  session_history: use('get_listening_history'),
  build_session_queue: build('preset daily_mix'),
  get_my_playlists: use('list_playlists'),
  find_playlist_by_name: use('list_playlists', 'with query'),
  get_playlist_tracks: use('get_playlist'),
  get_playlist_stats: use('analyze_playlist'),
  playlist_health_report: use('analyze_playlist'),
  verify_playlist_integrity: use('analyze_playlist'),
  rank_playlist_tracks: use('analyze_playlist', 'with sections ["taste"]'),
  playlist_rules_engine: edit('operations; the result reports every constraint'),
  estimate_operation_cost: edit('operations; the plan reports the number of requests'),
  dry_run_playlist_operation: edit('operations; planning never writes'),
  playlist_diff: use('compare_playlists'),
  archive_playlist: use('update_playlist_details'),
  create_playlist_from_tracks: use('create_playlist', 'with tracks'),
  add_tracks_by_search: use('add_tracks_to_playlist', 'with title and artist entries'),
  bulk_add_tracks: use('add_tracks_to_playlist'),
  create_bulk_job: use('add_tracks_to_playlist', 'which uses a background job for long lists'),
  clone_playlist: build('a playlist source and rank "source"'),
  merge_playlists_smart: build('several playlist sources'),
  split_playlist_balanced: {
    tools: ['plan_playlist_split', 'apply_plan'],
    how: 'Call plan_playlist_split, then apply_plan.',
  },
  extend_playlist_to_duration: edit('the extend operation'),
  playlist_trim_to_duration: edit('the trim operation'),
  remove_tracks_from_playlist: edit('the remove operation'),
  reorder_playlist_tracks: edit('the move_range operation'),
  replace_playlist_tracks: edit('the set operation'),
  sync_playlists: edit('the set or add operation'),
  move_artist_tracks: edit('the move operation'),
  remove_artist_from_playlist: edit('the remove operation'),
  filter_playlist: edit('the keep or remove operation'),
  sort_by_personal_affinity: edit('the sort operation by affinity'),
  personalize_playlist: edit('the sort operation by affinity and space'),
  avoid_recently_played: edit('the remove operation and played_within_days'),
  deduplicate_playlist: edit('the dedupe operation, match exact'),
  semantic_deduplicate_playlist: edit('the dedupe operation'),
  smart_shuffle_playlist: edit('the shuffle and space operations'),
  balance_artists: edit('the limit and space operations'),
  limit_artist_share: edit('the limit operation'),
  smart_insert_tracks: edit('the add operation at spread'),
  optimize_playlist: edit('the dedupe, limit and space operations'),
  apply_playlist_recipe: edit('recipe'),
  playlist_recipe: use('manage_recipes'),
  snapshot_playlist: use('save_playlist_version'),
  restore_playlist_snapshot: {
    tools: ['plan_playlist_restore', 'apply_plan'],
    how: 'Call plan_playlist_restore with version_id, then apply_plan.',
  },
  undo_last_playlist_change: {
    tools: ['plan_playlist_restore', 'apply_plan'],
    how: 'Call plan_playlist_restore without version_id, then apply_plan.',
  },
  preview_playlist_import: use('import_playlist', 'with dry_run true'),
  execute_playlist_transfer: use('apply_plan', 'with the plan_id of plan_playlist_transfer'),
  sync_playlist_transfer: use('apply_plan', 'with the plan_id of plan_playlist_transfer'),
  resume_playlist_chapter: use('play_playlist_chapter', 'with resume true'),
  get_job_status: use('get_operation'),
  list_jobs: use('get_operation', 'without operation_id'),
  resume_job: use('manage_operation', 'with action resume'),
  commit_job: use('manage_operation', 'with action commit'),
  cancel_job: use('manage_operation', 'with action cancel'),
};

/**
 * An allowlist written for 2.0 permits a new tool only if it permitted everything that tool
 * now covers. Anything less stays blocked until the owner decides.
 */
export function allowlistCovers(allowed: readonly string[], tool: string): boolean {
  if (allowed.includes(tool)) return true;
  const covered = Object.keys(LEGACY_TOOLS).filter((name) =>
    LEGACY_TOOLS[name]!.tools.includes(tool),
  );
  return covered.length > 0 && covered.every((name) => allowed.includes(name));
}

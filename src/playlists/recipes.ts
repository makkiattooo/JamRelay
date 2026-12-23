import { randomUUID } from 'node:crypto';
import { VERSION_KINDS } from '../music/versions.js';
import { requireDatabase } from '../taste/history.js';
import { OPERATION_SCHEMA, type Operation } from './operations.js';

export type Recipe = {
  recipe_id: string;
  name: string;
  description: string;
  version: number;
  operations: Operation[];
  /** Rules of a recipe saved before 2.1 that have no matching operation. */
  dropped_rules?: string[];
};

/** Recipes from 2.0 held rules that were only reported. The ones with an equivalent now run. */
export function convertRules(rules: Array<Record<string, any>>) {
  const operations: unknown[] = [];
  const spacing: Record<string, unknown> = {};
  const dropped: string[] = [];
  const remove = (where: Record<string, unknown>) => operations.push({ op: 'remove', where });
  for (const { type, value, values } of rules) {
    if (type === 'max_artist_share') operations.push({ op: 'limit', max_artist_share: value });
    else if (type === 'max_tracks_per_artist')
      operations.push({ op: 'limit', max_per_artist: value });
    else if (type === 'max_tracks_per_album')
      operations.push({ op: 'limit', max_per_album: value });
    else if (type === 'exclude_artists') remove({ artists: values });
    else if (type === 'exclude_albums') remove({ albums: values });
    else if (type === 'exclude_explicit' && value !== false) remove({ explicit: true });
    else if (type === 'include_explicit_only' && value !== false) remove({ explicit: false });
    else if (type === 'exclude_title_patterns')
      for (const pattern of values) remove({ title_contains: pattern });
    else if (type === 'exclude_version_types') {
      const kinds = values
        .map((x: string) => x.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`))
        .filter((x: string) => (VERSION_KINDS as readonly string[]).includes(x));
      if (kinds.length) remove({ versions: kinds });
      if (kinds.length < values.length) dropped.push(type);
    } else if (type === 'max_track_duration_ms') remove({ longer_than_minutes: value / 60_000 });
    else if (type === 'min_track_duration_ms') remove({ shorter_than_minutes: value / 60_000 });
    else if (type === 'max_tracks') operations.push({ op: 'trim', max_tracks: value });
    else if (type === 'target_duration_ms')
      operations.push({ op: 'trim', max_minutes: value / 60_000 });
    else if (type === 'require_unique_tracks' && value !== false)
      operations.unshift({ op: 'dedupe', match: 'exact' });
    else if (type === 'min_artist_gap') spacing.artist_gap = value;
    else if (type === 'min_album_gap') spacing.album_gap = value;
    else if (type === 'forbid_adjacent_same_artist' && value !== false) spacing.artist_gap ??= 1;
    else dropped.push(String(type));
  }
  if (Object.keys(spacing).length) operations.push({ op: 'space', artist_gap: 0, ...spacing });
  const valid = operations.flatMap((operation) => {
    const parsed = OPERATION_SCHEMA.safeParse(operation);
    if (!parsed.success) dropped.push(String((operation as any).op));
    return parsed.success ? [parsed.data] : [];
  });
  return { operations: valid, dropped };
}

const decode = (row: any): Recipe => {
  const payload = JSON.parse(row.payload_json);
  const base = {
    recipe_id: row.id,
    name: row.name,
    description: row.description,
    version: row.version,
  };
  if (Array.isArray(payload.operations)) return { ...base, operations: payload.operations };
  const { operations, dropped } = convertRules(payload.rules ?? []);
  return { ...base, operations, ...(dropped.length ? { dropped_rules: dropped } : {}) };
};

export const listRecipes = () =>
  (requireDatabase().prepare('SELECT * FROM playlist_recipes ORDER BY name').all() as any[]).map(
    decode,
  );

/** Accepts the ID or the name. */
export function getRecipe(ref: string): Recipe {
  const row = requireDatabase()
    .prepare('SELECT * FROM playlist_recipes WHERE id=? OR name=?')
    .get(ref, ref);
  if (!row) throw new Error('recipe_not_found');
  return decode(row);
}

export function saveRecipe(input: {
  name: string;
  description?: string;
  operations: Operation[];
}): Recipe {
  const now = Date.now();
  requireDatabase()
    .prepare(
      `INSERT INTO playlist_recipes (id,name,description,version,payload_json,created_at,updated_at)
       VALUES (?,?,?,1,?,?,?) ON CONFLICT(name) DO UPDATE SET
       description=excluded.description,version=version+1,payload_json=excluded.payload_json,updated_at=excluded.updated_at`,
    )
    .run(
      `recipe_${randomUUID()}`,
      input.name,
      input.description ?? '',
      JSON.stringify({ operations: input.operations }),
      now,
      now,
    );
  return getRecipe(input.name);
}

export function deleteRecipe(ref: string) {
  const { recipe_id } = getRecipe(ref);
  requireDatabase().prepare('DELETE FROM playlist_recipes WHERE id=?').run(recipe_id);
  return { deleted: true, recipe_id };
}

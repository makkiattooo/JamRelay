import { requireDatabase } from './history.js';

export type Preference = 'like' | 'dislike' | 'exclude';
export type PreferenceItem = {
  type: 'track' | 'artist' | 'album';
  id: string;
  name: string;
  preference: Preference;
  note: string | null;
  createdAt: number;
};

export const listPreferences = (connectionId: string) =>
  requireDatabase()
    .prepare(
      `SELECT item_type type,item_id id,name,preference,note,created_at createdAt FROM preferences
       WHERE connection_id=? ORDER BY created_at DESC`,
    )
    .all(connectionId) as PreferenceItem[];

export function setPreference(
  connectionId: string,
  item: Omit<PreferenceItem, 'createdAt' | 'note'> & { note?: string },
) {
  requireDatabase()
    .prepare(
      `INSERT INTO preferences (connection_id,item_type,item_id,preference,name,note,created_at)
       VALUES (?,?,?,?,?,?,?) ON CONFLICT(connection_id,item_type,item_id)
       DO UPDATE SET preference=excluded.preference,name=excluded.name,note=excluded.note,created_at=excluded.created_at`,
    )
    .run(
      connectionId,
      item.type,
      item.id,
      item.preference,
      item.name,
      item.note ?? null,
      Date.now(),
    );
}

export const removePreference = (connectionId: string, type: string, id: string) =>
  requireDatabase()
    .prepare('DELETE FROM preferences WHERE connection_id=? AND item_type=? AND item_id=?')
    .run(connectionId, type, id).changes > 0;

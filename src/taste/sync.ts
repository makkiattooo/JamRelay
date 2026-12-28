import type { Logger } from 'pino';
import { pruneCache } from '../catalog/cache.js';
import { isDatabaseInitialized } from '../db/database.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { ProviderConnection } from '../providers/types.js';
import { toPlaylistTrack } from '../playlists/normalize.js';
import { recordPlays, requireDatabase, type Play } from './history.js';

const DAY = 86_400_000;
const MAX_SAVED = 5000;
const HISTORY_PAGE_SIZE = 50;
const HISTORY_MAX_PAGES = 25;
const HISTORY_OVERLAP = 10 * 60_000;
const MAX_PLAYLISTS = 100;
const MAX_PLAYLIST_TRACKS = 1000;

type Item = {
  type: 'track' | 'artist' | 'album';
  id: string;
  uri: string;
  title: string;
  artist: string;
  artistId?: string | null;
  album?: string | null;
  albumId?: string | null;
  releaseDate?: string | null;
  durationMs?: number | null;
  explicit?: boolean | null;
  isrc?: string | null;
  addedAt?: number | null;
};
export type SyncReport = Record<
  string,
  { status: 'updated' | 'unchanged' | 'failed'; items?: number; error?: string }
>;

const stateOf = (connectionId: string, source: string) =>
  requireDatabase()
    .prepare(
      'SELECT cursor,revision,items,last_success_at lastSuccess,retry_at retryAt,history_stop_reason stopReason FROM sync_state WHERE connection_id=? AND source=?',
    )
    .get(connectionId, source) as
    | {
        cursor: string | null;
        revision: string | null;
        items: number;
        lastSuccess: number | null;
        retryAt: number | null;
        stopReason: string | null;
      }
    | undefined;

function markSuccess(
  connectionId: string,
  source: string,
  value: { cursor?: string; revision?: string; items: number; truncated?: boolean; gap?: boolean },
) {
  const now = Date.now();
  requireDatabase()
    .prepare(
      `INSERT INTO sync_state (connection_id,source,cursor,revision,items,truncated,gaps,started_at,last_success_at)
       VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(connection_id,source) DO UPDATE SET
       cursor=COALESCE(excluded.cursor,cursor),revision=excluded.revision,items=excluded.items,
       truncated=excluded.truncated,gaps=gaps+excluded.gaps,last_success_at=excluded.last_success_at,
       last_error=NULL,last_error_at=NULL,retry_at=NULL`,
    )
    .run(
      connectionId,
      source,
      value.cursor ?? null,
      value.revision ?? null,
      value.items,
      Number(value.truncated ?? false),
      Number(value.gap ?? false),
      now,
      now,
    );
}

function markFailure(
  connectionId: string,
  source: string,
  error: string,
  status?: number,
  retryAfter?: number,
) {
  const now = Date.now();
  requireDatabase()
    .prepare(
      `INSERT INTO sync_state (connection_id,source,started_at,last_error,last_error_at,retry_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(connection_id,source) DO UPDATE SET last_error=excluded.last_error,last_error_at=excluded.last_error_at,retry_at=excluded.retry_at`,
    )
    .run(
      connectionId,
      source,
      now,
      error.slice(0, 300),
      now,
      now +
        (status === 403
          ? DAY
          : Math.max(60_000, Number.isFinite(retryAfter) ? retryAfter! * 1000 : 0)),
    );
}

/** Replaces everything known from one source in a single transaction. */
function replaceItems(connectionId: string, source: string, items: Item[], type?: Item['type']) {
  const db = requireDatabase();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO taste_items (connection_id,source,item_type,item_id,uri,title,artist,artist_id,
     album,album_id,release_date,duration_ms,explicit,isrc,position,added_at,synced_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const now = Date.now();
  db.exec('BEGIN');
  try {
    // Top items store tracks and artists under one source name, each replaced on its own.
    db.prepare(
      'DELETE FROM taste_items WHERE connection_id=? AND source=? AND item_type=COALESCE(?,item_type)',
    ).run(connectionId, source, type ?? null);
    items.forEach((item, position) =>
      insert.run(
        connectionId,
        source,
        item.type,
        item.id,
        item.uri,
        item.title,
        item.artist,
        item.artistId ?? null,
        item.album ?? null,
        item.albumId ?? null,
        item.releaseDate ?? null,
        item.durationMs ?? null,
        item.explicit == null ? null : Number(item.explicit),
        item.isrc ?? null,
        position,
        item.addedAt ?? null,
        now,
      ),
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const trackItems = (values: unknown[]): Item[] =>
  values.flatMap((value) => {
    const track = toPlaylistTrack(value);
    return track.writable && track.id
      ? [
          {
            type: 'track' as const,
            id: track.id,
            uri: track.uri!,
            title: track.title,
            artist: track.artist,
            artistId: track.artists[0]?.id,
            album: track.album,
            albumId: track.albumId,
            releaseDate: track.releaseDate,
            durationMs: track.durationMs,
            explicit: track.explicit,
            isrc: track.isrc,
            addedAt: track.addedAt,
          },
        ]
      : [];
  });
const artistItems = (values: any[]): Item[] =>
  values.flatMap((artist) =>
    artist?.id
      ? [
          {
            type: 'artist' as const,
            id: artist.id,
            uri: String(artist.metadata?.providerUri ?? artist.id),
            title: artist.name,
            artist: artist.name,
            artistId: artist.id,
          },
        ]
      : [],
  );

/** Reads what the music service knows about the listener. Everything stays in the local database. */
export class TasteSync {
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<unknown>;
  private stopped = true;
  private historyRunning = new Map<string, Promise<number>>();
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly options: { intervalMinutes: number; logger?: Logger },
  ) {}

  start(delayMs = 30_000) {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(delayMs);
  }
  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
    await Promise.allSettled(this.historyRunning.values());
  }
  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.runAll().finally(() => this.schedule(this.options.intervalMinutes * 60_000));
    }, ms);
    this.timer.unref();
  }

  private async runAll() {
    if (!isDatabaseInitialized()) return;
    try {
      pruneCache();
      await this.registry.refreshAuthorization?.();
      for (const { connectionId, connected } of this.registry.listConnections()) {
        if (connected === false || this.stopped) continue;
        const connection = this.registry.getConnection(connectionId);
        if (connection) await this.sync(connection);
      }
    } catch (error) {
      this.options.logger?.warn(
        { event: 'taste_sync_failed', cause: error instanceof Error ? error.message : 'unknown' },
        'Taste sync failed',
      );
    }
  }

  /** One sync at a time: a manual refresh waits for the background one. */
  sync(connection: ProviderConnection, options: { force?: boolean } = {}): Promise<SyncReport> {
    const work = (this.running ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => this.syncConnection(connection, options.force ?? false));
    this.running = work.catch(() => undefined);
    return work;
  }

  private async syncConnection(connection: ProviderConnection, force: boolean) {
    const report: SyncReport = {};
    const id = connection.summary.connectionId;
    const due = (source: string, every: number) => {
      const state = stateOf(id, source);
      const now = Date.now();
      return force || (now >= (state?.retryAt ?? 0) && now - (state?.lastSuccess ?? 0) >= every);
    };
    const step = async (source: string, every: number, work: () => Promise<number | null>) => {
      if (!due(source, every)) return;
      try {
        const items = await work();
        report[source] = items === null ? { status: 'unchanged' } : { status: 'updated', items };
      } catch (error) {
        const code = (error as { status?: number }).status;
        const message =
          code === 403
            ? 'The music account has not granted this permission. Reconnect the account to add it.'
            : error instanceof Error
              ? error.message
              : 'failed';
        if (source !== 'history')
          markFailure(id, source, message, code, (error as { retryAfter?: number })?.retryAfter);
        report[source] = { status: 'failed', error: message };
      }
    };
    const { catalog, library, history } = connection;
    if (history) await step('history', 0, () => this.refreshHistory(connection));
    for (const range of ['short', 'medium', 'long'] as const)
      if (catalog?.getTopTracks && catalog.getTopArtists)
        await step(`top_${range}`, DAY, async () => {
          const options = { time_range: `${range}_term`, limit: 50 };
          const tracks: any = await catalog.getTopTracks!(options);
          const artists: any = await catalog.getTopArtists!(options);
          const items = [...trackItems(tracks?.items ?? [])];
          const stars = artistItems(artists?.items ?? []);
          // Positions restart for artists, so both lists are stored on their own.
          replaceItems(id, `top_${range}`, items, 'track');
          replaceItems(id, `top_${range}`, stars, 'artist');
          markSuccess(id, `top_${range}`, { items: items.length + stars.length });
          return items.length + stars.length;
        });
    if (library)
      await step('saved_tracks', DAY, () =>
        this.paged(
          id,
          'saved_tracks',
          (offset) => library.listSavedTracks({ limit: 50, offset }),
          trackItems,
        ),
      );
    if (library?.listSavedAlbums)
      await step('saved_albums', DAY, () =>
        this.paged(
          id,
          'saved_albums',
          (offset) => library.listSavedAlbums!({ limit: 50, offset }),
          (items) =>
            items.flatMap((item: any) =>
              item?.album?.id
                ? [
                    {
                      type: 'album' as const,
                      id: item.album.id,
                      uri: String(item.album.metadata?.providerUri ?? item.album.id),
                      title: item.album.name,
                      artist: item.album.artists?.[0]?.name ?? '',
                      artistId: item.album.artists?.[0]?.id,
                      releaseDate: item.album.releaseDate,
                      addedAt: Date.parse(item.addedAt) || null,
                    },
                  ]
                : [],
            ),
        ),
      );
    if (library?.listFollowedArtists)
      await step('followed_artists', DAY, async () => {
        const artists: any[] = [];
        let after: string | undefined;
        do {
          const page = await library.listFollowedArtists!({ limit: 50, after });
          artists.push(...page.items);
          after = page.next ?? undefined;
        } while (after && artists.length < 1000);
        replaceItems(id, 'followed_artists', artistItems(artists));
        markSuccess(id, 'followed_artists', { items: artists.length, truncated: Boolean(after) });
        return artists.length;
      });
    if (connection.playlistRead && connection.identity)
      await step('playlist', DAY, () => this.playlists(connection));
    return report;
  }

  /** Coalesce manual reads and background sync for each account. */
  refreshHistory(connection: ProviderConnection): Promise<number> {
    const id = connection.summary.connectionId;
    const existing = this.historyRunning.get(id);
    if (existing) return existing;
    const work = this.scanHistory(connection)
      .catch((error: unknown) => {
        const status = (error as { status?: number })?.status;
        const message = error instanceof Error ? error.message : 'History refresh failed';
        markFailure(id, 'history', message, status, (error as { retryAfter?: number })?.retryAfter);
        throw error;
      })
      .finally(() => this.historyRunning.delete(id));
    this.historyRunning.set(id, work);
    return work;
  }

  /**
   * Read newest first, then walk exclusive before cursors until the previous
   * watermark plus an overlap is reached, or the provider exhausts its history.
   * Keep the old watermark on errors; replaying pages is idempotent.
   */
  private async scanHistory(connection: ProviderConnection) {
    if (!connection.history) return 0;
    const { connectionId, provider } = connection.summary;
    const db = requireDatabase();
    const state = stateOf(connectionId, 'history');
    const bootstrap = !state?.stopReason;
    const previous = Number(state?.cursor ?? 0);
    const cursor = Number.isFinite(previous) ? previous : 0;
    const known = db.prepare(`SELECT 1 FROM listening_events WHERE provider_id=? AND connection_id=?
      AND provider_track_id=? AND occurred_at=? AND event_type='played' LIMIT 1`);
    let before: number | undefined;
    let pages = 0,
      received = 0,
      rejected = 0,
      added = 0;
    let newest = cursor;
    let overlap = false;
    let stopReason = 'page_limit';
    let fullPage = false;
    for (let i = 0; i < HISTORY_MAX_PAGES; i++) {
      const page = (await connection.history.getRecentlyPlayed({
        limit: HISTORY_PAGE_SIZE,
        ...(before === undefined ? {} : { before }),
      })) as { items: Play[]; next?: string | null; cursors?: { before?: string } | null };
      if (!Array.isArray(page.items)) throw new Error('Invalid listening history response');
      pages++;
      received += page.items.length;
      fullPage ||= page.items.length >= HISTORY_PAGE_SIZE;
      const valid: Play[] = [];
      const times: number[] = [];
      for (const item of page.items) {
        const at = typeof item?.playedAt === 'number' ? item.playedAt : Date.parse(item?.playedAt);
        if (!Number.isSafeInteger(at) || at < 0 || at > Date.now() + 5 * 60_000) {
          rejected++;
          continue;
        }
        times.push(at);
        if (!item.track?.id) {
          rejected++;
          continue;
        }
        if (cursor && at <= cursor && known.get(provider, connectionId, item.track.id, at))
          overlap = true;
        newest = Math.max(newest, at);
        valid.push(item);
      }
      added += recordPlays({ provider, connectionId }, valid);
      if (!page.items.length) {
        stopReason = 'exhausted';
        break;
      }
      if (!times.length) {
        stopReason = 'invalid_page';
        break;
      }
      const oldest = Math.min(...times);
      if (!bootstrap && cursor && overlap && oldest <= cursor - HISTORY_OVERLAP) {
        stopReason = 'overlap';
        break;
      }
      if (page.items.length < HISTORY_PAGE_SIZE && !page.next) {
        stopReason = 'exhausted';
        break;
      }
      // A full page may have a cursor but no next link. Probe it once rather than
      // assuming fifty is the lifetime retention limit.
      const rawBefore = Number(page.cursors?.before);
      const next =
        Number.isSafeInteger(rawBefore) && rawBefore > 0 && rawBefore <= oldest
          ? rawBefore
          : oldest;
      if (before !== undefined && next >= before) {
        stopReason = 'cursor_stalled';
        break;
      }
      before = next;
    }
    const incomplete =
      stopReason === 'page_limit' ||
      stopReason === 'cursor_stalled' ||
      stopReason === 'invalid_page';
    const gap =
      rejected > 0 || incomplete || Boolean(cursor && received && !overlap && newest > cursor);
    markSuccess(connectionId, 'history', {
      cursor: String(incomplete ? cursor : newest),
      items: added,
      gap,
      truncated: incomplete,
    });
    db.prepare(
      `UPDATE sync_state SET history_pages=?,history_received=?,history_rejected=?,
      history_stop_reason=?,history_bootstrap_limited=MAX(history_bootstrap_limited,?)
      WHERE connection_id=? AND source='history'`,
    ).run(
      pages,
      received,
      rejected,
      stopReason,
      Number(bootstrap && (fullPage || incomplete)),
      connectionId,
    );
    return added;
  }

  /** Newest first, so an unchanged total and first entry mean nothing changed. */
  private async paged(
    connectionId: string,
    source: string,
    read: (offset: number) => Promise<any>,
    map: (items: any[]) => Item[],
  ) {
    const first = await read(0);
    const total = first?.total ?? first?.items?.length ?? 0;
    const head = first?.items?.[0];
    const revision = `${total}:${head?.addedAt ?? ''}:${(head?.album ?? head?.item ?? head)?.id ?? ''}`;
    if (stateOf(connectionId, source)?.revision === revision) {
      markSuccess(connectionId, source, { revision, items: total, truncated: total > MAX_SAVED });
      return null;
    }
    const values = [...(first?.items ?? [])];
    for (let offset = 50; offset < Math.min(total, MAX_SAVED); offset += 50) {
      if (this.stopping()) throw new Error('sync_stopped');
      values.push(...((await read(offset))?.items ?? []));
    }
    const items = map(values);
    replaceItems(connectionId, source, items);
    markSuccess(connectionId, source, {
      revision,
      items: items.length,
      truncated: total > MAX_SAVED,
    });
    return items.length;
  }

  private stopping = () => this.stopped && Boolean(this.timer);

  /** Only playlists the listener made: others say little about their taste. */
  private async playlists(connection: ProviderConnection) {
    const { connectionId } = connection.summary;
    const me = (await connection.identity!.getCurrentUser()) as { id?: string };
    const read = connection.playlistRead!;
    const db = requireDatabase();
    const generated = new Set(
      (
        db
          .prepare(
            "SELECT playlist_id id FROM operation_plans WHERE connection_id=? AND kind='build' AND playlist_id IS NOT NULL",
          )
          .all(connectionId) as Array<{ id: string }>
      ).map((row) => row.id),
    );
    const own: any[] = [];
    let truncated = false;
    for (let offset = 0; ; offset += 50) {
      const page: any = await read.listPlaylists({ limit: 50, offset });
      own.push(
        ...(page?.items ?? []).filter(
          (x: any) => x?.id && x.metadata?.ownerId === me.id && !generated.has(x.id),
        ),
      );
      if (offset + 50 >= (page?.total ?? 0)) break;
    }
    if (own.length > MAX_PLAYLISTS) truncated = true;
    let changed = 0;
    const current = new Set<string>();
    for (const playlist of own.slice(0, MAX_PLAYLISTS)) {
      if (this.stopping()) throw new Error('sync_stopped');
      const source = `playlist:${playlist.id}`;
      current.add(source);
      const revision = String(playlist.metadata?.providerSnapshotId ?? '');
      if (revision && stateOf(connectionId, source)?.revision === revision) continue;
      const values: unknown[] = [];
      for (let offset = 0; offset < MAX_PLAYLIST_TRACKS; offset += 50) {
        const page: any = await read.getPlaylistTracks(playlist.id, { limit: 50, offset });
        values.push(...(page?.items ?? []));
        if (offset + 50 >= (page?.total ?? 0)) break;
      }
      const items = trackItems(values);
      replaceItems(connectionId, source, items);
      markSuccess(connectionId, source, { revision, items: items.length });
      changed++;
    }
    const known = db
      .prepare("SELECT source FROM sync_state WHERE connection_id=? AND source LIKE 'playlist:%'")
      .all(connectionId) as Array<{ source: string }>;
    for (const { source } of known)
      if (!current.has(source)) {
        replaceItems(connectionId, source, []);
        db.prepare('DELETE FROM sync_state WHERE connection_id=? AND source=?').run(
          connectionId,
          source,
        );
      }
    markSuccess(connectionId, 'playlist', { items: current.size, truncated });
    return changed;
  }
}

/** One line per source for diagnostics; playlists are summed up. */
export const syncStatus = (connectionId: string) =>
  (
    requireDatabase()
      .prepare(
        `SELECT source,items,truncated,gaps,last_success_at lastSuccess,last_error lastError,retry_at retryAt
         FROM sync_state WHERE connection_id=? AND source NOT LIKE 'playlist:%' ORDER BY source`,
      )
      .all(connectionId) as any[]
  ).map((row) => ({
    source: row.source === 'playlist' ? 'playlists' : row.source,
    items: row.items,
    last_success: row.lastSuccess ? new Date(row.lastSuccess).toISOString() : null,
    ...(row.truncated ? { truncated: true } : {}),
    ...(row.gaps ? { possible_gaps: row.gaps } : {}),
    ...(row.lastError ? { error: row.lastError } : {}),
    ...(row.retryAt ? { retry_at: new Date(row.retryAt).toISOString() } : {}),
  }));

export const listSyncedConnections = () =>
  (
    requireDatabase()
      .prepare('SELECT DISTINCT connection_id id FROM sync_state ORDER BY connection_id')
      .all() as Array<{ id: string }>
  ).map((row) => row.id);

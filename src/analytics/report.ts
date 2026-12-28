import { getDatabase } from '../db/database.js';
import { artistCredits, type HistoryFilter, historyCoverage } from '../taste/history.js';
import { importCoverage } from './import.js';

export const ANALYTICS_GROUPS = [
  'track',
  'artist',
  'album',
  'day',
  'week',
  'month',
  'year',
  'hour',
  'weekday',
  'artist_pair',
  'platform',
  'playlist',
  'duration',
  'decade',
] as const;
export type AnalyticsGroup = (typeof ANALYTICS_GROUPS)[number];
export type AnalyticsSource = 'history' | 'imported' | 'combined';
type Options = HistoryFilter & {
  source?: AnalyticsSource;
  group?: AnalyticsGroup;
  sort?: 'plays' | 'time';
  minMs?: number;
};
type Row = {
  track_id: string;
  uri: string;
  title: string;
  artist: string;
  artist_id: string | null;
  album: string | null;
  album_id: string | null;
  isrc: string | null;
  canonical: number | null;
  evidence: string | null;
  at: number;
  duration: number | null;
  listened: number | null;
  platform: string | null;
  source: string;
  context: string | null;
};
type Rank = {
  id: string;
  name: string;
  plays: number;
  measured_plays: number;
  listened_ms: number;
  nominal_ms: number;
  estimated_plays: number;
  estimated_listened_ms: number;
  first_at: number;
  last_at: number;
};
// Only estimate API records without an export measurement. Missing duration stays unknown.
function timeFields(r: {
  plays: number;
  measured_plays: number;
  listened_ms: number;
  estimated_plays: number;
  estimated_listened_ms: number;
}) {
  return {
    listened_ms: r.measured_plays ? r.listened_ms : null,
    estimated_listened_ms: r.estimated_plays ? r.estimated_listened_ms : null,
    total_listened_ms:
      r.measured_plays + r.estimated_plays ? r.listened_ms + r.estimated_listened_ms : null,
    unknown_time_plays: r.plays - r.measured_plays - r.estimated_plays,
  };
}
const DAY = 86400000;
const normalized = (s: string) => s.normalize('NFKC').trim().toLowerCase();
const date = (n: number | null) => (n === null ? null : new Date(n).toISOString());
const recordKey = (r: Row, release: boolean) =>
  !release && r.isrc?.trim()
    ? 'isrc:' + r.isrc.trim().toUpperCase()
    : !release && r.canonical
      ? 'canonical:' + r.canonical
      : 'track:' + r.track_id;
export function listeningReport(f: Options) {
  const db = getDatabase(),
    source = f.source ?? 'combined',
    group = f.group ?? 'track';
  const start = f.since ?? 0,
    end = f.until ?? Date.now() + 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end)
    throw new Error('INVALID_ANALYTICS_RANGE');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: f.timeZone ?? 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const cache = new Map<
    number,
    { day: string; week: string; month: string; year: string; hour: number; weekday: number }
  >();
  const bucket = (at: number) => {
    const key = Math.floor(at / 60000);
    let b = cache.get(key);
    if (!b) {
      const p = Object.fromEntries(formatter.formatToParts(at).map((x) => [x.type, x.value]));
      const day = p.year + '-' + p.month + '-' + p.day;
      const weekday = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
      b = {
        day,
        week: new Date(Date.parse(day) - weekday * DAY).toISOString().slice(0, 10),
        month: day.slice(0, 7),
        year: p.year!,
        hour: Number(p.hour),
        weekday,
      };
      if (cache.size >= 10000) cache.clear();
      cache.set(key, b);
    }
    return b;
  };
  // Fully valid export batches are authoritative within their observed range.
  // Invalid/partial batches remain individually accessible in imported source.
  const historySql = `SELECT e.provider_track_id track_id,e.provider_uri uri,e.title,e.artist,e.artist_id,e.album,e.album_id,e.isrc,e.canonical_track_id canonical,e.evidence_json evidence,e.occurred_at at,e.duration_ms duration,NULL listened,NULL platform,'history' source,e.context_uri context
    FROM listening_events e WHERE e.connection_id=? AND e.event_type='played'
    ${source === 'combined' ? 'AND NOT EXISTS (SELECT 1 FROM listening_imports b WHERE b.connection_id=e.connection_id AND e.occurred_at BETWEEN b.first_at AND b.last_at)' : ''}`;
  const importSql = `SELECT i.track_id,'spotify:track:'||i.track_id uri,i.title,i.artist,e.artist_id,i.album,e.album_id,e.isrc,e.canonical_track_id canonical,e.evidence_json evidence,i.ended_at at,e.duration_ms duration,i.listened_ms listened,i.platform,'imported' source,NULL context
    FROM imported_playback i LEFT JOIN listening_events e ON e.id=(SELECT l.id FROM listening_events l WHERE l.connection_id=i.connection_id AND l.provider_track_id=i.track_id AND l.event_type='played' ORDER BY l.occurred_at DESC,l.id LIMIT 1)
    WHERE i.connection_id=? AND i.listened_ms>=?
    ${source === 'combined' ? 'AND EXISTS (SELECT 1 FROM listening_imports b WHERE b.connection_id=i.connection_id AND i.ended_at BETWEEN b.first_at AND b.last_at)' : ''}`;
  const parts: string[] = [],
    args: (string | number)[] = [];
  if (source !== 'imported') {
    parts.push(historySql);
    args.push(f.connectionId);
  }
  if (source !== 'history') {
    parts.push(importSql);
    args.push(f.connectionId, f.minMs ?? 0);
  }
  // First observed occurrence across all selected sources (even before the window).
  const firstSeen = new Map<string, number>();
  for (const r of db
    .prepare(
      `SELECT track_id,isrc,canonical,MIN(at) at FROM (${parts.join(' UNION ALL ')}) WHERE at<? GROUP BY track_id,isrc,canonical`,
    )
    .iterate(...args, end) as Iterable<Row>) {
    const key = recordKey(r, f.trackGrouping === 'release');
    firstSeen.set(key, Math.min(firstSeen.get(key) ?? Infinity, r.at));
  }
  // Resolve legacy name-only credits against all account history, including records
  // outside the report window or suppressed by an authoritative import. Never merge
  // distinct provider IDs sharing a display name.
  const artistIdsByName = new Map<string, Set<string>>();
  for (const row of db
    .prepare(
      `SELECT DISTINCT artist,artist_id artistId,evidence_json evidence FROM listening_events
       WHERE connection_id=? AND event_type='played' AND occurred_at<?`,
    )
    .iterate(f.connectionId, end) as Iterable<Parameters<typeof artistCredits>[0]>) {
    for (const credit of artistCredits(row)) {
      if (!credit.id || !credit.name.trim()) continue;
      const key = normalized(credit.name);
      const ids = artistIdsByName.get(key) ?? new Set<string>();
      ids.add(credit.id);
      artistIdsByName.set(key, ids);
    }
  }
  const artistIdentity = (credit: ReturnType<typeof artistCredits>[number]) => {
    const name = normalized(credit.name);
    const ids = artistIdsByName.get(name);
    const id = credit.id || (ids?.size === 1 ? [...ids][0] : undefined);
    return id ? 'id:' + id : 'name:' + name;
  };
  const rows = db
    .prepare(
      `SELECT * FROM (${parts.join(' UNION ALL ')}) WHERE at>=? AND at<? ORDER BY at,track_id`,
    )
    .iterate(...args, start, end) as Iterable<Row>;
  const ranks = new Map<string, Rank>(),
    tracks = new Map<string, number>(),
    artists = new Map<string, number>(),
    albums = new Set<string>(),
    days = new Map<string, number>(),
    hours = Array<number>(24).fill(0),
    heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const monthly = new Map<
    string,
    {
      plays: number;
      new_tracks: number;
      measured_plays: number;
      listened_ms: number;
      estimated_plays: number;
      estimated_listened_ms: number;
    }
  >();
  const discovered = new Set<string>();
  let plays = 0,
    measured = 0,
    estimated = 0,
    estimatedMs = 0,
    listened = 0,
    nominal = 0,
    knownDuration = 0,
    first: number | null = null,
    last: number | null = null,
    imported = 0;
  const add = (id: string, name: string, r: Row) => {
    let item = ranks.get(id);
    if (!item) {
      item = {
        id,
        name,
        plays: 0,
        measured_plays: 0,
        listened_ms: 0,
        nominal_ms: 0,
        estimated_plays: 0,
        estimated_listened_ms: 0,
        first_at: r.at,
        last_at: r.at,
      };
      ranks.set(id, item);
    }
    item.plays++;
    item.last_at = r.at;
    if (r.listened !== null) {
      item.measured_plays++;
      item.listened_ms += r.listened;
    } else if (r.duration !== null) {
      item.estimated_plays++;
      item.estimated_listened_ms += r.duration;
    }
    if (r.duration !== null) item.nominal_ms += r.duration;
  };
  for (const r of rows) {
    if (
      f.track &&
      !normalized(r.title).includes(normalized(f.track)) &&
      r.track_id !== f.track &&
      r.uri !== f.track
    )
      continue;
    const credits = artistCredits({
      artist: r.artist,
      artistId: r.artist_id,
      evidence: r.evidence,
    });
    if (f.artist && !credits.some((c) => normalized(c.name).includes(normalized(f.artist!))))
      continue;
    plays++;
    if (r.source === 'imported') imported++;
    if (r.listened !== null) {
      measured++;
      listened += r.listened;
    } else if (r.duration !== null) {
      estimated++;
      estimatedMs += r.duration;
    }
    if (r.duration !== null) {
      knownDuration++;
      nominal += r.duration;
    }
    first ??= r.at;
    last = r.at;
    const tk = recordKey(r, f.trackGrouping === 'release');
    tracks.set(tk, (tracks.get(tk) ?? 0) + 1);
    const cs = [
      ...new Map(
        credits.filter((c) => c.name.trim()).map((c) => [artistIdentity(c), c] as const),
      ).entries(),
    ];
    for (const [id] of cs) artists.set(id, (artists.get(id) ?? 0) + 1);
    const ak = r.album_id
      ? 'album:' + r.album_id
      : 'album-name:' + normalized(r.artist) + '/' + normalized(r.album ?? '');
    if (r.album) albums.add(ak);
    const b = bucket(r.at);
    const m = monthly.get(b.month) ?? {
      plays: 0,
      new_tracks: 0,
      measured_plays: 0,
      listened_ms: 0,
      estimated_plays: 0,
      estimated_listened_ms: 0,
    };
    m.plays++;
    if (r.listened !== null) {
      m.measured_plays++;
      m.listened_ms += r.listened;
    } else if (r.duration !== null) {
      m.estimated_plays++;
      m.estimated_listened_ms += r.duration;
    }
    if ((firstSeen.get(tk) ?? -Infinity) >= start && !discovered.has(tk)) {
      discovered.add(tk);
      m.new_tracks++;
    }
    monthly.set(b.month, m);
    days.set(b.day, (days.get(b.day) ?? 0) + 1);
    hours[b.hour]++;
    heat[b.weekday]![b.hour]++;
    if (group === 'track') add(tk, r.title, r);
    else if (group === 'artist')
      for (const [id, c] of f.artistCredit === 'primary' ? cs.slice(0, 1) : cs) add(id, c.name, r);
    else if (group === 'album') {
      if (r.album) add(ak, r.album, r);
    } else if (group === 'artist_pair') {
      const sorted = cs.slice().sort(([a], [b]) => a.localeCompare(b));
      for (let i = 0; i < sorted.length; i++)
        for (let j = i + 1; j < sorted.length; j++)
          add(
            JSON.stringify([sorted[i]![0], sorted[j]![0]]),
            sorted[i]![1].name + ' & ' + sorted[j]![1].name,
            r,
          );
    } else if (group === 'platform') add(r.platform ?? 'unknown', r.platform ?? 'Unknown', r);
    else if (group === 'playlist') {
      const uri = r.context?.startsWith('spotify:playlist:') ? r.context : 'unknown';
      add(uri, uri, r);
    } else if (group === 'duration') {
      const label = r.duration === null ? 'unknown' : String(Math.floor(r.duration / 60000) * 60);
      add(label, label, r);
    } else if (group === 'decade') {
      let release = 'unknown';
      try {
        const year = String(JSON.parse(r.evidence ?? '{}').releaseDate ?? '').match(/^\d{4}/)?.[0];
        if (year) release = String(Math.floor(Number(year) / 10) * 10) + 's';
      } catch {
        /* legacy evidence */
      }
      add(release, release, r);
    } else {
      const label = String(b[group]).padStart(group === 'hour' ? 2 : 1, '0');
      add(label, label, r);
    }
  }
  const sortedDays = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
  let streak = 0,
    longest = 0,
    previous = -Infinity;
  for (const [d] of sortedDays) {
    const n = Date.parse(d);
    streak = n - previous === DAY ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    previous = n;
  }
  const values = [...days.values()].sort((a, b) => a - b),
    mid = Math.floor(values.length / 2);
  const median = values.length
    ? values.length % 2
      ? values[mid]!
      : (values[mid - 1]! + values[mid]!) / 2
    : 0;
  const order = [...ranks.values()].sort(
    (a, b) =>
      (f.sort === 'time'
        ? b.listened_ms + b.estimated_listened_ms - (a.listened_ms + a.estimated_listened_ms)
        : b.plays - a.plays) ||
      b.plays - a.plays ||
      b.last_at - a.last_at ||
      a.id.localeCompare(b.id),
  );
  const topDay = [...days.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const offset = f.offset ?? 0,
    limit = f.limit ?? 20;
  const suppressed =
    source === 'combined'
      ? Number(
          (
            db
              .prepare(
                "SELECT COUNT(*) n FROM listening_events e WHERE e.connection_id=? AND e.event_type='played' AND e.occurred_at>=? AND e.occurred_at<? AND EXISTS(SELECT 1 FROM listening_imports b WHERE b.connection_id=e.connection_id AND e.occurred_at BETWEEN b.first_at AND b.last_at)",
              )
              .get(f.connectionId, start, end) as { n: number }
          ).n,
        )
      : 0;
  return {
    source,
    window: {
      since: f.since === undefined ? null : date(start),
      until_exclusive: f.until === undefined ? null : date(end),
    },
    group_by: group,
    time_zone: f.timeZone ?? 'UTC',
    measurement:
      'listened_ms_is_export_only; estimated_listened_ms_assumes_full_track_for_api_records; total_listened_ms_combines_available_values',
    coverage: {
      history: historyCoverage(f.connectionId),
      imported: importCoverage(f.connectionId),
      overlap_strategy:
        'explicit_authoritative_export_ranges_override_api_records; other_imports_require_imported_view',
      api_records_suppressed_in_window: suppressed,
    },
    summary: {
      plays,
      api_records: plays - imported,
      imported_records: imported,
      measured_plays: measured,
      listened_ms: measured ? listened : null,
      estimated_plays: estimated,
      estimated_listened_ms: estimated ? estimatedMs : null,
      total_listened_ms: measured + estimated ? listened + estimatedMs : null,
      unknown_time_plays: plays - measured - estimated,
      nominal_duration_ms: knownDuration ? nominal : null,
      known_duration_records: knownDuration,
      unique_tracks: tracks.size,
      newly_observed_tracks: discovered.size,
      discovery_rate: tracks.size ? discovered.size / tracks.size : null,
      repeat_track_share: tracks.size
        ? [...tracks.values()].filter((n) => n > 1).length / tracks.size
        : null,
      most_played_track_share: plays
        ? [...tracks.values()].reduce((max, n) => Math.max(max, n), 0) / plays
        : null,
      most_played_artist_share: plays
        ? [...artists.values()].reduce((max, n) => Math.max(max, n), 0) / plays
        : null,
      unique_artists: artists.size,
      unique_albums: albums.size,
      first_at: date(first),
      last_at: date(last),
      active_days: days.size,
      mean_per_active_day: days.size ? plays / days.size : 0,
      median_per_active_day: median,
      longest_active_day_streak: longest,
      last_observed_day_streak: streak,
      most_active_day: topDay ? { day: topDay[0], plays: topDay[1] } : null,
      track_concentration: plays
        ? [...tracks.values()].reduce((sum, n) => sum + (n / plays) ** 2, 0)
        : null,
    },
    activity: {
      hours,
      weekday_hour: heat,
      weekday_order: 'Monday_to_Sunday',
      monthly: [...monthly]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, value]) => ({ month, ...value, ...timeFields(value) })),
    },
    total: order.length,
    items: order.slice(offset, offset + limit).map((r) => ({
      ...r,
      first_at: date(r.first_at),
      last_at: date(r.last_at),
      ...timeFields(r),
    })),
    ...(offset + limit < order.length ? { next_offset: offset + limit } : {}),
  };
}

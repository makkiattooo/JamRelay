import { getDatabase } from '../db/database.js';

export type TelemetryGroup =
  'none' | 'track' | 'artist' | 'album' | 'day' | 'month' | 'hour' | 'device';
export type TelemetryFilter = {
  connectionId: string;
  since?: number;
  until?: number;
  artist?: string;
  track?: string;
  artistCredit?: 'all' | 'primary';
  trackGrouping?: 'recording' | 'release';
  timeZone?: string;
  limit?: number;
  offset?: number;
};
type Session = {
  id: string;
  track_id: string;
  track_uri: string;
  title: string;
  artists_json: string;
  album: string | null;
  album_id: string | null;
  isrc: string | null;
  duration_ms: number;
  device_type: string;
  device_key: string;
  started_at: number;
  last_at: number;
  ended_at: number | null;
  end_reason: string | null;
  start_position_ms: number;
  last_position_ms: number;
  listened_ms: number;
};
type Counts = {
  listened_ms: number;
  sessions_started: number;
  probable_skips: number;
  likely_completions: number;
  repeats: number;
  pauses: number;
  resumes: number;
  seeks_forward: number;
  seeks_backward: number;
  device_changes: number;
  monitoring_gaps: number;
  unknown_transitions: number;
  interrupted: number;
  stops: number;
};
type Item = Counts & {
  name: string;
  id?: string;
  uri?: string;
  artist?: string;
  session?: Session;
};
const empty = (): Counts => ({
  listened_ms: 0,
  sessions_started: 0,
  probable_skips: 0,
  likely_completions: 0,
  repeats: 0,
  pauses: 0,
  resumes: 0,
  seeks_forward: 0,
  seeks_backward: 0,
  device_changes: 0,
  monitoring_gaps: 0,
  unknown_transitions: 0,
  interrupted: 0,
  stops: 0,
});
const eventCounter: Record<string, keyof Counts> = {
  probable_skip: 'probable_skips',
  likely_completed: 'likely_completions',
  repeat: 'repeats',
  pause: 'pauses',
  resume: 'resumes',
  seek_forward: 'seeks_forward',
  seek_backward: 'seeks_backward',
  device_change: 'device_changes',
  gap: 'monitoring_gaps',
  interrupted: 'interrupted',
  stopped: 'stops',
  track_changed: 'unknown_transitions',
};
type Credit = { id?: string; name: string };
function credits(s: Session): Credit[] {
  try {
    const value = JSON.parse(s.artists_json) as Credit[];
    return Array.isArray(value)
      ? value.filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

/** Segments at window edges are allocated proportionately, not extrapolated. */
export function telemetryStats(filter: TelemetryFilter, by: TelemetryGroup) {
  const db = getDatabase();
  const since = filter.since ?? 0,
    until = filter.until ?? Date.now() + 1;
  const clauses = ['s.connection_id=?', 's.started_at<?', 'COALESCE(s.ended_at,s.last_at)>=?'];
  const values: Array<string | number> = [filter.connectionId, until, since];
  const like = (v: string) => '%' + v.replace(/[\\%_]/g, '\\$&') + '%';
  if (filter.track) {
    const id = filter.track.match(/track[:/]([A-Za-z0-9]+)/)?.[1] ?? filter.track;
    clauses.push("(s.track_id=? OR s.title LIKE ? ESCAPE '\\')");
    values.push(id, like(filter.track));
  }
  if (filter.artist) {
    clauses.push(
      "EXISTS (SELECT 1 FROM json_each(s.artists_json) a WHERE json_extract(a.value,'$.name') LIKE ? ESCAPE '\\')",
    );
    values.push(like(filter.artist));
  }
  const where = clauses.join(' AND ');
  const coverage = db
    .prepare(
      'SELECT COUNT(*) sessions,MIN(started_at) since,MAX(last_at) latest,COALESCE(SUM(listened_ms),0) listened_ms FROM playback_sessions WHERE connection_id=?',
    )
    .get(filter.connectionId) as {
    sessions: number;
    since: number | null;
    latest: number | null;
    listened_ms: number;
  };
  const total = empty();
  const groups = new Map<string, Item>();
  const isTime = by === 'day' || by === 'month' || by === 'hour';
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: filter.timeZone ?? 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const bucket = (at: number) => {
    const p = Object.fromEntries(
      formatter.formatToParts(at).map(({ type, value }) => [type, value]),
    );
    return by === 'hour'
      ? p.hour!
      : by === 'month'
        ? `${p.year}-${p.month}`
        : `${p.year}-${p.month}-${p.day}`;
  };
  const entry = (key: string, name: string, extra: Partial<Item> = {}) => {
    let item = groups.get(key);
    if (!item) {
      item = { ...empty(), name, ...extra };
      groups.set(key, item);
    }
    return item;
  };
  const targets = (s: Session, at: number): Item[] => {
    if (isTime) {
      const name = bucket(at);
      return [entry(name, name)];
    }
    const artists = credits(s);
    const artist = artists.map((x) => x.name).join(', ');
    if (by === 'none')
      return [entry(s.id, s.title, { id: s.id, uri: s.track_uri, artist, session: s })];
    if (by === 'track') {
      const key =
        filter.trackGrouping !== 'release' && s.isrc?.trim()
          ? 'isrc:' + s.isrc.trim().toUpperCase()
          : 'track:' + s.track_id;
      return [entry(key, s.title, { uri: s.track_uri, artist })];
    }
    if (by === 'album')
      return [entry(s.album_id ?? s.album ?? 'unknown', s.album ?? 'Unknown album')];
    if (by === 'device') return [entry(s.device_key, s.device_type, { id: s.device_key })];
    const seen = new Set<string>();
    const result: Item[] = [];
    for (const c of filter.artistCredit === 'primary' ? artists.slice(0, 1) : artists) {
      const key = c.id ? 'id:' + c.id : 'name:' + c.name.normalize('NFKC').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(entry(key, c.name, c.id ? { id: c.id } : {}));
    }
    return result;
  };
  const count = (s: Session, at: number, key: keyof Counts, n: number) => {
    total[key] += n;
    for (const item of targets(s, at)) item[key] += n;
  };
  // Only starts inside the requested window are counted. A started session is not a Spotify play.
  for (const s of db
    .prepare(
      `SELECT s.* FROM playback_sessions s WHERE ${where} AND s.started_at>=? ORDER BY s.started_at DESC,s.id`,
    )
    .iterate(...values, since) as Iterable<Session>)
    count(s, s.started_at, 'sessions_started', 1);
  // Only observed intervals are credited. Split time groups at minute boundaries (including modern DST).
  for (const row of db
    .prepare(
      `SELECT s.*,i.start_at interval_start,i.end_at interval_end,i.listened_ms interval_ms
    FROM playback_intervals i JOIN playback_sessions s ON s.id=i.session_id
    WHERE ${where} AND i.end_at>? AND i.start_at<? ORDER BY i.end_at DESC,s.id`,
    )
    .iterate(...values, since, until) as Iterable<
    Session & { interval_start: number; interval_end: number; interval_ms: number }
  >) {
    const a = Math.max(since, row.interval_start),
      b = Math.min(until, row.interval_end);
    const allocated = (t: number) =>
      Math.floor(
        (row.interval_ms * (t - row.interval_start)) / (row.interval_end - row.interval_start),
      );
    for (let start = a; start < b;) {
      const end = isTime ? Math.min(b, (Math.floor(start / 60_000) + 1) * 60_000) : b;
      count(row, start, 'listened_ms', allocated(end) - allocated(start));
      start = end;
    }
  }
  for (const row of db
    .prepare(
      `SELECT s.*,e.at,e.kind FROM playback_events e JOIN playback_sessions s ON s.id=e.session_id
    WHERE ${where} AND e.at>=? AND e.at<? ORDER BY e.at DESC,s.id`,
    )
    .iterate(...values, since, until) as Iterable<Session & { at: number; kind: string }>) {
    const key = eventCounter[row.kind];
    if (key) count(row, row.at, key, 1);
  }
  const ordered = [...groups.values()].sort((a, b) =>
    by === 'none'
      ? b.session!.started_at - a.session!.started_at || a.id!.localeCompare(b.id!)
      : isTime
        ? a.name.localeCompare(b.name)
        : b.listened_ms - a.listened_ms ||
          b.sessions_started - a.sessions_started ||
          a.name.localeCompare(b.name) ||
          (a.id ?? '').localeCompare(b.id ?? ''),
  );
  const offset = filter.offset ?? 0;
  return {
    measurement: 'estimated_from_observed_playback_progress',
    coverage: {
      ...coverage,
      since: coverage.since === null ? null : new Date(coverage.since).toISOString(),
      latest: coverage.latest === null ? null : new Date(coverage.latest).toISOString(),
    },
    skip_classification: 'probable_not_confirmed',
    group_by: by,
    window: {
      ...total,
      requested_since: filter.since === undefined ? null : new Date(since).toISOString(),
      requested_until_exclusive: filter.until === undefined ? null : new Date(until).toISOString(),
    },
    total: ordered.length,
    items: ordered.slice(offset, offset + (filter.limit ?? 20)).map(({ session, ...item }) =>
      session
        ? {
            ...item,
            started_at: new Date(session.started_at).toISOString(),
            last_observed_at: new Date(session.last_at).toISOString(),
            ended_at: session.ended_at === null ? null : new Date(session.ended_at).toISOString(),
            end_reason: session.end_reason,
            duration_ms: session.duration_ms,
            session_listened_ms: session.listened_ms,
            start_position_ms: session.start_position_ms,
            last_position_ms: session.last_position_ms,
            device_type: session.device_type,
            device_id: session.device_key,
          }
        : item,
    ),
    ...(offset + (filter.limit ?? 20) < ordered.length
      ? { next_offset: offset + (filter.limit ?? 20) }
      : {}),
    ...(by === 'artist' ? { artist_credit: filter.artistCredit ?? 'all' } : {}),
    ...(by === 'track' ? { track_grouping: filter.trackGrouping ?? 'recording' } : {}),
    ...(isTime ? { time_zone: filter.timeZone ?? 'UTC' } : {}),
  };
}

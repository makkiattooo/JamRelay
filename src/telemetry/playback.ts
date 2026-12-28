import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { getDatabase, isDatabaseInitialized } from '../db/database.js';
import type { MusicCandidate } from '../music/normalize.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { ProviderConnection } from '../providers/types.js';

type EventKind =
  | 'pause'
  | 'resume'
  | 'seek_forward'
  | 'seek_backward'
  | 'probable_skip'
  | 'likely_completed'
  | 'repeat'
  | 'device_change'
  | 'gap'
  | 'stopped'
  | 'interrupted'
  | 'track_changed';
type State = {
  isPlaying?: boolean;
  progressMs?: number;
  item?: MusicCandidate | null;
  device?: { id?: string; type?: string } | null;
};
type Observation = {
  id: string;
  uri: string;
  title: string;
  artists: MusicCandidate['artists'];
  album?: string;
  albumId?: string;
  isrc?: string;
  duration: number;
  deviceKey: string;
  deviceType: string;
  playing: boolean;
  position: number;
  at: number;
};
type Active = Observation & { sessionId: string };
type PollStatus = {
  next: number;
  failures: number;
  success?: number;
  error?: string;
  mode: 'playing' | 'paused' | 'idle' | 'backoff';
};

const integer = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const TOLERANCE = 1500;
const DAY = 86_400_000;

function observation(connection: ProviderConnection, raw: unknown, at: number): Observation | null {
  const state = raw as State | null;
  const item = state?.item;
  const duration = item?.metadata?.durationMs;
  const uri = item?.metadata?.providerUri;
  // Spotify episodes and unsupported/local media are not track telemetry.
  if (
    !item?.id ||
    !item.name ||
    !Array.isArray(item.artists) ||
    !integer(duration) ||
    !duration ||
    !integer(state?.progressMs) ||
    state!.progressMs! > Number(duration) + TOLERANCE ||
    (typeof uri === 'string' && !uri.startsWith('spotify:track:'))
  )
    return null;
  const type = state?.device?.type || 'unknown';
  const key = state?.device?.id
    ? createHash('sha256')
        .update(connection.summary.connectionId + '\0' + state.device.id)
        .digest('hex')
    : 'unknown:' + type;
  return {
    id: item.id,
    uri: typeof uri === 'string' ? uri : 'spotify:track:' + item.id,
    title: item.name,
    artists: item.artists,
    album: item.album?.name,
    albumId: item.album?.id,
    isrc: typeof item.metadata?.isrc === 'string' ? item.metadata.isrc : undefined,
    duration: Number(duration),
    deviceType: type,
    deviceKey: key,
    playing: state?.isPlaying === true,
    position: Math.min(Number(duration), state!.progressMs!),
    at,
  };
}

/** Bounded polling. Time is credited only to observed, plausible forward progress. */
export class PlaybackTelemetry {
  private active = new Map<string, Active>();
  private polls = new Map<string, PollStatus>();
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = true;
  private authorizationAt = 0;
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly options: { intervalSeconds: number; logger?: Logger; now?: () => number },
  ) {}
  private now = () => this.options.now?.() ?? Date.now();
  get enabled() {
    return this.options.intervalSeconds > 0;
  }
  private get interval() {
    return Math.max(5, this.options.intervalSeconds) * 1000;
  }
  private get maxGap() {
    return Math.max(15_000, this.interval * 3);
  }

  start() {
    if (!this.enabled || !this.stopped || !isDatabaseInitialized()) return;
    this.stopped = false;
    // A previous process may have crashed. Never extrapolate across its downtime.
    const db = getDatabase();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(
        "INSERT OR IGNORE INTO playback_events(session_id,at,kind) SELECT id,last_at,'interrupted' FROM playback_sessions WHERE ended_at IS NULL; UPDATE playback_sessions SET ended_at=last_at,end_reason='interrupted' WHERE ended_at IS NULL",
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    this.schedule(1000);
  }
  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
    if (!isDatabaseInitialized()) return;
    for (const [id, current] of this.active) {
      this.closeSession(current, current.at, 'interrupted');
      this.active.delete(id);
    }
  }
  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick()
        .catch(() =>
          this.options.logger?.warn(
            { event: 'playback_telemetry_tick_failed' },
            'Playback telemetry tick failed',
          ),
        )
        .finally(() => {
          this.running = undefined;
          if (!this.stopped) {
            const now = this.now();
            const next = Math.min(now + 30_000, ...[...this.polls.values()].map((x) => x.next));
            this.schedule(Math.max(1000, next - now));
          }
        });
    }, delay);
    this.timer.unref();
  }

  private async tick() {
    if (!isDatabaseInitialized() || this.stopped) return;
    if (this.now() >= this.authorizationAt) {
      this.authorizationAt = this.now() + 60_000;
      await this.registry.refreshAuthorization();
    }
    const available = new Set<string>();
    for (const summary of this.registry.listConnections()) {
      if (
        summary.provider !== 'spotify' ||
        summary.connected === false ||
        !summary.capabilities.playback
      )
        continue;
      const connection = this.registry.getConnection(summary.connectionId);
      if (!connection?.playback) continue;
      const id = summary.connectionId;
      available.add(id);
      if (this.stopped || (this.polls.get(id)?.next ?? 0) > this.now()) continue;
      await this.poll(connection);
    }
    for (const id of this.polls.keys()) if (!available.has(id)) this.polls.delete(id);
    for (const [id, current] of this.active)
      if (!available.has(id)) {
        this.closeSession(current, current.at, 'interrupted');
        this.active.delete(id);
      }
  }

  /** One request, used by the scheduler; no playback commands. */
  async poll(connection: ProviderConnection) {
    if (!this.enabled || !connection.playback || connection.summary.provider !== 'spotify') return;
    const id = connection.summary.connectionId;
    const prior = this.polls.get(id);
    try {
      const raw = await connection.playback.getPlaybackState();
      if (this.stopped) return;
      const at = this.now();
      const mode = this.observe(connection, raw, at);
      this.polls.set(id, {
        next:
          at +
          (mode === 'playing'
            ? this.interval
            : mode === 'paused'
              ? Math.max(this.interval * 2, 10_000)
              : Math.max(this.interval * 3, 15_000)),
        failures: 0,
        success: at,
        mode,
      });
    } catch (error) {
      const at = this.now();
      const failure = error as { status?: number; retryAfter?: number };
      const failures = (prior?.failures ?? 0) + 1;
      const delay =
        failure?.status === 403
          ? DAY
          : failure?.status === 429
            ? Math.max(60_000, Number.isFinite(failure.retryAfter) ? failure.retryAfter! * 1000 : 0)
            : Math.min(300_000, Math.max(this.interval, 1000 * 2 ** Math.min(12, failures)));
      this.polls.set(id, {
        next: at + delay,
        failures,
        success: prior?.success,
        error: failure?.status ? 'HTTP ' + failure.status : 'poll_failed',
        mode: 'backoff',
      });
      const last = this.active.get(id);
      if (last) {
        this.closeSession(last, last.at, 'gap');
        this.active.delete(id);
      }
    }
  }

  status(connectionId: string) {
    const status = this.polls.get(connectionId);
    return {
      enabled: this.enabled,
      interval_seconds: this.options.intervalSeconds,
      state: !this.enabled ? 'disabled' : (status?.mode ?? 'waiting'),
      last_success: status?.success === undefined ? null : new Date(status.success).toISOString(),
      ...(status?.error
        ? { error: status.error, retry_at: new Date(status.next).toISOString() }
        : {}),
      active_session: Boolean(this.active.has(connectionId)),
    };
  }

  private event(sessionId: string, at: number, kind: EventKind, from?: number, to?: number) {
    getDatabase()
      .prepare(
        'INSERT OR IGNORE INTO playback_events(session_id,at,kind,from_ms,to_ms) VALUES(?,?,?,?,?)',
      )
      .run(sessionId, at, kind, from ?? null, to ?? null);
  }
  private closeSession(last: Active, at: number, reason: EventKind) {
    const db = getDatabase();
    db.prepare(
      'UPDATE playback_sessions SET ended_at=?,end_reason=? WHERE id=? AND ended_at IS NULL',
    ).run(at, reason, last.sessionId);
    this.event(last.sessionId, at, reason, last.position);
  }
  private open(connection: ProviderConnection, current: Observation): Active {
    const id = randomUUID();
    getDatabase()
      .prepare(
        `INSERT INTO playback_sessions(id,provider_id,connection_id,track_id,track_uri,title,artists_json,album,album_id,isrc,duration_ms,device_key,device_type,started_at,last_at,start_position_ms,last_position_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        connection.summary.provider,
        connection.summary.connectionId,
        current.id,
        current.uri,
        current.title,
        JSON.stringify(current.artists),
        current.album ?? null,
        current.albumId ?? null,
        current.isrc ?? null,
        current.duration,
        current.deviceKey,
        current.deviceType,
        current.at,
        current.at,
        current.position,
        current.position,
      );
    return { ...current, sessionId: id };
  }

  /** Apply one trusted provider observation. No time, completion or skip is fabricated across gaps. */
  observe(
    connection: ProviderConnection,
    raw: unknown,
    at = this.now(),
  ): 'playing' | 'paused' | 'idle' {
    const current = observation(connection, raw, at);
    const id = connection.summary.connectionId;
    const last = this.active.get(id);
    if (last && at <= last.at) return last.playing ? 'playing' : 'paused';
    const db = getDatabase();
    db.exec('BEGIN IMMEDIATE');
    let next: Active | undefined = last;
    try {
      if (!last) {
        next = current?.playing ? this.open(connection, current) : undefined;
      } else if (at - last.at > this.maxGap) {
        this.closeSession(last, last.at, 'gap');
        next = current?.playing ? this.open(connection, current) : undefined;
      } else if (!current) {
        this.closeSession(last, at, 'stopped');
        next = undefined;
      } else {
        const elapsed = at - last.at;
        const delta = current.position - last.position;
        const deviceChanged = current.deviceKey !== last.deviceKey;
        const changed = current.id !== last.id;
        const nearEnd = last.duration - last.position <= elapsed + TOLERANCE;
        const newBeginning = current.position <= elapsed + TOLERANCE;
        const knownDevice = !last.deviceKey.startsWith('unknown:');
        const repeat =
          !changed &&
          !deviceChanged &&
          knownDevice &&
          last.playing &&
          current.playing &&
          nearEnd &&
          newBeginning &&
          delta < -TOLERANCE;
        if (changed || deviceChanged || repeat) {
          const reason: EventKind = deviceChanged
            ? 'device_change'
            : repeat
              ? 'repeat'
              : knownDevice && last.playing && current.playing && newBeginning
                ? nearEnd
                  ? 'likely_completed'
                  : 'probable_skip'
                : 'track_changed';
          this.closeSession(last, at, reason);
          next = current.playing ? this.open(connection, current) : undefined;
        } else {
          let credited = 0;
          if (last.playing && !current.playing)
            this.event(last.sessionId, at, 'pause', last.position, current.position);
          if (!last.playing && current.playing)
            this.event(last.sessionId, at, 'resume', last.position, current.position);
          if (delta > elapsed + TOLERANCE)
            this.event(last.sessionId, at, 'seek_forward', last.position, current.position);
          else if (delta < -TOLERANCE)
            this.event(last.sessionId, at, 'seek_backward', last.position, current.position);
          else if ((last.playing || current.playing) && delta > 0) {
            credited = Math.min(elapsed, delta);
            db.prepare(
              'INSERT INTO playback_intervals(session_id,start_at,end_at,listened_ms) VALUES(?,?,?,?)',
            ).run(last.sessionId, last.at, at, credited);
          }
          db.prepare(
            'UPDATE playback_sessions SET last_at=?,last_position_ms=?,listened_ms=listened_ms+? WHERE id=?',
          ).run(at, current.position, credited, last.sessionId);
          next = { ...current, sessionId: last.sessionId };
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    if (next) this.active.set(id, next);
    else this.active.delete(id);
    return current ? (current.playing ? 'playing' : 'paused') : 'idle';
  }
}

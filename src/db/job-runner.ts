import { McpPermissionEngine } from '../mcp/permissions.js';
import { hasToolSecurityMetadata } from '../mcp/tool-manifest.js';
import type { McpOAuthStore } from '../mcp/oauth.js';
import { getDatabase } from './database.js';
import { toolContext } from '../mcp/context.js';
import { getRateLimit, recordRateLimit } from './state.js';
import {
  claimEligibleJob,
  getJob,
  getJobItems,
  getNextJobItems,
  hasRemainingJobItems,
  isJobCancelled,
  noteJobFailure,
  recordJobError,
  setJobStatus,
  updateJobItem,
  updateJobPayload,
} from './jobs.js';
import type { ProviderRegistry } from '../providers/registry.js';
import { matchCandidates, type MatchQuery } from '../catalog/matching.js';
import { parseProviderIdentifier } from '../providers/identifiers.js';

export const JOB_TYPES = [
  'add_tracks',
  // Names used until 2.0; jobs created back then still finish.
  'bulk_add_tracks',
  'add_tracks_by_search',
  'create_playlist_from_tracks',
] as const;
export type JobResolver = {
  resolve(
    input: MatchQuery & { artist: string },
    target?: { provider: string; connectionId: string },
  ): Promise<unknown>;
  hasConnection?: (connectionId: string, provider?: string) => boolean;
};
export function providerJobResolver(
  registry: ProviderRegistry,
  spotify: { resolve(input: MatchQuery & { artist: string }): Promise<unknown> },
): JobResolver {
  return {
    hasConnection: (id, provider) => {
      const c = registry.getConnection(id);
      return Boolean(c && c.summary.provider === provider && c.summary.connected !== false);
    },
    async resolve(input, target) {
      if (!target) throw new Error('JOB_TARGET_REQUIRED');
      const c = registry.getConnection(target.connectionId);
      if (!c || c.summary.provider !== target.provider || c.summary.connected === false)
        throw Object.assign(new Error('CONNECTION_UNAVAILABLE'), { permanent: true });
      if (!c.catalog || !c.summary.capabilities.catalog)
        throw Object.assign(new Error('CAPABILITY_UNSUPPORTED'), { permanent: true });
      if (target.provider === 'spotify' && target.connectionId === 'spotify-default')
        return spotify.resolve(input);
      const candidates = await c.catalog.searchTracks(`${input.title} ${input.artist}`);
      const match = matchCandidates(candidates, input);
      if (match.status !== 'matched') return match;
      const id = match.match?.id;
      if (!id) throw Object.assign(new Error('INVALID_PROVIDER_RESOLUTION'), { permanent: true });
      return {
        ...match,
        id,
        uri: id,
        provider: target.provider,
        connection_id: target.connectionId,
      };
    },
  };
}
export type JobExecution = {
  id: number;
  provider: string;
  connectionId: string;
  signal: AbortSignal;
};
export type JobExecutor = (execution: JobExecution) => Promise<void>;
export class JobRunner {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;
  private activeWork: Promise<void> | undefined;
  private controller: AbortController | undefined;
  readonly executors = new Map<string, JobExecutor>();
  constructor(
    private resolver: JobResolver,
    private logger?: {
      info?: (x: unknown, message: string) => void;
      warn?: (x: unknown, message: string) => void;
    },
    private permissionStore?: McpOAuthStore,
    /** Writes the tracks a job found. Without it every job waits for a decision. */
    private commit?: (id: number) => Promise<unknown>,
  ) {
    for (const type of JOB_TYPES)
      this.executors.set(type, (execution) => this.resolveItems(execution));
  }
  start() {
    if (!this.stopped || this.activeWork) return;
    this.stopped = false;
    void this.tick();
  }
  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.controller?.abort();
    await this.activeWork;
  }
  private async tick() {
    if (this.stopped) return;
    try {
      const id = claimEligibleJob();
      if (id) {
        this.controller = new AbortController();
        this.activeWork = this.process(id, this.controller.signal);
        await this.activeWork;
        this.activeWork = undefined;
        this.controller = undefined;
      }
    } catch {
      this.logger?.warn?.({ event: 'job_tick_failed' }, 'Queue tick failed');
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.tick(), 250);
  }
  private async process(id: number, signal: AbortSignal) {
    const job = getJob(id, 0, 1);
    if (!job || isJobCancelled(id)) return;
    const provider = job.provider;
    const connectionId = job.connectionId;
    if (
      job.ownerClientId &&
      getDatabase()
        .prepare('SELECT 1 FROM operator_client_revocations WHERE client_id=? AND revoked_at>=?')
        .get(job.ownerClientId, job.createdAt)
    ) {
      recordJobError(id, 'CLIENT_REVOKED');
      setJobStatus(id, 'failed');
      return;
    }
    const executor = this.executors.get(job.type);
    if (!executor) {
      recordJobError(id, 'UNKNOWN_JOB_TYPE');
      setJobStatus(id, 'failed');
      return;
    }
    if (this.resolver.hasConnection && !this.resolver.hasConnection(connectionId, provider)) {
      recordJobError(id, 'CONNECTION_UNAVAILABLE');
      updateJobPayload(id, {
        ...job.payload,
        phase: 'failed',
        manual_review: true,
        manual_review_reason: 'original_provider_connection_unavailable',
      });
      setJobStatus(id, 'failed');
      return;
    }
    const cooldown = getRateLimit(provider, 'search', connectionId);
    if (cooldown && (cooldown.blockedUntil ?? 0) > Date.now()) {
      setJobStatus(id, 'waiting', cooldown.blockedUntil ?? undefined);
      return;
    }
    try {
      const saved = job.authorization ? JSON.parse(job.authorization) : undefined;
      if (
        job.ownerClientId &&
        (!saved || saved.clientId !== job.ownerClientId || !this.permissionStore)
      )
        throw new Error('CLIENT_REVOKED');
      const resolveAccess =
        job.ownerClientId && this.permissionStore
          ? () => this.permissionStore!.policyFor(job.ownerClientId, saved?.issuedAt)
          : undefined;
      // Jobs from 2.0 were started by tools that no longer exist.
      const operation = hasToolSecurityMetadata(saved?.tool)
        ? saved.tool
        : 'add_tracks_to_playlist';
      await toolContext.run(
        {
          requestId: `job_${id}`,
          signal,
          deadlineAt: Date.now() + 300_000,
          operation,
          writeAllowed: true,
          mcpAccess: saved,
          resolveAccess,
        },
        async () => {
          await McpPermissionEngine.enforce(undefined, [connectionId]);
          await executor({ id, provider, connectionId, signal });
        },
      );
    } catch (error) {
      if (signal.aborted || isJobCancelled(id)) return;
      const e = error as {
        status?: number;
        retryAfter?: number;
        scope?: string;
        permanent?: boolean;
        message?: string;
      };
      if (e.status === 429) {
        const previous = getRateLimit(provider, e.scope ?? 'search', connectionId);
        const seconds = Math.max(
          Number.isFinite(e.retryAfter) ? Math.max(1, e.retryAfter!) : 60,
          Math.ceil(((previous?.blockedUntil ?? 0) - Date.now()) / 1000),
        );
        recordRateLimit(provider, e.scope ?? 'search', seconds, 'rate_limited', connectionId);
        const state = getRateLimit(provider, e.scope ?? 'search', connectionId);
        setJobStatus(
          id,
          'waiting',
          Math.max(Date.now() + seconds * 1000, state?.blockedUntil ?? 0),
        );
      } else if (
        ['CLIENT_REVOKED', 'PERMISSION_NOT_GRANTED', 'CONNECTION_NOT_GRANTED'].includes(
          e.message ?? '',
        )
      ) {
        recordJobError(id, e.message!);
        setJobStatus(id, 'failed');
      } else {
        recordJobError(
          id,
          e.permanent
            ? 'CAPABILITY_OR_CONNECTION_UNAVAILABLE'
            : e.status && e.status >= 400 && e.status < 500
              ? 'PROVIDER_PERMANENT_ERROR'
              : 'EXECUTION_FAILED',
        );
        if (e.permanent || (e.status && e.status >= 400 && e.status < 500 && e.status !== 408))
          setJobStatus(id, 'failed');
        else noteJobFailure(id);
      }
    }
  }
  private async resolveItems({ id, provider, connectionId, signal }: JobExecution) {
    const job = getJob(id, 0, 1);
    updateJobPayload(id, { ...job.payload, phase: 'resolving' });
    for (const item of getNextJobItems(id, 25)) {
      if (signal.aborted || isJobCancelled(id)) return;
      await McpPermissionEngine.enforce(undefined, [connectionId]);
      const input = JSON.parse(item.payload) as Record<string, unknown>;
      const resolution = await toolContext.run(
        {
          ...toolContext.get(),
          requestId: `job_${id}`,
          queueJobId: id,
          signal,
          deadlineAt: Date.now() + 60_000,
          operation: toolContext.get()?.operation ?? 'add_tracks_to_playlist',
        },
        async () => {
          if (typeof input.id === 'string' || typeof input.uri === 'string') {
            const reference = String(input.id ?? input.uri);
            const identifier =
              provider === 'spotify'
                ? parseProviderIdentifier(reference, provider, 'track')
                : /^[A-Za-z0-9_.-]+$/.test(reference)
                  ? { id: reference }
                  : (() => {
                      throw Object.assign(new Error('INVALID_PROVIDER_IDENTIFIER'), {
                        permanent: true,
                      });
                    })();
            return {
              status: 'matched',
              source: 'direct',
              provider,
              connection_id: connectionId,
              id: identifier.id,
              uri: provider === 'spotify' ? `spotify:track:${identifier.id}` : identifier.id,
            };
          }
          return this.resolver.resolve(
            {
              title: String(input.title),
              artist: String(input.artist),
              album: typeof input.album === 'string' ? input.album : undefined,
              year: typeof input.year === 'number' ? input.year : undefined,
              isrc: typeof input.isrc === 'string' ? input.isrc : undefined,
              version: input.version as MatchQuery['version'],
              durationMs: typeof input.duration_ms === 'number' ? input.duration_ms : undefined,
            },
            { provider, connectionId },
          );
        },
      );
      if (signal.aborted || isJobCancelled(id)) return;
      const r = resolution as { status: string };
      if (r.status === 'waiting') {
        const state = getRateLimit(provider, 'search', connectionId);
        updateJobItem(item.id, 'waiting', { ...input, resolution });
        setJobStatus(id, 'waiting', state?.blockedUntil ?? Date.now() + 60_000);
        return;
      }
      updateJobItem(item.id, r.status === 'matched' ? 'completed' : 'failed', {
        ...input,
        resolution,
      });
    }
    if (signal.aborted || isJobCancelled(id)) return;
    if (hasRemainingJobItems(id)) return void setJobStatus(id, 'pending', Date.now());
    updateJobPayload(id, { ...job.payload, phase: 'ready_to_commit' });
    // Nothing left to decide: finish the job. Otherwise it waits for commit or cancel.
    const items = getJobItems(id);
    const found = items.filter((item) => item.status === 'completed').length;
    if (
      this.commit &&
      job.payload.auto_commit &&
      found &&
      (found === items.length || job.payload.strict === false)
    )
      await this.commit(id);
  }
}

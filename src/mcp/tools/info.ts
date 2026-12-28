import { getCurrentSchemaVersion, isDatabaseInitialized } from '../../db/database.js';
import { listStateDiagnostics } from '../../db/jobs.js';
import { getRecentApiErrors } from '../../db/state.js';
import { playlistCacheStats } from '../../playlists/state-reader.js';
import { historyCoverage } from '../../taste/history.js';
import { syncStatus } from '../../taste/sync.js';
import { APP_VERSION } from '../../version.js';
import { TOOLS } from '../tool-manifest.js';
import { defineTool, toolVisible } from '../tool-runtime.js';
import type { Services } from '../services.js';
import { iso, limit } from '../views.js';

/** The Spotify client records errors under the short name "default". */
const recentErrors = (services: Services, limit: number) => {
  const names = new Set(
    services.registry
      .listConnections()
      .flatMap(({ connectionId }) =>
        connectionId === 'spotify-default' ? [connectionId, 'default'] : [connectionId],
      ),
  );
  return (getRecentApiErrors(100) as any[])
    .filter((error) => names.has(error.connectionId))
    .slice(0, limit)
    .map((error) => ({
      status: error.statusCode,
      endpoint: `${error.method} ${error.endpoint}`,
      reason: error.message ?? error.reason,
      times: error.occurrences,
      last: iso(error.lastSeenAt),
      ...(error.resolvedAt ? { resolved: true } : {}),
    }));
};

export const INFO_TOOLS = [
  defineTool({
    name: 'get_server_info',
    title: 'Server info',
    description: 'JamRelay version, commit, database schema and which tool profile is active.',
    run: (_args, { services, settings }) => ({
      name: 'jamrelay',
      version: APP_VERSION,
      commit: process.env.JAMRELAY_COMMIT ?? null,
      schema_version: isDatabaseInitialized() ? getCurrentSchemaVersion() : null,
      tool_profile: settings.toolset,
      safe_mode: settings.safeMode,
      available_tools: Object.keys(TOOLS).filter((name) => toolVisible(services, settings, name))
        .length,
    }),
  }),
  defineTool({
    name: 'get_connections',
    title: 'Connected music accounts',
    description:
      'Music accounts this client may use, whether they are signed in, and what each supports. Use when there are several accounts or a tool reports a missing capability.',
    run: (_args, { services }) => {
      const connections = services.registry.listConnections().map((connection) => ({
        connection_id: connection.connectionId,
        provider: connection.provider,
        status: connection.connected === false ? 'sign_in_required' : 'connected',
        supports: Object.entries(connection.capabilities).flatMap(([name, value]) =>
          value === true ? [name] : [],
        ),
      }));
      return {
        connections,
        ...(connections.length
          ? {}
          : {
              hint: services.registry.hasConfiguredConnections()
                ? 'No account is shared with this client. The owner can allow one with: jamrelay clients permissions set <client-id>.'
                : 'No music account is configured. The owner should run: jamrelay connect provider spotify.',
            }),
      };
    },
  }),
  defineTool({
    name: 'get_diagnostics',
    title: 'Diagnostics',
    description:
      'State of the listening history sync, rate limits, background jobs and recent provider errors. Use when something fails or personal results look empty.',
    input: { errors: limit(5, 50).describe('Recent errors to list') },
    run: ({ errors }, { services }) => {
      if (!isDatabaseInitialized()) return { database: 'unavailable' };
      const { activeRateLimits, jobs, unresolvedErrors, tracks } = listStateDiagnostics() as any;
      return {
        schema_version: getCurrentSchemaVersion(),
        accounts: services.registry.listConnections().map(({ connectionId }) => ({
          connection_id: connectionId,
          history: historyCoverage(connectionId),
          telemetry: services.telemetry.status(connectionId),
          sync: syncStatus(connectionId),
        })),
        rate_limits: activeRateLimits,
        jobs,
        known_tracks: tracks,
        playlist_cache: playlistCacheStats(),
        open_errors: unresolvedErrors,
        recent_errors: recentErrors(services, errors),
      };
    },
  }),
];

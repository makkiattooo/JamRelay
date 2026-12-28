import type { Logger } from 'pino';
import type { TrackResolver } from '../spotify/resolver.js';
import { PlaylistGateway } from '../providers/playlist-gateway.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { ProviderConnection } from '../providers/types.js';
import { PlaylistChapterEngine } from '../playlists/chapter-engine.js';
import { PlaylistService } from '../playlists/service.js';
import type { PlaylistWriter } from '../playlists/writer.js';
import { PlaybackTelemetry } from '../telemetry/playback.js';
import { TasteSync } from '../taste/sync.js';

/** What the tools work with. Built once per server, not per request. */
export type Services = {
  registry: ProviderRegistry;
  gateway: PlaylistGateway;
  playlists: PlaylistService;
  resolver: TrackResolver;
  taste: TasteSync;
  telemetry: PlaybackTelemetry;
  chapters: (connection: ProviderConnection) => PlaylistChapterEngine;
};

export function createServices(
  registry: ProviderRegistry,
  resolver: TrackResolver,
  options: {
    logger?: Logger;
    syncMinutes?: number;
    telemetrySeconds?: number;
    writer?: PlaylistWriter;
  } = {},
): Services {
  const gateway = new PlaylistGateway(registry);
  const playlists = new PlaylistService(registry, gateway, options.writer);
  return {
    registry,
    gateway,
    playlists,
    resolver,
    taste: new TasteSync(registry, {
      intervalMinutes: options.syncMinutes ?? 20,
      logger: options.logger,
    }),
    telemetry: new PlaybackTelemetry(registry, {
      intervalSeconds: options.telemetrySeconds ?? 0,
      logger: options.logger,
    }),
    chapters: (connection) =>
      new PlaylistChapterEngine((id) => playlists.writer.read(id, playlists.target(connection))),
  };
}

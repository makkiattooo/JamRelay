import { McpPermissionEngine } from '../mcp/permissions.js';
import { CapabilityUnavailableError, ProviderSelectionError } from './errors.js';
import type { ProviderRegistry } from './registry.js';
import type { ProviderConnection } from './types.js';
import type { PlaylistOperation } from './capabilities.js';
import { invalidatePlaylistStateCache } from '../playlists/state-reader.js';

export interface PlaylistWriteTarget {
  connection_id?: string;
  provider?: string;
  preferred_connection_id?: string;
}

/** Provider-neutral playlist transport. It deliberately never constructs provider URLs. */
export class PlaylistGateway {
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly defaults: { preferredWriteConnectionId?: string } = {},
  ) {}

  private target(options: PlaylistWriteTarget = {}): ProviderConnection {
    return this.registry.resolveWriteTarget({
      provider: options.provider,
      capability: 'playlistWrite',
      preferredConnectionId:
        options.connection_id ??
        options.preferred_connection_id ??
        this.defaults.preferredWriteConnectionId,
    });
  }

  private write<T>(
    options: PlaylistWriteTarget,
    operationName: PlaylistOperation,
    operation: (connection: ProviderConnection) => Promise<T>,
  ) {
    const connection = this.assertSupported(operationName, options);
    if (!connection.playlistWrite)
      throw new ProviderSelectionError(
        'Selected connection lacks playlist write capability.',
        'write',
        [connection.summary.connectionId],
      );
    return McpPermissionEngine.enforceWrite(
      [connection.summary.connectionId],
      ['remove', 'replace'].includes(operationName),
    ).then(() => operation(connection));
  }

  assertSupported(operation: PlaylistOperation, options: PlaylistWriteTarget = {}) {
    const connection = this.target(options);
    const granular = connection.summary.capabilities.playlistOperations;
    if (granular && granular[operation] !== true)
      throw new ProviderSelectionError(
        `Selected connection does not support playlist ${operation}.`,
        'write',
        [connection.summary.connectionId],
      );
    if (!connection.playlistWrite)
      throw new ProviderSelectionError(
        'Selected connection lacks playlist write capability.',
        'write',
        [connection.summary.connectionId],
      );
    return connection;
  }

  resolveReadTarget(options: Record<string, unknown> = {}) {
    const connection = this.registry.resolvePreferredReadTarget({
      provider: options.provider as string | undefined,
      capability: 'playlistRead',
      preferredConnectionId: options.connection_id as string | undefined,
      strategy: options.connection_id ? 'preferred_only' : undefined,
    });
    if (!connection?.playlistRead)
      throw new ProviderSelectionError('No playlist read connection is available.', 'read');
    return connection;
  }

  list(options: Record<string, unknown> = {}) {
    const connection = this.resolveReadTarget(options);
    return McpPermissionEngine.enforce(undefined, [connection.summary.connectionId]).then(() =>
      connection.playlistRead!.listPlaylists(options),
    );
  }
  get(id: string, options: Record<string, unknown> = {}) {
    const connection = this.resolveReadTarget(options);
    return McpPermissionEngine.enforce(undefined, [connection.summary.connectionId]).then(() =>
      connection.playlistRead!.getPlaylist(id, options),
    );
  }
  items(id: string, options: Record<string, unknown> = {}) {
    const connection = this.resolveReadTarget(options);
    return McpPermissionEngine.enforce(undefined, [connection.summary.connectionId]).then(() =>
      connection.playlistRead!.getPlaylistTracks(id, options),
    );
  }
  create(input: unknown, options: PlaylistWriteTarget = {}) {
    return this.write(options, 'create', (c) => c.playlistWrite!.createPlaylist(input));
  }
  add(id: string, trackIds: string[], options: PlaylistWriteTarget & { position?: number } = {}) {
    invalidatePlaylistStateCache(id);
    const { position } = options;
    return this.write(options, position === undefined ? 'add' : 'positional', (c) =>
      position === undefined
        ? c.playlistWrite!.addTracks(id, trackIds)
        : c.playlistWrite!.addTracks(id, trackIds, { position }),
    );
  }
  setCover(id: string, jpegBase64: string, options: PlaylistWriteTarget = {}) {
    return this.write(options, 'update', (c) => {
      if (!c.playlistWrite!.setCover)
        throw new CapabilityUnavailableError(
          'playlistWrite',
          c.summary.provider,
          c.summary.connectionId,
        );
      return c.playlistWrite!.setCover(id, jpegBase64);
    });
  }
  remove(
    id: string,
    trackIds: string[],
    input: Record<string, unknown> = {},
    options: PlaylistWriteTarget = {},
  ) {
    invalidatePlaylistStateCache(id);
    return this.write(options, 'remove', (c) => c.playlistWrite!.removeTracks(id, trackIds, input));
  }
  reorder(id: string, input: unknown, options: PlaylistWriteTarget = {}) {
    invalidatePlaylistStateCache(id);
    return this.write(options, 'reorder', (c) => c.playlistWrite!.reorderTracks(id, input));
  }
  replace(id: string, trackIds: string[], options: PlaylistWriteTarget = {}) {
    invalidatePlaylistStateCache(id);
    return this.write(options, 'replace', (c) => c.playlistWrite!.replaceTracks(id, trackIds));
  }
  update(id: string, input: unknown, options: PlaylistWriteTarget = {}) {
    invalidatePlaylistStateCache(id);
    return this.write(options, 'update', (c) => c.playlistWrite!.updatePlaylist(id, input));
  }
}

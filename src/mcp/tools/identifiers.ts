import { ApiError } from '../../http/errors.js';
import { parseProviderIdentifier, type ProviderEntity } from '../../providers/identifiers.js';
import type { ProviderConnection } from '../../providers/types.js';

/** Accepts IDs, URIs and links. Other providers use plain IDs, which are always tracks. */
export function normalizeEntity(
  connection: ProviderConnection,
  value: string,
  expected?: ProviderEntity,
) {
  const { provider } = connection.summary;
  if (provider !== 'spotify') return { id: value, uri: value, type: expected ?? 'track' };
  try {
    return parseProviderIdentifier(value, provider, expected);
  } catch (error) {
    throw new ApiError(
      400,
      'INVALID_IDENTIFIER',
      `${(error as Error).message}: ${value.slice(0, 80)}. Use a URI such as ${provider}:${expected ?? 'track'}:<id>.`,
    );
  }
}
export const playlistId = (connection: ProviderConnection, value: string) =>
  normalizeEntity(connection, value, 'playlist').id;

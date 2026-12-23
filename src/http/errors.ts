import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { SpotifyApiError } from '../spotify/errors.js';
import { CapabilityUnavailableError, ProviderSelectionError } from '../providers/errors.js';
import { ProviderApiError } from '../providers/errors.js';

export type ApiErrorDetails = Record<string, unknown> | null;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: ApiErrorDetails = null,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const providerNotConfigured = () =>
  new ApiError(
    503,
    'PROVIDER_NOT_CONFIGURED',
    'No music provider is configured for this deployment.',
  );

export const requestId: RequestHandler = (req, res, next) => {
  const supplied = req.header('x-request-id');
  const id =
    supplied && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(supplied)
      ? supplied
      : `req_${randomUUID()}`;
  res.locals.requestId = id;
  res.setHeader('X-Request-ID', id);
  next();
};

export function sendApiError(res: Response, error: ApiError) {
  if (error.retryAfter !== undefined) res.setHeader('Retry-After', String(error.retryAfter));
  return res.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== null ? { details: error.details } : {}),
      request_id: res.locals.requestId,
    },
  });
}

/** Expected failures: [HTTP status, what happened and what to do next]. Keyed by error code or message. */
const DOMAIN_ERRORS: Record<string, [number, string]> = {
  snapshot_not_found: [404, 'Version not found. List the saved ones with get_playlist_versions.'],
  no_reversible_operation: [
    404,
    'No completed JamRelay change exists for this playlist, so there is nothing to undo.',
  ],
  recipe_not_found: [404, 'Recipe not found. List recipes with manage_recipes action "list".'],
  chapter_not_found: [404, 'Chapter not found. Run chapterize_playlist first.'],
  state_database_required: [
    503,
    'This operation needs the state database, which is not initialized.',
  ],
  playlist_state_stale: [
    409,
    'The playlist changed while the operation was prepared. Nothing was written; retry.',
  ],
  playlist_contains_unsupported_items: [
    409,
    'The playlist holds local files, episodes or unavailable entries that cannot be written back. Nothing was changed.',
  ],
  playlist_would_be_emptied: [
    409,
    'The operation would remove every track. Nothing was written; set allow_empty in plan_playlist_edit if that is intended.',
  ],
  version_target_mismatch: [409, 'This version belongs to another playlist or account.'],
  operation_not_found: [404, 'Operation not found. List the latest with get_operation.'],
  operation_not_ready: [
    409,
    'The operation is still running, already finished or needs a review. Check get_operation.',
  ],
  operation_has_unresolved_tracks: [
    409,
    'Some titles are unclear. See get_operation, then commit or cancel with manage_operation.',
  ],
  operation_cancelled: [499, 'The operation was cancelled.'],
  OPERATION_CANCELLED: [499, 'The operation was cancelled.'],
  CAPABILITY_UNAVAILABLE: [
    501,
    'This provider does not support the operation. Check get_connections.',
  ],
  CAPABILITY_UNSUPPORTED: [
    501,
    'This provider does not support the operation. Check get_connections.',
  ],
  resolver_alias_conflict: [409, 'This alias already points to another track.'],
  manual_track_metadata_mismatch: [409, 'The track does not match the given title and artist.'],
};

/** Errors whose own message already says what is wrong and what to do. */
const SELF_EXPLAINED: Record<string, number> = {
  OPERATION_INVALID: 400,
  SOURCE_INVALID: 400,
  PLAN_NOT_FOUND: 404,
  PLAN_EXPIRED: 409,
  PLAN_BLOCKED: 409,
  PLAN_NOT_READY: 409,
  PLAYLIST_CHANGED: 409,
};

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error) {
    const key = (error as Error & { code?: unknown }).code;
    if (typeof key === 'string' && Object.hasOwn(SELF_EXPLAINED, key))
      return new ApiError(SELF_EXPLAINED[key]!, key, error.message);
    const code = typeof key === 'string' && key in DOMAIN_ERRORS ? key : error.message;
    if (Object.hasOwn(DOMAIN_ERRORS, code)) {
      const [status, message] = DOMAIN_ERRORS[code]!;
      return new ApiError(status, code.toUpperCase(), message);
    }
    if (error instanceof TypeError && /fetch failed/i.test(error.message))
      return new ApiError(
        503,
        'NETWORK_ERROR',
        'JamRelay could not reach the music provider. Check outbound network and DNS, then retry.',
      );
    if (error.name === 'TimeoutError')
      return new ApiError(504, 'UPSTREAM_TIMEOUT', 'The upstream service did not respond in time.');
  }
  if (error instanceof Error && error.message === 'NO_MUSIC_ACCOUNTS')
    return new ApiError(
      409,
      'NO_MUSIC_ACCOUNTS',
      'No music account is configured. The owner should run jamrelay connect provider spotify, authorize their account, then approve the client connection again.',
    );
  if (error instanceof Error && error.message === 'MUSIC_ACCOUNT_AUTH_REQUIRED')
    return new ApiError(
      401,
      'MUSIC_ACCOUNT_AUTH_REQUIRED',
      'The selected music account needs authorization. The owner should sign in at /owner/login, approve the provider authorization, then retry.',
    );
  if (error instanceof Error && error.message === 'PERMISSION_NOT_GRANTED')
    return new ApiError(
      403,
      'PERMISSION_NOT_GRANTED',
      'The owner can approve the required scope or tool using jamrelay clients permissions set <client-id>. Refresh the client tool list after approval.',
    );
  if (error instanceof Error && error.message === 'CONNECTION_NOT_GRANTED')
    return new ApiError(
      403,
      'CONNECTION_NOT_GRANTED',
      'This music account is not in the current MCP grant. Ask the owner to authorize the provider and allow its connection using jamrelay clients permissions set <client-id>.',
    );
  if (error instanceof Error && ['JOB_ACCESS_DENIED', 'CLIENT_REVOKED'].includes(error.message))
    return new ApiError(
      403,
      error.message,
      error.message === 'CLIENT_REVOKED'
        ? 'This MCP authorization was revoked. Ask the owner to authorize a new connection.'
        : 'This job belongs to a different OAuth registration or music account.',
    );
  if (error instanceof Error && error.message === 'CONNECTION_UNAVAILABLE')
    return new ApiError(
      409,
      'CONNECTION_UNAVAILABLE',
      'The selected connection is unavailable. Ask the owner to check account authorization and provider configuration.',
    );
  if (error instanceof CapabilityUnavailableError)
    return new ApiError(
      501,
      'CAPABILITY_UNAVAILABLE',
      'This provider does not support the requested operation, or no authorized account can perform it. Check get_connections and provider authorization.',
      {
        capability: error.capability,
        ...(error.provider ? { provider: error.provider } : {}),
        ...(error.connectionId ? { connection_id: error.connectionId } : {}),
      },
    );
  if (error instanceof ProviderSelectionError)
    return new ApiError(409, 'PROVIDER_TARGET_REQUIRED', error.message, {
      operation: error.operation,
      candidates: error.candidates,
    });
  if (error instanceof ProviderApiError && /insufficient client scope/i.test(error.message))
    return new ApiError(
      403,
      'RECONNECT_REQUIRED',
      'The music account was connected before this feature existed and has not granted the permission. The owner must connect the account again.',
      { provider: error.provider, connection_id: error.connectionId },
    );
  if (error instanceof ProviderApiError) {
    const status =
      error.status === 429
        ? 429
        : error.status === 401
          ? 401
          : error.status === 403
            ? 403
            : error.status === 404
              ? 404
              : error.status >= 500
                ? 502
                : 502;
    return new ApiError(
      status,
      error.status !== 429
        ? 'PROVIDER_UPSTREAM_ERROR'
        : error.providerCode === 'QUOTA_EXCEEDED'
          ? 'QUOTA_EXCEEDED'
          : 'RATE_LIMIT_EXCEEDED',
      error.message,
      {
        provider: error.provider,
        connection_id: error.connectionId,
        upstream_status: error.status,
        scope: error.scope,
        capability: error.capability,
        ...(error.providerCode ? { provider_code: error.providerCode } : {}),
      },
      error.retryAfter,
    );
  }
  if (error instanceof SpotifyApiError) {
    if (error.status === 429)
      return new ApiError(
        429,
        'RATE_LIMIT_EXCEEDED',
        error.message,
        {
          spotify_status: error.status,
          scope: error.scope,
          persisted: true,
          blocked_until: error.retryAfter ? Date.now() + error.retryAfter * 1000 : undefined,
        },
        error.retryAfter,
      );
    if (error.status === 401)
      return new ApiError(
        401,
        'AUTH_REQUIRED',
        'Music account authorization expired or is missing. Ask the owner to authorize the provider again.',
      );
    if (error.status === 403)
      return new ApiError(
        403,
        'ACCESS_DENIED',
        'The provider rejected the operation. Check provider scopes, app access restrictions, playlist ownership and account eligibility.',
      );
    if (error.status === 404) return new ApiError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
    if (error.status >= 500)
      return new ApiError(
        error.status === 504 ? 504 : 502,
        error.status === 504 ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
        'A dependency failed.',
      );
  }
  const candidate = error as { type?: string; status?: number } | null;
  if (error instanceof Error && error.message === 'tool_execution_timeout')
    return new ApiError(504, 'TOOL_EXECUTION_TIMEOUT', 'The tool exceeded its execution deadline.');
  if (error instanceof Error && error.name === 'AbortError')
    return new ApiError(504, 'UPSTREAM_TIMEOUT', 'The upstream service did not respond in time.');
  if (candidate?.type === 'entity.parse.failed')
    return new ApiError(400, 'INVALID_JSON', 'Invalid JSON.');
  if (candidate?.status === 413)
    return new ApiError(400, 'INVALID_REQUEST', 'Request is too large.');
  return new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}

export const apiErrorHandler = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (res.headersSent) return _next(error);
  return sendApiError(res, toApiError(error));
};

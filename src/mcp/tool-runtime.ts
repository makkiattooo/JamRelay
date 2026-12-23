import type { McpServer } from '@modelcontextprotocol/server';
import type { Logger } from 'pino';
import * as z from 'zod/v4';
import { recordAudit } from '../db/audit.js';
import { ApiError, toApiError } from '../http/errors.js';
import { CapabilityUnavailableError, ProviderSelectionError } from '../providers/errors.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { ProviderConnection } from '../providers/types.js';
import { isDraining, trackOperation } from '../runtime/lifecycle.js';
import { recordTool } from '../runtime/metrics.js';
import { toolContext } from './context.js';
import { McpPermissionEngine } from './permissions.js';
import type { Services } from './services.js';
import {
  getToolSecurityMetadata,
  toolsetIncludes,
  type ToolSecurityMetadata,
  type ToolsetProfile,
} from './tool-manifest.js';
import { sanitizeProviderText } from './untrusted.js';

export type ToolCall = {
  services: Services;
  /** The account the call works on. Only for tools that need one. */
  connection: ProviderConnection;
  settings: ToolSettings;
};
export type ToolSettings = { toolset: ToolsetProfile; safeMode: boolean; logger?: Logger };
export type ToolDefinition = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  run: (args: any, call: ToolCall) => Promise<unknown> | unknown;
};

const connectionId = z
  .string()
  .optional()
  .describe('Account from get_connections; only needed when there are several');

/** Unknown parameters are refused, so a client learns at once that something has no effect. */
export function defineTool<S extends z.ZodRawShape>(definition: {
  name: string;
  title: string;
  description: string;
  input?: S;
  run: (args: z.infer<z.ZodObject<S>>, call: ToolCall) => Promise<unknown> | unknown;
}): ToolDefinition {
  const metadata = getToolSecurityMetadata(definition.name);
  if (!metadata) throw new Error(`TOOL_SECURITY_METADATA_MISSING:${definition.name}`);
  return {
    ...definition,
    input: z.strictObject({
      ...(definition.input ?? {}),
      ...(metadata.capability ? { connection_id: connectionId } : {}),
    }),
    run: definition.run as ToolDefinition['run'],
  };
}

export function selectConnection(
  registry: ProviderRegistry,
  metadata: ToolSecurityMetadata,
  requested?: string,
): ProviderConnection {
  const capability = metadata.capability!;
  const usable = (connection: ProviderConnection) =>
    connection.summary.capabilities[capability] === true &&
    (!metadata.providers || metadata.providers.includes(connection.summary.provider));
  const granted = registry
    .listConnections()
    .flatMap(({ connectionId: id }) => registry.getConnection(id) ?? []);
  let connection: ProviderConnection | undefined;
  if (requested) {
    connection = registry.getConnection(requested);
    if (!connection)
      throw new Error(
        toolContext.get()?.mcpAccess ? 'CONNECTION_NOT_GRANTED' : 'CONNECTION_UNAVAILABLE',
      );
    if (!usable(connection))
      throw new CapabilityUnavailableError(capability, connection.summary.provider, requested);
  } else {
    if (!granted.length)
      throw new Error(
        registry.hasConfiguredConnections() ? 'CONNECTION_NOT_GRANTED' : 'NO_MUSIC_ACCOUNTS',
      );
    const candidates = granted.filter(usable);
    if (!candidates.length) throw new CapabilityUnavailableError(capability);
    const preferred = registry.getPreferred()[metadata.readOnly ? 'read' : 'write'];
    const online = candidates.filter((x) => x.summary.connected !== false);
    connection =
      candidates.find((x) => x.summary.connectionId === preferred) ?? online[0] ?? candidates[0];
    // Never guess which account to change.
    if (!metadata.readOnly && !preferred && online.length > 1)
      throw new ProviderSelectionError(
        'Several accounts can do this. Pass connection_id.',
        'write',
        online.map((x) => x.summary.connectionId),
      );
  }
  if (connection!.summary.connected === false) throw new Error('MUSIC_ACCOUNT_AUTH_REQUIRED');
  return connection!;
}

/** Whether any account the client may use supports the tool. */
export function toolAvailable(registry: ProviderRegistry, metadata: ToolSecurityMetadata) {
  if (!metadata.capability) return true;
  return registry
    .listConnections()
    .some(
      (connection) =>
        connection.connected !== false &&
        connection.capabilities[metadata.capability!] === true &&
        (!metadata.providers || metadata.providers.includes(connection.provider)),
    );
}

export const toolVisible = (services: Services, settings: ToolSettings, name: string) => {
  const metadata = getToolSecurityMetadata(name)!;
  const access = toolContext.get()?.mcpAccess;
  return (
    toolsetIncludes(settings.toolset, name) &&
    !(settings.safeMode && !metadata.readOnly) &&
    (!access ||
      (McpPermissionEngine.allows(access, name) && toolAvailable(services.registry, metadata)))
  );
};

/** Once, as text: clients count every copy of a result against the model's context. */
const reply = (value: unknown, isError = false) => ({
  ...(isError ? { isError: true } : {}),
  content: [
    {
      type: 'text' as const,
      text:
        typeof value === 'string'
          ? value
          : JSON.stringify(sanitizeProviderText(value), (_key, x) => (x === null ? undefined : x)),
    },
  ],
});

function failure(error: unknown, requestId: string) {
  const { code, message, details, retryAfter } = toApiError(error);
  return reply(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        ...(retryAfter === undefined ? {} : { retry_after_seconds: retryAfter }),
        request_id: requestId,
      },
    },
    true,
  );
}

const targetOf = (args: any) =>
  args?.playlist_id ?? args?.plan_id ?? args?.operation_id ?? undefined;

async function callTool(
  definition: ToolDefinition,
  metadata: ToolSecurityMetadata,
  services: Services,
  settings: ToolSettings,
  args: any,
) {
  const { name } = definition;
  const { logger } = settings;
  const parent = toolContext.get();
  const requestId = parent?.requestId ?? `req_${globalThis.crypto.randomUUID()}`;
  const controller = new AbortController();
  const deadlineAt = Math.min(
    parent?.deadlineAt ?? Number.POSITIVE_INFINITY,
    Date.now() + (metadata.heavy ? 5 * 60_000 : 15_000),
  );
  const timer = setTimeout(() => controller.abort(), Math.max(0, deadlineAt - Date.now()));
  const signal = parent?.signal
    ? AbortSignal.any([parent.signal, controller.signal])
    : controller.signal;
  const started = Date.now();
  let accountId: string | undefined;
  const finish = (ok: boolean) => {
    recordTool(name, ok, Date.now() - started);
    if (!metadata.readOnly)
      recordAudit({
        clientId: parent?.mcpAccess?.clientId,
        tool: name,
        connectionId: accountId,
        target: targetOf(args),
        outcome: ok ? 'ok' : 'error',
        requestId,
      });
  };
  try {
    if (!metadata.readOnly && isDraining())
      throw new ApiError(503, 'SERVER_DRAINING', 'The server is shutting down.');
    if (!metadata.readOnly && settings.safeMode)
      throw new ApiError(503, 'SAFE_MODE', 'JamRelay is in safe mode: changes are disabled.');
    await McpPermissionEngine.enforce(name);
    await services.registry.refreshAuthorization();
    const connection = metadata.capability
      ? selectConnection(services.registry, metadata, args?.connection_id)
      : undefined;
    accountId = connection?.summary.connectionId;
    const access = toolContext.get()?.mcpAccess;
    const value = await toolContext.run(
      {
        requestId,
        signal,
        deadlineAt,
        operation: name,
        writeAllowed: !metadata.readOnly,
        // From here on the call can only reach the account it was made for.
        mcpAccess: accountId && access ? { ...access, connectionIds: [accountId] } : access,
        resolveAccess: parent?.resolveAccess,
        singleflight: parent?.singleflight,
      },
      () =>
        Promise.race([
          trackOperation(
            Promise.resolve().then(() =>
              definition.run(args, { services, settings, connection: connection! }),
            ),
          ),
          new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(new Error('tool_execution_timeout')), {
              once: true,
            }),
          ),
        ]),
    );
    const failed = (value as any)?.ok === false || Boolean((value as any)?.error);
    finish(!failed);
    logger?.info(
      {
        event: 'tool.done',
        request_id: requestId,
        tool: name,
        ok: !failed,
        duration_ms: Date.now() - started,
      },
      'MCP tool finished',
    );
    return reply(value, failed);
  } catch (error) {
    const { code } = toApiError(error);
    finish(false);
    logger?.warn(
      {
        event: 'tool.error',
        request_id: requestId,
        tool: name,
        code,
        // The only trace of an unexpected failure; message and stack stay local.
        ...(code === 'INTERNAL_ERROR' && error instanceof Error
          ? { cause: error.message.slice(0, 200), at: error.stack?.split('\n')[1]?.trim() }
          : {}),
        duration_ms: Date.now() - started,
      },
      'MCP tool failed',
    );
    return failure(error, requestId);
  } finally {
    clearTimeout(timer);
    // AbortSignal.any keeps a composite signal with listeners alive until it aborts,
    // which would retain this whole per-request server after every call.
    controller.abort();
  }
}

export function registerDefinitions(
  server: McpServer,
  definitions: readonly ToolDefinition[],
  services: Services,
  settings: ToolSettings,
) {
  for (const definition of definitions) {
    if (!toolVisible(services, settings, definition.name)) continue;
    const metadata = getToolSecurityMetadata(definition.name)!;
    server.registerTool(
      definition.name,
      {
        title: definition.title,
        description: definition.description,
        inputSchema: definition.input,
        annotations: {
          readOnlyHint: metadata.readOnly,
          destructiveHint: metadata.destructive,
          idempotentHint: metadata.readOnly,
          openWorldHint: true,
        },
      },
      (args: unknown) => callTool(definition, metadata, services, settings, args),
    );
  }
}

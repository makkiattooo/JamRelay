import type { McpServer } from '@modelcontextprotocol/server';
import type { Services } from '../services.js';
import { registerDefinitions, type ToolDefinition, type ToolSettings } from '../tool-runtime.js';
import { CATALOG_TOOLS } from './catalog.js';
import { ENRICHMENT_TOOLS } from './enrichment.js';
import { INFO_TOOLS } from './info.js';
import { LISTENING_TOOLS } from './listening.js';
import { OPERATION_TOOLS } from './operations.js';
import { PLAYLIST_TOOLS } from './playlists.js';

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  ...INFO_TOOLS,
  ...CATALOG_TOOLS,
  ...LISTENING_TOOLS,
  ...PLAYLIST_TOOLS,
  ...OPERATION_TOOLS,
  ...ENRICHMENT_TOOLS,
];

export const registerTools = (server: McpServer, services: Services, settings: ToolSettings) =>
  registerDefinitions(server, TOOL_DEFINITIONS, services, settings);

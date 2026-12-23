import { getDatabase, isDatabaseInitialized } from '../db/database.js';

export function recordDiscovery(clientId: string, body: string) {
  if (!isDatabaseInitialized() || body.length > 262144) return;
  try {
    const json = body.trim().startsWith('{')
      ? body
      : body
          .split('\n')
          .find((line) => line.startsWith('data:'))
          ?.slice(5);
    const result = JSON.parse(json || '{}');
    if (!Array.isArray(result.result?.tools) || !result.result.tools.length || result.error) return;
    getDatabase()
      .prepare(
        'INSERT INTO mcp_client_discovery (client_id, verified_at, tool_count) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET verified_at=excluded.verified_at, tool_count=excluded.tool_count',
      )
      .run(clientId, Date.now(), result.result.tools.length);
  } catch {
    /* Evidence is optional and must never affect MCP responses. */
  }
}

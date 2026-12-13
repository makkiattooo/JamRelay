import { playlistCacheStats } from '../playlists/state-reader.js';

export const metrics = {
  mcpRequests: 0,
  toolCalls: new Map<string, { ok: number; error: number; ms: number }>(),
};

export function recordTool(tool: string, ok: boolean, ms: number) {
  const entry = metrics.toolCalls.get(tool) ?? { ok: 0, error: 0, ms: 0 };
  entry[ok ? 'ok' : 'error']++;
  entry.ms += ms;
  metrics.toolCalls.set(tool, entry);
}

/** Prometheus text format. Holds counts and timings only, never user data. */
export function renderMetrics() {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const cache = playlistCacheStats();
  const lines = [
    `jamrelay_uptime_seconds ${Math.round(process.uptime())}`,
    `jamrelay_heap_used_bytes ${memory.heapUsed}`,
    `jamrelay_resident_memory_bytes ${memory.rss}`,
    `jamrelay_cpu_seconds_total ${(cpu.user + cpu.system) / 1e6}`,
    `jamrelay_mcp_requests_total ${metrics.mcpRequests}`,
    `jamrelay_playlist_cache_hits_total ${cache.hits}`,
    `jamrelay_playlist_cache_misses_total ${cache.misses}`,
    `jamrelay_playlist_cache_entries ${cache.entries}`,
  ];
  for (const [tool, entry] of metrics.toolCalls) {
    lines.push(`jamrelay_tool_calls_total{tool="${tool}",outcome="ok"} ${entry.ok}`);
    lines.push(`jamrelay_tool_calls_total{tool="${tool}",outcome="error"} ${entry.error}`);
    lines.push(`jamrelay_tool_duration_ms_sum{tool="${tool}"} ${entry.ms}`);
  }
  return lines.join('\n') + '\n';
}

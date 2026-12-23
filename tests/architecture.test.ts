import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getToolSecurityMetadata, hasToolSecurityMetadata } from '../src/mcp/tool-manifest.js';

describe('architecture guardrails', () => {
  it('keeps generic MCP and playlist code independent from SpotifyClient', () => {
    const files = ['src/mcp', 'src/playlists', 'src/catalog', 'src/taste'].flatMap((directory) =>
      readdirSync(directory, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.ts'))
        .map((name) => `${directory}/${name}`),
    );
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/SpotifyClient|spotify\/client/);
    }
  });

  it('fails closed for unknown tool security metadata', () => {
    expect(hasToolSecurityMetadata('future_unregistered_tool')).toBe(false);
    expect(getToolSecurityMetadata('future_unregistered_tool')).toBeUndefined();
    expect(getToolSecurityMetadata('apply_plan')).toMatchObject({
      permission: 'playlist.write',
      readOnly: false,
      destructive: true,
    });
  });
});

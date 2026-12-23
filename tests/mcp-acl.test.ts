import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpOAuthStore } from '../src/mcp/oauth.js';
import { OwnerSessionStore } from '../src/mcp/owner-session.js';
import { McpPermissionEngine } from '../src/mcp/permissions.js';
import { LEGACY_TOOLS } from '../src/mcp/legacy-tools.js';
import { trackEntry, uriOf } from './fixtures/fake-spotify.js';
import { as, harness } from './fixtures/harness.js';

describe('owner sessions', () => {
  it('uses a rotating, CSRF-bound session and invalidates the old token', () => {
    const store = new OwnerSessionStore();
    const first = store.authenticate('secret', 'secret')!;
    expect(first.token).not.toBe(first.csrf);
    expect(store.get(first.token)).toMatchObject({ csrf: first.csrf });
    const second = store.rotate(first.token)!;
    expect(store.get(first.token)).toBeUndefined();
    expect(store.get(second.token)).toMatchObject({ csrf: second.csrf });
    expect(store.authenticate('wrong', 'secret')).toBeUndefined();
  });
});

describe('MCP grant ACLs', () => {
  let directory: string | undefined;
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  it('binds tokens to connection and permission grants and revocation invalidates them', async () => {
    directory = await mkdtemp(join(tmpdir(), 'jamrelay-acl-'));
    const store = new McpOAuthStore(join(directory, 'oauth.json'));
    await store.setGrant('client-a', ['spotify-main'], ['catalog.read']);
    const tokens = await store.issueTokens('client-a');
    expect(await store.accessPolicy(tokens.access)).toMatchObject({
      clientId: 'client-a',
      connectionIds: ['spotify-main'],
      permissions: ['catalog.read'],
    });
    await store.revokeGrant('client-a');
    expect(await store.accessPolicy(tokens.access)).toBeUndefined();
    expect(await store.validAccess(tokens.access)).toBe(false);
    await store.setGrant('client-a', ['spotify-main'], ['catalog.read']);
    const fresh = await store.issueTokens('client-a');
    expect(await store.validAccess(fresh.access)).toBe(true);
    expect(await store.validAccess(tokens.access)).toBe(false);
    expect(await store.useRefresh(tokens.refresh, 'client-a')).toBeUndefined();
  });

  it('rejects tokens that have no current consent grant', async () => {
    directory = await mkdtemp(join(tmpdir(), 'jamrelay-acl-'));
    const store = new McpOAuthStore(join(directory, 'oauth.json'));
    const tokens = await store.issueTokens('legacy-client');
    expect(await store.accessPolicy(tokens.access)).toBeUndefined();
  });

  const grant = (permissions: string[], connectionIds = ['spotify-default']) => ({
    clientId: 'client-a',
    connectionIds,
    permissions,
  });

  it('filters get_connections to the grant and denies missing diagnostics permission', async () => {
    const h = await harness();
    h.spotify.registry.register({
      summary: { connectionId: 'other', provider: 'fixture', connected: true, capabilities: {} },
    });
    const list = () => h.call('get_connections');
    const all = await list();
    expect(JSON.stringify(all)).toContain('other');
    const own = await as(['diagnostics.read'], list);
    expect(JSON.stringify(own)).toContain('spotify-default');
    expect(JSON.stringify(own)).not.toContain('other');
    expect((await as([], list)).error.code).toBe('PERMISSION_NOT_GRANTED');
  });

  it('lets a read-only grant preview but not write', async () => {
    const h = await harness();
    const id = h.playlist([trackEntry(1), trackEntry(2)]);
    const read = ['playlist.read', 'personalization.read'];
    const plan = await as(read, () =>
      h.call('plan_playlist_edit', {
        playlist_id: id,
        operations: [{ op: 'trim', max_tracks: 1 }],
      }),
    );
    expect(plan.status).toBe('ready');
    const apply = () => h.call('apply_plan', { plan_id: plan.plan_id });
    expect((await as(read, apply)).error.code).toBe('PERMISSION_NOT_GRANTED');
    // Writing is granted, taking tracks away is not.
    expect((await as([...read, 'playlist.write'], apply)).error.code).toBe(
      'PERMISSION_NOT_GRANTED',
    );
    expect(h.spotify.writes).toEqual([]);
    const add = () => h.call('add_tracks_to_playlist', { playlist_id: id, tracks: [uriOf(3)] });
    h.spotify.learn(trackEntry(3));
    expect(await as([...read, 'playlist.write'], add)).toMatchObject({ ok: true, added: 1 });
    const other = as([...read, 'playlist.write', 'playlist.destructive'], apply, {
      clientId: 'client-b',
    });
    expect((await other).error).toBeDefined();
  });

  it('keeps an allowlist written for the tools of 2.0 working', () => {
    const allows = (tools: string[], tool: string, permissions = ['playlist.write']) =>
      McpPermissionEngine.allows({ ...grant(permissions), tools }, tool);
    const old = (tool: string) =>
      Object.keys(LEGACY_TOOLS).filter((name) => LEGACY_TOOLS[name]!.tools.includes(tool));
    const playback = old('control_playback');
    expect(playback).toContain('pause');
    expect(allows(playback, 'control_playback', ['playback.control'])).toBe(true);
    // Being allowed to pause never grew into being allowed to do everything the new tool does.
    expect(allows(['pause'], 'control_playback', ['playback.control'])).toBe(false);
    expect(allows(['pause'], 'add_tracks_to_playlist')).toBe(false);
  });
});

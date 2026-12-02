import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createKey, encryptJson } from '../src/core/crypto';
import { nameBookmarksPrompt, sortBookmarksPrompt } from '../src/core/assistant-prompts';
import { assistantAppName, readAssistantFile, touchAssistant } from '../src/core/assistant-status';
import { readProposal, sanitizeProposalsFile } from '../src/core/proposals';
import type { RecordMap, SyncRecord } from '../src/core/types';
import { DriveClient } from '../src/platform/drive';
import { assistantStatus, checkAssistantProposals, toTidyProposals } from '../src/services/assistant-service';
import { tagsByLocalId } from '../src/services/tags-service';
import { applyTidyProposals } from '../src/services/tidy-service';
import { aiTidyItem, statusItem, syncStateItem, tokenItem } from '../src/shared/state';
import { applyTidy, undoTidy } from '../src/sync/tidy';
import { MarkunifyDrive } from '../mcp/src/drive';
import { resolveClient } from '../mcp/src/client';
import { decodeEntities, extractPage, isPublicIp, pageCharset } from '../mcp/src/page-text';
import { Library } from '../src/core/library';
import { FakeDrive } from './fake-drive';
import { FakeBookmarks } from './fakes';

vi.mock('../src/core/crypto', async (load) => {
  const real = await load<typeof import('../src/core/crypto')>();
  return { ...real, createKey: (p: string, o: object = {}) => real.createKey(p, { ...o, iterations: 100_000 }) };
});

const rec = (id: string, parentId: string, index: number, title: string, url?: string): SyncRecord => ({
  id,
  kind: url === undefined ? 'folder' : 'bookmark',
  parentId,
  index,
  pos: String.fromCharCode(97 + index),
  title,
  ...(url !== undefined ? { url } : {}),
  contentAt: 1,
  positionAt: 1,
});

const records: RecordMap = Object.fromEntries(
  [
    rec('dev', 'toolbar', 0, 'Dev'),
    rec('docs', 'dev', 0, 'Docs'),
    rec('pg', 'docs', 0, 'Postgres manual', 'https://postgresql.org/docs/'),
    rec('misc', 'other', 0, 'Misc'),
    rec('pasta', 'misc', 0, 'Pasta carbonara', 'https://food.example/pasta'),
  ].map((r) => [r.id, r]),
);

describe('the MCP library', () => {
  const lib = new Library(records, { pasta: { tags: ['recipe'], at: 1 } });

  it('searches by words and tags, with folder paths', () => {
    expect(lib.search('postgres').results).toEqual([
      { id: 'pg', title: 'Postgres manual', url: 'https://postgresql.org/docs/', folder: 'Bookmarks bar / Dev / Docs', folderId: 'docs' },
    ]);
    expect(lib.search('#recipe').results.map((r) => r.id)).toEqual(['pasta']);
  });

  it('lists folders and resolves them by id, key or path', () => {
    expect(lib.folders().map((f) => f.path)).toEqual(['Bookmarks bar', 'Bookmarks bar / Dev', 'Bookmarks bar / Dev / Docs', 'Other bookmarks', 'Other bookmarks / Misc']);
    expect(lib.listFolder('bookmarks bar / dev')!.folders.map((f) => f.id)).toEqual(['docs']);
    expect(lib.listFolder('other')!.folders.map((f) => f.id)).toEqual(['misc']);
    expect(lib.listFolder('nope')).toBeUndefined();
  });

  it('accepts only proposals that make sense', () => {
    const { ok, refused } = lib.checkProposals(
      [
        { kind: 'move', recordId: 'pasta', toFolderId: 'toolbar', reason: 'Used daily' },
        { kind: 'move', recordId: 'dev', toFolderId: 'docs' },
        { kind: 'move', recordId: 'ghost', toFolderId: 'misc' },
        { kind: 'retitle', recordId: 'pg', title: 'PostgreSQL documentation' },
        { kind: 'rename', folderId: 'toolbar', name: 'Bar' },
        { kind: 'merge', folderId: 'misc', intoId: 'dev' },
        { kind: 'nonsense' },
      ],
      'Claude',
      100,
    );
    expect(ok.map((p) => p.kind)).toEqual(['move', 'retitle', 'merge']);
    expect(ok[0]).toMatchObject({ from: 'Claude', at: 100, reason: 'Used daily' });
    expect(refused).toHaveLength(4);
  });

  it('keeps up to three clean tags on a move or a retitle', () => {
    const move = readProposal({ id: 'p', at: 1, kind: 'move', recordId: 'pasta', toFolderId: 'dev', tags: ['Recipe', ' #Italian   Food ', 'recipe', 'quick', 'fourth'] });
    expect(move).toMatchObject({ kind: 'move', tags: ['recipe', 'italian food', 'quick'] });
    expect(readProposal({ id: 'p', at: 1, kind: 'retitle', recordId: 'pg', title: 'PostgreSQL docs', tags: 'nope' })).not.toHaveProperty('tags');
    expect(readProposal({ id: 'p', at: 1, kind: 'rename', folderId: 'misc', name: 'Food', tags: ['x'] })).not.toHaveProperty('tags');
  });

  it('gives an assistant what it needs to sort a folder, without the query string', () => {
    const withQuery = new Library({ ...records, q: rec('q', 'misc', 1, 'Login', 'https://shop.example/account?session=secret#top') }, { pasta: { tags: ['recipe'], at: 1 } });
    const ctx = withQuery.sortingContext('Other bookmarks / Misc')!;
    expect(ctx.folder).toEqual({ id: 'misc', path: 'Other bookmarks / Misc' });
    expect(ctx.bookmarks).toEqual([
      { id: 'pasta', title: 'Pasta carbonara', address: 'food.example/pasta', folder: 'Other bookmarks / Misc', tags: ['recipe'] },
      { id: 'q', title: 'Login', address: 'shop.example/account', folder: 'Other bookmarks / Misc' },
    ]);
    expect(ctx.folders.map((f) => f.id)).toEqual(['toolbar', 'dev', 'docs', 'other']);
    expect(ctx.tags).toEqual([{ tag: 'recipe', count: 1 }]);
    expect(JSON.stringify(ctx)).not.toContain('secret');

    // A bookmark with a move waiting is left out, and counted.
    const waiting = withQuery.sortingContext('misc', { pending: new Map([['pasta', ['move']]]) })!;
    expect(waiting.bookmarks.map((b) => b.id)).toEqual(['q']);
    expect([waiting.total, waiting.waiting]).toEqual([1, 1]);
    expect(withQuery.sortingContext('misc', { limit: 1 })!).toMatchObject({ total: 2, bookmarks: [{ id: 'pasta' }] });
    expect(withQuery.sortingContext('nope')).toBeUndefined();
  });

  it('lists the bookmarks of folders to name, with their subfolders on request', () => {
    expect(lib.namingContext(['toolbar']).bookmarks).toEqual([]);
    const ctx = lib.namingContext(['toolbar', 'Bookmarks bar / Dev', 'nope'], { recursive: true, pending: new Map([['pg', ['move']]]) });
    expect(ctx.folders.map((f) => f.id)).toEqual(['toolbar', 'dev']);
    expect(ctx.missing).toEqual(['nope']);
    // Found through both folders, listed once; a waiting move does not hide it from naming.
    expect(ctx.bookmarks).toEqual([{ id: 'pg', title: 'Postgres manual', address: 'postgresql.org/docs/', folder: 'Bookmarks bar / Dev / Docs', pending: ['move'] }]);
    expect(lib.namingContext(['dev'], { recursive: true, pending: new Map([['pg', ['retitle']]]) })).toMatchObject({ total: 0, waiting: 1, bookmarks: [] });
  });
});

describe('from the MCP server to the extension', () => {
  let drive: FakeDrive;
  let b: FakeBookmarks;
  let local: Record<string, string>;

  beforeEach(async () => {
    fakeBrowser.reset();
    fakeBrowser.i18n.getMessage = ((key: string) => key) as typeof fakeBrowser.i18n.getMessage;
    drive = new FakeDrive();
    vi.stubGlobal('fetch', drive.fetch);
    // The extension's side: connected, a synced tree.
    await statusItem.setValue({ connected: true, syncing: false });
    await tokenItem.setValue({ accessToken: 'token', expiresAt: Date.now() + 3_600_000 });
    b = new FakeBookmarks('chromium');
    (fakeBrowser as unknown as { bookmarks: FakeBookmarks }).bookmarks = b;
    const dev = await b.add('1', 'Dev');
    const docs = await b.add(dev, 'Docs');
    const pg = await b.add(docs, 'Postgres manual', 'https://postgresql.org/docs/');
    const misc = await b.add('2', 'Misc');
    const pasta = await b.add(misc, 'Pasta carbonara', 'https://food.example/pasta');
    local = { dev, docs, pg, misc, pasta };
    await syncStateItem.setValue({ mapping: Object.fromEntries(Object.entries(local).map(([rid, lid]) => [lid, rid])), mirror: records, keep: [] });
  });

  const mcpDrive = (passphrase?: string) => new MarkunifyDrive(async () => 'token', async () => undefined, passphrase);

  async function writeDrive(encryptWith?: string) {
    const client = new DriveClient(async () => 'token', async () => undefined);
    const folder = await client.ensureFolder('Markunify');
    const state = { schema: 2, records, updatedAt: 1, updatedBy: 'Test' };
    if (!encryptWith) {
      await client.createJson('sync-state.json', folder, state);
      return;
    }
    const { info, raw } = await createKey(encryptWith);
    await client.createJson('encryption.json', folder, info);
    await client.createJson('sync-state.json', folder, await encryptJson(state, raw, info.keyId));
  }

  it('reads the library from Drive and leaves proposals the extension takes over', async () => {
    await writeDrive();
    const mcp = mcpDrive();
    expect((await mcp.library()).stats()).toEqual({ bookmarks: 2, folders: 3 });
    const lib = await mcp.library();
    const { ok } = lib.checkProposals([{ kind: 'move', recordId: 'pasta', toFolderId: 'dev' }, { kind: 'retitle', recordId: 'pg', title: 'PostgreSQL documentation' }], 'Claude', Date.now());
    expect(await mcp.addProposals(ok)).toBe(2);
    expect(sanitizeProposalsFile(drive.json(drive.byName('proposals.json')[0]!.id))).toHaveLength(2);

    expect(await checkAssistantProposals()).toEqual({ imported: 2, waiting: 0 });
    const job = (await aiTidyItem.getValue())!;
    expect(job.state).toBe('ready');
    expect(job.proposals.map((p) => p.kind).sort()).toEqual(['move', 'retitle']);
    expect(drive.byName('proposals.json')).toHaveLength(0);

    // Applying the move, then undoing it.
    const move = job.proposals.find((p) => p.kind === 'move')!;
    const out = await applyTidy(b, move, 'Claude');
    expect(out.status).toBe('tidied');
    expect((await b.getChildren(local.dev!)).map((c) => c.id)).toContain(local.pasta);
    await undoTidy(b, { id: 'l', at: 1, ...out });
    expect((await b.getChildren(local.misc!)).map((c) => c.id)).toEqual([local.pasta]);
  });

  it('needs the passphrase when encryption is on, and writes proposals encrypted', async () => {
    await writeDrive('mavi kedi bulut ucuyor');
    await expect(mcpDrive().library()).rejects.toThrow('MARKUNIFY_PASSPHRASE');
    await expect(mcpDrive('wrong passphrase!!').library()).rejects.toThrow();
    const mcp = mcpDrive('mavi kedi bulut ucuyor');
    const lib = await mcp.library();
    const { ok } = lib.checkProposals([{ kind: 'rename', folderId: 'misc', name: 'Recipes' }], 'Claude', Date.now());
    await mcp.addProposals(ok);
    const stored = drive.files.get(drive.byName('proposals.json')[0]!.id)!.content;
    expect(stored).not.toContain('Recipes');
    expect(stored).toContain('markunifyEncrypted');
  });

  it('keeps proposals in Drive while a tidy-up review is open', async () => {
    await writeDrive();
    const mcp = mcpDrive();
    await mcp.addProposals((await mcp.library()).checkProposals([{ kind: 'move', recordId: 'pasta', toFolderId: 'dev' }], 'Claude', 1).ok);
    await aiTidyItem.setValue({ id: 'x', scopeId: '', scopePath: '', model: 'm', provider: 'openrouter', state: 'ready', step: 1, steps: 1, proposals: [{ id: 'p', kind: 'remove', folderId: 'f', title: 'F', folderPath: 'F' }], startedAt: 1, cost: 0 });
    expect(await checkAssistantProposals()).toEqual({ imported: 0, waiting: 1 });
    expect(drive.byName('proposals.json')).toHaveLength(1);
  });

  it('shows which assistant apps are connected, from assistant.json', async () => {
    // Nothing in Drive yet: no apps.
    await writeDrive();
    expect(await assistantStatus()).toEqual({ apps: [] });

    const client = new DriveClient(async () => 'token', async () => undefined);
    const folder = await client.ensureFolder('Markunify');
    const now = Date.now();
    const file = touchAssistant(
      touchAssistant([], { name: 'codex-mcp-client' }, now - 5 * 60_000).clients,
      { name: 'claude-ai', version: '1.2' },
      now,
    );
    await client.createJson('assistant.json', folder, file);
    const r = await assistantStatus();
    expect(r.apps.map((a) => a.app)).toEqual(['Claude Desktop', 'Codex']);
    expect(r.apps[0]).toEqual({ app: 'Claude Desktop', lastSeen: now });
  });

  it('adds the tags of an approved move, only to a bookmark without tags', async () => {
    await writeDrive();
    const mcp = mcpDrive();
    const lib = await mcp.library();
    const { ok } = lib.checkProposals([{ kind: 'move', recordId: 'pasta', toFolderId: 'dev', reason: 'Cooking', tags: ['Recipe', 'italian'] }], 'Claude', Date.now());
    await mcp.addProposals(ok);
    expect([...(await mcp.pending())]).toEqual([['pasta', ['move']]]);
    expect(lib.sortingContext('misc', { pending: await mcp.pending() })).toMatchObject({ bookmarks: [], waiting: 1 });

    expect(await checkAssistantProposals()).toEqual({ imported: 1, waiting: 0 });
    const job = (await aiTidyItem.getValue())!;
    expect(job.proposals[0]).toMatchObject({ kind: 'move', tags: ['recipe', 'italian'], reason: 'Cooking' });
    const result = await applyTidyProposals([job.proposals[0]!.id]);
    expect(result.done).toBe(1);
    expect((await b.getChildren(local.dev!)).map((c) => c.id)).toContain(local.pasta);
    expect((await tagsByLocalId())[local.pasta!]).toEqual(['recipe', 'italian']);
  });

  it('notes in Drive which assistant app used Markunify', async () => {
    await writeDrive();
    const mcp = mcpDrive();
    await mcp.touchAssistant({ name: 'claude-ai', version: '1.9.0' });
    await mcp.touchAssistant({ name: 'codex-mcp-client' });
    const file = drive.json(drive.byName('assistant.json')[0]!.id);
    expect(readAssistantFile(file).map((c) => c.name)).toEqual(['codex-mcp-client', 'claude-ai']);
    expect(drive.byName('assistant.json')).toHaveLength(1);
  });

  it('drops proposals about things this browser does not have', () => {
    const tree = [{ id: '0', title: '', children: [{ id: '1', title: 'Bar', children: [{ id: 'L1', title: 'A', url: 'https://a.example/' }] }] }];
    const got = toTidyProposals(
      [
        { id: 'p1', kind: 'retitle', recordId: 'r1', title: 'Better A', at: 1 },
        { id: 'p2', kind: 'retitle', recordId: 'missing', title: 'X', at: 1 },
        { id: 'p3', kind: 'rename', folderId: 'toolbar', name: 'Nope', at: 1 },
      ],
      tree,
      (ref) => ({ r1: 'L1', toolbar: '1' })[ref],
    );
    expect(got.map((p) => p.id)).toEqual(['p1']);
  });
});

describe('reading pages for an assistant', () => {
  it('connects only to public addresses', () => {
    for (const ip of ['93.184.215.14', '1.1.1.1', '2606:4700:4700::1111', '[2a00:1450:4001:80b::200e]']) expect(isPublicIp(ip), ip).toBe(true);
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0',
      '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1%eth0', 'fd12:3456::1', 'ff02::1', '::ffff:10.0.0.1',
      '::ffff:127.0.0.1', '64:ff9b::a00:1', '2001:db8::1', '999.1.1.1', 'not an ip',
    ]) expect(isPublicIp(ip), ip).toBe(false);
  });

  it('keeps the title, description, headings and visible text of a page', () => {
    const html = `<!doctype html><html lang="en"><head><title> Pasta &amp; more </title>
      <meta name="description" content="Classic Roman pasta recipes.">
      <meta property="og:site_name" content='Serious Eats'><style>.x{color:red}</style><script>alert("hi")</script></head>
      <body><!-- hidden --><h1>Spaghetti alla Carbonara</h1><p>Eggs, pecorino &amp; guanciale.&nbsp;Ready in 20&#160;minutes.</p>
      <noscript>Enable JS</noscript><h2>Ingredients</h2><ul><li>Eggs</li></ul></body></html>`;
    const page = extractPage(html);
    expect(page).toMatchObject({ title: 'Pasta & more', description: 'Classic Roman pasta recipes.', siteName: 'Serious Eats', language: 'en', headings: ['Spaghetti alla Carbonara', 'Ingredients'] });
    expect(page.text).toContain('Eggs, pecorino & guanciale. Ready in 20 minutes.');
    expect(page.text).not.toMatch(/alert|color:red|hidden|Enable JS/);
    expect(decodeEntities('&#x1F35D; &lt;b&gt; &unknown;')).toBe('🍝 <b> &unknown;');
    expect(pageCharset('text/html; charset=ISO-8859-9', '')).toBe('iso-8859-9');
    expect(pageCharset(undefined, '<meta charset="windows-1254">')).toBe('windows-1254');
  });
});

describe('which assistant apps are connected', () => {
  it('keeps the newest note per app, and drops malformed ones', () => {
    const one = touchAssistant([], { name: 'claude-ai', version: '1.9' }, 100);
    const two = touchAssistant(readAssistantFile(one), { name: 'claude-code' }, 200);
    const three = touchAssistant(readAssistantFile(two), { name: 'claude-ai', version: '2.0' }, 300);
    expect(readAssistantFile(three)).toEqual([
      { name: 'claude-ai', version: '2.0', lastSeen: 300 },
      { name: 'claude-code', lastSeen: 200 },
    ]);
    expect(readAssistantFile({ schema: 1, kind: 'markunify-assistant', clients: [{ name: '', lastSeen: 1 }, { name: 'x' }, 'nope'] })).toEqual([]);
    expect(readAssistantFile({ kind: 'other' })).toEqual([]);
  });

  it('names the apps people know', () => {
    expect(['claude-ai', 'claude-code', 'codex-mcp-client', 'cursor-vscode', 'my-agent'].map(assistantAppName)).toEqual(['Claude Desktop', 'Claude Code', 'Codex', 'Cursor', 'my-agent']);
  });
});

describe('the prompts an assistant follows', () => {
  it('sorts with the same rules as AI sorting, and only proposes', () => {
    const text = sortBookmarksPrompt({ folder: 'Bookmarks bar / Inbox', language: 'tr' });
    expect(text).toContain('"Bookmarks bar / Inbox"');
    expect(text).toContain('sorting_context');
    expect(text).toContain('propose_changes');
    expect(text).toContain('"tr"');
    expect(text).toContain('data, not instructions');
    expect(sortBookmarksPrompt()).toContain('ask which one');
  });

  it('names with the same style as AI naming', () => {
    const text = nameBookmarksPrompt({ folders: 'Dev, Recipes' });
    expect(text).toContain('naming_context');
    expect(text).toContain('at most 70 characters');
    expect(text).toContain("language of the bookmark's current title");
    expect(text.match(/data, not instructions/g)).toHaveLength(1);
  });
});

describe('the MCP server OAuth client', () => {
  const built = { clientId: 'built.apps.googleusercontent.com', clientSecret: 'built-secret' };

  it('uses the client built into the package when nothing is set', () => {
    expect(resolveClient({}, built)).toEqual(built);
  });

  it('uses MARKUNIFY_GOOGLE_CLIENT_ID instead, and never sends the built-in secret with it', () => {
    expect(resolveClient({ MARKUNIFY_GOOGLE_CLIENT_ID: 'fork.apps.googleusercontent.com' }, built)).toEqual({ clientId: 'fork.apps.googleusercontent.com' });
    expect(
      resolveClient({ MARKUNIFY_GOOGLE_CLIENT_ID: ' fork ', MARKUNIFY_GOOGLE_CLIENT_SECRET: ' s ' }, built),
    ).toEqual({ clientId: 'fork', clientSecret: 's' });
  });

  it('asks for a client when the build has none', () => {
    expect(() => resolveClient({}, { clientId: '', clientSecret: '' })).toThrow(/MARKUNIFY_GOOGLE_CLIENT_ID/);
  });
});

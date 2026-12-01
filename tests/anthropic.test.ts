import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ANTHROPIC_KEY, ANTHROPIC_MODEL, DEFAULT_ANTHROPIC_MODEL, parallelFor } from '../src/core/ai-provider';
import { anthropicComplete, anthropicModels, hasDynamicWebTools, hasServerFallback, takesEffort } from '../src/platform/anthropic';
import { OpenRouterError } from '../src/platform/openrouter';
import { aiRunner } from '../src/services/ai-client';
import { anthropicKeyItem, getSettings, settingsItem } from '../src/shared/state';

const KEY = 'sk-ant-api03-' + 'x'.repeat(40);

const message = (content: unknown[], stop_reason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

/** Answers Anthropic API requests in order, and records what was sent. */
function fakeAnthropic(...answers: { status?: number; body: unknown }[]) {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> | undefined }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const text = await request.text();
    sent.push({ url: request.url, headers: Object.fromEntries(request.headers.entries()), body: text ? JSON.parse(text) : undefined });
    const next = answers.shift() ?? { status: 500, body: { type: 'error', error: { type: 'api_error', message: 'no more answers' } } };
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { 'content-type': 'application/json', 'request-id': 'req_1' } });
  });
  vi.stubGlobal('fetch', fetch);
  return sent;
}

const prompt = [
  { role: 'system' as const, content: 'You file bookmarks.' },
  { role: 'user' as const, content: 'Bookmark: {"title":"Pasta"}' },
];

beforeEach(() => {
  fakeBrowser.reset();
  fakeBrowser.i18n.getMessage = ((key: string) => key) as typeof fakeBrowser.i18n.getMessage;
  fakeBrowser.i18n.getUILanguage = () => 'en';
  vi.unstubAllGlobals();
});

describe('Claude through the Anthropic API', () => {
  it('asks with low effort and the server-side fallback, without tools unless researching', async () => {
    const sent = fakeAnthropic({ body: message([{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '{"folder":"f1"}' }]) });
    const reply = await anthropicComplete({ apiKey: KEY, model: 'claude-opus-5-5', messages: prompt, research: false });
    expect(reply).toEqual({ text: '{"folder":"f1"}' });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // SDK 1.x sends the API key as a bearer token; the key is the user's own, nothing else.
    expect(sent[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(sent[0]!.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(sent[0]!.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(sent[0]!.body).toMatchObject({
      model: 'claude-opus-5-5',
      system: 'You file bookmarks.',
      messages: [{ role: 'user', content: 'Bookmark: {"title":"Pasta"}' }],
      output_config: { effort: 'low' },
      fallbacks: 'default',
    });
    expect(sent[0]!.body).not.toHaveProperty('tools');
    expect(sent[0]!.body).not.toHaveProperty('thinking');
  });

  it('researches with its web tools, continues a paused turn, and returns the pages it used', async () => {
    const sent = fakeAnthropic(
      {
        body: message(
          [
            { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'pasta' } },
            { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [{ type: 'web_search_result', url: 'https://food.example/pasta', title: 'Pasta', encrypted_content: 'e', page_age: null }] },
          ],
          'pause_turn',
        ),
      },
      {
        body: message([
          { type: 'web_fetch_tool_result', tool_use_id: 'srv_2', content: { type: 'web_fetch_result', url: 'https://food.example/carbonara', retrieved_at: null, content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'x' }, title: null, citations: null } } },
          { type: 'text', text: '{"folder":"f2"}' },
        ]),
      },
    );
    const reply = await anthropicComplete({ apiKey: KEY, model: 'claude-opus-5-5', messages: prompt, research: true });
    expect(reply.text).toBe('{"folder":"f2"}');
    expect(reply.sources).toEqual([{ url: 'https://food.example/pasta', title: 'Pasta' }, { url: 'https://food.example/carbonara' }]);
    expect(sent).toHaveLength(2);
    expect((sent[0]!.body!.tools as { type: string }[]).map((t) => t.type)).toEqual(['web_search_20260209', 'web_fetch_20260209']);
    // The paused turn goes back as the assistant's message, so the server continues it.
    expect((sent[1]!.body!.messages as { role: string }[]).map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('uses the basic web search on models without the newer tools, and no effort where it is rejected', async () => {
    const sent = fakeAnthropic({ body: message([{ type: 'text', text: 'ok' }]) });
    await anthropicComplete({ apiKey: KEY, model: 'claude-haiku-4-5', messages: prompt, research: true });
    expect((sent[0]!.body!.tools as { type: string }[]).map((t) => t.type)).toEqual(['web_search_20250305']);
    expect(sent[0]!.body).not.toHaveProperty('output_config');
    expect(sent[0]!.body).not.toHaveProperty('fallbacks');
  });

  it('turns refusals and API errors into the codes the log explains', async () => {
    fakeAnthropic({ body: message([], 'refusal') });
    await expect(anthropicComplete({ apiKey: KEY, model: 'claude-opus-5-5', messages: prompt, research: false })).rejects.toMatchObject({ code: 'model' });

    fakeAnthropic({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    const err = await anthropicComplete({ apiKey: KEY, model: 'claude-opus-5-5', messages: prompt, research: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OpenRouterError);
    expect(err).toMatchObject({ code: 'auth', status: 401 });

    fakeAnthropic({ status: 404, body: { type: 'error', error: { type: 'not_found_error', message: 'model: claude-nope' } } });
    await expect(anthropicComplete({ apiKey: KEY, model: 'claude-nope', messages: prompt, research: false })).rejects.toMatchObject({ code: 'model' });
  });

  it('lists the Claude models a key can use', async () => {
    const sent = fakeAnthropic({
      body: {
        data: [
          { type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-10-01T00:00:00Z' },
          { type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-09-01T00:00:00Z' },
        ],
        has_more: false,
        first_id: 'claude-opus-5-5',
        last_id: 'claude-haiku-5-5',
      },
    });
    expect(await anthropicModels(KEY)).toEqual([
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
    ]);
    expect(sent[0]!.url).toMatch(/\/v1\/models/);
  });

  it('knows which models take which options', () => {
    expect(hasDynamicWebTools('claude-opus-5-5')).toBe(true);
    expect(hasDynamicWebTools('claude-sonnet-4-6')).toBe(true);
    expect(hasDynamicWebTools('claude-haiku-4-5')).toBe(false);
    expect(takesEffort('claude-haiku-5-5')).toBe(true);
    expect(takesEffort('claude-sonnet-4-5')).toBe(false);
    expect(hasServerFallback('claude-opus-5-5')).toBe(true);
    expect(hasServerFallback('claude-haiku-5-5')).toBe(false);
  });
});

describe('the anthropic provider in Settings', () => {
  it('needs a key, and then runs Claude without the OpenRouter budget', async () => {
    await settingsItem.setValue({ ...(await getSettings()), aiProvider: 'anthropic' });
    await expect(aiRunner(await getSettings())).rejects.toThrow('aiNoAnthropicKey');
    await anthropicKeyItem.setValue(KEY);
    const runner = await aiRunner(await getSettings());
    expect(runner).toMatchObject({ provider: 'anthropic', model: DEFAULT_ANTHROPIC_MODEL, budgeted: false, canResearch: true, origin: 'https://api.anthropic.com/*', parallel: parallelFor('anthropic') });
  });

  it('keeps only real Claude model IDs and keys', async () => {
    await settingsItem.setValue({ ...(await getSettings()), aiAnthropicModel: 'gpt-5; drop table' });
    expect((await getSettings()).aiAnthropicModel).toBe(DEFAULT_ANTHROPIC_MODEL);
    await settingsItem.setValue({ ...(await getSettings()), aiAnthropicModel: ' claude-sonnet-5-5 ' });
    expect((await getSettings()).aiAnthropicModel).toBe('claude-sonnet-5-5');
    expect(ANTHROPIC_MODEL.test('claude-haiku-5-5')).toBe(true);
    expect(ANTHROPIC_KEY.test(KEY)).toBe(true);
    expect(ANTHROPIC_KEY.test('sk-or-v1-abc')).toBe(false);
  });
});

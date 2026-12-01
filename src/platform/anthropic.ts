import Anthropic from '@anthropic-ai/sdk';
import { ANTHROPIC_ENDPOINT } from '../core/ai-provider';
import type { ChatMessage } from '../core/ai-sort';
import type { ModelReply } from '../sync/sorter';
import { keepingAlive, OpenRouterError, type OpenRouterErrorCode } from './openrouter';

/**
 * Claude through the Anthropic API, with the user's own API key (the
 * `anthropic` provider). The key stays in this browser and requests go
 * straight from the browser to api.anthropic.com. This is pay-as-you-go API
 * access: a Claude Pro or Max plan cannot be used here (Anthropic does not
 * allow third-party apps to sign in with one); that runs through the MCP
 * server instead.
 */

/** Requests at most this long (research can take a while). */
const TIMEOUT_MS = 180_000;
/** A server-tool turn that pauses is continued at most this many times. */
const MAX_CONTINUATIONS = 3;

function client(apiKey: string): Anthropic {
  // A browser extension is the browser: the key is the user's own and stays on this device.
  return new Anthropic({ apiKey, baseURL: ANTHROPIC_ENDPOINT.base, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: TIMEOUT_MS });
}

/** Models with the dynamic-filtering web tools (web_search / web_fetch 20260209). */
export function hasDynamicWebTools(model: string): boolean {
  return /^claude-(fable|mythos)-5|^claude-opus-(5|4-[678])|^claude-sonnet-(5|4-6)/.test(model);
}

/** Models that take `output_config.effort` (Sonnet 4.5 and Haiku 4.5 reject it). */
export function takesEffort(model: string): boolean {
  return /^claude-(opus|sonnet|haiku|fable|mythos)-5|^claude-opus-4-[5-8]|^claude-sonnet-4-6/.test(model);
}

/** Models with server-side fallback on a refusal (`fallbacks: "default"`). */
export function hasServerFallback(model: string): boolean {
  return /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/.test(model);
}

function webTools(model: string): Anthropic.Beta.BetaToolUnion[] {
  if (hasDynamicWebTools(model)) {
    return [
      { type: 'web_search_20260209', name: 'web_search', max_uses: 3 },
      { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 3 },
    ];
  }
  return [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }];
}

/** The API's error as the codes the log and Settings already explain. */
function toProviderError(err: unknown): unknown {
  if (err instanceof OpenRouterError) return err;
  const wrap = (code: OpenRouterErrorCode, e: InstanceType<typeof Anthropic.APIError>) => new OpenRouterError(e.message, code, e.status);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return wrap('auth', err);
  if (err instanceof Anthropic.RateLimitError) return wrap('rate-limit', err);
  if (err instanceof Anthropic.NotFoundError) return wrap('model', err);
  if (err instanceof Anthropic.APIConnectionError) return new OpenRouterError(err.message, 'network');
  if (err instanceof Anthropic.APIError) return wrap(err.status === 402 ? 'credits' : 'unknown', err);
  return err;
}

/**
 * One answer from Claude for AI sorting, tidying and naming. With `research`,
 * Claude may search the web and read the bookmarked page itself (server tools);
 * the pages it used are returned as sources.
 */
export async function anthropicComplete(opts: { apiKey: string; model: string; messages: ChatMessage[]; research: boolean }): Promise<ModelReply> {
  const api = client(opts.apiKey);
  const system = opts.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const messages: Anthropic.Beta.BetaMessageParam[] = opts.messages.filter((m) => m.role === 'user').map((m) => ({ role: 'user', content: m.content }));
  const sources = new Map<string, string | undefined>();
  try {
    return await keepingAlive(async () => {
      for (let turn = 0; ; turn++) {
        const response = await api.beta.messages.create({
          model: opts.model,
          max_tokens: 16000,
          ...(system ? { system } : {}),
          messages,
          ...(opts.research ? { tools: webTools(opts.model) } : {}),
          // Filing a bookmark is a small task: low effort keeps it quick and cheap.
          ...(takesEffort(opts.model) ? { output_config: { effort: 'low' as const } } : {}),
          // On a refusal the API answers with a fallback model in the same call.
          ...(hasServerFallback(opts.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        });
        for (const block of response.content) {
          if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
            for (const r of block.content) if (/^https?:\/\//.test(r.url)) sources.set(r.url, r.title || undefined);
          } else if (block.type === 'web_fetch_tool_result' && block.content.type === 'web_fetch_result' && /^https?:\/\//.test(block.content.url)) {
            sources.set(block.content.url, sources.get(block.content.url));
          }
        }
        if (response.stop_reason === 'pause_turn' && turn < MAX_CONTINUATIONS) {
          messages.push({ role: 'assistant', content: response.content });
          continue;
        }
        if (response.stop_reason === 'refusal') throw new OpenRouterError('Claude declined to answer this request.', 'model');
        const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
        if (!text.trim()) throw new OpenRouterError('Claude returned no answer.', 'unknown');
        return {
          text,
          ...(sources.size ? { sources: [...sources].slice(0, 10).map(([url, title]) => ({ url, ...(title ? { title } : {}) })) } : {}),
        };
      }
    });
  } catch (err) {
    throw toProviderError(err);
  }
}

/** The Claude models this key can use, newest first. Also checks the key. */
export async function anthropicModels(apiKey: string): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  try {
    for await (const m of client(apiKey).models.list({ limit: 100 })) {
      if (/^claude-[\w.-]{1,80}$/.test(m.id)) out.push({ id: m.id, name: m.display_name || m.id });
      if (out.length >= 100) break;
    }
  } catch (err) {
    throw toProviderError(err);
  }
  return out;
}

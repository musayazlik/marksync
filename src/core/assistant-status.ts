/**
 * Which AI assistant apps use Markunify through the MCP server, and when they
 * last did: `Markunify/assistant.json` in Drive, written by markunify-mcp (at
 * most every few minutes, when a tool is used) and shown in Settings, so
 * people who use their Claude or ChatGPT plan through an assistant app can
 * see it is connected. It holds only app names and times. Pure logic, shared
 * by both sides.
 */

export const ASSISTANT_FILE = 'assistant.json';
/** markunify-mcp writes the file at most this often per app. */
export const ASSISTANT_BEAT_MS = 10 * 60_000;
const MAX_CLIENTS = 10;

export interface AssistantClient {
  /** The MCP client's own name, e.g. "claude-ai", "claude-code", "codex-mcp-client". */
  name: string;
  version?: string;
  lastSeen: number;
}

export interface AssistantFile {
  schema: 1;
  kind: 'markunify-assistant';
  clients: AssistantClient[];
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** The apps in the file, most recently seen first; anything malformed is dropped. */
export function readAssistantFile(input: unknown): AssistantClient[] {
  const f = input as Partial<AssistantFile> | null;
  if (!f || f.kind !== 'markunify-assistant' || f.schema !== 1 || !Array.isArray(f.clients)) return [];
  const out: AssistantClient[] = [];
  for (const raw of f.clients.slice(0, MAX_CLIENTS * 2)) {
    const c = raw as Partial<AssistantClient> | null;
    const name = text(c?.name, 60);
    const version = text(c?.version, 30);
    const lastSeen = typeof c?.lastSeen === 'number' && Number.isFinite(c.lastSeen) ? c.lastSeen : 0;
    if (!name || !lastSeen || out.some((x) => x.name === name)) continue;
    out.push({ name, ...(version ? { version } : {}), lastSeen });
  }
  return out.sort((a, b) => b.lastSeen - a.lastSeen).slice(0, MAX_CLIENTS);
}

/** The file after an app used Markunify now. */
export function touchAssistant(current: AssistantClient[], client: { name: string; version?: string }, now: number): AssistantFile {
  const name = text(client.name, 60) || 'MCP client';
  const version = text(client.version, 30);
  const clients = [{ name, ...(version ? { version } : {}), lastSeen: now }, ...current.filter((c) => c.name !== name)].slice(0, MAX_CLIENTS);
  return { schema: 1, kind: 'markunify-assistant', clients };
}

/** A readable name for the app behind an MCP client name. */
export function assistantAppName(clientName: string): string {
  const n = clientName.toLowerCase();
  if (n === 'claude-ai' || n.includes('claude-desktop')) return 'Claude Desktop';
  if (n.includes('claude-code')) return 'Claude Code';
  if (n.includes('codex')) return 'Codex';
  if (n.includes('cursor')) return 'Cursor';
  if (n.includes('chatgpt')) return 'ChatGPT';
  return clientName;
}

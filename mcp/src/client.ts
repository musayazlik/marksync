/**
 * Which Google OAuth client the MCP server signs in with (no Node APIs, so
 * the extension's tests can import it).
 */

export interface ClientConfig {
  clientId: string;
  clientSecret?: string;
}

/** MARKSYNC_GOOGLE_CLIENT_ID (and _SECRET) when set, for forks; otherwise the client built into the package. */
export function resolveClient(env: Record<string, string | undefined>, built: { clientId: string; clientSecret: string }): ClientConfig {
  const fromEnv = env.MARKSYNC_GOOGLE_CLIENT_ID?.trim();
  const clientId = fromEnv || built.clientId;
  if (!clientId) {
    throw new Error('This build has no Google client. Set MARKSYNC_GOOGLE_CLIENT_ID (and MARKSYNC_GOOGLE_CLIENT_SECRET) to a "Desktop app" OAuth client in the same Google Cloud project as your Marksync extension.');
  }
  // A secret only goes with its own client: never send the built-in secret with another client ID.
  const clientSecret = fromEnv ? env.MARKSYNC_GOOGLE_CLIENT_SECRET?.trim() : built.clientSecret;
  return { clientId, ...(clientSecret ? { clientSecret } : {}) };
}

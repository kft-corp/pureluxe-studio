import { AppError, mcpMessages } from "@pureluxe/shared";

type Window = {
  startedAt: number;
  count: number;
};

const WINDOW_MS = 60_000;
const OAUTH_LIMIT_PER_MINUTE = 30;
const windows = new Map<string, Window>();

/** Per-IP limit for public OAuth endpoints. */
export function assertOAuthRateLimit(clientKey: string): void {
  const now = Date.now();
  const current = windows.get(clientKey);

  if (!current || now - current.startedAt >= WINDOW_MS) {
    windows.set(clientKey, { startedAt: now, count: 1 });
    return;
  }

  if (current.count >= OAUTH_LIMIT_PER_MINUTE) {
    throw new AppError({
      userMessage: mcpMessages.error.rateLimited,
      code: "mcp.rate_limited",
      status: 429,
    });
  }

  current.count += 1;
}

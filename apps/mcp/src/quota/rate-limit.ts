import { AppError, mcpMessages } from "@pureluxe/shared";

import { getMcpEnv } from "../validation";

type Window = {
  startedAt: number;
  count: number;
};

const WINDOW_MS = 60_000;
const windows = new Map<string, Window>();

/**
 * Per-advisor in-process quota for a single MCP instance.
 * A shared store can replace this later without changing the door contract.
 */
export function assertAdvisorRateLimit(actorId: string): void {
  const limit = getMcpEnv().MCP_RATE_LIMIT_PER_MINUTE;
  const now = Date.now();
  const current = windows.get(actorId);

  if (!current || now - current.startedAt >= WINDOW_MS) {
    windows.set(actorId, { startedAt: now, count: 1 });
    return;
  }

  if (current.count >= limit) {
    throw new AppError({
      userMessage: mcpMessages.error.rateLimited,
      code: "mcp.rate_limited",
      status: 429,
    });
  }

  current.count += 1;
}

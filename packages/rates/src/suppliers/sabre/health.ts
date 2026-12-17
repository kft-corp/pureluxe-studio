import { mcpMessages } from "@pureluxe/shared";

import { getAccessToken } from "./client";
import { getConfig } from "./config";

export type SabreHealthStatus = {
  ok: boolean;
  configured: boolean;
  latency_ms: number;
  message: string;
};

/**
 * Live Sabre health probe: always calls Sabre auth and refreshes the cached
 * token. Never exposes credentials, tokens, or internal URLs.
 */
export async function checkSabreHealth(): Promise<SabreHealthStatus> {
  const config = getConfig();
  if (!config) {
    return {
      ok: false,
      configured: false,
      latency_ms: 0,
      message: mcpMessages.success.pingSabreNotConfigured,
    };
  }

  const startedAt = Date.now();
  try {
    await getAccessToken(config, { forceRefresh: true });
    return {
      ok: true,
      configured: true,
      latency_ms: Date.now() - startedAt,
      message: mcpMessages.success.pingSabreReady,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const isTimeout = /abort|timeout/i.test(raw);
    return {
      ok: false,
      configured: true,
      latency_ms: Date.now() - startedAt,
      message: isTimeout
        ? mcpMessages.success.pingSabreTimeout
        : mcpMessages.success.pingSabreFailed,
    };
  }
}

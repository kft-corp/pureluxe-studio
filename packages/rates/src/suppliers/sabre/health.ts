import { mcpMessages } from "@pureluxe/shared";

import { getAccessToken } from "./client";
import { getConfig } from "./config";
import { isSabreFirewallBlockedMessage } from "./helpers/firewall";
import {
  logPureluxeError,
  logPureluxeWarn,
  rawErrorText,
  sabreErrorCause,
} from "./helpers/log";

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
    logPureluxeWarn({
      event: "ping_sabre_not_configured",
      message: "Sabre is not configured",
      error: "Sabre is not configured",
    });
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
    const isBlocked = isSabreFirewallBlockedMessage(raw);
    const latencyMs = Date.now() - startedAt;
    logPureluxeError({
      event: isBlocked ? "ping_sabre_blocked" : "ping_sabre_failed",
      message: isBlocked
        ? "Ping found Sabre blocked by firewall"
        : "Ping could not sign in to Sabre",
      error: raw || rawErrorText(err),
      path: "/v2/auth/token",
      latency_ms: latencyMs,
      cause: sabreErrorCause(err),
    });
    return {
      ok: false,
      configured: true,
      latency_ms: latencyMs,
      message: isTimeout
        ? mcpMessages.success.pingSabreTimeout
        : isBlocked
          ? mcpMessages.success.pingSabreBlocked
          : mcpMessages.success.pingSabreFailed,
    };
  }
}

import { getConfig, type SabreConfig } from "../config";
import {
  isSabreFirewallResponse,
  sabreFirewallBlockedError,
} from "../helpers/firewall";
import {
  logPureluxeError,
  logPureluxeWarn,
  logSabreError,
  rawErrorText,
  sabreErrorCause,
  sabreIncidentIdFromBody,
  sabreLogBodySnippet,
} from "../helpers/log";

type CachedToken = {
  accessToken: string;
  /** Epoch ms when we should refresh (before Sabre expiry). */
  refreshAtMs: number;
};

let cached: CachedToken | null = null;
let inflight: Promise<string> | null = null;
let authFailure: { message: string; untilMs: number } | null = null;

/** Skew so we refresh slightly before Sabre expires_in. */
const REFRESH_SKEW_MS = 60_000;
/** Do not retry a rejected Sabre login immediately; protects the account. */
const AUTH_FAILURE_COOLDOWN_MS = 60_000;

function rememberAuthFailure(message: string): void {
  authFailure = {
    message,
    untilMs: Date.now() + AUTH_FAILURE_COOLDOWN_MS,
  };
}

function activeAuthFailure(): string | null {
  if (!authFailure) return null;
  if (authFailure.untilMs <= Date.now()) {
    authFailure = null;
    return null;
  }
  return authFailure.message;
}

function toBase64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

/**
 * Sabre V2 Basic auth: Base64( Base64(epr_user) + ":" + Base64(epr_pass) ).
 * Matches Postman / docs §8.
 */
export function buildBasicAuthHeader(config: SabreConfig): string {
  return toBase64(`${toBase64(config.eprUser)}:${toBase64(config.eprPass)}`);
}

type TokenResponse = {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
};

/**
 * Cached Sabre access token. Refreshes before expiry.
 * `forceRefresh` skips the cache and calls Sabre auth, then stores the new token.
 * Throws on auth failure — never invents a token.
 */
export async function getAccessToken(
  config?: SabreConfig,
  options?: { forceRefresh?: boolean },
): Promise<string> {
  const resolved = config ?? getConfig();
  if (!resolved) {
    throw new Error("Sabre is not configured");
  }

  const forceRefresh = options?.forceRefresh === true;

  for (;;) {
    const cooledDown = activeAuthFailure();
    if (cooledDown) {
      logPureluxeWarn({
        event: "auth_cooldown",
        message: "Skipping Sabre login during cooldown after a rejected login",
        error: cooledDown,
        path: "/v2/auth/token",
      });
      throw new Error(cooledDown);
    }

    const now = Date.now();
    if (!forceRefresh && cached && cached.refreshAtMs > now) {
      return cached.accessToken;
    }
    if (!inflight) break;
    if (!forceRefresh) return inflight;
    await inflight.catch(() => undefined);
  }

  inflight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), resolved.timeoutMs);

    try {
      const response = await fetch(`${resolved.baseUrl}/v2/auth/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${buildBasicAuthHeader(resolved)}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: "grant_type=client_credentials",
        signal: controller.signal,
      });

      const rawText = await response.text();
      let body: TokenResponse = {};
      if (rawText) {
        try {
          body = JSON.parse(rawText) as TokenResponse;
        } catch {
          body = {};
        }
      }

      if (!response.ok || !body.access_token) {
        const detail =
          body.error_description || body.error || `HTTP ${response.status}`;
        const firewall = isSabreFirewallResponse(response.status, rawText);
        const failMessage = firewall
          ? sabreFirewallBlockedError(response.status)
          : `Sabre auth failed: ${detail}`;
        cached = null;
        rememberAuthFailure(failMessage);
        logSabreError({
          event: firewall ? "auth_blocked" : "auth_failed",
          message: firewall
            ? `Sabre login blocked by firewall HTTP ${response.status}`
            : `Sabre login returned HTTP ${response.status}`,
          error: sabreLogBodySnippet(rawText) || detail,
          path: "/v2/auth/token",
          status: response.status,
          incident_id: sabreIncidentIdFromBody(rawText),
        });
        throw new Error(failMessage);
      }

      const expiresInSec = Number(body.expires_in);
      const ttlMs =
        Number.isFinite(expiresInSec) && expiresInSec > 0
          ? expiresInSec * 1000
          : 600_000;

      authFailure = null;
      cached = {
        accessToken: body.access_token,
        refreshAtMs: Date.now() + Math.max(ttlMs - REFRESH_SKEW_MS, 30_000),
      };

      return cached.accessToken;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        cached = null;
        logPureluxeError({
          event: "auth_timeout",
          message: "Sabre login timed out",
          error: "Sabre auth timed out",
          path: "/v2/auth/token",
        });
        throw new Error("Sabre auth timed out");
      }
      if (
        err instanceof Error &&
        !err.message.startsWith("Sabre auth failed:") &&
        !err.message.startsWith("Sabre firewall blocked")
      ) {
        logPureluxeError({
          event: "auth_unreachable",
          message: "MCP server could not complete Sabre login",
          error: rawErrorText(err),
          path: "/v2/auth/token",
          cause: sabreErrorCause(err),
        });
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

/** Test helper — clear cached token and login cooldown. */
export function clearAccessTokenCache(): void {
  cached = null;
  inflight = null;
  authFailure = null;
}

import { getAccessToken } from "./client";
import { getConfig } from "./config";

export type SabreHealthStatus = {
  ok: boolean;
  configured: boolean;
  latency_ms: number;
  message: string;
};

/**
 * Live Sabre readiness probe: verifies config is present and OAuth token
 * acquisition succeeds. Never exposes credentials, tokens, or internal URLs.
 */
export async function checkSabreHealth(): Promise<SabreHealthStatus> {
  const config = getConfig();
  if (!config) {
    return {
      ok: false,
      configured: false,
      latency_ms: 0,
      message: "Sabre is not configured.",
    };
  }

  const startedAt = Date.now();
  try {
    await getAccessToken(config);
    return {
      ok: true,
      configured: true,
      latency_ms: Date.now() - startedAt,
      message: "Sabre live connection is ready.",
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const isTimeout = /abort|timeout/i.test(raw);
    return {
      ok: false,
      configured: true,
      latency_ms: Date.now() - startedAt,
      message: isTimeout
        ? "Sabre authentication timed out."
        : "Sabre authentication failed.",
    };
  }
}

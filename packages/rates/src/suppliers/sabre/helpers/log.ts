/** Structured logs for PureLuxe vs Sabre failures. One JSON line per event. */

export type LogSource = "pureluxe" | "sabre-error";
export type LogLevel = "error" | "warn";

export type StructuredLogInput = {
  source: LogSource;
  event: string;
  message: string;
  error?: string;
  path?: string;
  status?: number;
  latency_ms?: number;
  incident_id?: string | null;
  cause?: string;
  context?: Record<string, unknown>;
};

type SabreLogMeta = Record<string, unknown>;

const LOG_ERROR_MAX = 1500;

const TOP_LEVEL_META_KEYS = new Set([
  "error",
  "message",
  "path",
  "status",
  "latency_ms",
  "incident_id",
  "incidentId",
  "cause",
  "body",
  "detail",
]);

/** Truncate and redact a raw error/body for server logs. Never used in advisor copy. */
export function sabreLogBodySnippet(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  const redacted = compact
    .replace(/"access_token"\s*:\s*"[^"]*"/gi, '"access_token":"[redacted]"')
    .replace(/"refresh_token"\s*:\s*"[^"]*"/gi, '"refresh_token":"[redacted]"')
    .replace(
      /("(?:password|passwd|secret|authorization)"\s*:\s*")[^"]*"/gi,
      '$1[redacted]"',
    );
  if (redacted.length <= LOG_ERROR_MAX) return redacted;
  return `${redacted.slice(0, LOG_ERROR_MAX)}…`;
}

/** Incapsula / Imperva incident id from a block page, if present. */
export function sabreIncidentIdFromBody(text: string): string | null {
  const match = text.match(/incident(?:[_\s-]*id)?[:\s="]+([\d-]+)/i);
  return match?.[1] ?? null;
}

/** Node fetch often puts ENOTFOUND / ECONNREFUSED on `cause`. */
export function sabreErrorCause(err: unknown): string | undefined {
  if (!(err instanceof Error) || err.cause == null) return undefined;
  if (err.cause instanceof Error) {
    const code =
      "code" in err.cause && err.cause.code != null
        ? String(err.cause.code)
        : "";
    return code ? `${err.cause.message} (${code})` : err.cause.message;
  }
  return String(err.cause);
}

export function rawErrorText(err: unknown): string {
  if (err instanceof Error) {
    const cause = sabreErrorCause(err);
    return cause ? `${err.message}: ${cause}` : err.message;
  }
  return String(err);
}

function eventFromMessage(message: string): string {
  const slug = message
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return slug || "log";
}

function compactLog(
  level: LogLevel,
  input: StructuredLogInput,
): Record<string, unknown> {
  const line: Record<string, unknown> = {
    level,
    source: input.source,
    event: input.event,
    message: input.message,
  };
  if (input.error) line.error = sabreLogBodySnippet(input.error);
  if (input.path) line.path = input.path;
  if (typeof input.status === "number") line.status = input.status;
  if (typeof input.latency_ms === "number") line.latency_ms = input.latency_ms;
  if (input.incident_id) line.incident_id = input.incident_id;
  if (input.cause) line.cause = sabreLogBodySnippet(input.cause);
  if (input.context && Object.keys(input.context).length > 0) {
    line.context = input.context;
  }
  return line;
}

function emit(level: LogLevel, input: StructuredLogInput): void {
  let payload: string;
  try {
    payload = JSON.stringify(compactLog(level, input));
  } catch {
    payload = JSON.stringify({
      level,
      source: input.source,
      event: input.event,
      message: input.message,
      error: "log_serialize_failed",
    });
  }
  if (level === "error") {
    console.error(payload);
    return;
  }
  console.warn(payload);
}

/** Raw reply from Sabre or its firewall. */
export function logSabreError(input: Omit<StructuredLogInput, "source">): void {
  emit("error", { ...input, source: "sabre-error" });
}

/** PureLuxe connector / ping / hotel_find / rates_search failure. */
export function logPureluxeError(
  input: Omit<StructuredLogInput, "source">,
): void {
  emit("error", { ...input, source: "pureluxe" });
}

export function logPureluxeWarn(
  input: Omit<StructuredLogInput, "source">,
): void {
  emit("warn", { ...input, source: "pureluxe" });
}

function fromLegacyMeta(
  level: LogLevel,
  message: string,
  meta?: SabreLogMeta,
): void {
  const error =
    (typeof meta?.error === "string" && meta.error) ||
    (typeof meta?.body === "string" && meta.body) ||
    (typeof meta?.message === "string" && meta.message) ||
    (typeof meta?.detail === "string" && meta.detail) ||
    message;
  const context: Record<string, unknown> = {};
  if (meta) {
    for (const [key, value] of Object.entries(meta)) {
      if (!TOP_LEVEL_META_KEYS.has(key) && value !== undefined) {
        context[key] = value;
      }
    }
  }
  emit(level, {
    source: "pureluxe",
    event: eventFromMessage(message),
    message,
    error,
    path: typeof meta?.path === "string" ? meta.path : undefined,
    status: typeof meta?.status === "number" ? meta.status : undefined,
    latency_ms:
      typeof meta?.latency_ms === "number" ? meta.latency_ms : undefined,
    incident_id:
      typeof meta?.incident_id === "string"
        ? meta.incident_id
        : typeof meta?.incidentId === "string"
          ? meta.incidentId
          : undefined,
    cause: typeof meta?.cause === "string" ? meta.cause : undefined,
    context: Object.keys(context).length > 0 ? context : undefined,
  });
}

/**
 * Existing call sites. Emits the common PureLuxe JSON line.
 * New Sabre raw replies should use logSabreError.
 */
export const sabreLog = {
  error(message: string, meta?: SabreLogMeta): void {
    fromLegacyMeta("error", message, meta);
  },
  warn(message: string, meta?: SabreLogMeta): void {
    fromLegacyMeta("warn", message, meta);
  },
};

import { insertToolCall } from "@pureluxe/db";
import type { ConnectorActor } from "@pureluxe/auth";
import type { ToolCallMode, ToolCallResult } from "@pureluxe/shared";

const AUDIT_ATTEMPTS = 3;
const AUDIT_RETRY_MS = 250;

function errorText(value: unknown): string {
  if (value instanceof Error) {
    return `${value.message} ${value.cause ? errorText(value.cause) : ""}`;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as {
      message?: unknown;
      details?: unknown;
      cause?: unknown;
    };
    return [record.message, record.details, record.cause]
      .map((part) => (part == null ? "" : errorText(part)))
      .join(" ");
  }
  return typeof value === "string" ? value : "";
}

/** Dropped TLS / gateway blips. Safe to retry on append-only audit rows. */
function isTransientDbError(cause: unknown): boolean {
  const text = errorText(cause).toLowerCase();
  return (
    text.includes("fetch failed") ||
    text.includes("econnreset") ||
    text.includes("etimedout") ||
    text.includes("econnrefused") ||
    text.includes("socket hang up")
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Write one tool_calls row. Audit failure must not hide the original tool result. */
export async function writeToolCallAudit(input: {
  requestId: string;
  actor: ConnectorActor | null;
  toolName: string;
  mode: ToolCallMode;
  result: ToolCallResult;
  errorCode?: string | null;
  tripId?: string | null;
}): Promise<void> {
  let lastCause: unknown;
  for (let attempt = 1; attempt <= AUDIT_ATTEMPTS; attempt++) {
    try {
      await insertToolCall({
        request_id: input.requestId,
        actor_kind: input.actor?.actorKind ?? "system",
        actor_id: input.actor?.actorId ?? null,
        actor_role: input.actor?.role ?? "unknown",
        door: "team_mcp",
        tool_name: input.toolName,
        mode: input.mode,
        trip_id: input.tripId ?? null,
        result: input.result,
        error_code: input.errorCode ?? null,
      });
      return;
    } catch (cause) {
      lastCause = cause;
      if (!isTransientDbError(cause) || attempt === AUDIT_ATTEMPTS) {
        break;
      }
      await wait(AUDIT_RETRY_MS * attempt);
    }
  }

  console.error("@pureluxe/mcp audit write failed:", lastCause);
}

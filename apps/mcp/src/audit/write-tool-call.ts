import { insertToolCall } from "@pureluxe/db";
import type { ConnectorActor } from "@pureluxe/auth";
import type { ToolCallMode, ToolCallResult } from "@pureluxe/shared";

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
  } catch (cause) {
    console.error("@pureluxe/mcp audit write failed:", cause);
  }
}

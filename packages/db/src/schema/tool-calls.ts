export const TOOL_CALL_ACTOR_KINDS = [
  "team_member",
  "client",
  "client_assistant",
  "partner",
  "companion",
  "system",
] as const;

export type ToolCallActorKind = (typeof TOOL_CALL_ACTOR_KINDS)[number];

export const TOOL_CALL_DOORS = [
  "studio",
  "team_mcp",
  "client_mcp",
  "partner_mcp",
  "whatsapp",
] as const;

export type ToolCallDoor = (typeof TOOL_CALL_DOORS)[number];

export const TOOL_CALL_MODES = [
  "read",
  "write",
  "propose",
  "delete",
  "manage",
  "forbidden",
] as const;

export type ToolCallMode = (typeof TOOL_CALL_MODES)[number];

export const TOOL_CALL_RESULTS = ["ok", "error", "denied"] as const;

export type ToolCallResult = (typeof TOOL_CALL_RESULTS)[number];

/** Row from public.tool_calls. Append-only door audit. */
export type ToolCall = {
  id: string;
  request_id: string;
  actor_kind: ToolCallActorKind;
  actor_id: string | null;
  actor_role: string;
  door: ToolCallDoor;
  tool_name: string;
  mode: ToolCallMode;
  trip_id: string | null;
  result: ToolCallResult;
  error_code: string | null;
  created_at: string;
};

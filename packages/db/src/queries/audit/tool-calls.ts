import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  ToolCall,
  ToolCallActorKind,
  ToolCallDoor,
  ToolCallMode,
  ToolCallResult,
} from "../../schema/tool-calls";

const TOOL_CALL_COLUMNS =
  "id, request_id, actor_kind, actor_id, actor_role, door, tool_name, mode, trip_id, result, error_code, created_at";

export type InsertToolCallInput = {
  request_id: string;
  actor_kind: ToolCallActorKind;
  actor_id?: string | null;
  actor_role: string;
  door: ToolCallDoor;
  tool_name: string;
  mode: ToolCallMode;
  trip_id?: string | null;
  result: ToolCallResult;
  error_code?: string | null;
};

export type ListToolCallsInput = {
  trip_id?: string;
  request_id?: string;
  actor_id?: string;
  limit?: number;
};

/** Append one door / MCP tool-call audit row. Never store tool payloads here. */
export async function insertToolCall(
  input: InsertToolCallInput,
): Promise<ToolCall> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("tool_calls")
      .insert({
        request_id: input.request_id.trim(),
        actor_kind: input.actor_kind,
        actor_id: input.actor_id ?? null,
        actor_role: input.actor_role.trim().toLowerCase(),
        door: input.door,
        tool_name: input.tool_name.trim(),
        mode: input.mode,
        trip_id: input.trip_id ?? null,
        result: input.result,
        error_code: input.error_code ?? null,
      })
      .select(TOOL_CALL_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ToolCall;
}

/** Recent tool-call audit rows, newest first. */
export async function listToolCalls(
  input: ListToolCallsInput = {},
): Promise<ToolCall[]> {
  const supabase = getServiceClient();
  const limit = input.limit && input.limit > 0 ? Math.min(input.limit, 100) : 50;

  let query = supabase
    .from("tool_calls")
    .select(TOOL_CALL_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (input.trip_id) {
    query = query.eq("trip_id", input.trip_id);
  }
  if (input.request_id) {
    query = query.eq("request_id", input.request_id);
  }
  if (input.actor_id) {
    query = query.eq("actor_id", input.actor_id);
  }

  const { data, error } = await runSupabaseQuery(() => query);

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ToolCall[];
}

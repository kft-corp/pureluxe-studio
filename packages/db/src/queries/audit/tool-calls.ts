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

const METRICS_PAGE = 1000;
const METRICS_CAP = 10_000;

export type TeamMcpToolCallMetricRow = Pick<
  ToolCall,
  "tool_name" | "trip_id" | "result" | "created_at"
>;

/** Team MCP tool-call rows in a time window, oldest first. Caps at 10,000 rows. */
export async function listTeamMcpToolCallsInRange(input: {
  from: string;
  to: string;
}): Promise<{ rows: TeamMcpToolCallMetricRow[]; truncated: boolean }> {
  const supabase = getServiceClient();
  const rows: TeamMcpToolCallMetricRow[] = [];
  let offset = 0;
  let truncated = false;

  while (offset < METRICS_CAP) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("tool_calls")
        .select("tool_name, trip_id, result, created_at")
        .eq("door", "team_mcp")
        .gte("created_at", input.from)
        .lte("created_at", input.to)
        .order("created_at", { ascending: true })
        .range(offset, offset + METRICS_PAGE - 1),
    );

    if (error) {
      throw dbQueryError(error);
    }

    const page = (data ?? []) as TeamMcpToolCallMetricRow[];
    rows.push(...page);
    if (page.length < METRICS_PAGE) break;
    offset += METRICS_PAGE;
    if (offset >= METRICS_CAP) truncated = true;
  }

  return { rows, truncated };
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

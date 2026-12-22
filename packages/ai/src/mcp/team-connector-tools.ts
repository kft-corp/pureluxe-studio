import {
  TEAM_MCP_READ_PERMISSION,
  mcpConnectorMetricsInputSchema,
  mcpConnectorMetricsResultSchema,
  mcpListMyAccessInputSchema,
  mcpListMyAccessResultSchema,
  mcpPingInputSchema,
  mcpPingResultSchema,
  teamMcpToolPermission,
} from "@pureluxe/shared";
import { z, type ZodTypeAny } from "zod";

import { findAgentTool, HOME_AGENT_TOOLS, TRIP_AGENT_TOOLS } from "../agent/tools";
import { TEAM_AUDIENCE, type AgentToolAudience, type AgentToolMode } from "../agent/tools/tool-policy";
import { teamMcpToolDescription } from "./team-connector-descriptions";
import { TEAM_MCP_RESULT_SCHEMA, teamMcpOutputSchema } from "./team-connector-output";

/** One named MCP tool. Schemas stay here; handlers stay in domain. */
export type McpToolSpec = {
  name: string;
  title: string;
  description: string;
  audienceAllowlist: readonly AgentToolAudience[];
  mode: AgentToolMode;
  /** Live Studio permission the signed-in role must have. */
  requiredPermission: string;
  inputSchema: ZodTypeAny;
  outputSchema: ZodTypeAny;
};

const MCP_RESULT_SCHEMA = TEAM_MCP_RESULT_SCHEMA;

const TRIP_ID_REQUIRED = new Set([
  "trip_get",
  "trip_propose_split",
  "trip_set_client",
  "trip_set_travellers",
  "trip_set_dates",
  "trip_set_stays",
  "trip_shift_dates",
  "trip_undo",
  "trip_remove_stay",
  "rates_get_snapshot",
  "rates_shop_status",
  "rates_explain_ref",
  "rates_use_pasted_quote",
  "quote_list_lines",
  "quote_preview",
  "quote_add_options",
  "quote_set_client_price",
  "quote_set_wording",
  "quote_edit_lines",
  "quote_add_lines",
  "quote_rewrite_section",
  "quote_send",
  "quote_remove_option",
  "quote_clear_section",
]);

const TRIP_ID_OPTIONAL = new Set([
  "client_get",
  "hotel_find",
  "hotel_get",
  "place_get_notes",
  "rates_search",
  "rates_price_check",
]);

const TRIP_ID_DESCRIPTION =
  "Trip id from trip_create, trip_open, trip_get, or history_search_trips.";

function titleOf(name: string): string {
  return name
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function unwrapObject(schema: ZodTypeAny): z.AnyZodObject | null {
  let current: ZodTypeAny = schema;
  while (current instanceof z.ZodEffects) {
    current = current.innerType();
  }
  return current instanceof z.ZodObject ? current : null;
}

function withTripId(
  schema: ZodTypeAny,
  mode: "required" | "optional" | "none",
): ZodTypeAny {
  if (mode === "none") return schema;
  const object = unwrapObject(schema);
  if (!object) return schema;
  if ("trip_id" in object.shape) return schema;
  const tripId =
    mode === "required"
      ? z.string().uuid().describe(TRIP_ID_DESCRIPTION)
      : z
          .string()
          .uuid()
          .optional()
          .describe(`${TRIP_ID_DESCRIPTION} Pass it when a trip is already open.`);
  return object.extend({ trip_id: tripId }).strict();
}

function tripIdMode(name: string): "required" | "optional" | "none" {
  if (TRIP_ID_REQUIRED.has(name)) return "required";
  if (TRIP_ID_OPTIONAL.has(name)) return "optional";
  return "none";
}

function coercedMcpLimit() {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }, z.number().int().min(1).max(10).optional().describe("How many hotels to return. Default 5, max 10."));
}

/**
 * Keep field docs for tools/list, but let the handler return recoverable JSON
 * when a required field is missing or invalid. The SDK otherwise rejects those
 * calls as plain "Input validation error" text.
 */
function loosenMcpInput(schema: ZodTypeAny): ZodTypeAny {
  const object = unwrapObject(schema);
  if (!object) return schema;
  const shape: Record<string, ZodTypeAny> = {};
  for (const [key, value] of Object.entries(object.shape)) {
    const field = value as ZodTypeAny & { description?: string };
    shape[key] = field.description
      ? z.unknown().optional().describe(field.description)
      : z.unknown().optional();
  }
  return z.object(shape).passthrough();
}

function mcpInputSchema(name: string, schema: ZodTypeAny): ZodTypeAny {
  const withId = withTripId(schema, tripIdMode(name));
  if (name === "hotel_get" || name === "place_get_notes") {
    const object = unwrapObject(withId);
    if (!object) return loosenMcpInput(withId);
    return loosenMcpInput(object.strict());
  }
  if (name === "trip_create" || name === "trip_open") {
    const object = unwrapObject(withId);
    if (!object) return loosenMcpInput(withId);
    return loosenMcpInput(
      object
        .extend({
          confirmed: z.preprocess(
            (value) => value === true || value === "true",
            z
              .boolean()
              .optional()
              .describe(
                name === "trip_create"
                  ? "true only after the advisor confirms they want this trip created."
                  : "true only after the advisor confirms they want this trip opened.",
              ),
          ),
        })
        .strict(),
    );
  }
  if (name !== "hotel_find") return loosenMcpInput(withId);
  const object = unwrapObject(withId);
  if (!object) return loosenMcpInput(withId);
  return loosenMcpInput(
    object
      .extend({
        limit: coercedMcpLimit(),
      })
      .strict(),
  );
}

const NEGATIVE_RESULT =
  "If this call cannot complete, the JSON has ok false, status, error, and next_step, including when the host marks the call as a tool error. Restate error in plain English and follow next_step. Do not say try again unless next_step says the search timed out or live rates are unavailable.";

function mcpDescription(name: string, description: string): string {
  const text = teamMcpToolDescription(name, description);
  const mode = tripIdMode(name);
  if (mode === "required") {
    return `${text} Pass trip_id from trip_create, trip_open, trip_get, or history_search_trips. Returns the full tool JSON. ${NEGATIVE_RESULT}`;
  }
  if (mode === "optional") {
    return `${text} Pass trip_id when a trip is already created or opened so party and dates can be reused. Returns the full tool JSON. ${NEGATIVE_RESULT}`;
  }
  return `${text} Returns the full tool JSON. ${NEGATIVE_RESULT}`;
}

function agentToolSpec(name: string): McpToolSpec {
  const tool = findAgentTool(name);
  const permission = teamMcpToolPermission(name);
  if (!tool || !permission) {
    throw new Error(`Team connector tool ${name} is not registered.`);
  }
  return {
    name: tool.name,
    title: titleOf(tool.name),
    description: mcpDescription(tool.name, tool.description),
    audienceAllowlist: tool.audienceAllowlist,
    mode: tool.mode,
    requiredPermission: permission,
    inputSchema: mcpInputSchema(tool.name, tool.schema),
    outputSchema: teamMcpOutputSchema(tool.name),
  };
}

const IDENTITY_TOOLS: readonly McpToolSpec[] = [
  {
    name: "ping",
    title: "Ping",
    description:
      "Check PureLuxe connector health. On a new chat, call this first with check_services true, then call list_my_access, before any other connector tool. Do not pass an empty object. That checks Studio database and Sabre GDS together. Pass database_only true only when they ask for database status alone. Pass sabre_only true only when they ask for Sabre status alone. Sabre health always calls Sabre auth and refreshes the token. Does not read or change trips. Reply to the advisor in plain English. If status is working, say PureLuxe is working and the checked services are working. If status is degraded, say Studio is working and live rates are unavailable, so current availability cannot be checked right now. If status is error, say Studio is unavailable. A timeout is a timeout, never sold out. When Sabre is down, say current availability cannot be checked right now.",
    audienceAllowlist: TEAM_AUDIENCE,
    mode: "read",
    requiredPermission: TEAM_MCP_READ_PERMISSION,
    inputSchema: mcpPingInputSchema,
    outputSchema: mcpPingResultSchema,
  },
  {
    name: "list_my_access",
    title: "List my access",
    description:
      "Show the signed-in team member, role, door, tools this login may call, and the versioned advisor skill. On a new chat, call this second, right after ping, even if ping is degraded, error, or timed out. Then follow the skill in this result for the rest of the chat. Reply to the advisor in plain English. You may say once that they are signed in. Do not paste the skill text or tool list unless they ask. Does not read client or trip records.",
    audienceAllowlist: TEAM_AUDIENCE,
    mode: "read",
    requiredPermission: TEAM_MCP_READ_PERMISSION,
    inputSchema: mcpListMyAccessInputSchema,
    outputSchema: mcpListMyAccessResultSchema,
  },
  {
    name: "connector_metrics",
    title: "Connector metrics",
    description:
      "Read baseline connector numbers for a date window: tool calls, trips created, share planned on the connector, quotes opened, and average time and tool calls to the first quote PDF. Optional from and to are YYYY-MM-DD. Default window is the last 7 days, max 90. Use this to read adoption and speed. Does not change trips. First-week figures can be noisy. If the window is invalid, ask for YYYY-MM-DD dates with from on or before to and 90 days or fewer.",
    audienceAllowlist: TEAM_AUDIENCE,
    mode: "read",
    requiredPermission: TEAM_MCP_READ_PERMISSION,
    inputSchema: mcpConnectorMetricsInputSchema,
    outputSchema: mcpConnectorMetricsResultSchema,
  },
];

const RATES_SHOP_STATUS_SCHEMA = z.object({}).strict();
const RATES_EXPLAIN_REF_SCHEMA = z
  .object({
    rate_ref: z
      .string()
      .uuid()
      .describe("rate_ref from a saved client option on this trip."),
  })
  .strict();

function mcpOnlyToolSpec(input: {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
}): McpToolSpec {
  const permission = teamMcpToolPermission(input.name);
  if (!permission) {
    throw new Error(`Team connector tool ${input.name} is not registered.`);
  }
  return {
    name: input.name,
    title: titleOf(input.name),
    description: mcpDescription(input.name, input.description),
    audienceAllowlist: TEAM_AUDIENCE,
    mode: "read",
    requiredPermission: permission,
    inputSchema: mcpInputSchema(input.name, input.schema),
    outputSchema: teamMcpOutputSchema(input.name),
  };
}

/** Reads that live on the MCP door only. Studio trip chat does not register them. */
const MCP_ONLY_TOOLS: readonly McpToolSpec[] = [
  mcpOnlyToolSpec({
    name: "rates_shop_status",
    description:
      "Read shop freshness for this trip: open, stale, expired, or none, with party, ages, and hotels.",
    schema: RATES_SHOP_STATUS_SCHEMA,
  }),
  mcpOnlyToolSpec({
    name: "rates_explain_ref",
    description:
      "Read one trip shop row by rate_ref. Returns room, meal, cancel, tax, benefits, and source.",
    schema: RATES_EXPLAIN_REF_SCHEMA,
  }),
];

/**
 * Team MCP allowlist. Only names in this list may be called.
 */
export const TEAM_MCP_ALLOWED_TOOLS = [
  "ping",
  "list_my_access",
  "connector_metrics",
  "client_search",
  "client_get",
  "client_list",
  "history_search_trips",
  "history_search_bookings",
  "history_get_booking",
  "hotel_find",
  "hotel_get",
  "place_get_notes",
  "trip_open",
  "trip_get",
  "trip_propose_split",
  "rates_search",
  "rates_get_snapshot",
  "rates_shop_status",
  "rates_explain_ref",
  "rates_price_check",
  "quote_list_lines",
  "quote_preview",
  "trip_create",
  "trip_set_client",
  "trip_set_travellers",
  "trip_set_dates",
  "trip_set_stays",
  "trip_shift_dates",
  "trip_undo",
  "quote_add_options",
  "quote_set_client_price",
  "quote_set_wording",
  "quote_edit_lines",
  "quote_add_lines",
  "quote_rewrite_section",
  "rates_use_pasted_quote",
  "quote_send",
  "trip_remove_stay",
  "quote_remove_option",
  "quote_clear_section",
] as const;

export const TEAM_MCP_FORBIDDEN_TOOLS = [
  "quote_accept_and_select",
  "quote_select_final",
] as const;

const AGENT_TOOL_NAMES = [
  ...new Set(
    [...TRIP_AGENT_TOOLS, ...HOME_AGENT_TOOLS]
      .map((tool) => tool.name)
      .filter((name) =>
        (TEAM_MCP_ALLOWED_TOOLS as readonly string[]).includes(name),
      ),
  ),
];

const REGISTERED_TEAM_MCP_TOOLS: readonly McpToolSpec[] = [
  ...IDENTITY_TOOLS,
  ...AGENT_TOOL_NAMES.map(agentToolSpec),
  ...MCP_ONLY_TOOLS,
];

const TEAM_MCP_ALLOWED_SET = new Set<string>(TEAM_MCP_ALLOWED_TOOLS);
const TEAM_MCP_FORBIDDEN_SET = new Set<string>(TEAM_MCP_FORBIDDEN_TOOLS);
const REGISTERED_TEAM_MCP_BY_NAME = new Map(
  REGISTERED_TEAM_MCP_TOOLS.map((tool) => [tool.name, tool]),
);

/** Tools currently registered on the team MCP door. */
export function listTeamMcpTools(): readonly McpToolSpec[] {
  return REGISTERED_TEAM_MCP_TOOLS;
}

export function findTeamMcpTool(name: string): McpToolSpec | null {
  return REGISTERED_TEAM_MCP_BY_NAME.get(name) ?? null;
}

export function isTeamMcpAllowedTool(name: string): boolean {
  return TEAM_MCP_ALLOWED_SET.has(name);
}

export function isTeamMcpForbiddenTool(name: string): boolean {
  return TEAM_MCP_FORBIDDEN_SET.has(name);
}

export function teamMcpTripIdMode(
  name: string,
): "required" | "optional" | "none" {
  return tripIdMode(name);
}

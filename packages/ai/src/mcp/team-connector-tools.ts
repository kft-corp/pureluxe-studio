import {
  TEAM_MCP_READ_PERMISSION,
  mcpListMyAccessInputSchema,
  mcpListMyAccessResultSchema,
  mcpPingInputSchema,
  mcpPingResultSchema,
} from "@pureluxe/shared";

import { TEAM_AUDIENCE, type AgentToolAudience, type AgentToolMode } from "../agent/tools/tool-policy";

/** One named MCP tool. Schemas stay here; handlers stay in domain. */
export type McpToolSpec = {
  name: string;
  title: string;
  description: string;
  audienceAllowlist: readonly AgentToolAudience[];
  mode: AgentToolMode;
  /** Live Studio permission the signed-in role must have. */
  requiredPermission: string;
  inputSchema: typeof mcpPingInputSchema | typeof mcpListMyAccessInputSchema;
  outputSchema: typeof mcpPingResultSchema | typeof mcpListMyAccessResultSchema;
};

const REGISTERED_TEAM_MCP_TOOLS: readonly McpToolSpec[] = [
  {
    name: "ping",
    title: "Ping",
    description:
      "Check that the PureLuxe team connector is reachable. Use this first after connecting. Returns a short ready message. Does not read or change trips.",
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
      "Show the signed-in team member, role, door, and tools this login may call. Use this to confirm identity after connecting. Does not read client or trip records.",
    audienceAllowlist: TEAM_AUDIENCE,
    mode: "read",
    requiredPermission: TEAM_MCP_READ_PERMISSION,
    inputSchema: mcpListMyAccessInputSchema,
    outputSchema: mcpListMyAccessResultSchema,
  },
];

/**
 * Team MCP allowlist. Only names in this list may be called.
 * Unregistered names stay denied until a handler is wired.
 */
export const TEAM_MCP_ALLOWED_TOOLS = [
  "ping",
  "list_my_access",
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

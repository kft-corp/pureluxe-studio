import { TEAM_MCP_READ_PERMISSION } from "./doors";

/** Studio grant each team MCP tool needs after connector login. */
export const TEAM_MCP_TOOL_PERMISSIONS: Record<string, string> = {
  ping: TEAM_MCP_READ_PERMISSION,
  list_my_access: TEAM_MCP_READ_PERMISSION,
  connector_metrics: TEAM_MCP_READ_PERMISSION,
  client_search: "clients.read",
  client_get: "clients.read",
  client_list: "clients.read",
  history_search_trips: "trips.read",
  history_search_bookings: "bookings.read",
  history_get_booking: "bookings.read",
  hotel_find: "knowledge.read",
  hotel_get: "knowledge.read",
  place_get_notes: "knowledge.read",
  trip_open: "trips.read",
  trip_get: "trips.read",
  trip_propose_split: "trip_builder.read",
  rates_search: "rates.search",
  rates_get_snapshot: "rates.search",
  rates_shop_status: "rates.search",
  rates_explain_ref: "rates.search",
  rates_price_check: "rates.search",
  quote_list_lines: "trip_builder.read",
  quote_preview: "trip_builder.read",
  trip_create: "trip_builder.write",
  trip_set_client: "trip_builder.write",
  trip_set_travellers: "trip_builder.write",
  trip_set_dates: "trip_builder.write",
  trip_set_stays: "trip_builder.write",
  trip_shift_dates: "trip_builder.write",
  trip_undo: "trip_builder.write",
  quote_add_options: "trip_builder.write",
  quote_set_client_price: "trip_builder.write",
  quote_set_wording: "trip_builder.write",
  quote_edit_lines: "trip_builder.write",
  quote_add_lines: "trip_builder.write",
  quote_rewrite_section: "trip_builder.write",
  rates_use_pasted_quote: "trip_builder.write",
  quote_send: "trip_builder.write",
  trip_remove_stay: "trip_builder.write",
  quote_remove_option: "trip_builder.write",
  quote_clear_section: "trip_builder.write",
};

export function teamMcpToolPermission(toolName: string): string | null {
  return TEAM_MCP_TOOL_PERMISSIONS[toolName] ?? null;
}

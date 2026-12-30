import {
  listTeamMcpToolCallsInRange,
  listTripIdsCreatedInRange,
} from "@pureluxe/db";
import {
  AppError,
  mcpConnectorMetricsResultSchema,
  mcpMessages,
  type McpConnectorMetricsInput,
  type McpConnectorMetricsResult,
} from "@pureluxe/shared";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 90;

function dayStart(isoDate: string): string {
  return `${isoDate}T00:00:00.000Z`;
}

function dayEnd(isoDate: string): string {
  return `${isoDate}T23:59:59.999Z`;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function isUtcDate(isoDate: string): boolean {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 0) - 1 &&
    date.getUTCDate() === day
  );
}

function daysBefore(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00.000Z`) - days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function windowDays(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round((total / values.length) * 100) / 100;
}

function invalidWindow(): never {
  throw new AppError({
    userMessage: mcpMessages.error.metricsWindowInvalid,
    code: "mcp.metrics_window_invalid",
    status: 400,
  });
}

function resolveWindow(input: McpConnectorMetricsInput): { from: string; to: string } {
  const to = input.to ?? todayUtc();
  const from = input.from ?? daysBefore(to, DEFAULT_WINDOW_DAYS);
  if (!isUtcDate(from) || !isUtcDate(to) || from > to) invalidWindow();
  if (windowDays(from, to) > MAX_WINDOW_DAYS) invalidWindow();
  return { from, to };
}

type TripQuoteTiming = {
  startedAt: number;
  quoteAt: number | null;
  callsToQuote: number;
};

/** Baseline connector numbers from tool_calls and trips. Noisy in the first week. */
export async function readTeamConnectorMetrics(
  input: McpConnectorMetricsInput = {},
): Promise<McpConnectorMetricsResult> {
  const window = resolveWindow(input);
  const from = dayStart(window.from);
  const to = dayEnd(window.to);

  const [callPage, tripPage] = await Promise.all([
    listTeamMcpToolCallsInRange({ from, to }),
    listTripIdsCreatedInRange({ from, to }),
  ]);

  const created = new Set(tripPage.ids);
  const connectorTripIds = new Set<string>();
  const byTrip = new Map<string, TripQuoteTiming>();

  for (const call of callPage.rows) {
    if (call.result !== "ok" || !call.trip_id) continue;
    connectorTripIds.add(call.trip_id);
    const at = Date.parse(call.created_at);
    if (!Number.isFinite(at)) continue;

    const current = byTrip.get(call.trip_id) ?? {
      startedAt: at,
      quoteAt: null,
      callsToQuote: 0,
    };
    if (at < current.startedAt) current.startedAt = at;
    if (current.quoteAt == null) {
      current.callsToQuote += 1;
      if (call.tool_name === "quote_save" || call.tool_name === "quote_preview") {
        current.quoteAt = at;
      }
    }
    byTrip.set(call.trip_id, current);
  }

  const minutes: number[] = [];
  const callsToQuote: number[] = [];
  let quotesOpened = 0;
  for (const timing of byTrip.values()) {
    if (timing.quoteAt == null) continue;
    quotesOpened += 1;
    minutes.push(Math.max(0, (timing.quoteAt - timing.startedAt) / 60_000));
    callsToQuote.push(timing.callsToQuote);
  }

  const tripsOnConnector = [...created].filter((id) => connectorTripIds.has(id)).length;
  const connectorShare =
    created.size === 0 ? null : Math.round((tripsOnConnector / created.size) * 1000) / 1000;
  const truncated = callPage.truncated || tripPage.truncated;

  return mcpConnectorMetricsResultSchema.parse({
    ok: true,
    door: "team_mcp",
    from: window.from,
    to: window.to,
    tool_calls: callPage.rows.length,
    trips_created: created.size,
    trips_on_connector: tripsOnConnector,
    connector_share: connectorShare,
    quotes_opened: quotesOpened,
    avg_minutes_to_first_quote: average(minutes),
    avg_tool_calls_to_first_quote: average(callsToQuote),
    note: truncated
      ? `${mcpMessages.success.metricsReady} ${mcpMessages.success.metricsCapped}`
      : mcpMessages.success.metricsReady,
  });
}

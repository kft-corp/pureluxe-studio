import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ZodTypeAny } from "zod";

import {
  ADVISOR_SKILL_RULES,
  ADVISOR_SKILL_VERSION,
  findAgentTool,
  redactSensitive,
  teamMcpTripIdMode,
  toTeamMcpTripRead,
  toTeamTripFacts,
  type McpToolSpec,
} from "@pureluxe/ai";
import { loadMcpTeamMemberById, type ConnectorActor } from "@pureluxe/auth";
import {
  getTeamClientBrief,
  getSavedQuoteBrief,
  getTripDetail,
  getTripPlanningStatus,
  getTripReadiness,
  listBookedQuoteRooms,
  listMyConnectorAccess,
  listOpenRateOffers,
  loadChildAgeFacts,
  pingTeamConnectorWithServices,
  readTeamConnectorMetrics,
  type TeamClientBrief,
  type TripDetail,
  type TripPlanningStatus,
} from "@pureluxe/domain";
import {
  AppError,
  mcpConnectorMetricsInputSchema,
  mcpIsHardFailure,
  mcpMessages,
  mcpNegativeResult,
  mcpPingInputSchema,
  toAppError,
  type ToolCallMode,
} from "@pureluxe/shared";

import { writeToolCallAudit } from "./audit";
import { decideTeamMcpTool, listAllowedTeamMcpTools } from "./policy";
import { assertStartGate, markStartGateTool } from "./policy/start-gate";
import { assertAdvisorRateLimit } from "./quota";
import { createTeamMcpHandlers } from "./tools/create-handlers";

export type McpCallContext = {
  actor: ConnectorActor;
  requestId: string;
};

function toolText(result: unknown): {
  content: [{ type: "text"; text: string }];
  structuredContent: Record<string, unknown>;
} {
  const structured =
    result !== null && typeof result === "object"
      ? (result as Record<string, unknown>)
      : { value: result };
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: structured,
  };
}

function toolError(message: string): {
  isError: true;
  content: [{ type: "text"; text: string }];
} {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: message }) }],
  };
}

/**
 * Recoverable miss as MCP tool error JSON. isError skips strict output schemas
 * (ping / metrics require ok: true) while Claude still reads ok/status/error/next_step.
 */
function toolNegative(result: unknown): {
  isError: true;
  content: [{ type: "text"; text: string }];
} {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(result) }],
  };
}

function recoverableToolResult(result: unknown): ReturnType<typeof mcpNegativeResult> | null {
  const row = asRecord(result);
  if (typeof row.error !== "string" || !row.error.trim() || row.ok === true) return null;
  return mcpNegativeResult({
    code: typeof row.code === "string" && row.code.trim() ? row.code : "mcp.invalid_request",
    userMessage: row.error,
    status: 400,
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function tripIdOf(input: Record<string, unknown>, result: unknown): string | null {
  if (typeof input.trip_id === "string" && input.trip_id) return input.trip_id;
  const row = asRecord(result);
  return typeof row.trip_id === "string" && row.trip_id ? row.trip_id : null;
}

function idempotencyKey(
  actorId: string,
  toolName: string,
  requestId: string,
  input: Record<string, unknown>,
  repeatable: boolean,
): string {
  if (repeatable) return `${requestId}:${toolName}`;
  return `${actorId}:${toolName}:${JSON.stringify(input)}`;
}

type LoadedTripFacts = {
  trip: TripDetail;
  facts: ReturnType<typeof toTeamTripFacts>;
  detail: ReturnType<typeof toTeamMcpTripRead>;
  planningPack: TeamClientBrief | null;
  planningStatus: TripPlanningStatus;
};

async function loadTripFacts(
  tripId: string,
  memberId: string,
): Promise<LoadedTripFacts> {
  const actor = { memberId };
  const detail = await getTripDetail(tripId, actor);
  const [readiness, childAges, openRateOffers, planningPack, planningStatus, savedQuote, bookedRooms] = await Promise.all([
    getTripReadiness(tripId, actor, detail),
    loadChildAgeFacts(detail),
    listOpenRateOffers(tripId),
    detail.client?.id
      ? getTeamClientBrief(detail.client.id, {
          onDate: detail.trip.starts_on ?? detail.stays[0]?.check_in ?? null,
          checkIn: detail.trip.starts_on ?? detail.stays[0]?.check_in ?? null,
          checkOut: detail.trip.ends_on ?? detail.stays.at(-1)?.check_out ?? null,
        })
      : Promise.resolve(null),
    getTripPlanningStatus(detail),
    getSavedQuoteBrief(detail),
    listBookedQuoteRooms(tripId),
  ]);
  const facts = toTeamTripFacts(detail, readiness, childAges, openRateOffers, planningStatus);
  return {
    trip: detail,
    facts,
    detail: toTeamMcpTripRead({
      detail,
      planningStatus,
      planningPack,
      stage: facts.stage ?? null,
      readiness: facts.readiness ?? [],
      openRateOffers,
      savedQuote,
      bookedRooms,
    }),
    planningPack,
    planningStatus,
  };
}

const RELOAD_TRIP_AFTER_READ = new Set([
  "rates_search",
  "rates_price_check",
]);

const HOST_ONLY_RATE_TOOLS = new Set([
  "rates_search",
  "rates_get_snapshot",
  "rates_shop_status",
  "rates_explain_ref",
]);

function canReuseTripFacts(toolName: string, mode: string): boolean {
  return mode === "read" && !RELOAD_TRIP_AFTER_READ.has(toolName);
}

function attachTripPayload(
  result: unknown,
  tripId: string,
  saved: LoadedTripFacts,
): Record<string, unknown> {
  const row = asRecord(result);
  return {
    ...row,
    trip_id: typeof row.trip_id === "string" && row.trip_id ? row.trip_id : tripId,
    trip: saved.detail,
    planning_pack: saved.planningPack,
  };
}

async function withSavedTrip(
  result: unknown,
  tripId: string | null,
  memberId: string,
  loaded: LoadedTripFacts | null,
  reuse: boolean,
): Promise<unknown> {
  if (!tripId) return result;
  const saved =
    reuse && loaded && loaded.facts.trip_id === tripId
      ? loaded
      : await loadTripFacts(tripId, memberId);
  return attachTripPayload(result, tripId, saved);
}

/** Stage 5 rates reads stay confirmed JSON. Trip attach is a read, not a PDF rebuild. */
function hostOnlyRateResult(toolName: string, result: unknown): unknown {
  if (!HOST_ONLY_RATE_TOOLS.has(toolName) || result === null || typeof result !== "object") {
    return result;
  }
  const row = { ...asRecord(result) };
  delete row.url;
  delete row.expires_in;
  delete row.quote_review;
  return row;
}

function teamMcpTripGetResult(
  saved: LoadedTripFacts,
): Record<string, unknown> {
  return {
    ok: true,
    ...saved.detail,
    planning_pack: saved.planningPack,
  };
}

async function runAgentTool(
  toolName: string,
  spec: McpToolSpec,
  context: McpCallContext,
  raw: unknown,
): Promise<{ result: unknown; tripId: string | null }> {
  const parsed = spec.inputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError({
      userMessage: issue
        ? `${issue.path.join(".") || "input"}: ${issue.message}`
        : mcpMessages.error.invalidRequest,
      code: "mcp.invalid_request",
      status: 400,
    });
  }

  const input = asRecord(parsed.data);
  const tripMode = teamMcpTripIdMode(toolName);
  const tripId = typeof input.trip_id === "string" ? input.trip_id : null;
  if (tripMode === "required" && !tripId) {
    throw new AppError({
      userMessage: mcpMessages.error.tripIdRequired,
      code: "mcp.trip_id_required",
      status: 400,
    });
  }

  const agentTool = findAgentTool(toolName);
  if (!agentTool || !context.actor.actorId) {
    throw new AppError({
      userMessage: mcpMessages.error.unknownTool,
      code: "mcp.tool_unregistered",
      status: 403,
    });
  }

  const confirmed = input.confirmed === true || input.confirmed === "true";
  if ((toolName === "trip_create" || toolName === "trip_open") && !confirmed) {
    throw new AppError({
      userMessage:
        toolName === "trip_create"
          ? mcpMessages.error.tripCreateConfirmRequired
          : mcpMessages.error.tripOpenConfirmRequired,
      code:
        toolName === "trip_create"
          ? "mcp.trip_create_confirm_required"
          : "mcp.trip_open_confirm_required",
      status: 400,
    });
  }

  const withoutConfirm = (({ confirmed: _confirmedFlag, ...rest }) => rest)(input);
  const agentInput =
    tripMode === "none"
      ? withoutConfirm
      : (({ trip_id: _tripId, ...rest }) => rest)(withoutConfirm);
  const parsedAgent = agentTool.schema.safeParse(agentInput);
  if (!parsedAgent.success) {
    const issue = parsedAgent.error.issues[0];
    throw new AppError({
      userMessage: issue
        ? `${issue.path.join(".") || "input"}: ${issue.message}`
        : mcpMessages.error.invalidRequest,
      code: "mcp.invalid_request",
      status: 400,
    });
  }

  const loaded =
    tripId != null ? await loadTripFacts(tripId, context.actor.actorId) : null;
  const handlers = createTeamMcpHandlers({
    memberId: context.actor.actorId,
    tripId: tripId ?? (toolName === "trip_open" && typeof agentInput.trip_id === "string"
      ? agentInput.trip_id
      : null),
    idempotencyKey: idempotencyKey(
      context.actor.actorId,
      toolName,
      context.requestId,
      input,
      agentTool.repeatable === true,
    ),
    preloadedDetail: loaded?.trip ?? null,
  });

  const result = await agentTool.run(
    parsedAgent.data,
    handlers as never,
    { id: context.requestId },
    loaded?.facts ?? null,
  );
  const savedTripId = tripIdOf(input, result);
  const reuseTrip = canReuseTripFacts(toolName, spec.mode);
  if (
    (toolName === "trip_get" || toolName === "trip_open") &&
    savedTripId &&
    context.actor.actorId &&
    typeof asRecord(result).error !== "string"
  ) {
    const saved =
      reuseTrip && loaded && loaded.facts.trip_id === savedTripId
        ? loaded
        : await loadTripFacts(savedTripId, context.actor.actorId);
    return {
      result: redactSensitive(teamMcpTripGetResult(saved)),
      tripId: savedTripId,
    };
  }
  return {
    result: redactSensitive(
      hostOnlyRateResult(
        toolName,
        await withSavedTrip(
          result,
          savedTripId,
          context.actor.actorId,
          loaded,
          reuseTrip,
        ),
      ),
    ),
    tripId: savedTripId,
  };
}

async function runMcpOnlyRead(
  toolName: string,
  spec: McpToolSpec,
  context: McpCallContext,
  raw: unknown,
): Promise<{ result: unknown; tripId: string | null }> {
  const parsed = spec.inputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError({
      userMessage: issue
        ? `${issue.path.join(".") || "input"}: ${issue.message}`
        : mcpMessages.error.invalidRequest,
      code: "mcp.invalid_request",
      status: 400,
    });
  }

  const input = asRecord(parsed.data);
  const tripMode = teamMcpTripIdMode(toolName);
  const tripId = typeof input.trip_id === "string" ? input.trip_id : null;
  if (tripMode === "required" && !tripId) {
    throw new AppError({
      userMessage: mcpMessages.error.tripIdRequired,
      code: "mcp.trip_id_required",
      status: 400,
    });
  }
  if (!context.actor.actorId) {
    throw new AppError({
      userMessage: mcpMessages.error.unknownTool,
      code: "mcp.tool_unregistered",
      status: 403,
    });
  }

  const loaded =
    tripId != null ? await loadTripFacts(tripId, context.actor.actorId) : null;
  const handlers = createTeamMcpHandlers({
    memberId: context.actor.actorId,
    tripId,
    idempotencyKey: idempotencyKey(
      context.actor.actorId,
      toolName,
      context.requestId,
      input,
      true,
    ),
    preloadedDetail: loaded?.trip ?? null,
  });

  let result: unknown;
  if (toolName === "rates_shop_status") {
    result = await handlers.getShopStatus();
  } else if (toolName === "rates_explain_ref") {
    const rateRef = typeof input.rate_ref === "string" ? input.rate_ref : "";
    result = await handlers.explainRateRef({ rateRef });
  } else {
    throw new AppError({
      userMessage: mcpMessages.error.unknownTool,
      code: "mcp.tool_unregistered",
      status: 403,
    });
  }

  const savedTripId = tripIdOf(input, result);
  const reuseTrip = canReuseTripFacts(toolName, spec.mode);
  return {
    result: redactSensitive(
      hostOnlyRateResult(
        toolName,
        await withSavedTrip(
          result,
          savedTripId,
          context.actor.actorId,
          loaded,
          reuseTrip,
        ),
      ),
    ),
    tripId: savedTripId,
  };
}

async function runTeamMcpTool(
  toolName: string,
  context: McpCallContext,
  raw: unknown,
): Promise<unknown> {
  const actorId = context.actor.actorId;
  if (!actorId) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.unauthorized",
      status: 401,
    });
  }

  let mode: ToolCallMode = "read";
  let tripId: string | null = null;
  let audited = false;

  try {
    assertAdvisorRateLimit(actorId);

    const decision = decideTeamMcpTool(context.actor, toolName);
    if (!decision.ok) {
      mode = "forbidden";
      await writeToolCallAudit({
        requestId: context.requestId,
        actor: context.actor,
        toolName,
        mode,
        result: "denied",
        errorCode: decision.code,
      });
      audited = true;
      throw new AppError({
        userMessage: decision.userMessage,
        code: decision.code,
        status: 403,
      });
    }

    mode = decision.spec.mode;
    assertStartGate(actorId, toolName);
    let result: unknown;
    if (toolName === "ping") {
      const parsed = mcpPingInputSchema.safeParse(raw ?? {});
      if (!parsed.success) {
        throw new AppError({
          userMessage:
            parsed.error.issues[0]?.message ?? mcpMessages.error.invalidRequest,
          code: "mcp.invalid_request",
          status: 400,
        });
      }
      result = await pingTeamConnectorWithServices(parsed.data);
    } else if (toolName === "list_my_access") {
      const { member } = await loadMcpTeamMemberById(actorId);
      result = listMyConnectorAccess({
        member,
        tools: listAllowedTeamMcpTools(context.actor).map((tool) => tool.name),
        skillVersion: ADVISOR_SKILL_VERSION,
        skill: ADVISOR_SKILL_RULES,
      });
    } else if (toolName === "connector_metrics") {
      const parsed = mcpConnectorMetricsInputSchema.safeParse(raw ?? {});
      if (!parsed.success) {
        throw new AppError({
          userMessage:
            parsed.error.issues[0]?.message ?? mcpMessages.error.invalidRequest,
          code: "mcp.invalid_request",
          status: 400,
        });
      }
      result = await readTeamConnectorMetrics(parsed.data);
    } else if (
      toolName === "rates_shop_status" ||
      toolName === "rates_explain_ref"
    ) {
      const ran = await runMcpOnlyRead(toolName, decision.spec, context, raw);
      result = ran.result;
      tripId = ran.tripId;
    } else {
      const ran = await runAgentTool(toolName, decision.spec, context, raw);
      result = ran.result;
      tripId = ran.tripId;
    }

    if (
      (toolName === "ping" || toolName === "list_my_access") &&
      asRecord(result).ok === true
    ) {
      markStartGateTool(actorId, toolName);
    }

    await writeToolCallAudit({
      requestId: context.requestId,
      actor: context.actor,
      toolName,
      mode,
      result: "ok",
      tripId,
    });
    return result;
  } catch (cause) {
    const error = cause instanceof AppError ? cause : toAppError(cause);
    if (!audited) {
      await writeToolCallAudit({
        requestId: context.requestId,
        actor: context.actor,
        toolName,
        mode,
        result:
          error.status === 403 || error.status === 401 || error.status === 429
            ? "denied"
            : "error",
        errorCode: error.code,
        tripId,
      });
    }
    throw error;
  }
}

/** Bind catalog tools to domain handlers. */
export function registerTeamMcpTools(
  server: McpServer,
  context: McpCallContext,
): void {
  for (const spec of listAllowedTeamMcpTools(context.actor)) {
    server.registerTool(
      spec.name,
      {
        title: spec.title,
        description: spec.description,
        inputSchema: spec.inputSchema as ZodTypeAny,
        outputSchema: spec.outputSchema as ZodTypeAny,
        annotations: {
          readOnlyHint: spec.mode === "read",
          destructiveHint: spec.mode === "delete",
        },
      },
      async (input) => {
        try {
          const result = await runTeamMcpTool(spec.name, context, input);
          const negative = recoverableToolResult(result);
          if (negative) return toolNegative(negative);
          return toolText(result);
        } catch (cause) {
          const error = cause instanceof AppError ? cause : toAppError(cause);
          if (error.status >= 500) {
            console.error(
              `@pureluxe/mcp tool ${spec.name} failed:`,
              error.cause ?? cause,
            );
          }
          if (!mcpIsHardFailure(error.status)) {
            return toolNegative(
              mcpNegativeResult({
                code: error.code,
                userMessage: error.userMessage,
                status: error.status,
              }),
            );
          }
          return toolError(error.userMessage);
        }
      },
    );
  }
}

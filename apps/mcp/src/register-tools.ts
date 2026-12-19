import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ZodTypeAny } from "zod";

import {
  ADVISOR_SKILL_RULES,
  ADVISOR_SKILL_VERSION,
  findAgentTool,
  redactSensitive,
  teamMcpTripIdMode,
  toTeamMcpTripDetail,
  toTeamTripFacts,
  type McpToolSpec,
} from "@pureluxe/ai";
import { loadMcpTeamMemberById, type ConnectorActor } from "@pureluxe/auth";
import {
  getTripDetail,
  getTripReadiness,
  listMyConnectorAccess,
  listOpenRateOffers,
  loadChildAgeFacts,
  pingTeamConnectorWithServices,
  readTeamConnectorMetrics,
  type TripDetail,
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
  detail: ReturnType<typeof toTeamMcpTripDetail>;
};

async function loadTripFacts(
  tripId: string,
  memberId: string,
): Promise<LoadedTripFacts> {
  const actor = { memberId };
  const detail = await getTripDetail(tripId, actor);
  const [readiness, childAges, openRateOffers] = await Promise.all([
    getTripReadiness(tripId, actor, detail),
    loadChildAgeFacts(detail),
    listOpenRateOffers(tripId),
  ]);
  return {
    trip: detail,
    facts: toTeamTripFacts(detail, readiness, childAges, openRateOffers),
    detail: toTeamMcpTripDetail(detail),
  };
}

const RELOAD_TRIP_AFTER_READ = new Set([
  "rates_search",
  "rates_price_check",
  "quote_preview",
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
    stage: saved.facts.stage ?? null,
    next_step: saved.facts.next_step ?? null,
    readiness: saved.facts.readiness ?? [],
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

function teamMcpTripGetResult(
  saved: LoadedTripFacts,
): Record<string, unknown> {
  return {
    ok: true,
    trip_id: saved.facts.trip_id,
    trip: saved.detail,
    stage: saved.facts.stage ?? null,
    next_step: saved.facts.next_step ?? null,
    readiness: saved.facts.readiness ?? [],
    open_rate_offers: saved.facts.open_rate_offers ?? [],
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
    throw new AppError({
      userMessage: parsed.error.issues[0]?.message ?? mcpMessages.error.invalidRequest,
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

  const agentInput =
    tripMode === "none"
      ? input
      : (({ trip_id: _tripId, ...rest }) => rest)(input);
  const parsedAgent = agentTool.schema.safeParse(agentInput);
  if (!parsedAgent.success) {
    throw new AppError({
      userMessage: parsedAgent.error.issues[0]?.message ?? mcpMessages.error.invalidRequest,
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
      await withSavedTrip(
        result,
        savedTripId,
        context.actor.actorId,
        loaded,
        reuseTrip,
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

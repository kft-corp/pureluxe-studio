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
} from "@pureluxe/domain";
import {
  AppError,
  mcpConnectorMetricsInputSchema,
  mcpMessages,
  mcpPingInputSchema,
  toAppError,
  type ToolCallMode,
} from "@pureluxe/shared";

import { writeToolCallAudit } from "./audit";
import { decideTeamMcpTool, listAllowedTeamMcpTools } from "./policy";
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

async function loadTripFacts(
  tripId: string,
  memberId: string,
) {
  const actor = { memberId };
  const detail = await getTripDetail(tripId, actor);
  const [readiness, childAges, openRateOffers] = await Promise.all([
    getTripReadiness(tripId, actor, detail),
    loadChildAgeFacts(detail),
    listOpenRateOffers(tripId),
  ]);
  return {
    facts: toTeamTripFacts(detail, readiness, childAges, openRateOffers),
    detail: toTeamMcpTripDetail(detail),
  };
}

async function withSavedTrip(
  result: unknown,
  tripId: string | null,
  memberId: string,
): Promise<unknown> {
  if (!tripId) return result;
  const saved = await loadTripFacts(tripId, memberId);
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

function teamMcpTripGetResult(
  saved: Awaited<ReturnType<typeof loadTripFacts>>,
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
  });

  const loaded =
    tripId != null ? await loadTripFacts(tripId, context.actor.actorId) : null;
  const result = await agentTool.run(
    parsedAgent.data,
    handlers as never,
    { id: context.requestId },
    loaded?.facts ?? null,
  );
  const savedTripId = tripIdOf(input, result);
  if (
    toolName === "trip_get" &&
    savedTripId &&
    context.actor.actorId &&
    typeof asRecord(result).error !== "string"
  ) {
    const saved = await loadTripFacts(savedTripId, context.actor.actorId);
    return {
      result: redactSensitive(teamMcpTripGetResult(saved)),
      tripId: savedTripId,
    };
  }
  return {
    result: redactSensitive(
      await withSavedTrip(result, savedTripId, context.actor.actorId),
    ),
    tripId: savedTripId,
  };
}

async function runTeamMcpTool(
  toolName: string,
  context: McpCallContext,
  raw: unknown,
): Promise<unknown> {
  if (!context.actor.actorId) {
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
    assertAdvisorRateLimit(context.actor.actorId);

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
      const { member } = await loadMcpTeamMemberById(context.actor.actorId);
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
          return toolText(await runTeamMcpTool(spec.name, context, input));
        } catch (cause) {
          const error = cause instanceof AppError ? cause : toAppError(cause);
          if (error.status >= 500) {
            console.error(
              `@pureluxe/mcp tool ${spec.name} failed:`,
              error.cause ?? cause,
            );
          }
          return toolError(error.userMessage);
        }
      },
    );
  }
}

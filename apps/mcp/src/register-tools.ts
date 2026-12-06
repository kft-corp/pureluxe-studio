import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { loadMcpTeamMemberById, type ConnectorActor } from "@pureluxe/auth";
import { listMyConnectorAccess, pingTeamConnector } from "@pureluxe/domain";
import {
  AppError,
  mcpMessages,
  toAppError,
  type ToolCallMode,
} from "@pureluxe/shared";

import { writeToolCallAudit } from "./audit";
import { decideTeamMcpTool, listAllowedTeamMcpTools } from "./policy";
import { assertAdvisorRateLimit } from "./quota";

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

async function runTeamMcpTool(
  toolName: string,
  context: McpCallContext,
): Promise<unknown> {
  if (!context.actor.actorId) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.unauthorized",
      status: 401,
    });
  }

  let mode: ToolCallMode = "read";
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
    const { member } = await loadMcpTeamMemberById(context.actor.actorId);
    const result =
      toolName === "ping"
        ? pingTeamConnector()
        : listMyConnectorAccess({
            member,
            tools: listAllowedTeamMcpTools(context.actor).map((tool) => tool.name),
          });

    await writeToolCallAudit({
      requestId: context.requestId,
      actor: context.actor,
      toolName,
      mode,
      result: "ok",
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
        inputSchema: spec.inputSchema,
        outputSchema: spec.outputSchema,
      },
      async () => {
        try {
          return toolText(await runTeamMcpTool(spec.name, context));
        } catch (cause) {
          const error = cause instanceof AppError ? cause : toAppError(cause);
          return toolError(error.userMessage);
        }
      },
    );
  }
}

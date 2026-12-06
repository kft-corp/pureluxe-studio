import {
  findTeamMcpTool,
  isTeamMcpAllowedTool,
  isTeamMcpForbiddenTool,
  listTeamMcpTools,
  type McpToolSpec,
} from "@pureluxe/ai";
import type { ConnectorActor } from "@pureluxe/auth";
import { canUseTeamMcp, hasPermission, mcpMessages } from "@pureluxe/shared";

export type PolicyDecision =
  | { ok: true; spec: McpToolSpec }
  | { ok: false; code: string; userMessage: string };

/** Default deny. Door team_mcp + live team_mcp.read + a registered tool the role may use. */
export function decideTeamMcpTool(
  actor: ConnectorActor,
  toolName: string,
): PolicyDecision {
  if (actor.door !== "team_mcp" || !canUseTeamMcp(actor.permissions)) {
    return {
      ok: false,
      code: "mcp.role_forbidden",
      userMessage: mcpMessages.error.forbidden,
    };
  }

  if (isTeamMcpForbiddenTool(toolName) || !isTeamMcpAllowedTool(toolName)) {
    return {
      ok: false,
      code: "mcp.tool_forbidden",
      userMessage: mcpMessages.error.unknownTool,
    };
  }

  const spec = findTeamMcpTool(toolName);
  if (!spec || !spec.audienceAllowlist.includes("team_mcp")) {
    return {
      ok: false,
      code: "mcp.tool_unregistered",
      userMessage: mcpMessages.error.unknownTool,
    };
  }

  if (!hasPermission(actor.permissions, spec.requiredPermission)) {
    return {
      ok: false,
      code: "mcp.permission_forbidden",
      userMessage: mcpMessages.error.forbidden,
    };
  }

  return { ok: true, spec };
}

/** Registered tools this login may call with its current grants. */
export function listAllowedTeamMcpTools(
  actor: ConnectorActor,
): readonly McpToolSpec[] {
  if (actor.door !== "team_mcp" || !canUseTeamMcp(actor.permissions)) {
    return [];
  }

  return listTeamMcpTools().filter(
    (spec) =>
      spec.audienceAllowlist.includes("team_mcp") &&
      hasPermission(actor.permissions, spec.requiredPermission),
  );
}

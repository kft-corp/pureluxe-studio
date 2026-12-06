import type { TeamMember } from "@pureluxe/db";
import {
  mcpListMyAccessResultSchema,
  mcpMessages,
  mcpPingResultSchema,
  type McpListMyAccessResult,
  type McpPingResult,
} from "@pureluxe/shared";

export { readTeamConnectorMetrics } from "./connector-metrics";

/** Harmless health tool for a signed-in team MCP member. */
export function pingTeamConnector(): McpPingResult {
  return mcpPingResultSchema.parse({
    ok: true,
    service: "mcp",
    door: "team_mcp",
    message: mcpMessages.success.pong,
  });
}

/** Return the signed-in member identity, tools, and the advisor skill Claude must follow. */
export function listMyConnectorAccess(input: {
  member: TeamMember;
  tools: readonly string[];
  skillVersion: string;
  skill: string;
}): McpListMyAccessResult {
  return mcpListMyAccessResultSchema.parse({
    ok: true,
    door: "team_mcp",
    memberId: input.member.id,
    name: input.member.name,
    email: input.member.email,
    role: input.member.role,
    tools: [...input.tools],
    skill_version: input.skillVersion,
    skill: input.skill,
  });
}

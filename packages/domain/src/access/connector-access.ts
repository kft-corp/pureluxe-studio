import { getServiceClient, type TeamMember } from "@pureluxe/db";
import { checkSabreHealth } from "@pureluxe/rates";
import {
  mcpListMyAccessResultSchema,
  mcpMessages,
  mcpPingResultSchema,
  type McpListMyAccessResult,
  type McpPingInput,
  type McpPingResult,
} from "@pureluxe/shared";

export { readTeamConnectorMetrics } from "./connector-metrics";

/** Harmless health tool for a signed-in team MCP member. */
export function pingTeamConnector(): McpPingResult {
  return mcpPingResultSchema.parse({
    ok: true,
    service: "mcp",
    door: "team_mcp",
    status: "ready",
    message: mcpMessages.success.pong,
  });
}

async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  latency_ms: number;
  message: string;
}> {
  const startedAt = Date.now();
  try {
    const supabase = getServiceClient();
    const { error } = await supabase
      .from("company_settings")
      .select("key")
      .limit(1);
    if (error) {
      return {
        ok: false,
        latency_ms: Date.now() - startedAt,
        message: "Studio database check failed.",
      };
    }
    return {
      ok: true,
      latency_ms: Date.now() - startedAt,
      message: "Studio database is ready.",
    };
  } catch {
    return {
      ok: false,
      latency_ms: Date.now() - startedAt,
      message: "Studio database is unreachable.",
    };
  }
}

/**
 * Health check for the team MCP connector.
 * Default: instant liveness reply.
 * With `check_services` or `check_sabre`: runs live Studio DB + Sabre GDS probes in parallel.
 */
export async function pingTeamConnectorWithServices(
  input?: McpPingInput,
): Promise<McpPingResult> {
  if (!input?.check_services && !input?.check_sabre) {
    return pingTeamConnector();
  }

  const [database, sabre] = await Promise.all([
    checkDatabaseHealth(),
    checkSabreHealth(),
  ]);

  const status: "ready" | "degraded" | "error" = !database.ok
    ? "error"
    : !sabre.ok
      ? "degraded"
      : "ready";

  const message =
    status === "ready"
      ? "Connector, Studio database, and Sabre GDS are ready."
      : status === "degraded"
        ? "Studio database is ready, but Sabre GDS is currently unavailable."
        : "Studio database check failed.";

  return mcpPingResultSchema.parse({
    ok: true,
    service: "mcp",
    door: "team_mcp",
    status,
    message,
    services: { database, sabre },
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

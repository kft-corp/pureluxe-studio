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

type DatabaseHealth = {
  ok: boolean;
  latency_ms: number;
  message: string;
};

type PingScope = "both" | "database" | "sabre";

function pingScope(input?: McpPingInput): PingScope {
  if (input?.check_services === true) return "both";
  const databaseOnly = input?.database_only === true;
  const sabreOnly = input?.sabre_only === true;
  if (databaseOnly && !sabreOnly) return "database";
  if (sabreOnly && !databaseOnly) return "sabre";
  return "both";
}

async function checkDatabaseHealth(): Promise<DatabaseHealth> {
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
        message: mcpMessages.success.pingDatabaseError,
      };
    }
    return {
      ok: true,
      latency_ms: Date.now() - startedAt,
      message: mcpMessages.success.pingDatabaseReady,
    };
  } catch {
    return {
      ok: false,
      latency_ms: Date.now() - startedAt,
      message: mcpMessages.success.pingDatabaseUnreachable,
    };
  }
}

/**
 * Health check for the team MCP connector.
 * Default: live Studio DB + Sabre GDS probes in parallel.
 * `database_only` or `sabre_only` checks that one service.
 * `check_services` means both. A ping with no flags also checks both.
 */
export async function pingTeamConnectorWithServices(
  input?: McpPingInput,
): Promise<McpPingResult> {
  const scope = pingScope(input);

  if (scope === "database") {
    const database = await checkDatabaseHealth();
    return mcpPingResultSchema.parse({
      ok: true,
      service: "mcp",
      door: "team_mcp",
      status: database.ok ? "working" : "error",
      message: database.ok
        ? mcpMessages.success.pingDatabaseReady
        : mcpMessages.success.pingDatabaseError,
      services: { database },
    });
  }

  if (scope === "sabre") {
    const sabre = await checkSabreHealth();
    return mcpPingResultSchema.parse({
      ok: true,
      service: "mcp",
      door: "team_mcp",
      status: sabre.ok ? "working" : "degraded",
      message: sabre.ok
        ? mcpMessages.success.pingSabreReady
        : sabre.message,
      services: { sabre },
    });
  }

  const [database, sabre] = await Promise.all([
    checkDatabaseHealth(),
    checkSabreHealth(),
  ]);

  const status: "working" | "degraded" | "error" = !database.ok
    ? "error"
    : !sabre.ok
      ? "degraded"
      : "working";

  const message =
    status === "working"
      ? mcpMessages.success.pingReady
      : status === "degraded"
        ? mcpMessages.success.pingDegraded
        : mcpMessages.success.pingDatabaseError;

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

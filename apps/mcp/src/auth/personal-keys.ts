import { timingSafeEqual } from "node:crypto";

import { loadMcpTeamMemberById, type ConnectorActor } from "@pureluxe/auth";

import { getMcpEnv } from "../validation";

function keysEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/** Short bridge only. Each key maps to one team member. Never a shared team key. */
export async function actorFromPersonalKey(
  presented: string,
): Promise<ConnectorActor | null> {
  const env = getMcpEnv();
  if (!env.MCP_ALLOW_PERSONAL_KEYS) {
    return null;
  }

  const match = env.MCP_PERSONAL_KEYS.find((entry) =>
    keysEqual(entry.key, presented),
  );
  if (!match) {
    return null;
  }

  const { member, permissions } = await loadMcpTeamMemberById(match.memberId);
  return {
    actorKind: "team_member",
    actorId: member.id,
    role: member.role,
    door: "team_mcp",
    permissions,
  };
}

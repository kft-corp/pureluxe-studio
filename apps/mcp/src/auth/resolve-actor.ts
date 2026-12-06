import type { IncomingMessage } from "node:http";

import { loadMcpTeamMemberById, type ConnectorActor } from "@pureluxe/auth";
import { AppError, mcpMessages } from "@pureluxe/shared";

import { verifyAccessToken } from "../oauth/tokens";
import { actorFromPersonalKey } from "./personal-keys";

function readBearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) {
    return null;
  }
  return token.trim();
}

function toConnectorActor(input: {
  memberId: string;
  role: string;
  permissions: readonly string[];
}): ConnectorActor {
  return {
    actorKind: "team_member",
    actorId: input.memberId,
    role: input.role,
    door: "team_mcp",
    permissions: input.permissions,
  };
}

/** Resolve a signed-in team member from OAuth access token or a per-person bridge key. */
export async function resolveConnectorActor(
  req: IncomingMessage,
): Promise<ConnectorActor> {
  const token = readBearer(req);
  if (!token) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.unauthorized",
      status: 401,
    });
  }

  try {
    const actor = await verifyAccessToken(token);
    if (!actor.actorId) {
      throw new AppError({
        userMessage: mcpMessages.error.unauthorized,
        code: "mcp.unauthorized",
        status: 401,
      });
    }
    const { member, permissions } = await loadMcpTeamMemberById(actor.actorId);
    return toConnectorActor({
      memberId: member.id,
      role: member.role,
      permissions,
    });
  } catch (cause) {
    const personal = await actorFromPersonalKey(token);
    if (personal) {
      return personal;
    }
    if (cause instanceof AppError) {
      throw cause;
    }
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.unauthorized",
      status: 401,
      cause,
    });
  }
}

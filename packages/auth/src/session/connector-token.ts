import type { SignedRoleSlug, ToolCallActorKind, ToolCallDoor } from "@pureluxe/shared";

/** MCP doors that will present a connector token. Studio uses the cookie session. */
export const CONNECTOR_DOORS = ["team_mcp", "client_mcp", "partner_mcp"] as const;

export type ConnectorDoor = (typeof CONNECTOR_DOORS)[number];

/**
 * Claims for a future MCP connector token.
 * Full OAuth lands in Phase 1. This type is the shared shape only.
 */
export type ConnectorTokenClaims = {
  /** Token subject: member id, client id, or partner id. */
  sub: string;
  role: SignedRoleSlug;
  door: ConnectorDoor;
  memberId?: string;
  clientId?: string;
  partnerId?: string;
  iat: number;
  exp: number;
};

/** Identity a connector call will run as after the token is checked. */
export type ConnectorActor = {
  actorKind: Exclude<ToolCallActorKind, "system" | "companion">;
  actorId: string | null;
  role: SignedRoleSlug;
  door: ConnectorDoor;
};

const CONNECTOR_DOOR_SET = new Set<string>(CONNECTOR_DOORS);

export function isConnectorDoor(door: ToolCallDoor | string): door is ConnectorDoor {
  return CONNECTOR_DOOR_SET.has(door);
}

import type { ToolCallActorKind, ToolCallDoor } from "@pureluxe/shared";

/** MCP doors that will present a connector token. Studio uses the cookie session. */
export const CONNECTOR_DOORS = ["team_mcp", "client_mcp", "partner_mcp"] as const;

export type ConnectorDoor = (typeof CONNECTOR_DOORS)[number];

/**
 * Claims for an MCP connector token.
 * Signs and verifies these in `apps/mcp`. Role is a Studio slug, not a grant.
 */
export type ConnectorTokenClaims = {
  /** Token subject: member id, client id, or partner id. */
  sub: string;
  role: string;
  door: ConnectorDoor;
  memberId?: string;
  clientId?: string;
  partnerId?: string;
  iat: number;
  exp: number;
};

/** Identity a connector call will run as after the token and live grants are checked. */
export type ConnectorActor = {
  actorKind: Exclude<ToolCallActorKind, "system" | "companion">;
  actorId: string | null;
  role: string;
  door: ConnectorDoor;
  /** Live Studio permission slugs for this role. Reloaded on every request. */
  permissions: readonly string[];
};

const CONNECTOR_DOOR_SET = new Set<string>(CONNECTOR_DOORS);

export function isConnectorDoor(door: ToolCallDoor | string): door is ConnectorDoor {
  return CONNECTOR_DOOR_SET.has(door);
}

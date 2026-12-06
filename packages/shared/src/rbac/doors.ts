/** Studio grant required to sign in to the team connector. */
export const TEAM_MCP_READ_PERMISSION = "team_mcp.read";

/** True when this role's live Studio grants include team connector login. */
export function canUseTeamMcp(permissions: readonly string[]): boolean {
  return permissions.includes(TEAM_MCP_READ_PERMISSION);
}

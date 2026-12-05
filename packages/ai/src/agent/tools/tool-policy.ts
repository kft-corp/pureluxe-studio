import type { ToolCallDoor, ToolCallMode } from "@pureluxe/shared";

/** Doors that may call a tool. Phase 1 team MCP uses the same names. */
export type AgentToolAudience = ToolCallDoor;

/** Signed mode list from roles-and-permissions.md. */
export type AgentToolMode = ToolCallMode;

/** Studio chat and team MCP. */
export const TEAM_AUDIENCE = ["studio", "team_mcp"] as const satisfies readonly AgentToolAudience[];

/** Studio only. Accept / select-final stay off team MCP. */
export const STUDIO_AUDIENCE = ["studio"] as const satisfies readonly AgentToolAudience[];

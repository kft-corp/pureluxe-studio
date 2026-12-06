import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { ADVISOR_SKILL_INSTRUCTIONS } from "@pureluxe/ai";

import {
  registerTeamMcpTools,
  type McpCallContext,
} from "../register-tools";
import { registerTeamMcpSkill } from "./register-skill";

/** One MCP server instance per request. Tools close over the signed-in advisor. */
export function createTeamMcpServer(context: McpCallContext): McpServer {
  const server = new McpServer(
    {
      name: "pureluxe-team-mcp",
      version: "0.1.0",
    },
    {
      instructions: ADVISOR_SKILL_INSTRUCTIONS,
    },
  );
  registerTeamMcpSkill(server);
  registerTeamMcpTools(server, context);
  return server;
}

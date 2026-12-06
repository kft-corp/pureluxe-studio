import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
  registerTeamMcpTools,
  type McpCallContext,
} from "../register-tools";

/** One MCP server instance per request. Tools close over the signed-in advisor. */
export function createTeamMcpServer(context: McpCallContext): McpServer {
  const server = new McpServer({
    name: "pureluxe-team-mcp",
    version: "0.1.0",
  });
  registerTeamMcpTools(server, context);
  return server;
}

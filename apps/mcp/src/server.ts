/**
 * @pureluxe/mcp — thin AI connector.
 *
 * Allowed imports: @pureluxe/ai, auth, db, domain, rates, shared.
 * Forbidden: apps/studio, Next.js, Sabre, raw SQL, copied tool schemas.
 *
 * Stage B only starts the process and answers GET /healthz.
 * Phase 1 wires MCP protocol, OAuth, allowlists, and named tools.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { loadRootEnv } from "./load-root-env";
import { getMcpEnv } from "./validation";

loadRootEnv();

const { MCP_PORT } = getMcpEnv();

function sendJson(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = req.url ?? "/";

  if (req.method === "GET" && (url === "/healthz" || url === "/healthz/")) {
    sendJson(res, 200, { ok: true, service: "mcp" });
    return;
  }

  sendJson(res, 501, {
    ok: false,
    error: "MCP protocol is not wired yet. Phase 1 fills this door.",
  });
}

const server = createServer(handleRequest);

server.on("error", (error) => {
  console.error("@pureluxe/mcp failed to start:", error);
  process.exit(1);
});

server.listen(MCP_PORT, () => {
  console.log(`@pureluxe/mcp listening on http://localhost:${MCP_PORT}`);
});

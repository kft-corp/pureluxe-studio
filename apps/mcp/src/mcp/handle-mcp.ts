import type { Request, Response } from "express";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AppError, mcpMessages, toAppError } from "@pureluxe/shared";

import { resolveConnectorActor } from "../auth";
import { sendJson } from "../http/json";
import { readRequestId } from "../http/request-id";
import { resourceMetadataUrl } from "../oauth";
import { isMcpInitializeRequest, resetStartGate } from "../policy/start-gate";
import { createTeamMcpServer } from "./create-server";

function unauthorized(res: Response): void {
  sendJson(
    res,
    401,
    {
      ok: false,
      error: mcpMessages.error.unauthorized,
      code: "mcp.unauthorized",
    },
    {
      "www-authenticate": `Bearer realm="pureluxe-mcp", resource_metadata="${resourceMetadataUrl()}"`,
    },
  );
}

/** Authenticated Streamable HTTP MCP door. Unsigned calls never reach a tool. */
export async function handleMcpRequest(
  req: Request,
  res: Response,
): Promise<void> {
  let actor;
  try {
    actor = await resolveConnectorActor(req);
  } catch (cause) {
    const error = cause instanceof AppError ? cause : toAppError(cause);
    if (error.status === 401) {
      unauthorized(res);
      return;
    }
    sendJson(res, error.status, {
      ok: false,
      error: error.userMessage,
      code: error.code,
    });
    return;
  }

  if (!actor.actorId) {
    unauthorized(res);
    return;
  }

  const requestId = readRequestId(req);
  const parsedBody = req.method === "POST" ? req.body : undefined;
  if (isMcpInitializeRequest(parsedBody)) resetStartGate(actor.actorId);

  const server = createTeamMcpServer({ actor, requestId });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } finally {
    await transport.close();
    await server.close();
  }
}

import type { ServerResponse } from "node:http";

import { AppError, toAppError } from "@pureluxe/shared";

export function sendJson(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

export function sendText(
  res: ServerResponse,
  status: number,
  body: string,
  contentType = "text/plain; charset=utf-8",
): void {
  res.writeHead(status, {
    "content-type": contentType,
    "cache-control": "no-store",
  });
  res.end(body);
}

export function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { location, "cache-control": "no-store" });
  res.end();
}

export function sendOAuthError(
  res: ServerResponse,
  status: number,
  error: string,
  description: string,
): void {
  sendJson(res, status, {
    error,
    error_description: description,
  });
}

export function sendAppError(res: ServerResponse, cause: unknown): void {
  const error = cause instanceof AppError ? cause : toAppError(cause);
  sendJson(res, error.status, {
    ok: false,
    error: error.userMessage,
    code: error.code,
  });
}

export function applyCors(res: ServerResponse): void {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader(
    "access-control-allow-headers",
    "authorization, content-type, mcp-session-id, mcp-protocol-version",
  );
  res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
}

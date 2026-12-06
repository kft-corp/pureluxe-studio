/**
 * @pureluxe/mcp — thin AI connector.
 *
 * Allowed imports: @pureluxe/ai, auth, db, domain, rates, shared.
 * Forbidden: apps/studio, Next.js, Sabre, raw SQL, copied tool schemas.
 *
 * Express HTTP door: health, advisor OAuth, allowlists, audit, and MCP tools.
 */

import {
  hostHeaderValidation,
  localhostHostValidation,
} from "@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js";
import { getGoogleOAuthEnv } from "@pureluxe/auth";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

import { AppError, mcpMessages, toAppError } from "@pureluxe/shared";

import { applyCors, sendAppError, sendJson } from "./http/json";
import { loadRootEnv } from "./load-root-env";
import { handleMcpRequest } from "./mcp/handle-mcp";
import {
  handleAuthorizationServerMetadata,
  handleAuthorize,
  handleGoogleCallback,
  handleProtectedResourceMetadata,
  handleRegister,
  handleRevoke,
  handleToken,
} from "./oauth";
import { assertOAuthRateLimit } from "./quota";
import { getMcpEnv } from "./validation";

loadRootEnv();

const env = getMcpEnv();
getGoogleOAuthEnv();

const MAX_BODY_BYTES = 1_000_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

function isLocalPublicUrl(value: string): boolean {
  const host = new URL(value).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

function publicAllowedHosts(): string[] {
  const hostname = new URL(env.MCP_PUBLIC_URL).hostname;
  return [hostname, "localhost", "127.0.0.1"];
}

function bodyErrorType(cause: unknown): string | undefined {
  if (
    cause &&
    typeof cause === "object" &&
    "type" in cause &&
    typeof cause.type === "string"
  ) {
    return cause.type;
  }
  return undefined;
}

function clientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function limitOAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    assertOAuthRateLimit(clientKey(req));
    next();
  } catch (cause) {
    next(cause);
  }
}

const local = isLocalPublicUrl(env.MCP_PUBLIC_URL);
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", local ? false : 1);

if (local) {
  app.use(localhostHostValidation());
} else {
  app.use(hostHeaderValidation(publicAllowedHosts()));
}

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  applyCors(res);
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: MAX_BODY_BYTES }));
app.use(express.urlencoded({ extended: false, limit: MAX_BODY_BYTES }));

app.get("/healthz", (_req: Request, res: Response) => {
  sendJson(res, 200, { ok: true, service: "mcp" });
});

app.get(
  [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
  ],
  (_req: Request, res: Response) => {
    handleProtectedResourceMetadata(res);
  },
);

app.get(
  [
    "/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration",
  ],
  (_req: Request, res: Response) => {
    handleAuthorizationServerMetadata(res);
  },
);

app.post("/oauth/register", limitOAuth, handleRegister);
app.get("/oauth/authorize", limitOAuth, handleAuthorize);
app.get("/oauth/google/callback", handleGoogleCallback);
app.post("/oauth/token", limitOAuth, handleToken);
app.post("/oauth/revoke", limitOAuth, handleRevoke);

app.all("/mcp", handleMcpRequest);

app.use((_req: Request, res: Response) => {
  sendJson(res, 404, {
    ok: false,
    error: mcpMessages.error.unknownTool,
    code: "mcp.not_found",
  });
});

app.use((cause: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    console.error("@pureluxe/mcp request failed after headers:", cause);
    next(cause);
    return;
  }

  const type = bodyErrorType(cause);
  if (type === "entity.too.large") {
    sendJson(res, 413, {
      ok: false,
      error: mcpMessages.error.invalidRequest,
      code: "mcp.body_too_large",
    });
    return;
  }
  if (type === "entity.parse.failed") {
    sendJson(res, 400, {
      ok: false,
      error: mcpMessages.error.invalidRequest,
      code: "mcp.body_invalid_json",
    });
    return;
  }

  sendAppError(res, cause instanceof AppError ? cause : toAppError(cause));
});

const listenHost = local ? "127.0.0.1" : "0.0.0.0";
const server = app.listen(env.MCP_PORT, listenHost, () => {
  console.log(
    `@pureluxe/mcp listening on ${env.MCP_PUBLIC_URL} (port ${env.MCP_PORT})`,
  );
});

server.on("error", (error) => {
  console.error("@pureluxe/mcp failed to start:", error);
  process.exit(1);
});

function shutdown(signal: string): void {
  console.log(`@pureluxe/mcp shutting down on ${signal}`);
  const timer = setTimeout(() => {
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  timer.unref();
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { ConnectorActor, ConnectorTokenClaims } from "@pureluxe/auth";
import { AppError, mcpMessages } from "@pureluxe/shared";

import { getMcpEnv } from "../validation";

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 14 * 24 * 60 * 60;
const CODE_TTL_SECONDS = 5 * 60;
const STATE_TTL_SECONDS = 10 * 60;

const revokedJti = new Set<string>();
const usedCodes = new Set<string>();

export type TokenKind = "access" | "refresh" | "code" | "oauth_state";

type ConnectorJwt = ConnectorTokenClaims & {
  jti: string;
  kind: TokenKind;
  clientId?: string;
  redirectUri?: string;
  codeChallenge?: string;
  googleState?: string;
};

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getMcpEnv().MCP_TOKEN_SECRET);
}

const ROLE_SLUG = /^[a-z][a-z0-9_]*$/;

function asRole(value: unknown): ConnectorTokenClaims["role"] | null {
  return typeof value === "string" && ROLE_SLUG.test(value) ? value : null;
}

type TokenClaims = Omit<ConnectorJwt, "iat" | "exp">;

async function signToken(
  claims: TokenClaims,
  ttlSeconds: number,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .setIssuer(getMcpEnv().MCP_PUBLIC_URL)
    .setAudience(getMcpEnv().MCP_RESOURCE_URL)
    .setJti(claims.jti)
    .sign(secretKey());
}

async function readToken(token: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: getMcpEnv().MCP_PUBLIC_URL,
      audience: getMcpEnv().MCP_RESOURCE_URL,
    });
    return payload;
  } catch (cause) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.token_invalid",
      status: 401,
      cause,
    });
  }
}

function requireKind(payload: JWTPayload, kind: TokenKind): void {
  if (payload.kind !== kind) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.token_kind_invalid",
      status: 401,
    });
  }
  if (typeof payload.jti === "string" && revokedJti.has(payload.jti)) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.token_revoked",
      status: 401,
    });
  }
}

export async function signAccessToken(input: {
  memberId: string;
  role: ConnectorTokenClaims["role"];
}): Promise<string> {
  return signToken(
    {
      sub: input.memberId,
      role: input.role,
      door: "team_mcp",
      memberId: input.memberId,
      kind: "access",
      jti: crypto.randomUUID(),
    },
    ACCESS_TTL_SECONDS,
  );
}

export async function signRefreshToken(input: {
  memberId: string;
  role: ConnectorTokenClaims["role"];
}): Promise<string> {
  return signToken(
    {
      sub: input.memberId,
      role: input.role,
      door: "team_mcp",
      memberId: input.memberId,
      kind: "refresh",
      jti: crypto.randomUUID(),
    },
    REFRESH_TTL_SECONDS,
  );
}

export async function signAuthorizationCode(input: {
  memberId: string;
  role: ConnectorTokenClaims["role"];
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
}): Promise<string> {
  return signToken(
    {
      sub: input.memberId,
      role: input.role,
      door: "team_mcp",
      memberId: input.memberId,
      kind: "code",
      jti: crypto.randomUUID(),
      clientId: input.clientId,
      redirectUri: input.redirectUri,
      codeChallenge: input.codeChallenge,
    },
    CODE_TTL_SECONDS,
  );
}

export async function signOAuthState(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  hostState?: string;
}): Promise<string> {
  return signToken(
    {
      sub: "oauth",
      role: "advisor",
      door: "team_mcp",
      kind: "oauth_state",
      jti: crypto.randomUUID(),
      clientId: input.clientId,
      redirectUri: input.redirectUri,
      codeChallenge: input.codeChallenge,
      googleState: input.hostState,
    },
    STATE_TTL_SECONDS,
  );
}

export async function verifyAccessToken(
  token: string,
): Promise<ConnectorActor> {
  const payload = await readToken(token);
  requireKind(payload, "access");

  const role = asRole(payload.role);
  if (
    !role ||
    payload.door !== "team_mcp" ||
    typeof payload.memberId !== "string"
  ) {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.token_claims_invalid",
      status: 401,
    });
  }

  return {
    actorKind: "team_member",
    actorId: payload.memberId,
    role,
    door: "team_mcp",
    permissions: [],
  };
}

export async function verifyRefreshToken(token: string): Promise<{
  memberId: string;
  role: ConnectorTokenClaims["role"];
}> {
  const payload = await readToken(token);
  requireKind(payload, "refresh");
  const role = asRole(payload.role);
  if (!role || typeof payload.memberId !== "string") {
    throw new AppError({
      userMessage: mcpMessages.error.unauthorized,
      code: "mcp.token_claims_invalid",
      status: 401,
    });
  }
  if (typeof payload.jti === "string") {
    revokedJti.add(payload.jti);
  }
  return { memberId: payload.memberId, role };
}

export async function consumeAuthorizationCode(token: string): Promise<{
  memberId: string;
  role: ConnectorTokenClaims["role"];
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
}> {
  const payload = await readToken(token);
  requireKind(payload, "code");
  const role = asRole(payload.role);
  if (
    !role ||
    typeof payload.memberId !== "string" ||
    typeof payload.clientId !== "string" ||
    typeof payload.redirectUri !== "string" ||
    typeof payload.codeChallenge !== "string" ||
    typeof payload.jti !== "string"
  ) {
    throw new AppError({
      userMessage: mcpMessages.error.oauthInvalid,
      code: "mcp.code_invalid",
      status: 400,
    });
  }

  if (usedCodes.has(payload.jti)) {
    throw new AppError({
      userMessage: mcpMessages.error.oauthInvalid,
      code: "mcp.code_replayed",
      status: 400,
    });
  }
  usedCodes.add(payload.jti);

  return {
    memberId: payload.memberId,
    role,
    clientId: payload.clientId,
    redirectUri: payload.redirectUri,
    codeChallenge: payload.codeChallenge,
  };
}

export async function readOAuthState(token: string): Promise<{
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  hostState?: string;
}> {
  const payload = await readToken(token);
  requireKind(payload, "oauth_state");
  if (
    typeof payload.clientId !== "string" ||
    typeof payload.redirectUri !== "string" ||
    typeof payload.codeChallenge !== "string"
  ) {
    throw new AppError({
      userMessage: mcpMessages.error.oauthInvalid,
      code: "mcp.state_invalid",
      status: 400,
    });
  }

  return {
    clientId: payload.clientId,
    redirectUri: payload.redirectUri,
    codeChallenge: payload.codeChallenge,
    hostState:
      typeof payload.googleState === "string" ? payload.googleState : undefined,
  };
}

export async function revokeToken(token: string): Promise<void> {
  try {
    const payload = await readToken(token);
    if (typeof payload.jti === "string") {
      revokedJti.add(payload.jti);
    }
  } catch {
    // Revoke is idempotent. An already-invalid token is treated as revoked.
  }
}

export const ACCESS_TOKEN_TTL_SECONDS = ACCESS_TTL_SECONDS;

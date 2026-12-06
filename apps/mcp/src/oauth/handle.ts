import type { Request, Response } from "express";

import {
  authorizeMcpTeamSignIn,
  buildGoogleAuthUrl,
  getGoogleProfileFromCode,
  loadMcpTeamMemberById,
} from "@pureluxe/auth";
import { AppError, mcpMessages, toAppError } from "@pureluxe/shared";

import { sendJson, sendOAuthError, sendRedirect, sendText } from "../http/json";
import { getMcpEnv } from "../validation";
import { clientAllowsRedirect, registerOAuthClient, resolveOAuthClient } from "./clients";
import {
  authorizationServerMetadata,
  protectedResourceMetadata,
} from "./metadata";
import { verifyPkceS256 } from "./pkce";
import { isAllowedOAuthRedirect } from "./redirects";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  consumeAuthorizationCode,
  readOAuthState,
  revokeToken,
  signAccessToken,
  signAuthorizationCode,
  signOAuthState,
  signRefreshToken,
  verifyRefreshToken,
} from "./tokens";

function queryOf(req: Request): URLSearchParams {
  const host = req.headers.host ?? "localhost";
  return new URL(req.originalUrl || req.url || "/", `http://${host}`).searchParams;
}

function oauthErrorRedirect(
  redirectUri: string,
  hostState: string | undefined,
  error: string,
): string {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  if (hostState) {
    url.searchParams.set("state", hostState);
  }
  return url.toString();
}

export function handleProtectedResourceMetadata(res: Response): void {
  sendJson(res, 200, protectedResourceMetadata());
}

export function handleAuthorizationServerMetadata(res: Response): void {
  sendJson(res, 200, authorizationServerMetadata());
}

export async function handleRegister(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const body = req.body;
    const redirectUris =
      body && typeof body === "object" && "redirect_uris" in body
        ? (body as { redirect_uris: unknown }).redirect_uris
        : undefined;

    const client = registerOAuthClient({ redirectUris });
    sendJson(res, 201, {
      client_id: client.clientId,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    });
  } catch (cause) {
    const error = cause instanceof AppError ? cause : toAppError(cause);
    sendOAuthError(
      res,
      error.status,
      "invalid_client_metadata",
      error.userMessage,
    );
  }
}

export async function handleAuthorize(
  req: Request,
  res: Response,
): Promise<void> {
  const query = queryOf(req);
  const clientId = query.get("client_id") ?? "";
  const redirectUri = query.get("redirect_uri") ?? "";
  const challenge = query.get("code_challenge") ?? "";
  const method = query.get("code_challenge_method") ?? "";
  const responseType = query.get("response_type") ?? "";
  const hostState = query.get("state") ?? undefined;

  if (
    responseType !== "code" ||
    method !== "S256" ||
    !clientId ||
    !redirectUri ||
    !challenge
  ) {
    sendText(res, 400, mcpMessages.error.oauthInvalid);
    return;
  }

  const client = resolveOAuthClient(clientId);
  if (!client || !clientAllowsRedirect(client, redirectUri)) {
    sendText(res, 400, mcpMessages.error.oauthInvalid);
    return;
  }

  const state = await signOAuthState({
    clientId,
    redirectUri,
    codeChallenge: challenge,
    hostState,
  });

  sendRedirect(
    res,
    buildGoogleAuthUrl(state, getMcpEnv().MCP_GOOGLE_REDIRECT_URI),
  );
}

export async function handleGoogleCallback(
  req: Request,
  res: Response,
): Promise<void> {
  const query = queryOf(req);
  const googleError = query.get("error");
  const code = query.get("code");
  const stateToken = query.get("state");

  if (!stateToken) {
    sendText(res, 400, mcpMessages.error.oauthInvalid);
    return;
  }

  let state;
  try {
    state = await readOAuthState(stateToken);
  } catch {
    sendText(res, 400, mcpMessages.error.oauthInvalid);
    return;
  }

  if (!isAllowedOAuthRedirect(state.redirectUri)) {
    sendText(res, 400, mcpMessages.error.oauthInvalid);
    return;
  }

  if (googleError || !code) {
    sendRedirect(
      res,
      oauthErrorRedirect(state.redirectUri, state.hostState, "access_denied"),
    );
    return;
  }

  try {
    const profile = await getGoogleProfileFromCode(
      code,
      getMcpEnv().MCP_GOOGLE_REDIRECT_URI,
    );
    const { member } = await authorizeMcpTeamSignIn(profile);
    const authCode = await signAuthorizationCode({
      memberId: member.id,
      role: member.role,
      clientId: state.clientId,
      redirectUri: state.redirectUri,
      codeChallenge: state.codeChallenge,
    });

    const next = new URL(state.redirectUri);
    next.searchParams.set("code", authCode);
    if (state.hostState) {
      next.searchParams.set("state", state.hostState);
    }
    sendRedirect(res, next.toString());
  } catch (cause) {
    const error = toAppError(cause, mcpMessages.error.oauthInvalid);
    sendRedirect(
      res,
      oauthErrorRedirect(
        state.redirectUri,
        state.hostState,
        error.status === 403 ? "access_denied" : "server_error",
      ),
    );
  }
}

export async function handleToken(
  req: Request,
  res: Response,
): Promise<void> {
  const form = jsonToForm(req.body);

  const grantType = form.get("grant_type");

  if (grantType === "refresh_token") {
    await issueFromRefresh(form, res);
    return;
  }

  if (grantType !== "authorization_code") {
    sendJson(res, 400, { error: "unsupported_grant_type" });
    return;
  }

  const code = form.get("code") ?? "";
  const verifier = form.get("code_verifier") ?? "";
  const redirectUri = form.get("redirect_uri") ?? "";
  const clientId = form.get("client_id") ?? "";

  try {
    const consumed = await consumeAuthorizationCode(code);
    if (
      consumed.clientId !== clientId ||
      consumed.redirectUri !== redirectUri ||
      !verifyPkceS256(verifier, consumed.codeChallenge)
    ) {
      throw new AppError({
        userMessage: mcpMessages.error.oauthInvalid,
        code: "mcp.code_mismatch",
        status: 400,
      });
    }

    const { member } = await loadMcpTeamMemberById(consumed.memberId);
    await sendTokenPair(res, member.id, member.role);
  } catch (cause) {
    const error = cause instanceof AppError ? cause : toAppError(cause);
    sendOAuthError(
      res,
      error.status === 401 ? 400 : error.status,
      "invalid_grant",
      error.userMessage,
    );
  }
}

async function issueFromRefresh(
  form: URLSearchParams,
  res: Response,
): Promise<void> {
  const refresh = form.get("refresh_token") ?? "";
  try {
    const claims = await verifyRefreshToken(refresh);
    const { member } = await loadMcpTeamMemberById(claims.memberId);
    await sendTokenPair(res, member.id, member.role);
  } catch (cause) {
    const error = cause instanceof AppError ? cause : toAppError(cause);
    sendOAuthError(res, 400, "invalid_grant", error.userMessage);
  }
}

async function sendTokenPair(
  res: Response,
  memberId: string,
  role: Parameters<typeof signAccessToken>[0]["role"],
): Promise<void> {
  const accessToken = await signAccessToken({ memberId, role });
  const refreshToken = await signRefreshToken({ memberId, role });
  sendJson(res, 200, {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    scope: "mcp",
  });
}

export async function handleRevoke(
  req: Request,
  res: Response,
): Promise<void> {
  const form = jsonToForm(req.body);
  const token = form.get("token");
  if (token) {
    await revokeToken(token);
  }
  sendJson(res, 200, { ok: true });
}

function jsonToForm(body: unknown): URLSearchParams {
  const form = new URLSearchParams();
  if (!body || typeof body !== "object") {
    return form;
  }
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (typeof value === "string") {
      form.set(key, value);
    }
  }
  return form;
}

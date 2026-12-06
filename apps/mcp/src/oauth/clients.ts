import { randomUUID } from "node:crypto";

import { AppError, mcpMessages } from "@pureluxe/shared";

import { isAllowedOAuthRedirect } from "./redirects";

export type RegisteredClient = {
  clientId: string;
  redirectUris: string[];
};

const clients = new Map<string, RegisteredClient>();

/** Dynamic client registration for Claude / local inspectors. */
export function registerOAuthClient(input: {
  redirectUris: unknown;
}): RegisteredClient {
  if (!Array.isArray(input.redirectUris) || input.redirectUris.length === 0) {
    throw new AppError({
      userMessage: mcpMessages.error.oauthInvalid,
      code: "mcp.client_redirect_required",
      status: 400,
    });
  }

  const redirectUris = input.redirectUris.filter(
    (uri): uri is string => typeof uri === "string" && isAllowedOAuthRedirect(uri),
  );

  if (redirectUris.length === 0) {
    throw new AppError({
      userMessage: mcpMessages.error.oauthInvalid,
      code: "mcp.client_redirect_forbidden",
      status: 400,
    });
  }

  const client: RegisteredClient = {
    clientId: randomUUID(),
    redirectUris,
  };
  clients.set(client.clientId, client);
  return client;
}

export function findOAuthClient(clientId: string): RegisteredClient | null {
  return clients.get(clientId) ?? null;
}

/**
 * Claude may send a CIMD URL as client_id. Accept a previously registered
 * client, or a well-formed HTTPS CIMD id whose redirect is checked later.
 */
export function resolveOAuthClient(clientId: string): RegisteredClient | null {
  const registered = findOAuthClient(clientId);
  if (registered) {
    return registered;
  }

  try {
    const url = new URL(clientId);
    if (url.protocol === "https:") {
      return { clientId, redirectUris: [] };
    }
  } catch {
    return null;
  }

  return null;
}

export function clientAllowsRedirect(
  client: RegisteredClient,
  redirectUri: string,
): boolean {
  if (!isAllowedOAuthRedirect(redirectUri)) {
    return false;
  }
  if (client.redirectUris.length === 0) {
    return true;
  }
  return client.redirectUris.includes(redirectUri);
}

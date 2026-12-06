import { getMcpEnv } from "../validation";

export function protectedResourceMetadata(): Record<string, unknown> {
  const env = getMcpEnv();
  return {
    resource: env.MCP_RESOURCE_URL,
    authorization_servers: [env.MCP_PUBLIC_URL],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
  };
}

export function authorizationServerMetadata(): Record<string, unknown> {
  const env = getMcpEnv();
  return {
    issuer: env.MCP_PUBLIC_URL,
    authorization_endpoint: `${env.MCP_PUBLIC_URL}/oauth/authorize`,
    token_endpoint: `${env.MCP_PUBLIC_URL}/oauth/token`,
    registration_endpoint: `${env.MCP_PUBLIC_URL}/oauth/register`,
    revocation_endpoint: `${env.MCP_PUBLIC_URL}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
    client_id_metadata_document_supported: true,
  };
}

/** Path-aware metadata URL for resource `${MCP_PUBLIC_URL}/mcp`. */
export function resourceMetadataUrl(): string {
  return `${getMcpEnv().MCP_PUBLIC_URL}/.well-known/oauth-protected-resource/mcp`;
}

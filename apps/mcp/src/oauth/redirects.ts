import { getMcpEnv } from "../validation";

const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const CHATGPT_STABLE_CALLBACK =
  "https://chatgpt.com/connector_platform_oauth_redirect";

function allowsLocalRedirects(): boolean {
  const host = new URL(getMcpEnv().MCP_PUBLIC_URL).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

/** Hosts may only send the advisor back to a known connector callback. */
export function isAllowedOAuthRedirect(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }

  if (uri === CLAUDE_CALLBACK || uri === CHATGPT_STABLE_CALLBACK) {
    return true;
  }

  if (
    parsed.protocol === "https:" &&
    parsed.hostname === "chatgpt.com" &&
    parsed.pathname.startsWith("/connector/oauth/")
  ) {
    return true;
  }

  const localHost =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  return (
    allowsLocalRedirects() &&
    localHost &&
    (parsed.protocol === "http:" || parsed.protocol === "https:")
  );
}

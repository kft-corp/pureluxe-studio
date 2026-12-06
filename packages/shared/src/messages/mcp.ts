/** MCP connector copy — safe to show advisors or return in tool results. */
export const mcpMessages = {
  success: {
    pong: "PureLuxe connector is ready.",
    signedIn: "You are signed in to the PureLuxe connector.",
  },
  error: {
    unauthorized: "Sign in to the PureLuxe connector and try again.",
    forbidden: "This login cannot use the team connector.",
    unknownTool: "That connector action is not available.",
    rateLimited: "Too many connector requests. Wait a moment and try again.",
    configInvalid: "The PureLuxe connector is not configured. Contact an admin.",
    oauthInvalid: "Connector sign-in didn't work. Please try again.",
    invalidRequest: "That connector request was not valid. Try again.",
    personalKeysDisabled:
      "Per-person connector keys are turned off. Sign in with OAuth.",
  },
} as const;

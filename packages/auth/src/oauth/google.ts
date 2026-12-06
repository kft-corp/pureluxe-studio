import { OAuth2Client } from "google-auth-library";

import { googleProfileError } from "../errors";
import { getGoogleOAuthEnv, getStudioAuthEnv } from "../validation";

export type GoogleProfile = {
  email: string;
  name: string;
};

function studioRedirectUri(): string {
  return getStudioAuthEnv().GOOGLE_REDIRECT_URI;
}

function createOAuth2Client(redirectUri?: string): OAuth2Client {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = getGoogleOAuthEnv();

  return new OAuth2Client(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    redirectUri ?? studioRedirectUri(),
  );
}

/** Build the Google consent screen URL for Studio or MCP sign-in. */
export function buildGoogleAuthUrl(
  state: string,
  redirectUri?: string,
): string {
  const { GOOGLE_CLIENT_ID } = getGoogleOAuthEnv();
  const resolvedRedirect = redirectUri ?? studioRedirectUri();
  const client = createOAuth2Client(resolvedRedirect);

  return client.generateAuthUrl({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: resolvedRedirect,
    access_type: "online",
    scope: ["openid", "email", "profile"],
    state,
    prompt: "select_account",
  });
}

/** Exchange the OAuth code for a verified Google profile. */
export async function getGoogleProfileFromCode(
  code: string,
  redirectUri?: string,
): Promise<GoogleProfile> {
  const { GOOGLE_CLIENT_ID } = getGoogleOAuthEnv();
  const client = createOAuth2Client(redirectUri);

  let tokens;
  try {
    const result = await client.getToken(code);
    tokens = result.tokens;
  } catch (cause) {
    throw googleProfileError(cause);
  }

  if (!tokens.id_token) {
    throw googleProfileError(new Error("Google response missing id_token"));
  }

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (cause) {
    throw googleProfileError(cause);
  }

  const email = payload?.email?.trim().toLowerCase();
  if (!email || !payload?.email_verified) {
    throw googleProfileError(new Error("Google account email not verified"));
  }

  return {
    email,
    name: payload.name?.trim() || email.split("@")[0] || "Team member",
  };
}

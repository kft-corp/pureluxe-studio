import { z } from "zod";

import { authConfigError } from "../errors";

/** Google OAuth client env. MCP login does not need the Studio session secret. */
export const googleOAuthEnvSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().min(1, { message: "GOOGLE_CLIENT_ID is required" }),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .min(1, { message: "GOOGLE_CLIENT_SECRET is required" }),
});

export type GoogleOAuthEnv = z.infer<typeof googleOAuthEnvSchema>;

let cachedEnv: GoogleOAuthEnv | null = null;

/** Read and validate Google OAuth env from process.env. */
export function getGoogleOAuthEnv(): GoogleOAuthEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = googleOAuthEnvSchema.safeParse({
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  });

  if (!result.success) {
    throw authConfigError(result.error);
  }

  cachedEnv = result.data;
  return cachedEnv;
}

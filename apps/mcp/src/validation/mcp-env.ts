import { AppError, mcpMessages } from "@pureluxe/shared";
import { z } from "zod";

const DEFAULT_MCP_PORT = 3010;
const DEFAULT_PUBLIC_URL = "http://localhost:3010";
const DEFAULT_RATE_LIMIT = 60;
const MIN_SECRET_LENGTH = 32;
const MIN_PERSONAL_KEY_LENGTH = 32;

const FORBIDDEN_SHARED_KEY_NAMES = [
  "MCP_API_KEY",
  "MCP_TEAM_KEY",
  "MCP_SHARED_KEY",
  "MCP_GOD_KEY",
] as const;

const personalKeySchema = z
  .object({
    memberId: z.string().uuid(),
    key: z.string().min(MIN_PERSONAL_KEY_LENGTH),
  })
  .strict();

const personalKeysSchema = z.array(personalKeySchema);

function emptyToUndefined(value: unknown): unknown {
  return value === undefined || value === "" ? undefined : value;
}

function parseBooleanFlag(value: unknown): boolean {
  if (value === undefined || value === "") {
    return false;
  }
  if (typeof value !== "string") {
    return false;
  }
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

/** MCP process env. Secrets stay in env / secret manager. */
export const mcpEnvSchema = z.object({
  MCP_PORT: z.preprocess(
    (value) =>
      value === undefined || value === "" ? DEFAULT_MCP_PORT : value,
    z.coerce.number().int().min(1).max(65535),
  ),
  MCP_PUBLIC_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default(DEFAULT_PUBLIC_URL),
  ),
  MCP_TOKEN_SECRET: z.string().min(MIN_SECRET_LENGTH),
  MCP_ALLOW_PERSONAL_KEYS: z.preprocess(parseBooleanFlag, z.boolean()),
  MCP_PERSONAL_KEYS: z.preprocess(emptyToUndefined, z.string().optional()),
  MCP_RATE_LIMIT_PER_MINUTE: z.preprocess(
    (value) =>
      value === undefined || value === "" ? DEFAULT_RATE_LIMIT : value,
    z.coerce.number().int().min(1).max(600),
  ),
});

export type McpPersonalKey = z.infer<typeof personalKeySchema>;

export type McpEnv = {
  MCP_PORT: number;
  MCP_PUBLIC_URL: string;
  MCP_TOKEN_SECRET: string;
  MCP_ALLOW_PERSONAL_KEYS: boolean;
  MCP_PERSONAL_KEYS: McpPersonalKey[];
  MCP_RATE_LIMIT_PER_MINUTE: number;
  MCP_RESOURCE_URL: string;
  MCP_GOOGLE_REDIRECT_URI: string;
};

let cachedEnv: McpEnv | null = null;

function rejectSharedGodKeys(): void {
  for (const name of FORBIDDEN_SHARED_KEY_NAMES) {
    const value = process.env[name];
    if (value && value.trim()) {
      throw new AppError({
        userMessage: mcpMessages.error.configInvalid,
        code: "mcp.shared_key_forbidden",
        status: 503,
      });
    }
  }
}

function parsePersonalKeys(
  raw: string | undefined,
  allowPersonalKeys: boolean,
): McpPersonalKey[] {
  if (!allowPersonalKeys) {
    return [];
  }

  if (!raw) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.personal_keys_missing",
      status: 503,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.personal_keys_invalid",
      status: 503,
      cause,
    });
  }

  const result = personalKeysSchema.safeParse(parsed);
  if (!result.success || result.data.length === 0) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.personal_keys_invalid",
      status: 503,
      cause: result.success ? undefined : result.error,
    });
  }

  const keys = result.data.map((entry) => ({
    memberId: entry.memberId,
    key: entry.key.trim(),
  }));

  const uniqueKeys = new Set(keys.map((entry) => entry.key));
  const uniqueMembers = new Set(keys.map((entry) => entry.memberId));
  if (uniqueKeys.size !== keys.length || uniqueMembers.size !== keys.length) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.personal_keys_not_unique",
      status: 503,
    });
  }

  return keys;
}

function trimTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function isLocalPublicUrl(value: string): boolean {
  const host = new URL(value).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

/** Read and validate MCP env from process.env. */
export function getMcpEnv(): McpEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  rejectSharedGodKeys();

  const result = mcpEnvSchema.safeParse({
    MCP_PORT: process.env.MCP_PORT,
    MCP_PUBLIC_URL: process.env.MCP_PUBLIC_URL,
    MCP_TOKEN_SECRET: process.env.MCP_TOKEN_SECRET,
    MCP_ALLOW_PERSONAL_KEYS: process.env.MCP_ALLOW_PERSONAL_KEYS,
    MCP_PERSONAL_KEYS: process.env.MCP_PERSONAL_KEYS,
    MCP_RATE_LIMIT_PER_MINUTE: process.env.MCP_RATE_LIMIT_PER_MINUTE,
  });

  if (!result.success) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.config_invalid",
      status: 503,
      cause: result.error,
    });
  }

  const publicUrl = trimTrailingSlash(result.data.MCP_PUBLIC_URL);
  if (!isLocalPublicUrl(publicUrl) && !publicUrl.startsWith("https://")) {
    throw new AppError({
      userMessage: mcpMessages.error.configInvalid,
      code: "mcp.public_url_https_required",
      status: 503,
    });
  }

  cachedEnv = {
    MCP_PORT: result.data.MCP_PORT,
    MCP_PUBLIC_URL: publicUrl,
    MCP_TOKEN_SECRET: result.data.MCP_TOKEN_SECRET,
    MCP_ALLOW_PERSONAL_KEYS: result.data.MCP_ALLOW_PERSONAL_KEYS,
    MCP_PERSONAL_KEYS: parsePersonalKeys(
      result.data.MCP_PERSONAL_KEYS,
      result.data.MCP_ALLOW_PERSONAL_KEYS,
    ),
    MCP_RATE_LIMIT_PER_MINUTE: result.data.MCP_RATE_LIMIT_PER_MINUTE,
    MCP_RESOURCE_URL: `${publicUrl}/mcp`,
    MCP_GOOGLE_REDIRECT_URI: `${publicUrl}/oauth/google/callback`,
  };

  return cachedEnv;
}

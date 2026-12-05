import { AppError, messages } from "@pureluxe/shared";
import { z } from "zod";

const DEFAULT_MCP_PORT = 3010;

/** MCP process env. Secrets and OAuth vars land in Phase 1. */
export const mcpEnvSchema = z.object({
  MCP_PORT: z.preprocess(
    (value) =>
      value === undefined || value === "" ? DEFAULT_MCP_PORT : value,
    z.coerce.number().int().min(1).max(65535),
  ),
});

export type McpEnv = z.infer<typeof mcpEnvSchema>;

let cachedEnv: McpEnv | null = null;

/** Read and validate MCP env from process.env. */
export function getMcpEnv(): McpEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = mcpEnvSchema.safeParse({
    MCP_PORT: process.env.MCP_PORT,
  });

  if (!result.success) {
    throw new AppError({
      userMessage: messages.error.somethingWentWrong,
      code: "mcp.config_invalid",
      status: 503,
      cause: result.error,
    });
  }

  cachedEnv = result.data;
  return cachedEnv;
}

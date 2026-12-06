import { z } from "zod";

/** Connector health and access tools. Empty objects stay strict so hosts cannot smuggle fields. */
export const mcpPingInputSchema = z.object({}).strict();
export const mcpListMyAccessInputSchema = z.object({}).strict();

export const mcpPingResultSchema = z
  .object({
    ok: z.literal(true),
    service: z.literal("mcp"),
    door: z.literal("team_mcp"),
    message: z.string().min(1),
  })
  .strict();

export const mcpListMyAccessResultSchema = z
  .object({
    ok: z.literal(true),
    door: z.literal("team_mcp"),
    memberId: z.string().uuid(),
    name: z.string().min(1),
    email: z.string().email(),
    role: z.string().trim().min(1).max(64),
    tools: z.array(z.string().min(1)),
  })
  .strict();

export type McpPingInput = z.infer<typeof mcpPingInputSchema>;
export type McpListMyAccessInput = z.infer<typeof mcpListMyAccessInputSchema>;
export type McpPingResult = z.infer<typeof mcpPingResultSchema>;
export type McpListMyAccessResult = z.infer<typeof mcpListMyAccessResultSchema>;

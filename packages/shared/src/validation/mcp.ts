import { z } from "zod";

/** Connector health and access tools. Empty objects stay strict so hosts cannot smuggle fields. */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export const mcpPingInputSchema = z.object({}).strict();
export const mcpListMyAccessInputSchema = z.object({}).strict();
export const mcpConnectorMetricsInputSchema = z
  .object({
    from: isoDate.optional().describe("First day of the window, YYYY-MM-DD. Default: 7 days ago."),
    to: isoDate.optional().describe("Last day of the window, YYYY-MM-DD. Default: today."),
  })
  .strict();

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
    skill_version: z.string().min(1),
    skill: z.string().min(1),
  })
  .strict();

export const mcpConnectorMetricsResultSchema = z
  .object({
    ok: z.literal(true),
    door: z.literal("team_mcp"),
    from: z.string().min(1),
    to: z.string().min(1),
    tool_calls: z.number().int().min(0),
    trips_created: z.number().int().min(0),
    trips_on_connector: z.number().int().min(0),
    connector_share: z.number().min(0).max(1).nullable(),
    quotes_opened: z.number().int().min(0),
    avg_minutes_to_first_quote: z.number().min(0).nullable(),
    avg_tool_calls_to_first_quote: z.number().min(0).nullable(),
    note: z.string().min(1),
  })
  .strict();

export type McpPingInput = z.infer<typeof mcpPingInputSchema>;
export type McpListMyAccessInput = z.infer<typeof mcpListMyAccessInputSchema>;
export type McpConnectorMetricsInput = z.infer<typeof mcpConnectorMetricsInputSchema>;
export type McpPingResult = z.infer<typeof mcpPingResultSchema>;
export type McpListMyAccessResult = z.infer<typeof mcpListMyAccessResultSchema>;
export type McpConnectorMetricsResult = z.infer<typeof mcpConnectorMetricsResultSchema>;

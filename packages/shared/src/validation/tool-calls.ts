import { z } from "zod";

export const TOOL_CALL_ACTOR_KINDS = [
  "team_member",
  "client",
  "client_assistant",
  "partner",
  "companion",
  "system",
] as const;

export const TOOL_CALL_DOORS = [
  "studio",
  "team_mcp",
  "client_mcp",
  "partner_mcp",
  "whatsapp",
] as const;

export const TOOL_CALL_MODES = [
  "read",
  "write",
  "propose",
  "delete",
  "manage",
  "forbidden",
] as const;

export const TOOL_CALL_RESULTS = ["ok", "error", "denied"] as const;

export const insertToolCallSchema = z
  .object({
    requestId: z.string().trim().min(1).max(128),
    actorKind: z.enum(TOOL_CALL_ACTOR_KINDS),
    actorId: z.string().uuid().nullable().optional(),
    actorRole: z.string().trim().min(1).max(64),
    door: z.enum(TOOL_CALL_DOORS),
    toolName: z.string().trim().min(1).max(120),
    mode: z.enum(TOOL_CALL_MODES),
    tripId: z.string().uuid().nullable().optional(),
    result: z.enum(TOOL_CALL_RESULTS),
    errorCode: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

export const listToolCallsQuerySchema = z
  .object({
    tripId: z.string().uuid().optional(),
    requestId: z.string().trim().min(1).max(128).optional(),
    actorId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export type InsertToolCallBody = z.infer<typeof insertToolCallSchema>;
export type ListToolCallsQuery = z.infer<typeof listToolCallsQuerySchema>;
export type ToolCallActorKind = (typeof TOOL_CALL_ACTOR_KINDS)[number];
export type ToolCallDoor = (typeof TOOL_CALL_DOORS)[number];
export type ToolCallMode = (typeof TOOL_CALL_MODES)[number];
export type ToolCallResult = (typeof TOOL_CALL_RESULTS)[number];

import { z } from "zod";

export const CHANGE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
] as const;

export const CHANGE_REQUEST_DOORS = [
  "studio",
  "team_mcp",
  "client_mcp",
  "partner_mcp",
  "whatsapp",
] as const;

export const changeRequestStatusSchema = z.enum(CHANGE_REQUEST_STATUSES);
export const changeRequestDoorSchema = z.enum(CHANGE_REQUEST_DOORS);

export const changeRequestIdSchema = z.string().uuid();

export const createChangeRequestSchema = z
  .object({
    tripId: z.string().uuid().nullable().optional(),
    clientId: z.string().uuid().nullable().optional(),
    requestedByRole: z.string().trim().min(1).max(64),
    requestedById: z.string().uuid().nullable().optional(),
    door: changeRequestDoorSchema,
    action: z.string().trim().min(1).max(120),
    payload: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const reviewChangeRequestSchema = z
  .object({
    status: z.enum(["approved", "rejected"]),
    reviewNote: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const listChangeRequestsQuerySchema = z
  .object({
    status: changeRequestStatusSchema.optional(),
    tripId: z.string().uuid().optional(),
    clientId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export type ChangeRequestStatusInput = z.infer<typeof changeRequestStatusSchema>;
export type CreateChangeRequestBody = z.infer<typeof createChangeRequestSchema>;
export type ReviewChangeRequestBody = z.infer<typeof reviewChangeRequestSchema>;
export type ListChangeRequestsQuery = z.infer<typeof listChangeRequestsQuerySchema>;

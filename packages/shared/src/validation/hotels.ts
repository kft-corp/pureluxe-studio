import { z } from "zod";

import { hotelMessages } from "../messages/hotels";

export const HOTEL_DIRECTORY_PAGE_SIZE = 25;

export const HOTEL_CONTRACT_STATUSES = [
  "contracted",
  "not_yet_contracted",
  "unknown",
] as const;

export type HotelContractStatus = (typeof HOTEL_CONTRACT_STATUSES)[number];

export const hotelContractStatusSchema = z.enum(HOTEL_CONTRACT_STATUSES);

export const hotelIdSchema = z
  .string()
  .uuid({ message: hotelMessages.error.notFound });

export const listHotelsQuerySchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
  active: z.enum(["any", "true", "false"]).optional().default("true"),
  linked: z.enum(["any", "yes", "no"]).optional().default("any"),
  contract_status: z
    .enum(["any", ...HOTEL_CONTRACT_STATUSES])
    .optional()
    .default("any"),
  client_ready: z.enum(["any", "true", "false"]).optional().default("any"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(HOTEL_DIRECTORY_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
export type ListHotelsQuery = z.infer<typeof listHotelsQuerySchema>;

export const updateHotelBodySchema = z
  .object({
    active: z.boolean().optional(),
    client_ready: z.boolean().optional(),
    contract_status: hotelContractStatusSchema.optional(),
  })
  .refine(
    (body) =>
      body.active !== undefined ||
      body.client_ready !== undefined ||
      body.contract_status !== undefined,
    { message: hotelMessages.error.updateEmpty },
  );
export type UpdateHotelBody = z.infer<typeof updateHotelBodySchema>;

export const linkHotelPropertyBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }),
  z.object({
    action: z.literal("link"),
    property_id: z.string().uuid({ message: hotelMessages.error.propertyNotFound }),
  }),
]);
export type LinkHotelPropertyBody = z.infer<typeof linkHotelPropertyBodySchema>;

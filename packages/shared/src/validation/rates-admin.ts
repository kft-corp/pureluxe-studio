import { z } from "zod";

import { ratesAdminMessages } from "../messages/rates-admin";

export const RATES_DIRECTORY_PAGE_SIZE = 25;

export const RATES_ADMIN_SUPPLIER_KEYS = ["sabre", "hotelbeds"] as const;
export type RatesAdminSupplierKey = (typeof RATES_ADMIN_SUPPLIER_KEYS)[number];

export const propertyIdSchema = z
  .string()
  .uuid({ message: ratesAdminMessages.error.notFound });

export const contractIdSchema = z
  .string()
  .uuid({ message: ratesAdminMessages.error.contractNotFound });

export const contractedRateIdSchema = z
  .string()
  .uuid({ message: ratesAdminMessages.error.contractedRateNotFound });

export const listRatesPropertiesQuerySchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
  active: z.enum(["any", "true", "false"]).optional().default("true"),
  preferred: z.enum(["any", "yes", "no"]).optional().default("any"),
  has_contracts: z.enum(["any", "yes", "no"]).optional().default("any"),
  has_supplier_code: z.enum(["any", "yes", "no"]).optional().default("any"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(RATES_DIRECTORY_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
export type ListRatesPropertiesQuery = z.infer<
  typeof listRatesPropertiesQuerySchema
>;

export const updatePropertyBodySchema = z
  .object({
    active: z.boolean().optional(),
    preferred_partner: z.boolean().optional(),
    live_rates_enabled: z.boolean().optional(),
    booking_notes: z.string().trim().max(4000).nullable().optional(),
  })
  .refine(
    (body) =>
      body.active !== undefined ||
      body.preferred_partner !== undefined ||
      body.live_rates_enabled !== undefined ||
      body.booking_notes !== undefined,
    { message: ratesAdminMessages.error.updateEmpty },
  );
export type UpdatePropertyBody = z.infer<typeof updatePropertyBodySchema>;

export const updateContractBodySchema = z
  .object({ active: z.boolean().optional() })
  .refine((body) => body.active !== undefined, {
    message: ratesAdminMessages.error.updateEmpty,
  });
export type UpdateContractBody = z.infer<typeof updateContractBodySchema>;

export const updateContractedRateBodySchema = z
  .object({
    active: z.boolean().optional(),
    cost_amount: z
      .number({ message: ratesAdminMessages.error.invalidCost })
      .finite({ message: ratesAdminMessages.error.invalidCost })
      .min(0, { message: ratesAdminMessages.error.invalidCost })
      .optional(),
  })
  .refine(
    (body) => body.active !== undefined || body.cost_amount !== undefined,
    { message: ratesAdminMessages.error.updateEmpty },
  );
export type UpdateContractedRateBody = z.infer<
  typeof updateContractedRateBodySchema
>;

export const upsertSupplierCodeBodySchema = z.object({
  supplier_key: z.enum(RATES_ADMIN_SUPPLIER_KEYS),
  supplier_property_code: z
    .string()
    .trim()
    .min(1, { message: ratesAdminMessages.error.codeRequired })
    .max(100),
  notes: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
});
export type UpsertSupplierCodeBody = z.infer<
  typeof upsertSupplierCodeBodySchema
>;

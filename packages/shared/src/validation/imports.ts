import { z } from "zod";

/** Atlas, Rates, or Clients workbook. */
export const IMPORT_WORKBOOK_KINDS = ["atlas_kb", "rates", "clients"] as const;
export type ImportWorkbookKind = (typeof IMPORT_WORKBOOK_KINDS)[number];

export const importWorkbookKindSchema = z.enum(IMPORT_WORKBOOK_KINDS);

/** Soft caps for Clients workbook tabs. */
export const FAMILIES_IMPORT_SOFT_LIMIT = 200;
export const CLIENTS_IMPORT_SOFT_LIMIT = 500;
export const CLIENTS_IMPORT_HARD_WARN_MULTIPLIER = 2;

/** Per-row dry-run / apply outcome. */
export const IMPORT_ROW_ACTIONS = ["create", "update", "skip", "fail"] as const;
export type ImportRowAction = (typeof IMPORT_ROW_ACTIONS)[number];

export const importRowActionSchema = z.enum(IMPORT_ROW_ACTIONS);

/**
 * Human soft limit for Atlas Hotels (§1.3). Script hard-warns at soft × 2.
 * Still runs — ops should prefer smaller drops.
 */
export const HOTELS_IMPORT_SOFT_LIMIT = 200;
export const ROOMS_IMPORT_SOFT_LIMIT = 500;
export const CONTACTS_IMPORT_SOFT_LIMIT = 1000;
/** Media / Stay_Info / other Atlas content tabs (§1.3). */
export const MEDIA_IMPORT_SOFT_LIMIT = 500;
export const STAY_INFO_IMPORT_SOFT_LIMIT = 500;
/** Hotel child tabs (Partner_Perks … Property_Reports). */
export const PARTNER_PERKS_IMPORT_SOFT_LIMIT = 500;
export const AMENITIES_IMPORT_SOFT_LIMIT = 500;
export const CONSORTIA_IMPORT_SOFT_LIMIT = 500;
export const NEARBY_POIS_IMPORT_SOFT_LIMIT = 500;
export const FEEDBACK_IMPORT_SOFT_LIMIT = 500;
export const PROPERTY_REPORTS_IMPORT_SOFT_LIMIT = 500;
/** Atlas place tabs (Cities / Airports). */
export const CITIES_IMPORT_SOFT_LIMIT = 500;
export const AIRPORTS_IMPORT_SOFT_LIMIT = 500;
/** Atlas content tabs (B3 — §1.3 other content tabs). */
export const COUNTRY_FACTS_IMPORT_SOFT_LIMIT = 500;
export const SEASON_WINDOWS_IMPORT_SOFT_LIMIT = 500;
export const VISA_RULES_IMPORT_SOFT_LIMIT = 500;
export const DESTINATION_FACTS_IMPORT_SOFT_LIMIT = 500;
export const AUDIENCE_NOTES_IMPORT_SOFT_LIMIT = 500;
export const ITINERARIES_IMPORT_SOFT_LIMIT = 500;
export const EXPERIENCES_IMPORT_SOFT_LIMIT = 500;
export const HOTELS_IMPORT_HARD_WARN_MULTIPLIER = 2;

/** Cap persisted error_log samples on import_batches. */
export const IMPORT_ERROR_LOG_CAP = 200;

export const importIssueLevelSchema = z.enum(["error", "warn"]);
export type ImportIssueLevel = z.infer<typeof importIssueLevelSchema>;

export const importRowIssueSchema = z.object({
  sheet: z.string().min(1),
  row: z.number().int().positive(),
  external_key: z.string().nullable().optional(),
  /** Excel column header(s) involved, e.g. "room_name" or "external_key, amenity_key". */
  column: z.string().nullable().optional(),
  code: z.string().min(1),
  message: z.string().min(1),
  level: importIssueLevelSchema,
});
export type ImportRowIssue = z.infer<typeof importRowIssueSchema>;

export const importPlanCountsSchema = z.object({
  total: z.number().int().nonnegative(),
  create: z.number().int().nonnegative(),
  update: z.number().int().nonnegative(),
  skip: z.number().int().nonnegative(),
  fail: z.number().int().nonnegative(),
});
export type ImportPlanCounts = z.infer<typeof importPlanCountsSchema>;

export const hotelsImportPlanRowSummarySchema = z.object({
  sheet_row: z.number().int().positive(),
  action: importRowActionSchema,
  external_key: z.string().nullable(),
  hotel_name: z.string().nullable(),
  entity_id: z.string().uuid().nullable().optional(),
  property_id: z.string().uuid().nullable().optional(),
  message: z.string().nullable().optional(),
});
export type HotelsImportPlanRowSummary = z.infer<
  typeof hotelsImportPlanRowSummarySchema
>;

export const hotelsImportPlanSummarySchema = z.object({
  workbook_kind: z.literal("atlas_kb"),
  tab_name: z.literal("Hotels"),
  counts: importPlanCountsSchema,
  rows: z.array(hotelsImportPlanRowSummarySchema),
  issues: z.array(importRowIssueSchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
});
export type HotelsImportPlanSummary = z.infer<
  typeof hotelsImportPlanSummarySchema
>;

export const ATLAS_IMPORT_TAB_NAMES = [
  "Hotels",
  "Cities",
  "Airports",
  "Country_Facts",
  "Season_Windows",
  "Visa_Rules",
  "Destination_Facts",
  "Audience_Notes",
  "Rooms",
  "Contacts",
  "Media",
  "Stay_Info",
  "Consortia",
  "Partner_Perks",
  "Amenities",
  "Nearby_POIs",
  "Property_Reports",
  "Feedback",
  "Itineraries",
  "Experiences",
] as const;
export type AtlasImportTabName = (typeof ATLAS_IMPORT_TAB_NAMES)[number];
export const atlasImportTabNameSchema = z.enum(ATLAS_IMPORT_TAB_NAMES);

/** Generic row summary shared across Atlas tabs in multi-tab preview. */
export const atlasImportPlanRowSummarySchema = z.object({
  sheet_row: z.number().int().positive(),
  action: importRowActionSchema,
  external_key: z.string().nullable(),
  label: z.string().nullable(),
  entity_id: z.string().uuid().nullable().optional(),
  message: z.string().nullable().optional(),
});
export type AtlasImportPlanRowSummary = z.infer<
  typeof atlasImportPlanRowSummarySchema
>;

export const atlasImportTabSummarySchema = z.object({
  tab_name: atlasImportTabNameSchema,
  counts: importPlanCountsSchema,
  rows: z.array(atlasImportPlanRowSummarySchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
  skipped: z.boolean(),
});
export type AtlasImportTabSummary = z.infer<typeof atlasImportTabSummarySchema>;

export const atlasImportPlanSummarySchema = z.object({
  workbook_kind: z.literal("atlas_kb"),
  tabs: z.array(atlasImportTabSummarySchema),
  counts: importPlanCountsSchema,
  issues: z.array(importRowIssueSchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
});
export type AtlasImportPlanSummary = z.infer<
  typeof atlasImportPlanSummarySchema
>;

export const ratesImportTabSummarySchema = z.object({
  tab_name: z.enum([
    "Contracts",
    "Rates",
    "Extras_And_Terms",
    "Rate_Perks",
    "Supplier_Codes",
  ]),
  counts: importPlanCountsSchema,
  rows: z.array(atlasImportPlanRowSummarySchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
  skipped: z.boolean(),
});
export type RatesImportTabSummary = z.infer<typeof ratesImportTabSummarySchema>;

export const ratesImportPlanSummarySchema = z.object({
  workbook_kind: z.literal("rates"),
  tabs: z.array(ratesImportTabSummarySchema),
  counts: importPlanCountsSchema,
  issues: z.array(importRowIssueSchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
});
export type RatesImportPlanSummary = z.infer<
  typeof ratesImportPlanSummarySchema
>;

export const CLIENTS_IMPORT_TAB_NAMES = ["Families", "Clients"] as const;
export type ClientsImportTabName = (typeof CLIENTS_IMPORT_TAB_NAMES)[number];

export const clientsImportTabSummarySchema = z.object({
  tab_name: z.enum(CLIENTS_IMPORT_TAB_NAMES),
  counts: importPlanCountsSchema,
  rows: z.array(atlasImportPlanRowSummarySchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
  skipped: z.boolean(),
});
export type ClientsImportTabSummary = z.infer<
  typeof clientsImportTabSummarySchema
>;

export const clientsImportPlanSummarySchema = z.object({
  workbook_kind: z.literal("clients"),
  tabs: z.array(clientsImportTabSummarySchema),
  counts: importPlanCountsSchema,
  issues: z.array(importRowIssueSchema),
  soft_limit_exceeded: z.boolean(),
  hard_warn_exceeded: z.boolean(),
});
export type ClientsImportPlanSummary = z.infer<
  typeof clientsImportPlanSummarySchema
>;

/** Dry-run / apply preview for any workbook kind. */
export const importPlanSummarySchema = z.discriminatedUnion("workbook_kind", [
  atlasImportPlanSummarySchema,
  ratesImportPlanSummarySchema,
  clientsImportPlanSummarySchema,
]);
export type ImportPlanSummary = z.infer<typeof importPlanSummarySchema>;

/** Create-batch body fields used by A2 routes (shared early for engine). */
export const createImportBatchBodySchema = z.object({
  source_path: z.string().trim().min(1).max(500),
  workbook_kind: importWorkbookKindSchema.optional().nullable(),
  tab_name: z.string().trim().max(80).optional().nullable(),
  started_by_id: z.string().uuid().optional().nullable(),
  meta: z.record(z.unknown()).optional(),
});
export type CreateImportBatchBody = z.infer<typeof createImportBatchBodySchema>;
export type CreateImportBatchInput = CreateImportBatchBody;

export const importBatchIdSchema = z
  .string()
  .uuid({ message: "Choose a valid import batch." });

/** Soft max for Studio multipart upload (matches storage bucket). */
export const IMPORT_WORKBOOK_MAX_BYTES = 20 * 1024 * 1024;

export const IMPORT_WORKBOOK_MIME_TYPES = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
] as const;

export const listImportBatchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});
export type ListImportBatchesQuery = z.infer<
  typeof listImportBatchesQuerySchema
>;

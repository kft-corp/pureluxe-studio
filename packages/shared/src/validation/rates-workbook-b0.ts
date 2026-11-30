/**
 * Phase B0 — Rates workbook founder rules (locked for B1+).
 *
 * Spec: docs/studio/data-management-kb-rates.md §0.2
 * Plan: docs/studio/data-management-admin-plan.md Stage B0
 *
 * B1 import must follow these joins. Do not invent alternate Excel keys.
 */

/** Rates workbook data tabs (File 2). */
export const RATES_WORKBOOK_TABS = [
  "Contracts",
  "Rates",
  "Extras_And_Terms",
  "Rate_Perks",
  "Supplier_Codes",
] as const;
export type RatesWorkbookTab = (typeof RATES_WORKBOOK_TABS)[number];

/**
 * 1) Contract link — founder Excel uses `contract_external_key` only.
 * No `atlas_external_key` / `property_name` as join keys.
 * No founder resolve via `contract_name` + `contract_valid_from`.
 */
export const RATES_CONTRACT_LINK_COLUMN = "contract_external_key" as const;

/** Columns founders must not use as contract/property join keys. */
export const RATES_FORBIDDEN_CONTRACT_JOIN_COLUMNS = [
  "atlas_external_key",
  "property_name",
  "contract_valid_from",
] as const;

/**
 * 2) Room join — Rates `room_category` must equal Atlas `Rooms.room_name`
 * (exact text). No founder `room_external_key` / `room_category_external_key`.
 */
export const RATES_ROOM_JOIN_COLUMN = "room_category" as const;
export const ATLAS_ROOM_NAME_COLUMN = "room_name" as const;

export const RATES_FORBIDDEN_ROOM_KEY_COLUMNS = [
  "room_external_key",
  "room_category_external_key",
] as const;

/**
 * 3) Supplier_Codes — hotel supplier ids only (Sabre HotelCode / Hotelbeds id).
 * Agency negotiated RatePlanCodes (PCC) live in Settings → negotiated_rate_codes.
 */
export const RATES_SUPPLIER_CODE_COLUMNS = [
  "property_external_key",
  "supplier_key",
  "supplier_property_code",
] as const;

export const RATES_SUPPLIER_KEYS = ["sabre", "hotelbeds"] as const;
export type RatesSupplierKey = (typeof RATES_SUPPLIER_KEYS)[number];

/** Soft limits for Rates tabs (aligned with kb-rates §1.3). */
export const RATES_CONTRACTS_IMPORT_SOFT_LIMIT = 100;
export const RATES_RATES_IMPORT_SOFT_LIMIT = 1000;
export const RATES_EXTRAS_IMPORT_SOFT_LIMIT = 500;
export const RATES_PERKS_IMPORT_SOFT_LIMIT = 500;
export const RATES_SUPPLIER_CODES_IMPORT_SOFT_LIMIT = 500;

import { readStampedCache } from "../../cache/stamped-cache";
import { CACHE_TTL_HOTEL_MS } from "../../cache/ttl";
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import { escapeIlike } from "../../utils/ilike";
import { isAdvisorSmokeHotel } from "../../utils/hotel-place";
import { readHotelCatalogStamp } from "../core/table-stamp";
import type {
  Property,
  PropertyContractedRate,
  PropertySabreStatus,
  PropertySupplierCode,
} from "../../schema";

import { logSabreHotelIdentity } from "./sabre-hotel-log";

const PROPERTY_COLUMNS =
  "id, name, destination, brand, chain, city, country, region, property_type, destination_profile_id, aliases, kb_country_id, kb_city_id, default_currency, min_markup_percent, contracting_entity_name, default_commission, commission_channel, commissionable, relationship_strength, booking_notes, vip_contact_notes, reservations_email, general_phone, preferred_partner, live_rates_enabled, sabre_status, sabre_checked_at, external_key, active, created_at, updated_at";

/** Active curated hotel by id. */
export async function findActivePropertyById(
  propertyId: string,
): Promise<Property | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select(PROPERTY_COLUMNS)
      .eq("id", propertyId)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as Property | null;
}

/** Property by id. Includes inactive. */
export async function findPropertyById(
  propertyId: string,
): Promise<Property | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select(PROPERTY_COLUMNS)
      .eq("id", propertyId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as Property | null;
}

/** Property by frozen Excel external_key (case-insensitive). Includes inactive. */
export async function findPropertyByExternalKey(
  externalKey: string,
): Promise<Property | null> {
  const key = externalKey.trim().toLowerCase();
  if (!key) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select(PROPERTY_COLUMNS)
      .eq("external_key", key)
      .limit(1)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as Property | null;
}

export type InsertPropertyInput = {
  name: string;
  external_key: string;
  brand?: string | null;
  city?: string | null;
  country?: string | null;
  region?: string | null;
  aliases?: string[];
  kb_country_id?: string | null;
  kb_city_id?: string | null;
  destination_profile_id?: string | null;
  preferred_partner?: boolean;
  booking_notes?: string | null;
  default_currency?: string;
  active?: boolean;
};

/** Insert thin Rate Layer property (Hotels import / Contracts create path). */
export async function insertProperty(
  input: InsertPropertyInput,
): Promise<Property> {
  const supabase = getServiceClient();
  const key = input.external_key.trim().toLowerCase();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .insert({
        name: input.name.trim(),
        external_key: key,
        brand: input.brand ?? null,
        city: input.city ?? null,
        country: input.country ?? null,
        region: input.region ?? null,
        aliases: input.aliases ?? [],
        kb_country_id: input.kb_country_id ?? null,
        kb_city_id: input.kb_city_id ?? null,
        destination_profile_id: input.destination_profile_id ?? null,
        preferred_partner: input.preferred_partner ?? false,
        booking_notes: input.booking_notes ?? null,
        default_currency: input.default_currency ?? "USD",
        active: input.active ?? true,
      })
      .select(PROPERTY_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as Property;
}

export type UpdatePropertyInput = {
  id: string;
  name?: string;
  external_key?: string | null;
  brand?: string | null;
  city?: string | null;
  country?: string | null;
  region?: string | null;
  aliases?: string[];
  kb_country_id?: string | null;
  kb_city_id?: string | null;
  destination_profile_id?: string | null;
  preferred_partner?: boolean;
  live_rates_enabled?: boolean;
  booking_notes?: string | null;
  default_currency?: string;
  default_commission?: number | null;
  active?: boolean;
};

/** Patch property fields (Hotels import property link). */
export async function updateProperty(
  input: UpdatePropertyInput,
): Promise<Property | null> {
  const { id, ...rest } = input;
  const patch: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) {
      patch[key] =
        key === "name" && typeof value === "string" ? value.trim() : value;
    }
  }

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    return findPropertyById(id);
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .update(patch)
      .eq("id", id)
      .select(PROPERTY_COLUMNS)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as Property | null;
}

/** Hotels with live rates switched off. A short list, read fresh so a change applies at once. */
export async function listPropertiesWithoutLiveRates(): Promise<
  Array<Pick<Property, "id" | "name" | "aliases">>
> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("properties").select("id, name, aliases").eq("live_rates_enabled", false),
  );
  if (error) throw dbQueryError(error);
  return (data ?? []) as Array<Pick<Property, "id" | "name" | "aliases">>;
}

/** Active properties whose name contains the text (case-insensitive). */
export async function searchActivePropertiesByName(
  name: string,
  limit = 8,
): Promise<Property[]> {
  const trimmed = name.trim();
  if (trimmed.length < 2) return [];

  const supabase = getServiceClient();
  const pattern = `%${escapeIlike(trimmed)}%`;
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select(PROPERTY_COLUMNS)
      .eq("active", true)
      .ilike("name", pattern)
      .order("name", { ascending: true })
      .limit(limit),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return ((data ?? []) as Property[]).filter(
    (row) => !isAdvisorSmokeHotel({ name: row.name, externalKey: row.external_key }),
  );
}

/** Active supplier codes for one property (Sabre, Hotelbeds, …). */
export async function listActiveSupplierCodesForProperty(
  propertyId: string,
): Promise<PropertySupplierCode[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .select("*")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("supplier_key", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as PropertySupplierCode[];
}

async function loadActiveSabreCodesForPropertyIds(
  ids: string[],
): Promise<Map<string, string>> {
  const byProperty = new Map<string, string>();
  if (ids.length === 0) return byProperty;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .select("property_id, supplier_property_code")
      .in("property_id", ids)
      .eq("supplier_key", "sabre")
      .eq("active", true),
  );

  if (error) {
    throw dbQueryError(error);
  }

  for (const row of data ?? []) {
    const propertyId =
      typeof row.property_id === "string" ? row.property_id.trim() : "";
    const code =
      typeof row.supplier_property_code === "string"
        ? row.supplier_property_code.trim()
        : "";
    if (!propertyId || !code || byProperty.has(propertyId)) continue;
    byProperty.set(propertyId, code);
  }

  return byProperty;
}

/**
 * Active Sabre hotel codes for many properties (open-GDS dedupe vs mapped).
 * One query — never invents codes.
 */
export async function listActiveSabreCodesForPropertyIds(
  propertyIds: string[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      propertyIds.map((id) => id.trim()).filter((id) => id.length > 0),
    ),
  ].sort();
  if (ids.length === 0) return new Map();
  return readStampedCache({
    key: `sabre-codes:${ids.join(",")}`,
    stamp: readHotelCatalogStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => loadActiveSabreCodesForPropertyIds(ids),
  });
}

export type FindContractedRateInput = {
  property_id: string;
  check_in: string;
  check_out: string;
  contract_id?: string | null;
};

/** YYYY-MM-DD minus one calendar day (UTC date parts). */
function previousCalendarDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function sortContractedRates(
  rows: PropertyContractedRate[],
): PropertyContractedRate[] {
  return rows.sort((a, b) => {
    const byOrder = (a.sort_order ?? 0) - (b.sort_order ?? 0);
    if (byOrder !== 0) return byOrder;
    return (a.room_category ?? "").localeCompare(b.room_category ?? "");
  });
}

async function loadActiveContractedRates(
  propertyId: string,
  contractId?: string | null,
): Promise<PropertyContractedRate[]> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_contracted_rates")
    .select("*")
    .eq("property_id", propertyId)
    .eq("active", true);

  if (contractId) {
    query = query.eq("contract_id", contractId);
  }

  const { data, error } = await runSupabaseQuery(() => query);

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as PropertyContractedRate[];
}

/** All active contracted rates for one hotel, any dates. */
export async function listActiveContractedRatesForProperty(
  propertyId: string,
): Promise<PropertyContractedRate[]> {
  return sortContractedRates(await loadActiveContractedRates(propertyId));
}

/**
 * Active contracted rates whose date band covers the whole stay
 * ([check_in, check_out) nights). Ordered by sort_order, then room name.
 */
export async function listActiveContractedRatesForStay(
  input: FindContractedRateInput,
): Promise<PropertyContractedRate[]> {
  const lastNight = previousCalendarDay(input.check_out);
  const covering = (
    await loadActiveContractedRates(input.property_id, input.contract_id)
  ).filter((row) => {
    const fromOk = row.valid_from == null || row.valid_from <= input.check_in;
    const toOk = row.valid_to == null || row.valid_to >= lastNight;
    return fromOk && toOk;
  });

  return sortContractedRates(covering);
}

/**
 * Active contracted rates that overlap any night of the stay (R1 night-by-night).
 * A December trip that crosses two seasons returns both season rows.
 */
export async function listActiveContractedRatesOverlappingStay(
  input: FindContractedRateInput,
): Promise<PropertyContractedRate[]> {
  const lastNight = previousCalendarDay(input.check_out);
  const overlapping = (
    await loadActiveContractedRates(input.property_id, input.contract_id)
  ).filter((row) => {
    const fromOk = row.valid_from == null || row.valid_from <= lastNight;
    const toOk = row.valid_to == null || row.valid_to >= input.check_in;
    return fromOk && toOk;
  });

  return sortContractedRates(overlapping);
}

export type PropertyWithSupplierCodes = {
  property: Property;
  supplier_codes: PropertySupplierCode[];
};

export async function findActivePropertyWithSupplierCodes(
  propertyId: string,
): Promise<PropertyWithSupplierCodes | null> {
  const property = await findActivePropertyById(propertyId);
  if (!property) return null;

  const supplier_codes = await listActiveSupplierCodesForProperty(propertyId);
  return { property, supplier_codes };
}

export type SaveAutoDiscoveredSabreHotelInput = {
  hotelCode: string;
  hotelName: string;
  destination: string;
  currency?: string | null;
};

/**
 * Idempotently persist a Sabre-discovered hotel after a clear match + live ok rate shop.
 * Delegates to logSabreHotelIdentity so code-first reuse, contracted protection,
 * and Atlas linking stay in one write path.
 */
export async function saveAutoDiscoveredSabreHotel(
  input: SaveAutoDiscoveredSabreHotelInput,
): Promise<{ propertyId: string; created: boolean } | null> {
  const logged = await logSabreHotelIdentity({
    outcome: "mapped",
    hotelCode: input.hotelCode,
    hotelName: input.hotelName,
    destination: input.destination,
    currency: input.currency,
    source: "rates_search",
  });
  if (!logged?.propertyId) return null;
  return { propertyId: logged.propertyId, created: logged.created };
}

async function loadPropertySabreStatuses(
  unique: string[],
): Promise<Map<string, PropertySabreStatus>> {
  const out = new Map<string, PropertySabreStatus>();
  if (unique.length === 0) return out;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select("id, sabre_status")
      .in("id", unique),
  );

  if (error || !data) return out;

  for (const row of data as Array<{ id: string; sabre_status?: string | null }>) {
    if (
      row.sabre_status === "mapped" ||
      row.sabre_status === "not_on_sabre" ||
      row.sabre_status === "unchecked"
    ) {
      out.set(row.id, row.sabre_status);
    }
  }
  return out;
}

/**
 * Batch lookup of sabre_status for a list of property IDs.
 * Returns an empty map on empty input or if migration 047 is not applied yet.
 */
export async function listPropertySabreStatuses(
  propertyIds: string[],
): Promise<Map<string, PropertySabreStatus>> {
  const unique = [...new Set(propertyIds.map((id) => id.trim()).filter(Boolean))].sort();
  if (unique.length === 0) return new Map();
  return readStampedCache({
    key: `sabre-status:${unique.join(",")}`,
    stamp: readHotelCatalogStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => loadPropertySabreStatuses(unique),
  });
}

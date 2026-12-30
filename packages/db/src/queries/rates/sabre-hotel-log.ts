/**
 * Idempotent Sabre hotel identity log.
 *
 * Canonical hotel stays properties.id. Sabre code is the supplier identity.
 * Contracted / preferred / Excel rows stay read-only for commercial fields.
 * Never invent a Sabre code. A stored short SabreHotelCode may be upgraded
 * to the long HotelCode for the same property.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbEntity, Property, PropertySupplierCode } from "../../schema";
import { escapeIlike } from "../../utils/ilike";
import { shopCityFromStay } from "../../utils/hotel-place";

import {
  findActiveKbCitiesByName,
  findActiveKbCountryById,
  findCurrencyForDestination,
} from "../kb/places";
import {
  findActiveKbEntityByExternalId,
  findActiveKbEntityByIdentity,
  findActiveKbEntityByPropertyId,
  insertKbEntity,
  updateKbEntity,
} from "../kb/entities";
import { findKbHotelDetails, upsertKbHotelDetails } from "../kb/entity-details";

import { listActivePropertyContractsForProperty } from "./contracts";

const PROPERTY_COLUMNS =
  "id, name, destination, brand, chain, city, country, region, property_type, destination_profile_id, aliases, kb_country_id, kb_city_id, default_currency, min_markup_percent, contracting_entity_name, default_commission, commission_channel, commissionable, relationship_strength, booking_notes, vip_contact_notes, reservations_email, general_phone, preferred_partner, live_rates_enabled, sabre_status, sabre_checked_at, external_key, active, created_at, updated_at";

const NAME_FILLER = new Set([
  "the",
  "hotel",
  "hotels",
  "resort",
  "resorts",
  "at",
  "in",
  "by",
  "of",
  "and",
]);

export type LogSabreHotelMappedInput = {
  outcome: "mapped";
  hotelCode: string;
  hotelName: string;
  destination: string;
  city?: string | null;
  country?: string | null;
  chain?: string | null;
  currency?: string | null;
  source?: "hotel_find" | "rates_search";
};

export type LogSabreHotelMissInput = {
  outcome: "not_on_sabre";
  hotelName: string;
  destination: string;
  city?: string | null;
  country?: string | null;
};

export type LogSabreHotelIdentityInput =
  | LogSabreHotelMappedInput
  | LogSabreHotelMissInput;

export type LogSabreHotelIdentityResult = {
  propertyId: string | null;
  kbEntityId: string | null;
  created: boolean;
  reused: boolean;
  conflict: boolean;
};

type PlaceFacts = {
  kbCityId: string | null;
  kbCountryId: string | null;
  cityName: string | null;
  countryName: string | null;
  currency: string;
};

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function significantTokens(value: string): string[] {
  return normalizeName(value)
    .split(" ")
    .filter((token) => token.length > 0 && !NAME_FILLER.has(token));
}

/** Same stay label, allowing filler words / dashes. */
function namesLooselyMatch(left: string, right: string): boolean {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;

  const tokensA = significantTokens(left);
  const tokensB = significantTokens(right);
  if (tokensA.length < 2 || tokensB.length < 2) return false;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const aInB = tokensA.every((token) => setB.has(token));
  const bInA = tokensB.every((token) => setA.has(token));
  return aInB || bInA;
}

function cityNeedle(destination: string, city?: string | null): string {
  const named = shopCityFromStay(city) || city?.trim() || "";
  if (named.length >= 2) return named;
  const shop = shopCityFromStay(destination) || destination.trim();
  return shop.split(",")[0]?.trim() || shop;
}

function destinationMatches(
  fields: {
    name?: string | null;
    city?: string | null;
    destination?: string | null;
    country?: string | null;
    kbCityId?: string | null;
  },
  destination: string,
  cityName: string | null,
  kbCityId: string | null,
): boolean {
  if (kbCityId && fields.kbCityId) return fields.kbCityId === kbCityId;

  const needle = normalizeName(cityNeedle(destination, cityName));
  if (needle.length < 2) return true;

  const haystack = normalizeName(
    [fields.city, fields.destination, fields.country, fields.name]
      .filter(Boolean)
      .join(" "),
  );
  if (!haystack) return false;
  return haystack.includes(needle) || needle.includes(normalizeName(fields.city ?? ""));
}

function propertyNameMatches(property: Property, hotelName: string): boolean {
  if (namesLooselyMatch(property.name, hotelName)) return true;
  return (property.aliases ?? []).some((alias) => namesLooselyMatch(alias, hotelName));
}

function kbNameMatches(entity: KbEntity, hotelName: string): boolean {
  if (namesLooselyMatch(entity.name, hotelName)) return true;
  return (entity.aliases ?? []).some((alias) => namesLooselyMatch(alias, hotelName));
}

function sabreIdFromEntity(entity: KbEntity): string | null {
  const ids = entity.external_ids ?? {};
  for (const key of ["sabre_hotel_id", "sabre_hotel_code", "sabre_code"]) {
    const value = ids[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function isUniqueViolation(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const rec = cause as {
    code?: string;
    message?: string;
    cause?: unknown;
  };
  if (rec.code === "23505") return true;
  const message = rec.message ?? "";
  if (/duplicate key|unique constraint|23505/i.test(message)) return true;
  return rec.cause ? isUniqueViolation(rec.cause) : false;
}

function searchToken(hotelName: string): string {
  const tokens = significantTokens(hotelName).filter((token) => token.length >= 3);
  return tokens[0] ?? hotelName.trim();
}

async function resolvePlaceFacts(input: {
  destination: string;
  city?: string | null;
  country?: string | null;
  currency?: string | null;
}): Promise<PlaceFacts> {
  const destination = shopCityFromStay(input.destination) || input.destination.trim();
  const cityCandidate = cityNeedle(destination, input.city);
  let kbCityId: string | null = null;
  let kbCountryId: string | null = null;
  let cityName: string | null = cityCandidate || destination || null;
  let countryName: string | null = input.country?.trim() || null;
  let countryCurrency: string | null = null;

  if (cityCandidate.length >= 2) {
    const cities = await findActiveKbCitiesByName(cityCandidate, 8);
    const cityRow = cities[0] ?? null;
    if (cityRow) {
      kbCityId = cityRow.id;
      cityName = cityRow.name;
      kbCountryId = cityRow.country_id;
      const country = await findActiveKbCountryById(cityRow.country_id);
      if (country) {
        countryName = countryName ?? country.name;
        const code = country.currency_code?.trim().toUpperCase() ?? "";
        if (/^[A-Z]{3}$/.test(code)) countryCurrency = code;
      }
    }
  }

  const destCurrency = await findCurrencyForDestination(destination);
  const inputCurrency =
    input.currency && /^[A-Za-z]{3}$/.test(input.currency.trim())
      ? input.currency.trim().toUpperCase()
      : null;

  return {
    kbCityId,
    kbCountryId,
    cityName,
    countryName,
    currency: countryCurrency ?? destCurrency ?? inputCurrency ?? "USD",
  };
}

async function findPropertyById(propertyId: string): Promise<Property | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select(PROPERTY_COLUMNS)
      .eq("id", propertyId)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return (data as Property | null) ?? null;
}

async function searchActivePropertiesByName(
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
  if (error) throw dbQueryError(error);
  return (data ?? []) as Property[];
}

/** Active property mapped to this Sabre hotel code, if one exists. */
export async function findActivePropertyIdBySabreCode(
  hotelCode: string,
): Promise<string | null> {
  const found = await findActiveSabreCodeByValue(hotelCode);
  return found?.propertyId ?? null;
}

async function findActiveSabreCodeByValue(
  hotelCode: string,
): Promise<{ propertyId: string; row: PropertySupplierCode } | null> {
  const code = hotelCode.trim();
  if (!code) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .select("*")
      .eq("supplier_key", "sabre")
      .eq("active", true)
      .ilike("supplier_property_code", escapeIlike(code))
      .limit(2),
  );
  if (error) throw dbQueryError(error);

  const rows = (data ?? []) as PropertySupplierCode[];
  const row = rows[0];
  if (!row?.property_id) return null;
  return { propertyId: row.property_id, row };
}

async function findActiveSabreCodeForProperty(
  propertyId: string,
): Promise<PropertySupplierCode | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .select("*")
      .eq("property_id", propertyId)
      .eq("supplier_key", "sabre")
      .eq("active", true)
      .limit(1)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return (data as PropertySupplierCode | null) ?? null;
}

async function isProtectedProperty(property: Property): Promise<boolean> {
  if (property.preferred_partner) return true;
  if (property.external_key) return true;
  if (property.contracting_entity_name) return true;
  if (property.min_markup_percent != null) return true;
  const contracts = await listActivePropertyContractsForProperty(property.id);
  return contracts.length > 0;
}

function isProtectedKb(entity: KbEntity): boolean {
  return (
    entity.kb_tier === "kb_verified" ||
    entity.contract_status === "contracted" ||
    entity.client_ready ||
    Boolean(entity.advisor_take) ||
    Boolean(entity.external_key)
  );
}

async function findNameMatchedProperties(input: {
  hotelName: string;
  destination: string;
  place: PlaceFacts;
}): Promise<Property[]> {
  const token = searchToken(input.hotelName);
  const rows = await searchActivePropertiesByName(token, 20);
  return rows.filter(
    (row) =>
      propertyNameMatches(row, input.hotelName) &&
      destinationMatches(
        {
          name: row.name,
          city: row.city,
          destination: row.destination,
          country: row.country,
          kbCityId: row.kb_city_id,
        },
        input.destination,
        input.place.cityName,
        input.place.kbCityId,
      ),
  );
}

async function listKbHotelsForName(input: {
  hotelName: string;
  place: PlaceFacts;
}): Promise<KbEntity[]> {
  const token = searchToken(input.hotelName);
  if (token.length < 2) return [];

  const supabase = getServiceClient();
  let query = supabase
    .from("kb_entities")
    .select("*")
    .eq("entity_type", "hotel")
    .eq("active", true)
    .ilike("name", `%${escapeIlike(token)}%`)
    .limit(20);
  if (input.place.kbCityId) {
    query = query.eq("city_id", input.place.kbCityId);
  }

  const { data, error } = await runSupabaseQuery(() => query);
  if (error) throw dbQueryError(error);

  const rows = ((data ?? []) as KbEntity[]).filter((row) =>
    kbNameMatches(row, input.hotelName),
  );
  if (rows.length > 0) return rows;

  if (!input.place.kbCityId) return [];

  const { data: aliasRows, error: aliasErr } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entities")
      .select("*")
      .eq("entity_type", "hotel")
      .eq("active", true)
      .eq("city_id", input.place.kbCityId)
      .limit(40),
  );
  if (aliasErr) throw dbQueryError(aliasErr);

  return ((aliasRows ?? []) as KbEntity[]).filter((row) =>
    kbNameMatches(row, input.hotelName),
  );
}

async function stampPropertyStatus(
  propertyId: string,
  status: "mapped" | "not_on_sabre",
): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .update({
        sabre_status: status,
        sabre_checked_at: new Date().toISOString(),
      })
      .eq("id", propertyId),
  );
  if (error) throw dbQueryError(error);
}

async function refreshAutoPropertyFacts(
  property: Property,
  input: {
    hotelName: string;
    chain?: string | null;
    place: PlaceFacts;
  },
): Promise<void> {
  if (await isProtectedProperty(property)) return;

  const patch: Record<string, unknown> = {};
  const chain = input.chain?.trim() || null;
  if (chain && !property.chain) patch.chain = chain;
  if (input.place.cityName && !property.city) patch.city = input.place.cityName;
  if (input.place.cityName && !property.destination) {
    patch.destination = input.place.cityName;
  }
  if (input.place.countryName && !property.country) {
    patch.country = input.place.countryName;
  }
  if (input.place.kbCityId && !property.kb_city_id) {
    patch.kb_city_id = input.place.kbCityId;
  }
  if (input.place.kbCountryId && !property.kb_country_id) {
    patch.kb_country_id = input.place.kbCountryId;
  }

  const aliases = property.aliases ?? [];
  if (
    input.hotelName &&
    !namesLooselyMatch(property.name, input.hotelName) &&
    !aliases.some((alias) => namesLooselyMatch(alias, input.hotelName))
  ) {
    patch.aliases = [...aliases, input.hotelName];
  }

  if (Object.keys(patch).length === 0) return;

  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.from("properties").update(patch).eq("id", property.id),
  );
  if (error) throw dbQueryError(error);
}

async function mergeSabreMeta(
  row: PropertySupplierCode,
  input: {
    hotelName: string;
    hotelCode: string;
    chain?: string | null;
    source?: string | null;
  },
): Promise<void> {
  const meta = { ...(row.meta ?? {}) };
  meta.sabre_name = input.hotelName;
  meta.code_context = /^\d{1,6}$/.test(input.hotelCode) ? "SABRE" : "GLOBAL";
  if (input.chain?.trim()) meta.chain_name = input.chain.trim();
  if (!meta.source) meta.source = input.source ?? "sabre_auto";
  meta.last_seen_at = new Date().toISOString();
  if (!meta.verified_at) meta.verified_at = meta.last_seen_at;

  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .update({ meta })
      .eq("id", row.id),
  );
  if (error) throw dbQueryError(error);
}

async function insertSabreCode(input: {
  propertyId: string;
  hotelCode: string;
  hotelName: string;
  chain?: string | null;
  source?: string | null;
}): Promise<"inserted" | "conflict"> {
  const nowIso = new Date().toISOString();
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.from("property_supplier_codes").insert({
      property_id: input.propertyId,
      supplier_key: "sabre",
      supplier_property_code: input.hotelCode,
      active: true,
      meta: {
        code_context: /^\d{1,6}$/.test(input.hotelCode) ? "SABRE" : "GLOBAL",
        sabre_name: input.hotelName,
        chain_name: input.chain?.trim() || null,
        source: input.source ?? "sabre_auto",
        verified_at: nowIso,
        last_seen_at: nowIso,
      },
    }),
  );

  if (!error) return "inserted";
  if (isUniqueViolation(error) || isUniqueViolation(dbQueryError(error))) {
    return "conflict";
  }
  throw dbQueryError(error);
}

function isShortSabreHotelCode(code: string): boolean {
  return /^\d{1,6}$/.test(code.trim());
}

async function upgradeStoredSabreCode(
  row: PropertySupplierCode,
  hotelCode: string,
): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .update({ supplier_property_code: hotelCode })
      .eq("id", row.id),
  );
  if (error) throw dbQueryError(error);
}

async function attachSabreCodeIfMissing(input: {
  property: Property;
  hotelCode: string;
  hotelName: string;
  chain?: string | null;
  source?: string | null;
}): Promise<"attached" | "same" | "conflict"> {
  const existing = await findActiveSabreCodeForProperty(input.property.id);
  if (existing) {
    const existingCode = existing.supplier_property_code.trim();
    const incoming = input.hotelCode.trim();
    if (existingCode.toLowerCase() === incoming.toLowerCase()) {
      await mergeSabreMeta(existing, input);
      return "same";
    }
    if (isShortSabreHotelCode(existingCode) && !isShortSabreHotelCode(incoming)) {
      const taken = await findActiveSabreCodeByValue(incoming);
      if (taken && taken.propertyId !== input.property.id) return "conflict";
      await upgradeStoredSabreCode(existing, incoming);
      await mergeSabreMeta(
        { ...existing, supplier_property_code: incoming },
        { ...input, hotelCode: incoming },
      );
      return "same";
    }
    if (!isShortSabreHotelCode(existingCode) && isShortSabreHotelCode(incoming)) {
      await mergeSabreMeta(existing, { ...input, hotelCode: existingCode });
      return "same";
    }
    return "conflict";
  }

  const inserted = await insertSabreCode({
    propertyId: input.property.id,
    hotelCode: input.hotelCode,
    hotelName: input.hotelName,
    chain: input.chain,
    source: input.source,
  });
  if (inserted === "inserted") return "attached";

  const byCode = await findActiveSabreCodeByValue(input.hotelCode);
  if (byCode?.propertyId === input.property.id) return "same";
  return "conflict";
}

async function ensureHotelDetails(entityId: string): Promise<void> {
  const existing = await findKbHotelDetails(entityId);
  if (existing) return;
  try {
    await upsertKbHotelDetails({ entity_id: entityId });
  } catch (cause) {
    if (!isUniqueViolation(cause)) throw cause;
  }
}

async function linkOrCreateAtlasHotel(input: {
  propertyId: string;
  hotelName: string;
  hotelCode: string | null;
  chain?: string | null;
  place: PlaceFacts;
}): Promise<string | null> {
  let entity =
    (await findActiveKbEntityByPropertyId(input.propertyId)) ??
    (input.hotelCode
      ? await findActiveKbEntityByExternalId({
          key: "sabre_hotel_id",
          value: input.hotelCode,
        })
      : null);

  if (!entity && input.place.kbCityId) {
    entity = await findActiveKbEntityByIdentity({
      entity_type: "hotel",
      city_id: input.place.kbCityId,
      name: input.hotelName,
    });
  }

  if (!entity) {
    const matches = await listKbHotelsForName({
      hotelName: input.hotelName,
      place: input.place,
    });
    if (matches.length === 1) entity = matches[0] ?? null;
    if (matches.length > 1) {
      const linked = matches.filter(
        (row) => !row.property_id || row.property_id === input.propertyId,
      );
      entity = linked.length === 1 ? (linked[0] ?? null) : null;
    }
  }

  if (entity) {
    const existingSabre = sabreIdFromEntity(entity);
    const patch: {
      property_id?: string;
      brand?: string | null;
      country_id?: string | null;
      city_id?: string | null;
      external_ids?: Record<string, unknown>;
    } = {};

    if (!entity.property_id) patch.property_id = input.propertyId;
    if (!isProtectedKb(entity)) {
      if (input.chain?.trim() && !entity.brand) patch.brand = input.chain.trim();
      if (input.place.kbCountryId && !entity.country_id) {
        patch.country_id = input.place.kbCountryId;
      }
      if (input.place.kbCityId && !entity.city_id) {
        patch.city_id = input.place.kbCityId;
      }
    }

    if (input.hotelCode) {
      if (!existingSabre) {
        patch.external_ids = {
          ...(entity.external_ids ?? {}),
          sabre_hotel_id: input.hotelCode,
        };
      }
    }

    if (Object.keys(patch).length > 0) {
      await updateKbEntity({ id: entity.id, ...patch });
    }
    await ensureHotelDetails(entity.id);
    return entity.id;
  }

  const created = await insertKbEntity({
    entity_type: "hotel",
    name: input.hotelName,
    brand: input.chain?.trim() || null,
    kb_tier: "kb_scraped",
    provenance: "kb",
    source_name: "Sabre live search",
    country_id: input.place.kbCountryId,
    city_id: input.place.kbCityId,
    property_id: input.propertyId,
    contract_status: "unknown",
    client_ready: false,
    placeholder: false,
    external_ids: input.hotelCode ? { sabre_hotel_id: input.hotelCode } : {},
    active: true,
  });
  await ensureHotelDetails(created.id);
  return created.id;
}

async function insertAutoProperty(input: {
  hotelName: string;
  place: PlaceFacts;
  chain?: string | null;
  status: "mapped" | "not_on_sabre";
  bookingNotes: string;
}): Promise<string> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .insert({
        name: input.hotelName,
        destination: input.place.cityName,
        city: input.place.cityName,
        country: input.place.countryName,
        chain: input.chain?.trim() || null,
        kb_city_id: input.place.kbCityId,
        kb_country_id: input.place.kbCountryId,
        property_type: "hotel",
        default_currency: input.place.currency,
        preferred_partner: false,
        sabre_status: input.status,
        sabre_checked_at: new Date().toISOString(),
        booking_notes: input.bookingNotes,
        active: true,
      })
      .select("id")
      .single(),
  );
  if (error || !data) {
    throw dbQueryError(error ?? new Error("Failed to insert property"));
  }
  return (data as { id: string }).id;
}

async function logMappedHotel(
  input: LogSabreHotelMappedInput,
): Promise<LogSabreHotelIdentityResult | null> {
  const hotelCode = input.hotelCode.trim();
  const hotelName = input.hotelName.trim();
  const destination =
    shopCityFromStay(input.destination) || input.destination.trim();
  if (!hotelCode || hotelName.length < 2) return null;

  const place = await resolvePlaceFacts({
    destination,
    city: input.city,
    country: input.country,
    currency: input.currency,
  });
  const source = input.source ?? "sabre_auto";

  const byCode = await findActiveSabreCodeByValue(hotelCode);
  if (byCode) {
    const property = await findPropertyById(byCode.propertyId);
    if (property) {
      await stampPropertyStatus(property.id, "mapped");
      await mergeSabreMeta(byCode.row, {
        hotelName,
        hotelCode,
        chain: input.chain,
        source,
      });
      await refreshAutoPropertyFacts(property, {
        hotelName,
        chain: input.chain,
        place,
      });
      const kbEntityId = await linkOrCreateAtlasHotel({
        propertyId: property.id,
        hotelName: property.name || hotelName,
        hotelCode,
        chain: input.chain,
        place,
      });
      return {
        propertyId: property.id,
        kbEntityId,
        created: false,
        reused: true,
        conflict: false,
      };
    }
  }

  const named = await findNameMatchedProperties({
    hotelName,
    destination,
    place,
  });
  if (named.length > 1) {
    return {
      propertyId: null,
      kbEntityId: null,
      created: false,
      reused: false,
      conflict: true,
    };
  }
  if (named.length === 1) {
    const property = named[0]!;
    const attach = await attachSabreCodeIfMissing({
      property,
      hotelCode,
      hotelName,
      chain: input.chain,
      source,
    });
    if (attach === "conflict") {
      return {
        propertyId: property.id,
        kbEntityId: null,
        created: false,
        reused: true,
        conflict: true,
      };
    }
    await stampPropertyStatus(property.id, "mapped");
    await refreshAutoPropertyFacts(property, {
      hotelName,
      chain: input.chain,
      place,
    });
    const kbEntityId = await linkOrCreateAtlasHotel({
      propertyId: property.id,
      hotelName: property.name || hotelName,
      hotelCode,
      chain: input.chain,
      place,
    });
    return {
      propertyId: property.id,
      kbEntityId,
      created: false,
      reused: true,
      conflict: false,
    };
  }

  const propertyId = await insertAutoProperty({
    hotelName,
    place,
    chain: input.chain,
    status: "mapped",
    bookingNotes: "Auto-discovered via Sabre live search",
  });

  let inserted: "inserted" | "conflict";
  try {
    inserted = await insertSabreCode({
      propertyId,
      hotelCode,
      hotelName,
      chain: input.chain,
      source,
    });
  } catch (cause) {
    const supabase = getServiceClient();
    await runSupabaseQuery(() =>
      supabase.from("properties").update({ active: false }).eq("id", propertyId),
    );
    throw cause;
  }
  if (inserted === "conflict") {
    const existing = await findActiveSabreCodeByValue(hotelCode);
    if (existing) {
      const supabase = getServiceClient();
      await runSupabaseQuery(() =>
        supabase.from("properties").update({ active: false }).eq("id", propertyId),
      );
      const property = await findPropertyById(existing.propertyId);
      if (property) {
        await stampPropertyStatus(property.id, "mapped");
        const kbEntityId = await linkOrCreateAtlasHotel({
          propertyId: property.id,
          hotelName: property.name || hotelName,
          hotelCode,
          chain: input.chain,
          place,
        });
        return {
          propertyId: property.id,
          kbEntityId,
          created: false,
          reused: true,
          conflict: false,
        };
      }
    }
  }

  const kbEntityId = await linkOrCreateAtlasHotel({
    propertyId,
    hotelName,
    hotelCode,
    chain: input.chain,
    place,
  });
  return {
    propertyId,
    kbEntityId,
    created: true,
    reused: false,
    conflict: false,
  };
}

async function logNotOnSabreHotel(
  input: LogSabreHotelMissInput,
): Promise<LogSabreHotelIdentityResult | null> {
  const hotelName = input.hotelName.trim();
  const destination =
    shopCityFromStay(input.destination) || input.destination.trim();
  if (hotelName.length < 4 || destination.length < 2) return null;

  const place = await resolvePlaceFacts({
    destination,
    city: input.city,
    country: input.country,
  });

  const named = await findNameMatchedProperties({
    hotelName,
    destination,
    place,
  });
  if (named.length > 1) {
    return {
      propertyId: null,
      kbEntityId: null,
      created: false,
      reused: false,
      conflict: true,
    };
  }

  if (named.length === 1) {
    const property = named[0]!;
    const existingCode = await findActiveSabreCodeForProperty(property.id);
    if (existingCode) {
      return {
        propertyId: property.id,
        kbEntityId: (await findActiveKbEntityByPropertyId(property.id))?.id ?? null,
        created: false,
        reused: true,
        conflict: false,
      };
    }
    await stampPropertyStatus(property.id, "not_on_sabre");
    const kbEntityId = await linkOrCreateAtlasHotel({
      propertyId: property.id,
      hotelName: property.name || hotelName,
      hotelCode: null,
      place,
    });
    return {
      propertyId: property.id,
      kbEntityId,
      created: false,
      reused: true,
      conflict: false,
    };
  }

  const atlasMatches = await listKbHotelsForName({ hotelName, place });
  if (atlasMatches.length > 1) {
    return {
      propertyId: null,
      kbEntityId: null,
      created: false,
      reused: false,
      conflict: true,
    };
  }
  if (atlasMatches.length === 1) {
    const atlas = atlasMatches[0]!;
    if (atlas.property_id) {
      const property = await findPropertyById(atlas.property_id);
      if (property) {
        const existingCode = await findActiveSabreCodeForProperty(property.id);
        if (!existingCode) {
          await stampPropertyStatus(property.id, "not_on_sabre");
        }
        return {
          propertyId: property.id,
          kbEntityId: atlas.id,
          created: false,
          reused: true,
          conflict: false,
        };
      }
    }
  }

  const propertyId = await insertAutoProperty({
    hotelName,
    place,
    status: "not_on_sabre",
    bookingNotes: "Named live lookup found no Sabre hotel",
  });
  const kbEntityId = await linkOrCreateAtlasHotel({
    propertyId,
    hotelName,
    hotelCode: null,
    place,
  });
  return {
    propertyId,
    kbEntityId,
    created: true,
    reused: false,
    conflict: false,
  };
}

/**
 * Write one Sabre hotel identity. Best-effort callers should catch errors.
 * Does not write the Excel / Google Hotels sheet.
 */
export async function logSabreHotelIdentity(
  input: LogSabreHotelIdentityInput,
): Promise<LogSabreHotelIdentityResult | null> {
  if (input.outcome === "mapped") return logMappedHotel(input);
  return logNotOnSabreHotel(input);
}

/**
 * Atlas KB place queries (geography + country/city facts + visa).
 *
 * Naming: find* one row | list* many | load* bundled read for resolve/API.
 * No ranking / cap / view rules — those belong in @pureluxe/kb.
 */
import { readStampedCache } from "../../cache/stamped-cache";
import { CACHE_TTL_CURRENCY_MS } from "../../cache/ttl";
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import { readCurrencyStamp } from "../core/table-stamp";
import { shopCityFromStay } from "../../utils/hotel-place";
import type {
  KbAirport,
  KbCity,
  KbCountry,
  KbCountryFacts,
  KbCountrySeasonWindow,
  KbCountryVisaRule,
  KbDestinationAudienceNote,
  KbDestinationFacts,
  KbRegion,
  KbSearchUom,
  KbTripStyle,
} from "../../schema";

function normalizeCountryCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Active regions (Atlas place tree root). */
export async function listActiveKbRegions(): Promise<KbRegion[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_regions")
      .select("*")
      .eq("active", true)
      .order("name", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbRegion[];
}

/** Active countries, optionally scoped to a region. */
export async function listActiveKbCountries(input?: {
  region_id?: string | null;
}): Promise<KbCountry[]> {
  const supabase = getServiceClient();

  let query = supabase
    .from("kb_countries")
    .select("*")
    .eq("active", true)
    .order("name", { ascending: true });

  if (input?.region_id) {
    query = query.eq("region_id", input.region_id);
  }

  const { data, error } = await runSupabaseQuery(() => query);

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbCountry[];
}

/** Active region by exact name (case-insensitive). */
export async function findActiveKbRegionByName(
  name: string,
): Promise<KbRegion | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_regions")
      .select("*")
      .eq("active", true)
      .ilike("name", trimmed)
      .limit(1)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbRegion | null;
}

/** Insert a region (unique lower(name)). */
export async function insertKbRegion(input: {
  name: string;
  sort_order?: number;
  active?: boolean;
}): Promise<KbRegion> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_regions")
      .insert({
        name: input.name.trim(),
        sort_order: input.sort_order ?? 0,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbRegion;
}

/**
 * Ensure region exists by name. Creates "Unknown" when blank after caller default.
 */
export async function upsertKbRegionByName(name: string): Promise<KbRegion> {
  const existing = await findActiveKbRegionByName(name);
  if (existing) return existing;
  return insertKbRegion({ name });
}

/** Insert country (unique country_code). */
export async function insertKbCountry(input: {
  country_code: string;
  name: string;
  region_id?: string | null;
  active?: boolean;
}): Promise<KbCountry> {
  const code = normalizeCountryCode(input.country_code);
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_countries")
      .insert({
        country_code: code,
        name: input.name.trim(),
        region_id: input.region_id ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountry;
}

/**
 * Upsert country by ISO-2 code. Updates name / region_id when provided.
 */
export async function upsertKbCountryByCode(input: {
  country_code: string;
  name: string;
  region_id?: string | null;
}): Promise<KbCountry> {
  const existing = await findActiveKbCountryByCode(input.country_code);
  if (!existing) {
    return insertKbCountry(input);
  }

  const patch: Record<string, unknown> = {};
  const name = input.name.trim();
  if (name && name !== existing.name) patch.name = name;
  if (
    input.region_id !== undefined &&
    input.region_id !== existing.region_id
  ) {
    patch.region_id = input.region_id;
  }

  if (Object.keys(patch).length === 0) return existing;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_countries")
      .update(patch)
      .eq("id", existing.id)
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountry;
}

/** Insert city under a country (unique country_id + lower(name)). */
export async function insertKbCity(input: {
  country_id: string;
  name: string;
  destination_profile_id?: string | null;
  active?: boolean;
}): Promise<KbCity> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_cities")
      .insert({
        country_id: input.country_id,
        name: input.name.trim(),
        destination_profile_id: input.destination_profile_id ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCity;
}

/**
 * Upsert city by country + name. Soft-sets destination_profile_id when empty.
 */
export async function upsertKbCityByCountryAndName(input: {
  country_id: string;
  name: string;
  destination_profile_id?: string | null;
}): Promise<KbCity> {
  const existing = await findActiveKbCityByCountryAndName(
    input.country_id,
    input.name,
  );
  if (!existing) {
    return insertKbCity(input);
  }

  if (
    input.destination_profile_id &&
    !existing.destination_profile_id
  ) {
    const supabase = getServiceClient();
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_cities")
        .update({ destination_profile_id: input.destination_profile_id })
        .eq("id", existing.id)
        .select("*")
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbCity;
  }

  return existing;
}

export type UpdateKbCityGeoInput = {
  id: string;
  latitude?: number | null;
  longitude?: number | null;
  default_search_radius?: number | null;
  default_search_uom?: KbSearchUom | null;
  preferred_airport_id?: string | null;
  destination_profile_id?: string | null;
  active?: boolean;
};

/** Present-only patch for Cities import geo / profile / preferred airport. */
export async function updateKbCityGeo(
  input: UpdateKbCityGeoInput,
): Promise<KbCity> {
  const { id, ...rest } = input;
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) patch[key] = value;
  }

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("kb_cities").select("*").eq("id", id).maybeSingle(),
    );
    if (error) throw dbQueryError(error);
    if (!data) throw dbQueryError(new Error("City not found for geo update."));
    return data as KbCity;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("kb_cities").update(patch).eq("id", id).select("*").single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCity;
}

function normalizeIata(code: string): string {
  return code.trim().toUpperCase();
}

/** Airport by IATA (includes inactive). */
export async function findKbAirportByIata(
  iataCode: string,
): Promise<KbAirport | null> {
  const code = normalizeIata(iataCode);
  if (!/^[A-Z]{3}$/.test(code)) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_airports")
      .select("*")
      .eq("iata_code", code)
      .limit(1)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbAirport | null;
}

export type UpsertKbAirportInput = {
  iata_code: string;
  name: string;
  city_id?: string | null;
  country_id?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  active?: boolean;
};

/** Upsert airport by IATA code. */
export async function upsertKbAirportByIata(
  input: UpsertKbAirportInput,
): Promise<{ airport: KbAirport; created: boolean }> {
  const code = normalizeIata(input.iata_code);
  const existing = await findKbAirportByIata(code);
  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_airports")
        .insert({
          iata_code: code,
          name: input.name.trim(),
          city_id: input.city_id ?? null,
          country_id: input.country_id ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          active: input.active ?? true,
        })
        .select("*")
        .single(),
    );
    if (error) throw dbQueryError(error);
    return { airport: data as KbAirport, created: true };
  }

  const patch: Record<string, unknown> = {
    name: input.name.trim(),
  };
  if (input.city_id !== undefined) patch.city_id = input.city_id;
  if (input.country_id !== undefined) patch.country_id = input.country_id;
  if (input.latitude !== undefined) patch.latitude = input.latitude;
  if (input.longitude !== undefined) patch.longitude = input.longitude;
  if (input.active !== undefined) patch.active = input.active;

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_airports")
      .update(patch)
      .eq("id", existing.id)
      .select("*")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return { airport: data as KbAirport, created: false };
}

/** Active region by id. */
export async function findActiveKbRegionById(
  regionId: string,
): Promise<KbRegion | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_regions")
      .select("*")
      .eq("id", regionId)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbRegion | null;
}

/** Active country by ISO country_code (JP, IN). */
export async function findActiveKbCountryByCode(
  countryCode: string,
): Promise<KbCountry | null> {
  const code = normalizeCountryCode(countryCode);
  if (!/^[A-Z]{2}$/.test(code)) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_countries")
      .select("*")
      .eq("country_code", code)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountry | null;
}

/** Active country by id. */
export async function findActiveKbCountryById(
  countryId: string,
): Promise<KbCountry | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_countries")
      .select("*")
      .eq("id", countryId)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountry | null;
}

/** Active city by id. */
export async function findActiveKbCityById(
  cityId: string,
): Promise<KbCity | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_cities")
      .select("*")
      .eq("id", cityId)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCity | null;
}

/** Active city by country + exact name (case-insensitive). */
export async function findActiveKbCityByCountryAndName(
  countryId: string,
  name: string,
): Promise<KbCity | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_cities")
      .select("*")
      .eq("country_id", countryId)
      .eq("active", true)
      .ilike("name", trimmed)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCity | null;
}

/** Active cities for one country (resolve country → per-city legs). */
export async function listActiveKbCitiesForCountry(
  countryId: string,
): Promise<KbCity[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_cities")
      .select("*")
      .eq("country_id", countryId)
      .eq("active", true)
      .order("name", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbCity[];
}

/**
 * Active cities by exact name (case-insensitive) for open-GDS geo resolve.
 * Excludes Unspecified. Prefer rows with lat/long or preferred_airport_id.
 */
export async function findActiveKbCitiesByName(
  name: string,
  limit = 8,
): Promise<KbCity[]> {
  const trimmed = shopCityFromStay(name) || name.trim();
  if (trimmed.length < 2) return [];

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_cities")
      .select("*")
      .eq("active", true)
      .ilike("name", trimmed)
      .neq("name", "Unspecified")
      .order("name", { ascending: true })
      .limit(Math.min(Math.max(limit, 1), 16)),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbCity[];
}

/** Active airport by id (IATA + optional city link). */
export async function findActiveKbAirportById(
  airportId: string,
): Promise<KbAirport | null> {
  const trimmed = airportId.trim();
  if (!trimmed) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_airports")
      .select("*")
      .eq("id", trimmed)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbAirport | null;
}

/** Country facts sheet (1:1). Null if none yet. */
export async function findKbCountryFacts(
  countryId: string,
): Promise<KbCountryFacts | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_facts")
      .select("*")
      .eq("country_id", countryId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountryFacts | null;
}

/** Active season / weather windows for a country (sorted). */
export async function listActiveKbCountrySeasonWindows(
  countryId: string,
): Promise<KbCountrySeasonWindow[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_season_windows")
      .select("*")
      .eq("country_id", countryId)
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbCountrySeasonWindow[];
}

/** Visa rule for destination country + passport. Null = honest empty. */
export async function findActiveKbVisaRule(
  countryId: string,
  passportCountryCode: string,
): Promise<KbCountryVisaRule | null> {
  const passport = normalizeCountryCode(passportCountryCode);
  if (!/^[A-Z]{2}$/.test(passport)) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_visa_rules")
      .select("*")
      .eq("country_id", countryId)
      .eq("passport_country_code", passport)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountryVisaRule | null;
}

/** Visa rule for country + passport including inactive (import identity). */
export async function findKbCountryVisaRule(
  countryId: string,
  passportCountryCode: string,
): Promise<KbCountryVisaRule | null> {
  const passport = normalizeCountryCode(passportCountryCode);
  if (!/^[A-Z]{2}$/.test(passport)) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_visa_rules")
      .select("*")
      .eq("country_id", countryId)
      .eq("passport_country_code", passport)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountryVisaRule | null;
}

/** City destination facts (1:1). */
export async function findKbDestinationFacts(
  cityId: string,
): Promise<KbDestinationFacts | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_destination_facts")
      .select("*")
      .eq("city_id", cityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbDestinationFacts | null;
}

/** Optional trip-style note for a city (honeymoon / family / …). */
export async function findActiveKbDestinationAudienceNote(
  cityId: string,
  tripStyle: KbTripStyle,
): Promise<KbDestinationAudienceNote | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_destination_audience_notes")
      .select("*")
      .eq("city_id", cityId)
      .eq("trip_style", tripStyle)
      .eq("active", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbDestinationAudienceNote | null;
}

export type KbCountryPlaceBundle = {
  country: KbCountry;
  facts: KbCountryFacts | null;
  seasonWindows: KbCountrySeasonWindow[];
  visa: KbCountryVisaRule | null;
  cities: KbCity[];
};

/**
 * One round-trip set for GET /places/countries/[country_code] and resolve.
 * Visa is null when no row — callers must not invent text.
 */
export async function loadKbCountryPlaceBundle(input: {
  country_code: string;
  passport_country_code: string;
}): Promise<KbCountryPlaceBundle | null> {
  const country = await findActiveKbCountryByCode(input.country_code);
  if (!country) return null;

  const [facts, seasonWindows, visa, cities] = await Promise.all([
    findKbCountryFacts(country.id),
    listActiveKbCountrySeasonWindows(country.id),
    findActiveKbVisaRule(country.id, input.passport_country_code),
    listActiveKbCitiesForCountry(country.id),
  ]);

  return { country, facts, seasonWindows, visa, cities };
}

/** Lightweight entity counts for a city place page. */
export async function countActiveKbEntitiesByTypeForCity(
  cityId: string,
): Promise<Record<string, number>> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entities")
      .select("entity_type")
      .eq("city_id", cityId)
      .eq("active", true)
      .eq("placeholder", false),
  );

  if (error) {
    throw dbQueryError(error);
  }

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { entity_type: string }[]) {
    counts[row.entity_type] = (counts[row.entity_type] ?? 0) + 1;
  }
  return counts;
}

export type KbCityPlaceBundle = {
  city: KbCity;
  country: KbCountry | null;
  facts: KbDestinationFacts | null;
  audience_note: KbDestinationAudienceNote | null;
  entity_counts: Record<string, number>;
};

/** City page + optional audience note (GET /places/cities/[id]). */
export async function loadKbCityPlaceBundle(input: {
  city_id: string;
  trip_style?: KbTripStyle | null;
}): Promise<KbCityPlaceBundle | null> {
  const city = await findActiveKbCityById(input.city_id);
  if (!city) return null;

  const [country, facts, audience_note, entity_counts] = await Promise.all([
    findActiveKbCountryById(city.country_id),
    findKbDestinationFacts(city.id),
    input.trip_style
      ? findActiveKbDestinationAudienceNote(city.id, input.trip_style)
      : Promise.resolve(null),
    countActiveKbEntitiesByTypeForCity(city.id),
  ]);

  return { city, country, facts, audience_note, entity_counts };
}

export type UpsertKbVisaRuleInput = {
  country_id: string;
  passport_country_code: string;
  summary: string;
  details?: string | null;
  entry_type?: KbCountryVisaRule["entry_type"];
  official_url?: string | null;
  fee_text?: string | null;
  processing_text?: string | null;
  where_to_apply?: string | null;
  documents_text?: string | null;
  advisor_tips?: string | null;
  alternate_routes?: string | null;
  is_pureluxe_default?: boolean;
  kb_tier?: KbCountryVisaRule["kb_tier"];
  provenance?: KbCountryVisaRule["provenance"];
  verified_by_id?: string | null;
  verified_at?: string | null;
  last_reviewed_at?: string | null;
  active?: boolean;
};

/** Human upsert of one visa row (unique country + passport). */
export async function upsertKbVisaRule(
  input: UpsertKbVisaRuleInput,
): Promise<KbCountryVisaRule> {
  const passport = normalizeCountryCode(input.passport_country_code);
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_visa_rules")
      .upsert(
        {
          country_id: input.country_id,
          passport_country_code: passport,
          summary: input.summary.trim(),
          details: input.details ?? null,
          entry_type: input.entry_type ?? null,
          official_url: input.official_url ?? null,
          fee_text: input.fee_text ?? null,
          processing_text: input.processing_text ?? null,
          where_to_apply: input.where_to_apply ?? null,
          documents_text: input.documents_text ?? null,
          advisor_tips: input.advisor_tips ?? null,
          alternate_routes: input.alternate_routes ?? null,
          is_pureluxe_default: input.is_pureluxe_default ?? true,
          kb_tier: input.kb_tier ?? "kb_scraped",
          provenance: input.provenance ?? "kb",
          verified_by_id: input.verified_by_id ?? null,
          verified_at: input.verified_at ?? null,
          last_reviewed_at: input.last_reviewed_at ?? null,
          active: input.active ?? true,
        },
        { onConflict: "country_id,passport_country_code" },
      )
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountryVisaRule;
}

/** Keep only keys whose value is not undefined (present_only patch). */
function definedPatch(
  source: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) patch[key] = value;
  }
  return patch;
}

export type UpsertKbCountryFactsInput = {
  country_id: string;
  currency_code?: string | null;
  currency_notes?: string | null;
  best_season?: string | null;
  safety_notes?: string | null;
  general_notes?: string | null;
  getting_there?: string | null;
  getting_around?: string | null;
  etiquette_notes?: string | null;
  dining_notes?: string | null;
  pitfalls?: string | null;
  ideal_trip_length?: string | null;
  kb_tier?: KbCountryFacts["kb_tier"];
  /** Untouched on update when undefined; null on insert. Needs author id (DB check). */
  advisor_take?: string | null;
  advisor_take_updated_by_id?: string | null;
};

/**
 * Upsert country facts (1:1 on country_id). Present-only on update;
 * insert defaults kb_tier=kb_scraped, provenance=kb.
 */
export async function upsertKbCountryFacts(
  input: UpsertKbCountryFactsInput,
): Promise<KbCountryFacts> {
  const existing = await findKbCountryFacts(input.country_id);
  const { country_id, ...rest } = input;
  const patch = definedPatch(rest);

  if (patch.advisor_take != null) {
    patch.advisor_take_updated_at = new Date().toISOString();
  }

  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_country_facts")
        .insert({
          kb_tier: "kb_scraped",
          provenance: "kb",
          advisor_take: null,
          ...patch,
          country_id,
        })
        .select("*")
        .single(),
    );
    if (error) throw dbQueryError(error);
    return data as KbCountryFacts;
  }

  if (Object.keys(patch).length === 0) return existing;

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_facts")
      .update(patch)
      .eq("country_id", country_id)
      .select("*")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return data as KbCountryFacts;
}

export type FindKbCountrySeasonWindowInput = {
  country_id: string;
  season_key?: string | null;
  label: string;
};

/**
 * Season window by (country_id, season_key) when season_key is set;
 * otherwise country_id + case-insensitive label. Includes inactive rows.
 */
export async function findKbCountrySeasonWindow(
  input: FindKbCountrySeasonWindowInput,
): Promise<KbCountrySeasonWindow | null> {
  const seasonKey = input.season_key?.trim();
  const label = input.label.trim();
  if (!seasonKey && !label) return null;

  const supabase = getServiceClient();

  let query = supabase
    .from("kb_country_season_windows")
    .select("*")
    .eq("country_id", input.country_id);

  query = seasonKey
    ? query.eq("season_key", seasonKey)
    : query.ilike("label", label);

  const { data, error } = await runSupabaseQuery(() =>
    query.limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbCountrySeasonWindow | null;
}

export type UpsertKbCountrySeasonWindowInput = {
  country_id: string;
  season_key?: string | null;
  label: string;
  months_label?: string | null;
  month_from?: number | null;
  month_to?: number | null;
  day_from?: number | null;
  day_to?: number | null;
  climate_notes?: string | null;
  best_for?: string | null;
  watch_outs?: string | null;
  demand_level?: KbCountrySeasonWindow["demand_level"];
  book_ahead_notes?: string | null;
  sort_order?: number;
  kb_tier?: KbCountrySeasonWindow["kb_tier"];
  active?: boolean;
};

/** Upsert one season window: update when found by key/label, else insert. */
export async function upsertKbCountrySeasonWindow(
  input: UpsertKbCountrySeasonWindowInput,
): Promise<KbCountrySeasonWindow> {
  const label = input.label.trim();
  const seasonKey = input.season_key?.trim() || null;
  const existing = await findKbCountrySeasonWindow({
    country_id: input.country_id,
    season_key: seasonKey,
    label,
  });

  const { country_id, ...rest } = input;
  const patch = definedPatch({
    ...rest,
    label,
    season_key: input.season_key === undefined ? undefined : seasonKey,
  });
  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_country_season_windows")
        .insert({
          sort_order: 0,
          kb_tier: "kb_scraped",
          provenance: "kb",
          active: true,
          ...patch,
          country_id,
        })
        .select("*")
        .single(),
    );
    if (error) throw dbQueryError(error);
    return data as KbCountrySeasonWindow;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_country_season_windows")
      .update(patch)
      .eq("id", existing.id)
      .select("*")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return data as KbCountrySeasonWindow;
}

export type UpsertKbDestinationFactsInput = {
  city_id: string;
  vibe?: string | null;
  ideal_length_of_stay?: string | null;
  best_for?: string | null;
  best_time_to_visit?: string | null;
  staff_notes?: string | null;
  kb_tier?: KbDestinationFacts["kb_tier"];
};

/** Upsert city destination facts (1:1 on city_id). Present-only on update. */
export async function upsertKbDestinationFacts(
  input: UpsertKbDestinationFactsInput,
): Promise<KbDestinationFacts> {
  const existing = await findKbDestinationFacts(input.city_id);
  const { city_id, ...rest } = input;
  const patch = definedPatch(rest);
  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_destination_facts")
        .insert({
          kb_tier: "kb_scraped",
          provenance: "kb",
          ...patch,
          city_id,
        })
        .select("*")
        .single(),
    );
    if (error) throw dbQueryError(error);
    return data as KbDestinationFacts;
  }

  if (Object.keys(patch).length === 0) return existing;

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_destination_facts")
      .update(patch)
      .eq("city_id", city_id)
      .select("*")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return data as KbDestinationFacts;
}

export type UpsertKbDestinationAudienceNoteInput = {
  city_id: string;
  trip_style: KbTripStyle;
  note: string;
  kb_tier?: KbDestinationAudienceNote["kb_tier"];
  active?: boolean;
};

/**
 * Upsert audience note on (city_id, trip_style). Omitted kb_tier / active
 * keep existing values on update and DB defaults on insert.
 */
export async function upsertKbDestinationAudienceNote(
  input: UpsertKbDestinationAudienceNoteInput,
): Promise<KbDestinationAudienceNote> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_destination_audience_notes")
      .upsert(
        definedPatch({
          city_id: input.city_id,
          trip_style: input.trip_style,
          note: input.note.trim(),
          kb_tier: input.kb_tier,
          active: input.active,
        }),
        { onConflict: "city_id,trip_style" },
      )
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbDestinationAudienceNote;
}

function normalizeIsoCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

async function loadCurrencyForDestination(
  destination: string,
): Promise<string | null> {
  const raw = shopCityFromStay(destination) || destination.trim();
  if (!raw) return null;

  const parts = Array.from(
    new Set([
      raw,
      ...raw
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length >= 2),
    ]),
  );

  const supabase = getServiceClient();

  // 1. Check country match (by name or 2-letter ISO code).
  for (const candidate of parts) {
    const isIso2 = /^[A-Za-z]{2}$/.test(candidate);
    const { data, error } = await runSupabaseQuery(() =>
      isIso2
        ? supabase
            .from("kb_countries")
            .select("currency_code")
            .eq("active", true)
            .eq("country_code", candidate.toUpperCase())
            .maybeSingle()
        : supabase
            .from("kb_countries")
            .select("currency_code")
            .eq("active", true)
            .ilike("name", candidate)
            .maybeSingle(),
    );
    if (error) {
      // Never block rate search if migration 046 hasn't been applied yet.
      return null;
    }
    const currency = normalizeIsoCurrency(
      (data as { currency_code?: unknown } | null)?.currency_code,
    );
    if (currency) return currency;
  }

  // 2. Check city match -> country currency_code.
  for (const candidate of parts) {
    const { data: cityRows, error: cityError } = await runSupabaseQuery(() =>
      supabase
        .from("kb_cities")
        .select("country_id")
        .eq("active", true)
        .ilike("name", candidate)
        .limit(1),
    );
    if (cityError) return null;
    const countryId = (cityRows?.[0] as { country_id?: string | null } | undefined)
      ?.country_id;
    if (!countryId) continue;

    const { data: country, error: countryError } = await runSupabaseQuery(() =>
      supabase
        .from("kb_countries")
        .select("currency_code")
        .eq("id", countryId)
        .eq("active", true)
        .maybeSingle(),
    );
    if (countryError) return null;
    const currency = normalizeIsoCurrency(
      (country as { currency_code?: unknown } | null)?.currency_code,
    );
    if (currency) return currency;
  }

  return null;
}

/**
 * Resolve native ISO 4217 currency code for a destination string
 * (city name, country name, or "City, Country") via kb_countries / kb_cities.
 * Returns null if not found or if currency_code is unset.
 */
export async function findCurrencyForDestination(
  destination: string,
): Promise<string | null> {
  const raw = shopCityFromStay(destination) || destination.trim();
  if (!raw) return null;
  return readStampedCache({
    key: `currency:${raw.toLowerCase()}`,
    stamp: readCurrencyStamp,
    maxAgeMs: CACHE_TTL_CURRENCY_MS,
    load: () => loadCurrencyForDestination(raw),
  });
}

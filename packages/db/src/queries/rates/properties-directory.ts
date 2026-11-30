/**
 * Studio Rates directory — paginated properties + commercial detail bundle.
 */
import type { ListRatesPropertiesQuery } from "@pureluxe/shared";

import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  Property,
  PropertyContract,
  PropertyContractedRate,
  PropertySupplierCode,
} from "../../schema";
import { escapeIlike } from "../../utils/ilike";

import { findPropertyById } from "./properties";

export type PropertyDirectoryRow = {
  id: string;
  name: string;
  brand: string | null;
  city: string | null;
  country: string | null;
  external_key: string | null;
  preferred_partner: boolean;
  default_currency: string;
  active: boolean;
  updated_at: string;
  contract_count?: number;
  has_supplier_code?: boolean;
};

export type ListPropertiesDirectoryResult = {
  properties: PropertyDirectoryRow[];
  total: number;
  limit: number;
  offset: number;
};

/** Linked Atlas hotel street lines (properties have city/country text only). */
export type PropertyLinkedHotelAddress = {
  address_line_1: string | null;
  address_line_2: string | null;
};

export type PropertyCommercialBundle = {
  property: Property;
  contracts: PropertyContract[];
  rates: PropertyContractedRate[];
  supplier_codes: PropertySupplierCode[];
  hotel_entity_id: string | null;
  hotel_address: PropertyLinkedHotelAddress | null;
};

const DIRECTORY_SELECT =
  "id, name, brand, city, country, external_key, preferred_partner, default_currency, active, updated_at";

type ActivePropertyIdTable = "property_contracts" | "property_supplier_codes";

/** Distinct property ids that have at least one active child row. */
async function listActivePropertyIds(
  table: ActivePropertyIdTable,
): Promise<Set<string>> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from(table).select("property_id").eq("active", true),
  );
  if (error) throw dbQueryError(error);
  return new Set((data ?? []).map((row) => row.property_id as string));
}

/**
 * Resolves has_contracts / has_supplier_code into id include/exclude sets.
 * `include: []` means no property can match.
 */
async function resolvePropertyIdFilters(
  hasContracts: ListRatesPropertiesQuery["has_contracts"],
  hasSupplierCode: ListRatesPropertiesQuery["has_supplier_code"],
): Promise<{ include: string[] | null; exclude: string[] }> {
  const [contractIds, codeIds] = await Promise.all([
    hasContracts === "any"
      ? null
      : listActivePropertyIds("property_contracts"),
    hasSupplierCode === "any"
      ? null
      : listActivePropertyIds("property_supplier_codes"),
  ]);

  const includeSets: Set<string>[] = [];
  const exclude = new Set<string>();

  for (const [mode, ids] of [
    [hasContracts, contractIds],
    [hasSupplierCode, codeIds],
  ] as const) {
    if (!ids) continue;
    if (mode === "yes") {
      includeSets.push(ids);
    } else {
      for (const id of ids) exclude.add(id);
    }
  }

  if (includeSets.length === 0) {
    return { include: null, exclude: [...exclude] };
  }

  const [first, ...rest] = includeSets;
  const include = [...first].filter(
    (id) => !exclude.has(id) && rest.every((set) => set.has(id)),
  );
  return { include, exclude: [...exclude] };
}

/** Paginated properties for Studio Rates directory. */
export async function listPropertiesDirectory(
  query: ListRatesPropertiesQuery,
): Promise<ListPropertiesDirectoryResult> {
  const supabase = getServiceClient();
  const {
    q,
    active,
    preferred,
    has_contracts: hasContracts,
    has_supplier_code: hasSupplierCode,
    limit,
    offset,
  } = query;

  const idFilters = await resolvePropertyIdFilters(
    hasContracts,
    hasSupplierCode,
  );

  if (idFilters.include && idFilters.include.length === 0) {
    return { properties: [], total: 0, limit, offset };
  }

  const { data, error, count } = await runSupabaseQuery(() => {
    let request = supabase
      .from("properties")
      .select(DIRECTORY_SELECT, { count: "estimated" });

    if (active === "true") {
      request = request.eq("active", true);
    } else if (active === "false") {
      request = request.eq("active", false);
    }

    if (preferred === "yes") {
      request = request.eq("preferred_partner", true);
    } else if (preferred === "no") {
      request = request.eq("preferred_partner", false);
    }

    if (idFilters.include) {
      request = request.in("id", idFilters.include);
    } else if (idFilters.exclude.length > 0) {
      request = request.not("id", "in", `(${idFilters.exclude.join(",")})`);
    }

    const trimmed = q.trim();
    if (trimmed) {
      const pattern = `%${escapeIlike(trimmed)}%`;
      request = request.or(
        [
          `name.ilike."${pattern}"`,
          `brand.ilike."${pattern}"`,
          `city.ilike."${pattern}"`,
          `country.ilike."${pattern}"`,
          `external_key.ilike."${pattern}"`,
        ].join(","),
      );
    }

    return request
      .order("name", { ascending: true })
      .range(offset, offset + limit - 1);
  });

  if (error) {
    throw dbQueryError(error);
  }

  const rows = (data ?? []) as unknown as PropertyDirectoryRow[];
  const ids = rows.map((row) => row.id);

  const contractCounts = new Map<string, number>();
  const withCode = new Set<string>();

  if (ids.length > 0) {
    const [contractsResult, codesResult] = await Promise.all([
      runSupabaseQuery(() =>
        supabase
          .from("property_contracts")
          .select("property_id")
          .in("property_id", ids)
          .eq("active", true),
      ),
      runSupabaseQuery(() =>
        supabase
          .from("property_supplier_codes")
          .select("property_id")
          .in("property_id", ids)
          .eq("active", true),
      ),
    ]);

    if (contractsResult.error) throw dbQueryError(contractsResult.error);
    if (codesResult.error) throw dbQueryError(codesResult.error);

    for (const row of contractsResult.data ?? []) {
      const id = row.property_id as string;
      contractCounts.set(id, (contractCounts.get(id) ?? 0) + 1);
    }
    for (const row of codesResult.data ?? []) {
      withCode.add(row.property_id as string);
    }
  }

  const properties = rows.map((row) => ({
    ...row,
    contract_count: contractCounts.get(row.id) ?? 0,
    has_supplier_code: withCode.has(row.id),
  }));

  return {
    properties,
    total: count ?? properties.length,
    limit,
    offset,
  };
}

/** Property + all contracts, rates, supplier codes (incl. inactive) + Atlas hotel id. */
export async function loadPropertyCommercialBundle(
  propertyId: string,
): Promise<PropertyCommercialBundle | null> {
  const property = await findPropertyById(propertyId);
  if (!property) return null;

  const supabase = getServiceClient();

  const [contractsResult, ratesResult, codesResult, hotelResult] =
    await Promise.all([
      runSupabaseQuery(() =>
        supabase
          .from("property_contracts")
          .select("*")
          .eq("property_id", propertyId)
          .order("valid_from", { ascending: false }),
      ),
      runSupabaseQuery(() =>
        supabase
          .from("property_contracted_rates")
          .select("*")
          .eq("property_id", propertyId)
          .order("sort_order", { ascending: true })
          .order("valid_from", { ascending: true }),
      ),
      runSupabaseQuery(() =>
        supabase
          .from("property_supplier_codes")
          .select("*")
          .eq("property_id", propertyId)
          .order("supplier_key", { ascending: true }),
      ),
      runSupabaseQuery(() =>
        supabase
          .from("kb_entities")
          .select("id, address_line_1, address_line_2")
          .eq("property_id", propertyId)
          .eq("entity_type", "hotel")
          .limit(1)
          .maybeSingle(),
      ),
    ]);

  if (contractsResult.error) throw dbQueryError(contractsResult.error);
  if (ratesResult.error) throw dbQueryError(ratesResult.error);
  if (codesResult.error) throw dbQueryError(codesResult.error);
  if (hotelResult.error) throw dbQueryError(hotelResult.error);

  const linkedHotel = hotelResult.data as {
    id: string;
    address_line_1: string | null;
    address_line_2: string | null;
  } | null;

  return {
    property,
    contracts: (contractsResult.data ?? []) as PropertyContract[],
    rates: (ratesResult.data ?? []) as PropertyContractedRate[],
    supplier_codes: (codesResult.data ?? []) as PropertySupplierCode[],
    hotel_entity_id: linkedHotel?.id ?? null,
    hotel_address: linkedHotel
      ? {
          address_line_1: linkedHotel.address_line_1,
          address_line_2: linkedHotel.address_line_2,
        }
      : null,
  };
}

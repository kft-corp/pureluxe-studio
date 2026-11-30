/**
 * Studio Hotels directory — paginated Atlas hotel list + detail row.
 */
import type { ListHotelsQuery } from "@pureluxe/shared";

import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbContractStatus, KbEntity } from "../../schema";
import { escapeIlike } from "../../utils/ilike";

function oneEmbed<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

type PlaceEmbed = { name: string };

type HotelEntityRow = KbEntity & {
  kb_cities: PlaceEmbed | PlaceEmbed[] | null;
  kb_countries: PlaceEmbed | PlaceEmbed[] | null;
};

export type HotelDirectoryRow = {
  id: string;
  name: string;
  brand: string | null;
  city_name: string | null;
  country_name: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  external_key: string | null;
  property_id: string | null;
  contract_status: KbContractStatus;
  client_ready: boolean;
  active: boolean;
  website_url: string | null;
  updated_at: string;
};

export type ListHotelsDirectoryResult = {
  hotels: HotelDirectoryRow[];
  total: number;
  limit: number;
  offset: number;
};

const DIRECTORY_SELECT =
  "id, name, brand, city_id, country_id, address_line_1, address_line_2, external_key, property_id, contract_status, client_ready, active, website_url, updated_at, entity_type, kb_cities(name), kb_countries(name)";

function toDirectoryRow(row: HotelEntityRow): HotelDirectoryRow {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    city_name: oneEmbed(row.kb_cities)?.name ?? null,
    country_name: oneEmbed(row.kb_countries)?.name ?? null,
    address_line_1: row.address_line_1,
    address_line_2: row.address_line_2,
    external_key: row.external_key,
    property_id: row.property_id,
    contract_status: row.contract_status,
    client_ready: row.client_ready,
    active: row.active,
    website_url: row.website_url,
    updated_at: row.updated_at,
  };
}

/** Paginated Atlas hotels for Studio directory. */
export async function listHotelsDirectory(
  query: ListHotelsQuery,
): Promise<ListHotelsDirectoryResult> {
  const supabase = getServiceClient();
  const { q, active, linked, contract_status, client_ready, limit, offset } =
    query;

  const { data, error, count } = await runSupabaseQuery(() => {
    let request = supabase
      .from("kb_entities")
      .select(DIRECTORY_SELECT, { count: "estimated" })
      .eq("entity_type", "hotel")
      .eq("placeholder", false);

    if (active === "true") {
      request = request.eq("active", true);
    } else if (active === "false") {
      request = request.eq("active", false);
    }

    if (linked === "yes") {
      request = request.not("property_id", "is", null);
    } else if (linked === "no") {
      request = request.is("property_id", null);
    }

    if (contract_status !== "any") {
      request = request.eq("contract_status", contract_status);
    }

    if (client_ready === "true") {
      request = request.eq("client_ready", true);
    } else if (client_ready === "false") {
      request = request.eq("client_ready", false);
    }

    const trimmed = q.trim();
    if (trimmed) {
      const pattern = `%${escapeIlike(trimmed)}%`;
      request = request.or(
        [
          `name.ilike."${pattern}"`,
          `brand.ilike."${pattern}"`,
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

  const hotels = ((data ?? []) as HotelEntityRow[]).map(toDirectoryRow);

  return {
    hotels,
    total: count ?? hotels.length,
    limit,
    offset,
  };
}

/** One hotel directory row (includes inactive). */
export async function findHotelDirectoryById(
  entityId: string,
): Promise<HotelDirectoryRow | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entities")
      .select(DIRECTORY_SELECT)
      .eq("id", entityId)
      .eq("entity_type", "hotel")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  if (!data) return null;
  return toDirectoryRow(data as HotelEntityRow);
}

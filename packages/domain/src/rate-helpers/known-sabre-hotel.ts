import {
  findActiveKbCitiesByName,
  listActiveKbEntities,
  listActiveSabreCodesForPropertyIds,
  searchPropertiesRanked,
  shopCityFromStay,
} from "@pureluxe/db";

import { namesLooselyMatch } from "./match-property";

export type KnownSabreHotel = {
  hotelCode: string;
  hotelName: string;
};

const DESTINATION_FILLER = new Set([
  "the",
  "hotel",
  "hotels",
  "resort",
  "at",
  "in",
  "london",
  "tokyo",
  "paris",
  "hong",
  "kong",
]);

function brandQuery(name: string, destination: string): string {
  const destTokens = new Set(
    destination
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 1),
  );
  const tokens = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (token) =>
        token.length > 1 &&
        !DESTINATION_FILLER.has(token) &&
        !destTokens.has(token),
    );
  return tokens.join(" ").trim() || name.trim();
}

function codeFromExternalIds(ids: Record<string, unknown> | null | undefined): string | null {
  if (!ids) return null;
  for (const key of ["sabre_hotel_id", "sabre_hotel_code", "sabre_code"]) {
    const value = ids[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function pushUnique(out: KnownSabreHotel[], row: KnownSabreHotel): void {
  const code = row.hotelCode.trim();
  const name = row.hotelName.trim();
  if (!code || !name) return;
  if (out.some((hit) => hit.hotelCode.toUpperCase() === code.toUpperCase())) return;
  out.push({ hotelCode: code, hotelName: name });
}

/**
 * Known Sabre codes for a named hotel from Rate Layer / Atlas.
 * Used only after live Hotel Search returns nothing.
 */
export async function knownSabreHotelsForName(input: {
  hotelName: string;
  destination: string;
}): Promise<KnownSabreHotel[]> {
  const hotelName = input.hotelName.trim();
  const destination =
    shopCityFromStay(input.destination) || input.destination.trim();
  if (hotelName.length < 2 || !destination) return [];

  const out: KnownSabreHotel[] = [];
  const brand = brandQuery(hotelName, destination);

  const properties = await searchPropertiesRanked({
    query: brand,
    destination,
    limit: 8,
  });
  const matchedProperties = properties.filter((hit) =>
    namesLooselyMatch(hit.name, hotelName) || namesLooselyMatch(hit.name, brand),
  );
  const codes = await listActiveSabreCodesForPropertyIds(
    matchedProperties.map((hit) => hit.id),
  );
  for (const hit of matchedProperties) {
    const code = codes.get(hit.id)?.trim();
    if (code) pushUnique(out, { hotelCode: code, hotelName: hit.name });
  }

  const cities = await findActiveKbCitiesByName(destination, 4);
  const cityId = cities[0]?.id;
  // Without a known city this list covers every city, so a sister hotel could match.
  if (!cityId) return out;
  const kbRows = await listActiveKbEntities({
    q: brand,
    entity_type: "hotel",
    city_id: cityId,
    include_placeholders: false,
    include_not_yet_contracted: true,
    limit: 24,
  });
  const propertyIds = kbRows
    .map((row) => row.property_id?.trim())
    .filter((id): id is string => Boolean(id));
  const kbCodes = await listActiveSabreCodesForPropertyIds(propertyIds);

  for (const row of kbRows) {
    if (
      !namesLooselyMatch(row.name, hotelName) &&
      !namesLooselyMatch(row.name, brand) &&
      !(row.aliases ?? []).some((alias) => namesLooselyMatch(alias, hotelName))
    ) {
      continue;
    }
    const linked = row.property_id ? kbCodes.get(row.property_id)?.trim() : null;
    const code = linked || codeFromExternalIds(row.external_ids);
    if (code) pushUnique(out, { hotelCode: code, hotelName: row.name });
  }

  return out;
}

import {
  CACHE_TTL_HOTEL_MS,
  findActiveKbCitiesByName,
  findActiveKbCountryByCode,
  findActiveKbCountryById,
  findActivePropertyById,
  listActiveContractedRatesOverlappingStay,
  listActiveKbCountries,
  readHotelCatalogStamp,
  readStampedCache,
  searchActivePropertiesByName,
  searchKbHotelsByName,
  searchPropertiesRanked,
  shopCityFromStay,
  type Property,
} from "@pureluxe/db";

export type PropertyNameMatch = {
  status: "linked" | "none" | "several";
  names: string[];
  property: Property | null;
};

export type PropertyNameMatchOptions = {
  destination?: string | null;
  /** Stay dates, used only when a destination miss retries the hotel name. */
  checkIn?: string | null;
  checkOut?: string | null;
};

const LINKED_SCORE = 0.7;
const UNSURE_SCORE = 0.35;
const SCORE_GAP = 0.15;

const STOP = new Set([
  "change",
  "chnage",
  "checkout",
  "checkin",
  "from",
  "update",
  "hotel",
  "stay",
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "date",
  "dates",
  "city",
  "adults",
  "adult",
  "children",
  "child",
  "rooms",
  "room",
]);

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

/** True when two hotel labels are the same stay, allowing filler words / dashes (e.g. "Four Seasons — London at Park Lane"). */
export function namesLooselyMatch(left: string, right: string): boolean {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;

  const tokensA = significantTokens(left);
  const tokensB = significantTokens(right);
  if (tokensA.length < 2 || tokensB.length < 2) return false;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const aInB = tokensA.every((t) => setB.has(t));
  const bInA = tokensB.every((t) => setA.has(t));
  return aInB || bInA;
}

function matchesDestination(
  fields: {
    name?: string | null;
    city?: string | null;
    destination?: string | null;
    country?: string | null;
  },
  destination: string,
): boolean {
  const destParts = destination
    .split(",")
    .map((part) => normalizeName(part))
    .filter((part) => part.length >= 2);
  if (destParts.length === 0) return true;

  const haystack = normalizeName(
    [fields.city, fields.destination, fields.country, fields.name]
      .filter(Boolean)
      .join(" "),
  );
  if (!haystack) return false;

  return destParts.some((part) => haystack.includes(part));
}

function exactNameOrAlias(query: string, property: Property): boolean {
  const needle = normalizeName(query);
  if (!needle) return false;
  if (normalizeName(property.name) === needle) return true;
  const aliases = Array.isArray(property.aliases) ? property.aliases : [];
  return aliases.some((alias) => normalizeName(alias) === needle);
}

function placeParts(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  return [
    ...new Set(
      [trimmed, ...trimmed.split(",").map((part) => part.trim())].filter(
        (part) => part.length >= 2,
      ),
    ),
  ];
}

function countryKey(value: string | null | undefined): string {
  return normalizeName(value ?? "");
}

function propertyCountryKeys(property: Property): string[] {
  return [property.country, property.destination]
    .map((value) => countryKey(value))
    .filter(Boolean);
}

/**
 * Country names for a stay place: city (Baa Atoll), country name, or ISO code.
 * Empty when Atlas has no row — retry then needs an exact name or a covering contract.
 */
async function countriesForPlace(place: string): Promise<Set<string>> {
  const found = new Set<string>();
  const countries = await listActiveKbCountries();

  for (const part of placeParts(place)) {
    if (/^[A-Za-z]{2}$/.test(part)) {
      const byCode = await findActiveKbCountryByCode(part);
      const key = countryKey(byCode?.name);
      if (key) found.add(key);
    }

    const nameKey = countryKey(part);
    for (const country of countries) {
      if (countryKey(country.name) === nameKey) found.add(nameKey);
    }

    const cities = await findActiveKbCitiesByName(part);
    for (const city of cities) {
      const country = await findActiveKbCountryById(city.country_id);
      const key = countryKey(country?.name);
      if (key) found.add(key);
    }
  }

  return found;
}

async function sameCountryAsDestination(
  property: Property,
  destination: string,
): Promise<boolean> {
  try {
    const destCountries = await countriesForPlace(destination);
    if (destCountries.size === 0) return false;
    return propertyCountryKeys(property).some((key) => destCountries.has(key));
  } catch {
    return false;
  }
}

async function contractCoversStay(
  propertyId: string,
  checkIn: string | null,
  checkOut: string | null,
): Promise<boolean> {
  if (!checkIn || !checkOut || checkOut <= checkIn) return false;
  try {
    const rates = await listActiveContractedRatesOverlappingStay({
      property_id: propertyId,
      check_in: checkIn,
      check_out: checkOut,
    });
    return rates.length > 0;
  } catch {
    return false;
  }
}

type HotelPlace = {
  name: string;
  city?: string | null;
  country?: string | null;
  destination?: string | null;
};

type AskedPlace = {
  parts: string[];
  /** Countries the asked place can be in. Empty when the place is unknown. */
  countries: Set<string>;
  allCountries: Set<string>;
  isKnownCity: boolean;
};

function hasWords(text: string | null | undefined, words: string): boolean {
  return Boolean(words) && ` ${normalizeName(text ?? "")} `.includes(` ${words} `);
}

async function askedPlace(destination: string): Promise<AskedPlace> {
  const parts = placeParts(destination).map(normalizeName).filter(Boolean);
  try {
    const [countries, all, cities] = await Promise.all([
      countriesForPlace(destination),
      listActiveKbCountries(),
      findActiveKbCitiesByName(destination.split(",")[0]!.trim()),
    ]);
    return {
      parts,
      countries,
      allCountries: new Set(all.map((row) => countryKey(row.name))),
      isKnownCity: cities.length > 0,
    };
  } catch {
    return { parts, countries: new Set(), allCountries: new Set(), isKnownCity: false };
  }
}

/**
 * A sister hotel somewhere else, such as The Peninsula Tokyo for a Bangkok stay.
 * Used only after no hotel was found in the asked place. An atoll or area that is
 * not stored on the hotel is not proof, so those hotels stay.
 */
function isInAnotherPlace(query: string, hotel: HotelPlace, asked: AskedPlace): boolean {
  const inAskedPlace = asked.parts.some((part) =>
    [hotel.name, hotel.city, hotel.destination].some((text) => hasWords(text, part)),
  );

  const countries = [hotel.country, hotel.destination]
    .map(countryKey)
    .filter((key) => asked.allCountries.has(key));
  if (countries.length > 0 && asked.countries.size > 0) {
    if (!countries.some((key) => asked.countries.has(key))) return true;
  }
  if (inAskedPlace) return false;

  // The hotel's own name says another city, and the advisor did not type that city.
  const city = normalizeName(hotel.city?.split(",")[0] ?? "");
  const nameHasOtherCity =
    Boolean(city) && !asked.allCountries.has(city) && hasWords(hotel.name, city);
  if (!nameHasOtherCity || hasWords(query, city)) return false;
  return asked.isKnownCity || asked.parts.some((part) => hasWords(query, part));
}

/** Retry without destination only when the hotel is clearly the same stay. */
async function retryLinkIsSafe(
  query: string,
  property: Property,
  destination: string,
  checkIn: string | null,
  checkOut: string | null,
): Promise<boolean> {
  if (exactNameOrAlias(query, property)) return true;
  if (await sameCountryAsDestination(property, destination)) return true;
  return contractCoversStay(property.id, checkIn, checkOut);
}

function pickMatch(query: string, rows: Property[]): PropertyNameMatch {
  if (rows.length === 0) return { status: "none", names: [], property: null };

  const needle = normalizeName(query);
  const exact = rows.filter((row) => normalizeName(row.name) === needle);
  if (exact.length === 1) {
    return { status: "linked", names: [exact[0].name], property: exact[0] };
  }
  if (exact.length > 1) {
    return {
      status: "several",
      names: exact.map((row) => row.name),
      property: null,
    };
  }

  const contained = rows.filter((row) => namesLooselyMatch(row.name, query));
  if (contained.length === 1) {
    return {
      status: "linked",
      names: [contained[0].name],
      property: contained[0],
    };
  }
  if (contained.length > 1) {
    return {
      status: "several",
      names: contained.slice(0, 5).map((row) => row.name),
      property: null,
    };
  }

  return {
    status: "several",
    names: rows.slice(0, 5).map((row) => row.name),
    property: null,
  };
}

async function matchPropertyByNameOnce(
  name: string,
  destination: string | null,
  keep: (hotel: HotelPlace) => boolean = () => true,
): Promise<PropertyNameMatch> {
  const trimmed = name.trim();
  if (trimmed.length < 2) {
    return { status: "none", names: [], property: null };
  }

  try {
    const rankedRaw = await searchPropertiesRanked({
      query: trimmed,
      destination,
      limit: 8,
    });
    const ranked = destination
      ? rankedRaw.filter((hit) => matchesDestination(hit, destination))
      : rankedRaw.filter(keep);

    if (ranked.length > 0) {
      const top = ranked[0]!;
      const second = ranked[1];
      const clear =
        top.score >= LINKED_SCORE &&
        (!second || top.score - second.score >= SCORE_GAP || top.score >= 0.95);

      if (clear) {
        const property = await findActivePropertyById(top.id);
        if (property) {
          return { status: "linked", names: [property.name], property };
        }
      }

      if (top.score >= UNSURE_SCORE) {
        return {
          status: "several",
          names: ranked
            .filter((h) => h.score >= UNSURE_SCORE)
            .slice(0, 5)
            .map((h) => h.name),
          property: null,
        };
      }
    }
  } catch {
    // Fall back to ilike search when the ranked RPC is not available yet.
  }

  const directRaw = await searchActivePropertiesByName(trimmed);
  const direct = destination
    ? directRaw.filter((row) => matchesDestination(row, destination))
    : directRaw.filter(keep);
  const picked = pickMatch(trimmed, direct);
  if (picked.status !== "none") return picked;

  const token = normalizeName(trimmed)
    .split(" ")
    .filter((word) => word.length >= 5 && !STOP.has(word))
    .sort((a, b) => b.length - a.length)[0];

  if (!token || token === normalizeName(trimmed)) {
    return { status: "none", names: [], property: null };
  }

  const tokenRowsRaw = await searchActivePropertiesByName(token);
  const tokenRows = destination
    ? tokenRowsRaw.filter((row) => matchesDestination(row, destination))
    : tokenRowsRaw.filter(keep);
  return pickMatch(trimmed, tokenRows);
}

async function matchAtlasLinkedProperty(
  name: string,
  destination: string | null,
  checkIn: string | null,
  checkOut: string | null,
  keep: (hotel: HotelPlace) => boolean,
): Promise<PropertyNameMatch> {
  const none: PropertyNameMatch = { status: "none", names: [], property: null };

  const pickAtlas = async (place: string | null) => {
    try {
      return await searchKbHotelsByName({
        query: name,
        place,
        limit: 5,
      });
    } catch {
      return [];
    }
  };

  let hits = await pickAtlas(destination);
  let usedPlace = Boolean(destination);
  if (hits.length === 0 && destination) {
    hits = (await pickAtlas(null)).filter(keep);
    usedPlace = false;
  }
  if (hits.length === 0) return none;

  const top = hits[0]!;
  const second = hits[1];
  const clear =
    top.score >= LINKED_SCORE &&
    (!second || top.score - second.score >= SCORE_GAP || top.score >= 0.95);

  if (!clear) {
    const names = hits
      .filter((hit) => hit.score >= UNSURE_SCORE)
      .slice(0, 5)
      .map((hit) => hit.name);
    return names.length > 1
      ? { status: "several", names, property: null }
      : none;
  }

  const propertyId = top.property_id?.trim();
  if (!propertyId) return none;

  const property = await findActivePropertyById(propertyId);
  if (!property) return none;

  if (
    destination &&
    !usedPlace &&
    !(await retryLinkIsSafe(name, property, destination, checkIn, checkOut))
  ) {
    return none;
  }

  return { status: "linked", names: [property.name], property };
}

async function matchPropertyByNameLive(
  name: string,
  options?: PropertyNameMatchOptions,
): Promise<PropertyNameMatch> {
  const destination = options?.destination?.trim() || null;
  const checkIn = options?.checkIn?.trim() || null;
  const checkOut = options?.checkOut?.trim() || null;
  const first = await matchPropertyByNameOnce(name, destination);
  if (first.status === "linked" || first.status === "several") return first;

  // Destination text can be an atoll or area that is not stored on the hotel.
  // Retry the name alone, then keep the link only with a safeguard.
  // Sister hotels in other cities are dropped, not linked and not offered.
  let keep = (_hotel: HotelPlace) => true;
  if (destination) {
    const asked = await askedPlace(destination);
    keep = (hotel) => !isInAnotherPlace(name, hotel, asked);
    const retry = await matchPropertyByNameOnce(name, null, keep);
    if (retry.status === "several") return retry;
    if (
      retry.status === "linked" &&
      retry.property &&
      (await retryLinkIsSafe(name, retry.property, destination, checkIn, checkOut))
    ) {
      return retry;
    }
  }

  // Rate Layer miss: Atlas can still point at a linked properties row.
  return matchAtlasLinkedProperty(name, destination, checkIn, checkOut, keep);
}

/**
 * Match a typed hotel to one active property (aliases + fuzzy score).
 * One clear name links. Several close matches stay unlinked so the advisor can choose.
 * If a destination filter finds nothing, retry the name and keep a safe unique link.
 */
export async function matchPropertyByName(
  name: string,
  options?: PropertyNameMatchOptions,
): Promise<PropertyNameMatch> {
  const trimmed = name.trim();
  const destination =
    shopCityFromStay(options?.destination) || options?.destination?.trim() || null;
  const checkIn = options?.checkIn?.trim() || null;
  const checkOut = options?.checkOut?.trim() || null;
  if (trimmed.length < 2) {
    return { status: "none", names: [], property: null };
  }
  return readStampedCache({
    key: `hotel-match:v2:${trimmed.toLowerCase()}|${destination?.toLowerCase() ?? ""}|${checkIn ?? ""}|${checkOut ?? ""}`,
    stamp: readHotelCatalogStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () =>
      matchPropertyByNameLive(trimmed, { destination, checkIn, checkOut }),
  });
}

import type { StoredRateSearch } from "@pureluxe/db";

/** Stable key so we can skip re-showing the rate card when search context is unchanged. */
function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function hotelNamesMatch(a: string, b: string): boolean {
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return false;
  return left === right;
}

function agesKey(ages: number[] | undefined): string {
  return [...(ages ?? [])]
    .filter((age) => Number.isFinite(age) && age >= 0)
    .map((age) => String(Math.floor(age)))
    .sort((left, right) => Number(left) - Number(right))
    .join(",");
}

function programmesKey(labels: string[] | undefined): string {
  const cleaned = [...(labels ?? [])]
    .map(norm)
    .filter(Boolean)
    .sort();
  return cleaned.length > 0 ? cleaned.join("|") : "auto";
}

function currencyKey(value: string | null | undefined): string {
  const code = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{3}$/.test(code) ? code : "native";
}

function occupancyKey(
  rooms: RateSearchContext["roomOccupancies"] | undefined,
): string {
  if (!rooms?.length) return "even";
  return rooms
    .map((row) => {
      const adults = Number.isFinite(row.adults) ? Math.floor(row.adults) : 0;
      const children = Number.isFinite(row.children) ? Math.floor(row.children ?? 0) : 0;
      return `${adults}a${children}c:${agesKey(row.childAges)}`;
    })
    .sort()
    .join("|");
}

/**
 * Trip search context: dates, party, ages, rooms, hotels, currency, programmes.
 * Room costs are omitted — live rates can tick slightly and must not re-open the table
 * after markup / sell changes (founder #5).
 */
function buildFingerprint(input: RateSearchContext): string {
  const hotelKey = [...input.hotels].map(norm).filter(Boolean).sort().join("|");
  return [
    norm(input.destination),
    input.checkIn,
    input.checkOut,
    String(input.adults),
    String(input.children),
    String(input.infants ?? 0),
    agesKey(input.childAges),
    String(input.rooms),
    occupancyKey(input.roomOccupancies),
    hotelKey,
    currencyKey(input.currency),
    programmesKey(input.ratePrograms),
    input.includeNegotiated === false ? "public" : "partner",
  ].join("\n");
}

type OutcomeForFingerprint = {
  hotel: string;
};

/** Fingerprint of a just-finished multi-hotel search. */
export function fingerprintFromOutcomes(
  input: Omit<RateSearchContext, "hotels"> & {
    hotels: OutcomeForFingerprint[] | string[];
  },
): string {
  const hotels = input.hotels.map((hotel) =>
    typeof hotel === "string" ? hotel : hotel.hotel,
  );
  return buildFingerprint({ ...input, hotels });
}

function hotelsFromStored(search: StoredRateSearch): string[] {
  const metaHotels = Array.isArray(search.event.meta?.hotels)
    ? search.event.meta.hotels.filter((name): name is string => typeof name === "string")
    : [];
  if (metaHotels.length > 0) return metaHotels;
  return [
    ...new Set(
      search.results
        .map((row) => row.property_name)
        .filter((name): name is string => Boolean(name?.trim())),
    ),
  ];
}

function agesFromStored(search: StoredRateSearch): number[] {
  const raw = search.event.meta?.child_ages;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (age): age is number => typeof age === "number" && Number.isFinite(age) && age >= 0,
  );
}

function currencyFromStored(search: StoredRateSearch): string | null {
  const raw = search.event.meta?.currency;
  return typeof raw === "string" && raw.trim() ? raw.trim().toUpperCase() : null;
}

function programmesFromStored(search: StoredRateSearch): string[] {
  const raw = search.event.meta?.rate_programs;
  if (!Array.isArray(raw)) return [];
  return raw.filter((label): label is string => typeof label === "string");
}

function includeNegotiatedFromStored(search: StoredRateSearch): boolean {
  return search.event.meta?.include_negotiated !== false;
}

function infantsFromStored(search: StoredRateSearch): number {
  const raw = search.event.meta?.infants;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0
    ? Math.floor(raw)
    : 0;
}

function occupancyFromStored(
  search: StoredRateSearch,
): RateSearchContext["roomOccupancies"] {
  const raw = search.event.meta?.room_occupancies;
  if (!Array.isArray(raw)) return undefined;
  const rooms = raw.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (typeof item.adults !== "number" || !Number.isFinite(item.adults)) return [];
    const childAges = Array.isArray(item.childAges)
      ? item.childAges.filter(
          (age): age is number => typeof age === "number" && Number.isFinite(age),
        )
      : Array.isArray(item.child_ages)
        ? item.child_ages.filter(
            (age): age is number => typeof age === "number" && Number.isFinite(age),
          )
        : undefined;
    return [
      {
        adults: item.adults,
        children:
          typeof item.children === "number" && Number.isFinite(item.children)
            ? item.children
            : 0,
        childAges,
      },
    ];
  });
  return rooms.length > 0 ? rooms : undefined;
}

function fingerprintMeta(search: StoredRateSearch): string | null {
  const raw = search.event.meta?.fingerprint;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/**
 * Stored fingerprint must exist and match the shop event fields.
 * A missing or drifted fingerprint means the shop is not safe to reuse.
 */
export function storedShopFingerprintIsCurrent(search: StoredRateSearch): boolean {
  const stored = fingerprintMeta(search);
  if (!stored) return false;
  return stored === fingerprintFromStored(search);
}

/** Fingerprint of the trip's previous open rate search. */
export function fingerprintFromStored(search: StoredRateSearch): string {
  return buildFingerprint({
    destination: search.event.destination_text ?? "",
    checkIn: search.event.check_in ?? "",
    checkOut: search.event.check_out ?? "",
    adults: search.event.adults ?? 0,
    children: search.event.children ?? 0,
    infants: infantsFromStored(search),
    childAges: agesFromStored(search),
    rooms: search.event.rooms ?? 0,
    roomOccupancies: occupancyFromStored(search),
    hotels: hotelsFromStored(search),
    currency: currencyFromStored(search),
    ratePrograms: programmesFromStored(search),
    includeNegotiated: includeNegotiatedFromStored(search),
  });
}

export type RateSearchContext = {
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants?: number;
  childAges?: number[];
  rooms: number;
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
  hotels: string[];
  currency?: string | null;
  ratePrograms?: string[];
  includeNegotiated?: boolean;
};

function storedFamilyAgesMissing(previous: StoredRateSearch): boolean {
  const children = previous.event.children ?? 0;
  if (children <= 0) return false;
  return agesFromStored(previous).length < children;
}

function samePartyAndDates(
  previous: StoredRateSearch,
  next: Omit<RateSearchContext, "hotels">,
): boolean {
  if (storedFamilyAgesMissing(previous)) return false;
  return (
    norm(previous.event.destination_text ?? "") === norm(next.destination) &&
    (previous.event.check_in ?? "") === next.checkIn &&
    (previous.event.check_out ?? "") === next.checkOut &&
    (previous.event.adults ?? 0) === next.adults &&
    (previous.event.children ?? 0) === next.children &&
    infantsFromStored(previous) === (next.infants ?? 0) &&
    agesKey(agesFromStored(previous)) === agesKey(next.childAges) &&
    (previous.event.rooms ?? 0) === next.rooms &&
    occupancyKey(occupancyFromStored(previous)) ===
      occupancyKey(next.roomOccupancies) &&
    currencyKey(currencyFromStored(previous)) === currencyKey(next.currency) &&
    programmesKey(programmesFromStored(previous)) ===
      programmesKey(next.ratePrograms) &&
    includeNegotiatedFromStored(previous) === (next.includeNegotiated !== false)
  );
}

/** True when every requested hotel was already in the previous search. */
export function hotelsCoveredByPrevious(
  previousHotels: string[],
  requestedHotels: string[],
): boolean {
  if (requestedHotels.length === 0) return true;
  return requestedHotels.every((requested) =>
    previousHotels.some((previous) => hotelNamesMatch(previous, requested)),
  );
}

/**
 * Same dates/party/ages/rooms/currency/programmes and requested hotels ⊆ previous hotel set.
 * Markup-only turns often re-call rates_search for one hotel already on screen —
 * treat that as covered so we do not re-show the table or overwrite the multi-hotel snapshot.
 */
export function previousSearchCoversRequest(
  previous: StoredRateSearch,
  next: RateSearchContext,
): boolean {
  if (!samePartyAndDates(previous, next)) return false;
  return hotelsCoveredByPrevious(hotelsFromStored(previous), next.hotels);
}

/** Show the rate card only when context is new or the hotel set grew / changed. */
export function shouldShowCompareCard(input: {
  previous: StoredRateSearch | null;
  next: RateSearchContext;
}): boolean {
  if (!input.previous) return true;
  if (previousSearchCoversRequest(input.previous, input.next)) return false;
  return fingerprintFromStored(input.previous) !== buildFingerprint(input.next);
}

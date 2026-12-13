import {
  CACHE_TTL_HOTEL_MS,
  findActivePropertyById,
  readHotelCatalogStamp,
  readStampedCache,
  searchActivePropertiesByName,
  searchPropertiesRanked,
  type Property,
} from "@pureluxe/db";

export type PropertyNameMatch = {
  status: "linked" | "none" | "several";
  names: string[];
  property: Property | null;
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

async function matchPropertyByNameLive(
  name: string,
  options?: { destination?: string | null },
): Promise<PropertyNameMatch> {
  const trimmed = name.trim();
  const destination = options?.destination?.trim() || null;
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
      : rankedRaw;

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
    : directRaw;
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
    : tokenRowsRaw;
  return pickMatch(trimmed, tokenRows);
}

/**
 * Match a typed hotel to one active property (aliases + fuzzy score).
 * One clear name links. Several close matches stay unlinked so the advisor can choose.
 */
export async function matchPropertyByName(
  name: string,
  options?: { destination?: string | null },
): Promise<PropertyNameMatch> {
  const trimmed = name.trim();
  const destination = options?.destination?.trim() || null;
  if (trimmed.length < 2) {
    return { status: "none", names: [], property: null };
  }
  return readStampedCache({
    key: `hotel-match:${trimmed.toLowerCase()}|${destination?.toLowerCase() ?? ""}`,
    stamp: readHotelCatalogStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => matchPropertyByNameLive(trimmed, { destination }),
  });
}

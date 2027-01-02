import { shopCityFromStay } from "@pureluxe/db";
import type { SabreDiscoverHotel } from "@pureluxe/rates";

import { knownSabreHotelsForName } from "./known-sabre-hotel";
import { namesLooselyMatch } from "./match-property";
import { discoverOpenHotelsByNameDetailed } from "./open-gds-fill";

export type OpenHotelRateResolve =
  | {
      status: "clear";
      hotelCode: string;
      hotelName: string;
    }
  | {
      status: "several";
      names: string[];
    }
  | {
      status: "none";
      /** True only when Sabre Hotel Search actually ran and found no usable hotel. */
      searched: boolean;
    };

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

function clipSabreName(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 20) return trimmed;
  const cut = trimmed.slice(0, 20);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace >= 3 ? cut.slice(0, lastSpace) : cut).trim();
}

/** Sabre HotelName accepts about 20 chars. Prefer a distinctive fragment over a sliced full name. */
export function sabreNameSearchKeys(hotelName: string): string[] {
  const keys: string[] = [];
  const push = (value: string) => {
    const key = clipSabreName(value);
    if (key.length < 3) return;
    if (keys.some((row) => row.toLowerCase() === key.toLowerCase())) return;
    keys.push(key);
  };

  const compact = hotelName
    .replace(/[,—–-]+/g, " ")
    .replace(/\b(the|hotel|hotels|resort|resorts)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  push(compact);
  const tokens = significantTokens(compact);
  if (tokens.length >= 2) push(tokens.slice(0, 2).join(" "));
  if (tokens[0] && tokens[0].length >= 5) push(tokens[0]);
  push(hotelName);
  return keys.slice(0, 3);
}

function extraTokenCount(query: string, hotelName: string): number {
  const queryTokens = new Set(significantTokens(query));
  return significantTokens(hotelName).filter((token) => !queryTokens.has(token))
    .length;
}

/** When several names match, keep the one closest to the asked hotel. */
function pickClearMainHotel(
  query: string,
  hits: SabreDiscoverHotel[],
): SabreDiscoverHotel | null {
  if (hits.length === 0) return null;
  const scored = hits.map((hit) => ({
    hit,
    extra: extraTokenCount(query, hit.hotelName),
  }));
  const minExtra = Math.min(...scored.map((row) => row.extra));
  const best = scored.filter((row) => row.extra === minExtra);
  if (best.length !== 1) return null;
  return best[0]!.hit;
}

function clearHit(hit: SabreDiscoverHotel): OpenHotelRateResolve {
  return {
    status: "clear",
    hotelCode: hit.hotelCode.trim(),
    hotelName: hit.hotelName.trim(),
  };
}

/**
 * Confidence gate for Sabre Hotel Search hits (industry: resolve then price).
 * Clear name match → shop by code. Several → ask. None → no live path.
 */
export function pickOpenHotelMatch(
  query: string,
  hits: SabreDiscoverHotel[],
): OpenHotelRateResolve {
  if (hits.length === 0) return { status: "none", searched: true };

  const needle = normalizeName(query);
  const exact = hits.filter((hit) => normalizeName(hit.hotelName) === needle);
  if (exact.length === 1) return clearHit(exact[0]!);
  if (exact.length > 1) {
    return {
      status: "several",
      names: exact.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5),
    };
  }

  const loose = hits.filter((hit) => namesLooselyMatch(hit.hotelName, query));
  if (loose.length === 1) return clearHit(loose[0]!);
  if (loose.length > 1) {
    const main = pickClearMainHotel(query, loose);
    if (main) return clearHit(main);
    return {
      status: "several",
      names: loose.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5),
    };
  }

  // No exact/loose name confidence — ask rather than auto-shop a weak Sabre hit.
  const names = hits.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5);
  if (names.length === 0) return { status: "none", searched: true };
  return { status: "several", names };
}

async function discoverHitsForName(
  destination: string,
  hotelName: string,
): Promise<{ hits: SabreDiscoverHotel[]; searched: boolean }> {
  const byCode = new Map<string, SabreDiscoverHotel>();
  let searched = false;
  for (const key of sabreNameSearchKeys(hotelName)) {
    const discovered = await discoverOpenHotelsByNameDetailed({
      place: destination,
      hotelName: key,
      maxResults: 5,
    });
    searched = searched || discovered.searched;
    if (discovered.skipReason === "error") break;
    for (const hit of discovered.hits) {
      const code = hit.hotelCode.trim();
      if (!code || byCode.has(code)) continue;
      byCode.set(code, hit);
    }
    const picked = pickOpenHotelMatch(hotelName, [...byCode.values()]);
    if (picked.status === "clear") break;
    // Extra name keys help only when Sabre returned nothing. If it already
    // returned hotels, keep matching those instead of spending another search.
    if (discovered.hits.length > 0) break;
  }
  return { hits: [...byCode.values()], searched };
}

/**
 * When PureLuxe has no shoppable property for the typed name, resolve a live
 * Sabre hotel code via Hotel Search (destination + name). Logging happens after
 * a successful shop or a genuine named miss.
 */
export async function resolveOpenHotelForRates(input: {
  destination: string;
  hotelName: string;
}): Promise<OpenHotelRateResolve> {
  const hotelName = input.hotelName.trim();
  const destination =
    shopCityFromStay(input.destination) || input.destination.trim();
  if (hotelName.length < 2 || !destination) {
    return { status: "none", searched: false };
  }

  const discovered = await discoverHitsForName(destination, hotelName);
  const picked = pickOpenHotelMatch(hotelName, discovered.hits);
  if (picked.status === "clear" && !picked.hotelCode) {
    return { status: "none", searched: discovered.searched };
  }
  if (picked.status === "none") {
    // Fall through to known-code retry; searched comes from discover below.
  } else {
    return picked;
  }

  const known = await knownSabreHotelsForName({ hotelName, destination });
  if (known.length === 1) {
    return {
      status: "clear",
      hotelCode: known[0]!.hotelCode,
      hotelName: known[0]!.hotelName,
    };
  }
  if (known.length > 1) {
    return {
      status: "several",
      names: known.map((row) => row.hotelName).slice(0, 5),
    };
  }
  return { status: "none", searched: discovered.searched };
}

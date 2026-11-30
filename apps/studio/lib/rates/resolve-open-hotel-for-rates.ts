import type { SabreDiscoverHotel } from "@pureluxe/rates";

import { namesLooselyMatch } from "@/lib/rates/match-property";
import { discoverOpenHotelsByName } from "@/lib/rates/open-gds-fill";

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
    };

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Confidence gate for Sabre Hotel Search hits (industry: resolve then price).
 * Clear name match → shop by code. Several → ask. None → no live path.
 */
export function pickOpenHotelMatch(
  query: string,
  hits: SabreDiscoverHotel[],
): OpenHotelRateResolve {
  if (hits.length === 0) return { status: "none" };

  const needle = normalizeName(query);
  const exact = hits.filter((hit) => normalizeName(hit.hotelName) === needle);
  if (exact.length === 1) {
    const hit = exact[0]!;
    return {
      status: "clear",
      hotelCode: hit.hotelCode.trim(),
      hotelName: hit.hotelName.trim(),
    };
  }
  if (exact.length > 1) {
    return {
      status: "several",
      names: exact.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5),
    };
  }

  const loose = hits.filter((hit) => namesLooselyMatch(hit.hotelName, query));
  if (loose.length === 1) {
    const hit = loose[0]!;
    return {
      status: "clear",
      hotelCode: hit.hotelCode.trim(),
      hotelName: hit.hotelName.trim(),
    };
  }
  if (loose.length > 1) {
    return {
      status: "several",
      names: loose.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5),
    };
  }

  // No exact/loose name confidence — ask rather than auto-shop a weak Sabre hit.
  const names = hits.map((hit) => hit.hotelName.trim()).filter(Boolean).slice(0, 5);
  if (names.length === 0) return { status: "none" };
  return { status: "several", names };
}

/**
 * When PureLuxe has no shoppable property for the typed name, resolve a live
 * Sabre hotel code via Hotel Search (destination + name). Never writes DB rows.
 */
export async function resolveOpenHotelForRates(input: {
  destination: string;
  hotelName: string;
}): Promise<OpenHotelRateResolve> {
  const hotelName = input.hotelName.trim();
  const destination = input.destination.trim();
  if (hotelName.length < 2 || !destination) return { status: "none" };

  const hits = await discoverOpenHotelsByName({
    place: destination,
    hotelName,
    maxResults: 5,
  });
  const picked = pickOpenHotelMatch(hotelName, hits);
  if (picked.status === "clear" && !picked.hotelCode) return { status: "none" };
  return picked;
}

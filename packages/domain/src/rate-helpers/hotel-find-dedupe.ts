import type { FoundHotel } from "./find-hotels-types";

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

function foldHotelName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 0 && !NAME_FILLER.has(token))
    .join(" ");
}

function sourceKeepRank(hotel: FoundHotel): number {
  if (hotel.source === "rate_layer") return 3;
  if (hotel.source === "atlas") return 2;
  if (hotel.source === "open_gds") return 1;
  return 0;
}

/** True when two shortlist rows are the same stay. */
export function sameFoundHotel(left: FoundHotel, right: FoundHotel): boolean {
  const leftId = left.property_id?.trim();
  const rightId = right.property_id?.trim();
  if (leftId && rightId && leftId === rightId) return true;

  const leftCode = left.sabre_hotel_code?.trim();
  const rightCode = right.sabre_hotel_code?.trim();
  if (leftCode && rightCode && leftCode === rightCode) return true;

  const leftName = foldHotelName(left.name);
  const rightName = foldHotelName(right.name);
  return Boolean(leftName && rightName && leftName === rightName);
}

function mergeFoundHotel(kept: FoundHotel, extra: FoundHotel): FoundHotel {
  const winner =
    sourceKeepRank(extra) > sourceKeepRank(kept)
      ? extra
      : sourceKeepRank(kept) > sourceKeepRank(extra)
        ? kept
        : kept.shoppable || !extra.shoppable
          ? kept
          : extra;
  const loser = winner === kept ? extra : kept;
  return {
    ...loser,
    ...winner,
    area: winner.area ?? loser.area,
    partner: winner.partner ?? loser.partner,
    why: winner.why ?? loser.why,
    choose_if: winner.choose_if ?? loser.choose_if,
    property_id: winner.property_id ?? loser.property_id,
    sabre_hotel_code: winner.sabre_hotel_code ?? loser.sabre_hotel_code,
    sabre_status: winner.sabre_status ?? loser.sabre_status,
    shoppable: winner.shoppable || loser.shoppable,
    contracted: winner.contracted || loser.contracted,
    amenities:
      (winner.amenities?.length ?? 0) > 0 ? winner.amenities : loser.amenities,
    dining_notes: winner.dining_notes ?? loser.dining_notes,
    wellness_notes: winner.wellness_notes ?? loser.wellness_notes,
    best_for: (winner.best_for?.length ?? 0) > 0 ? winner.best_for : loser.best_for,
    not_ideal_for:
      (winner.not_ideal_for?.length ?? 0) > 0
        ? winner.not_ideal_for
        : loser.not_ideal_for,
    guide_rating: winner.guide_rating ?? loser.guide_rating,
    guide_score_factors:
      Object.keys(winner.guide_score_factors ?? {}).length > 0
        ? winner.guide_score_factors
        : loser.guide_score_factors,
  };
}

/**
 * Keep one row per stay. Prefer Rate Layer, then shoppable, and copy missing notes.
 */
export function dedupeFoundHotels(hotels: FoundHotel[]): FoundHotel[] {
  const out: FoundHotel[] = [];
  for (const hotel of hotels) {
    const index = out.findIndex((row) => sameFoundHotel(row, hotel));
    if (index < 0) {
      out.push(hotel);
      continue;
    }
    out[index] = mergeFoundHotel(out[index]!, hotel);
  }
  return out;
}

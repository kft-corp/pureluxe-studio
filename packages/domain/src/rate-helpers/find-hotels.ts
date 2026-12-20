import {
  CACHE_TTL_HOTEL_MS,
  guideQualityScore,
  readDiscoverPlaceStamp,
  readHotelCatalogStamp,
  readStampedCache,
  listActiveHotelsInDestination,
  listKbExperiencesForPlaceSuggest,
  listKbHotelSuggestByPropertyIds,
  listKbHotelsForPlaceSuggest,
  listActiveSabreCodesForPropertyIds,
  listActiveContractPropertyIds,
  listPropertyPriceBands,
  listPropertySabreStatuses,
  hotelPlaceKey,
  normalizeHotelPlace,
  searchKbHotelsByName,
  searchPropertiesRanked,
  softChooseIfForParty,
  typicalNightlyForProperty,
  type HotelPriceTier,
  type HotelSuggestParty,
  type KbExperienceSuggestHit,
  type KbHotelSuggestHit,
  type PropertySearchHit,
} from "@pureluxe/db";
import { hotelMessages, rateMessages } from "@pureluxe/shared";

import { filterShoppablePropertyIds } from "./property-shoppable";

import {
  type FindHotelsInput,
  type FindHotelsResult,
  type FoundExperience,
  type FoundHotel,
} from "./find-hotels-types";
import { findNamedOpenHotel } from "./find-named-open-hotel";
import { dedupeFoundHotels, sameFoundHotel } from "./hotel-find-dedupe";
import {
  fillStayNotesFromMatch,
  realHotelStyleTags,
  sanitizeFoundHotelNotes,
} from "./hotel-find-notes";
import {
  stayMatchForHotel,
  stayMatchRankValue,
  stayNeedsFromRankContext,
  type StayNeed,
} from "./hotel-stay-match";
import {
  filterHotelsByBudget,
  hotelFindBudgetNote,
  parseHotelFindBudget,
} from "./hotel-find-budget";
import { attachHotelFindFromPrices } from "./hotel-find-from-price";
import { mapMissingSabreCodes } from "./map-shortlist-sabre";
import { fillOpenGdsIfThin } from "./open-gds-fill";

export type {
  FindHotelsInput,
  FindHotelsResult,
  FoundExperience,
  FoundHotel,
} from "./find-hotels-types";

const LINKED_SCORE = 0.7;
const UNSURE_SCORE = 0.35;
const SCORE_GAP = 0.15;
const PRICE_BAND_TOLERANCE = 0.2;
/** Default shortlist size for destination / similar / tier suggest. */
const DEFAULT_SUGGEST_LIMIT = 3;
const EXPERIENCE_ACTIVITY_LIMIT = 3;
const EXPERIENCE_RESTAURANT_LIMIT = 2;

function emptyDecisionFields(): Pick<
  FoundHotel,
  | "property_id"
  | "sabre_hotel_code"
  | "area"
  | "partner"
  | "why"
  | "choose_if"
  | "guide_rating"
  | "guide_score_factors"
> {
  return {
    property_id: null,
    sabre_hotel_code: null,
    area: null,
    partner: null,
    why: null,
    choose_if: null,
    guide_rating: null,
    guide_score_factors: {},
  };
}

function toFound(hit: PropertySearchHit): FoundHotel {
  return {
    name: hit.name,
    destination: hit.destination,
    city: hit.city,
    country: hit.country,
    tier: hit.price_tier,
    style_tags: hit.style_tags,
    score: hit.score,
    shoppable: true,
    contracted: false,
    source: "rate_layer",
    badge: "Open",
    ...emptyDecisionFields(),
    property_id: hit.id,
  };
}

function toFoundAtlas(
  hit: KbHotelSuggestHit,
  party?: HotelSuggestParty | null,
): FoundHotel {
  const linked = Boolean(hit.property_id);
  return {
    name: hit.name,
    destination: hit.city ?? hit.country,
    city: hit.city,
    country: hit.country,
    tier: hit.luxury_band,
    style_tags: hit.style_tags,
    score: hit.score,
    shoppable: linked,
    contracted: false,
    source: "atlas",
    badge: linked ? "Open" : "Preferred",
    property_id: hit.property_id,
    sabre_hotel_code: null,
    area: hit.area,
    partner: hit.partner,
    why: hit.why,
    choose_if: softChooseIfForParty(hit.choose_if, party),
    guide_rating: hit.guide_score,
    guide_score_factors: hit.guide_score_factors ?? {},
    amenities: hit.amenities ?? [],
    dining_notes: hit.dining_notes ?? null,
    wellness_notes: hit.wellness_notes ?? null,
    best_for: hit.best_for ?? [],
    not_ideal_for: hit.not_ideal_for ?? [],
  };
}

function applyAtlasMeta(
  hotel: FoundHotel,
  hit: KbHotelSuggestHit,
  party?: HotelSuggestParty | null,
): FoundHotel {
  const factors = hit.guide_score_factors ?? {};
  return {
    ...hotel,
    area: hit.area ?? hotel.area,
    partner: hit.partner ?? hotel.partner,
    why: hit.why ?? hotel.why,
    choose_if:
      softChooseIfForParty(hit.choose_if ?? hotel.choose_if, party) ??
      hotel.choose_if,
    guide_rating: hit.guide_score ?? hotel.guide_rating,
    guide_score_factors:
      Object.keys(factors).length > 0 ? factors : hotel.guide_score_factors,
    style_tags:
      realHotelStyleTags(hotel.style_tags).length > 0
        ? realHotelStyleTags(hotel.style_tags)
        : realHotelStyleTags(hit.style_tags),
    tier: hotel.tier ?? hit.luxury_band,
    amenities: hit.amenities ?? hotel.amenities ?? [],
    dining_notes: hit.dining_notes ?? hotel.dining_notes ?? null,
    wellness_notes: hit.wellness_notes ?? hotel.wellness_notes ?? null,
    best_for: hit.best_for ?? hotel.best_for ?? [],
    not_ideal_for: hit.not_ideal_for ?? hotel.not_ideal_for ?? [],
  };
}

function toFoundExperience(hit: KbExperienceSuggestHit): FoundExperience {
  return {
    kind: hit.kind,
    name: hit.name,
    city: hit.city,
    guide_type: hit.guide_type,
    who_it_suits: hit.who_it_suits,
    lead_time: hit.lead_time,
    veg_jain: hit.veg_jain,
    why: hit.why,
  };
}

/** Prefer majority hotel city, else destination string. */
function experiencePlaceHint(
  hotels: FoundHotel[],
  destination: string | null,
): string | null {
  const counts = new Map<string, number>();
  for (const hotel of hotels) {
    const city = hotel.city?.trim();
    if (!city) continue;
    counts.set(city, (counts.get(city) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [city, count] of counts) {
    if (count > bestCount) {
      best = city;
      bestCount = count;
    }
  }
  if (best) return best;
  const dest = destination?.trim();
  if (dest) return dest;
  return hotels[0]?.destination?.trim() || hotels[0]?.country?.trim() || null;
}

async function attachExperiences(
  result: Omit<
    FindHotelsResult,
    "experiences" | "also_matched" | "from_price_unconfirmed"
  > & {
    also_matched?: string[];
    from_price_unconfirmed?: string[];
  },
  place: string | null,
  include: boolean,
  party?: HotelSuggestParty | null,
): Promise<FindHotelsResult> {
  const base: FindHotelsResult = {
    hotels: result.hotels,
    experiences: [],
    did_you_mean: result.did_you_mean,
    also_matched: result.also_matched ?? [],
    from_price_unconfirmed: result.from_price_unconfirmed ?? [],
    note: result.note,
  };
  if (!include || result.hotels.length === 0) return base;
  const hint = experiencePlaceHint(result.hotels, place);
  if (!hint) return base;
  const kids = typeof party?.children === "number" ? party.children : 0;
  const prefHints = (party?.prefHints ?? []).filter(Boolean);
  const prefText = prefHints.join(" ");
  try {
    const rows = await listKbExperiencesForPlaceSuggest({
      place: hint,
      activityLimit: EXPERIENCE_ACTIVITY_LIMIT,
      restaurantLimit: EXPERIENCE_RESTAURANT_LIMIT,
      preferFamily: kids > 0,
      preferCouples: kids === 0 && party?.adults === 2,
      preferVeg: /\bvegetarian\b|\bvegan\b|\bjain\b|\bveg\b/i.test(prefText),
      preferMobility: /mobil|wheelchair|accessib|step-?free|limited walking/i.test(prefText),
      prefHints,
    });
    return { ...base, experiences: rows.map(toFoundExperience) };
  } catch {
    return base;
  }
}

/** True when Rate Layer / contract / live code can price this hit. */
function isShoppableHit(hotel: FoundHotel): boolean {
  if (hotel.shoppable) return true;
  if (hotel.contracted) return true;
  if (hotel.sabre_hotel_code?.trim()) return true;
  return false;
}

/**
 * Shoppable Rate Layer → other shoppable → Preferred (Atlas) → Open without code,
 * then guide quality.
 */
function sourceRank(hotel: FoundHotel): number {
  if (isShoppableHit(hotel) && hotel.source === "rate_layer") return 4;
  if (isShoppableHit(hotel)) return 3;
  if (hotel.source === "atlas") return 2;
  if (hotel.source === "open_gds") return 1;
  return 0;
}

/**
 * Mark real shoppability (live code and/or active contract). Rate Layer membership
 * alone is not enough — guide-only linked rows become Preferred.
 */
async function applyShoppableFlags(hotels: FoundHotel[]): Promise<FoundHotel[]> {
  if (hotels.length === 0) return hotels;
  const propertyIds = hotels
    .map((hotel) => hotel.property_id?.trim())
    .filter((id): id is string => Boolean(id));
  const [shoppableIds, contractedIds, sabreStatuses, sabreCodes] = await Promise.all([
    filterShoppablePropertyIds(propertyIds),
    listActiveContractPropertyIds(propertyIds),
    listPropertySabreStatuses(propertyIds),
    listActiveSabreCodesForPropertyIds(propertyIds),
  ]);

  return hotels.map((hotel) => {
    const mappedCode = hotel.property_id
      ? sabreCodes.get(hotel.property_id)?.trim() || null
      : null;
    const sabreHotelCode = hotel.sabre_hotel_code?.trim() || mappedCode;
    const contracted = Boolean(
      hotel.property_id && contractedIds.has(hotel.property_id),
    );
    if (hotel.source === "open_gds") {
      const shoppable = Boolean(sabreHotelCode);
      return {
        ...hotel,
        shoppable,
        contracted,
        sabre_hotel_code: sabreHotelCode,
        sabre_status: shoppable ? ("mapped" as const) : ("unchecked" as const),
      };
    }
    const shoppable = Boolean(
      (hotel.property_id && shoppableIds.has(hotel.property_id)) ||
        sabreHotelCode,
    );
    const sabreStatus = hotel.property_id
      ? sabreStatuses.get(hotel.property_id)
      : undefined;
    return {
      ...hotel,
      shoppable,
      contracted,
      sabre_hotel_code: sabreHotelCode,
      badge: contracted
        ? ("Contracted" as const)
        : shoppable
          ? ("Open" as const)
          : ("Preferred" as const),
      ...(sabreHotelCode
        ? { sabre_status: "mapped" as const }
        : sabreStatus
          ? { sabre_status: sabreStatus }
          : {}),
    };
  });
}

/**
 * Keep shortlist size, but guarantee at least one shoppable pick when the pool has any
 * (multi-city: each stay should get a priceable option when one exists).
 */
function withStayMatch(hotels: FoundHotel[], needs: StayNeed[]): FoundHotel[] {
  if (needs.length === 0) {
    return hotels.map((hotel) => {
      const { stay_match: _stayMatch, ...row } = hotel;
      return row;
    });
  }
  return hotels.map((hotel) => ({
    ...hotel,
    stay_match: stayMatchForHotel(hotel, needs),
  }));
}

/** Drop proven clashes when at least one hotel remains. */
function dropHardFails(hotels: FoundHotel[], needs: StayNeed[]): FoundHotel[] {
  if (needs.length === 0) return hotels;
  const kept = hotels.filter((hotel) => hotel.stay_match?.hard_fail !== true);
  return kept.length > 0 ? kept : hotels;
}

const ALSO_MATCHED_CAP = 10;
const LIVE_MAP_CAP = 10;

function alsoMatchedNames(
  ranked: FoundHotel[],
  shortlist: FoundHotel[],
): string[] {
  const shown = new Set(
    shortlist.map((hotel) => hotel.name.trim().toLowerCase()).filter(Boolean),
  );
  const names: string[] = [];
  for (const hotel of ranked) {
    if (isShoppableHit(hotel)) continue;
    const name = hotel.name.trim();
    if (!name || shown.has(name.toLowerCase())) continue;
    if (names.some((row) => row.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
    if (names.length >= ALSO_MATCHED_CAP) break;
  }
  return names;
}

/** Live-map only hotels that can still change the shoppable shortlist. */
function hotelsToLiveMap(ranked: FoundHotel[], limit: number): FoundHotel[] {
  const top = ranked.slice(0, limit);
  const shoppableCount = ranked.filter(isShoppableHit).length;
  if (
    top.length > 0 &&
    top.every(isShoppableHit) &&
    shoppableCount >= Math.min(limit, ranked.length)
  ) {
    return [];
  }

  const out: FoundHotel[] = [];
  const push = (hotel: FoundHotel) => {
    if (isShoppableHit(hotel)) return;
    if (out.some((row) => sameFoundHotel(row, hotel))) return;
    out.push(hotel);
  };

  for (const hotel of top) push(hotel);
  if (shoppableCount < limit) {
    for (const hotel of ranked) {
      if (out.length >= LIVE_MAP_CAP) break;
      push(hotel);
    }
  }
  return out.slice(0, LIVE_MAP_CAP);
}

function mergeMappedHotels(
  ranked: FoundHotel[],
  mapped: FoundHotel[],
): FoundHotel[] {
  return ranked.map((hotel) => {
    const next = mapped.find((row) => sameFoundHotel(row, hotel));
    return next ?? hotel;
  });
}

/**
 * Rank matchable hotels, keep a shoppable shortlist, and name unpriced matches.
 * If nothing is shoppable after mapping, fall back to the matchable list.
 */
async function shoppableShortlist(
  hotels: FoundHotel[],
  limit: number,
  place: string | null,
  skipOpenGds: boolean,
  party?: HotelSuggestParty | null,
  needs: StayNeed[] = [],
): Promise<{ hotels: FoundHotel[]; also_matched: string[] }> {
  let ranked = sortShortlist(dedupeFoundHotels(hotels), party, needs);
  if (!skipOpenGds) {
    const toMap = hotelsToLiveMap(ranked, limit);
    if (toMap.length > 0) {
      const mapped = await mapMissingSabreCodes(toMap, place);
      ranked = sortShortlist(
        dedupeFoundHotels(mergeMappedHotels(ranked, mapped)),
        party,
        needs,
      );
    }
  }

  const shoppable = ranked.filter(isShoppableHit);
  const shortlist =
    shoppable.length > 0 ? shoppable.slice(0, limit) : ranked.slice(0, limit);
  return {
    hotels: shortlist,
    also_matched: skipOpenGds ? [] : alsoMatchedNames(ranked, shortlist),
  };
}

/** Re-order shortlist using guide average + matrix fit (party-weighted). */
function sortByGuideQuality(
  hotels: FoundHotel[],
  party?: HotelSuggestParty | null,
): FoundHotel[] {
  return [...hotels].sort((a, b) => {
    const bySource = sourceRank(b) - sourceRank(a);
    if (bySource !== 0) return bySource;
    const quality =
      guideQualityScore(
        {
          guide_score: b.guide_rating,
          guide_score_factors: b.guide_score_factors,
        },
        party,
      ) -
      guideQualityScore(
        {
          guide_score: a.guide_rating,
          guide_score_factors: a.guide_score_factors,
        },
        party,
      );
    if (quality !== 0) return quality;
    return a.name.localeCompare(b.name);
  });
}

/** Rank by stay-need match when needs exist; otherwise keep guide quality order. */
function sortShortlist(
  hotels: FoundHotel[],
  party?: HotelSuggestParty | null,
  needs: StayNeed[] = [],
): FoundHotel[] {
  if (needs.length === 0) return sortByGuideQuality(hotels, party);
  return [...hotels].sort((a, b) => {
    const match =
      stayMatchRankValue(b.stay_match) - stayMatchRankValue(a.stay_match);
    if (match !== 0) return match;
    const byShoppable = Number(isShoppableHit(b)) - Number(isShoppableHit(a));
    if (byShoppable !== 0) return byShoppable;
    const bySource = sourceRank(b) - sourceRank(a);
    if (bySource !== 0) return bySource;
    const quality =
      guideQualityScore(
        {
          guide_score: b.guide_rating,
          guide_score_factors: b.guide_score_factors,
        },
        party,
      ) -
      guideQualityScore(
        {
          guide_score: a.guide_rating,
          guide_score_factors: a.guide_score_factors,
        },
        party,
      );
    if (quality !== 0) return quality;
    return a.name.localeCompare(b.name);
  });
}

function overlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(a.map((t) => t.toLowerCase()));
  return b.reduce((n, tag) => n + (set.has(tag.toLowerCase()) ? 1 : 0), 0);
}

/**
 * Resolve a typed hotel name with confidence.
 * Clear match → one hotel. Unsure → did_you_mean. None → empty.
 */
async function resolveNamedHotel(
  name: string,
  destination?: string | null,
): Promise<{ hit: PropertySearchHit | null; didYouMean: string[] }> {
  const hits = await searchPropertiesRanked({
    query: name,
    destination,
    limit: 5,
  });
  if (hits.length === 0) return { hit: null, didYouMean: [] };
  if (!destination?.trim() && namedCitiesDiffer(hits)) {
    return {
      hit: null,
      didYouMean: hits.map((hit) =>
        hit.city ? `${hit.name} (${hit.city})` : hit.name,
      ),
    };
  }

  const top = hits[0]!;
  const second = hits[1];
  const clearWinner =
    top.score >= LINKED_SCORE &&
    (!second || top.score - second.score >= SCORE_GAP || top.score >= 0.95);

  if (clearWinner) {
    return { hit: top, didYouMean: [] };
  }

  if (top.score >= UNSURE_SCORE) {
    return {
      hit: null,
      didYouMean: hits.filter((h) => h.score >= UNSURE_SCORE).map((h) => h.name),
    };
  }

  return { hit: null, didYouMean: [] };
}

async function resolveNamedAtlasHotel(
  name: string,
  destination?: string | null,
): Promise<{ hit: KbHotelSuggestHit | null; didYouMean: string[] }> {
  const hits = await searchKbHotelsByName({
    query: name,
    place: destination,
    limit: 5,
  });
  if (hits.length === 0) return { hit: null, didYouMean: [] };
  if (!destination?.trim() && namedCitiesDiffer(hits)) {
    return {
      hit: null,
      didYouMean: hits.map((hit) =>
        hit.city ? `${hit.name} (${hit.city})` : hit.name,
      ),
    };
  }

  const top = hits[0]!;
  const second = hits[1];
  const clearWinner =
    top.score >= LINKED_SCORE &&
    (!second || top.score - second.score >= SCORE_GAP || top.score >= 0.95);

  if (clearWinner) {
    return { hit: top, didYouMean: [] };
  }

  if (top.score >= UNSURE_SCORE) {
    return {
      hit: null,
      didYouMean: hits.filter((h) => h.score >= UNSURE_SCORE).map((h) => h.name),
    };
  }

  return { hit: null, didYouMean: [] };
}

async function hotelsNearPrice(
  reference: PropertySearchHit,
  candidates: PropertySearchHit[],
  limit: number,
  party?: HotelSuggestParty | null,
): Promise<PropertySearchHit[]> {
  const bands = await listPropertyPriceBands([
    reference.id,
    ...candidates.map((c) => c.id),
  ]);
  const refPrice = typicalNightlyForProperty(bands, reference.id);
  if (refPrice == null || refPrice <= 0) return candidates.slice(0, limit);

  const low = refPrice * (1 - PRICE_BAND_TOLERANCE);
  const high = refPrice * (1 + PRICE_BAND_TOLERANCE);
  const atlasByProperty = await listKbHotelSuggestByPropertyIds(
    candidates.map((c) => c.id),
  );

  return candidates
    .map((hotel) => {
      const price = typicalNightlyForProperty(bands, hotel.id);
      const inBand = price != null && price >= low && price <= high;
      return { hotel, inBand, price };
    })
    .filter((row) => row.inBand)
    .sort((a, b) => {
      const da = Math.abs((a.price ?? 0) - refPrice);
      const db = Math.abs((b.price ?? 0) - refPrice);
      if (da !== db) return da - db;
      // Matrix / guide as tie-break inside the same price distance.
      const atlasA = atlasByProperty.get(a.hotel.id);
      const atlasB = atlasByProperty.get(b.hotel.id);
      const qa = atlasA
        ? guideQualityScore(
            {
              guide_score: atlasA.guide_score,
              guide_score_factors: atlasA.guide_score_factors,
            },
            party,
          )
        : 0;
      const qb = atlasB
        ? guideQualityScore(
            {
              guide_score: atlasB.guide_score,
              guide_score_factors: atlasB.guide_score_factors,
            },
            party,
          )
        : 0;
      return qb - qa || a.hotel.name.localeCompare(b.hotel.name);
    })
    .slice(0, limit)
    .map((row) => row.hotel);
}

/** Attach Atlas area / partner / why / choose_if onto Rate Layer hits. */
async function enrichRateHotels(
  rateHits: PropertySearchHit[],
  party?: HotelSuggestParty | null,
): Promise<FoundHotel[]> {
  if (rateHits.length === 0) return [];
  const byProperty = await listKbHotelSuggestByPropertyIds(rateHits.map((h) => h.id));
  return rateHits.map((hit) => {
    const found = toFound(hit);
    const atlas = byProperty.get(hit.id);
    return atlas ? applyAtlasMeta(found, atlas, party) : found;
  });
}

/** Rate Layer first, then Atlas preferred hotels to fill the shortlist. */
async function mergeAtlasFill(
  rateHotels: FoundHotel[],
  place: string,
  limit: number,
  tier: HotelPriceTier | null,
  party?: HotelSuggestParty | null,
  /** False keeps Rate Layer / price-band order (only fills gaps from Atlas). */
  reorderByGuide = true,
  poolLimit = limit,
): Promise<FoundHotel[]> {
  const shortlistCap = Math.max(limit, poolLimit);
  // Still pull Atlas when the Rate Layer slice has no real shoppable pick.
  const hasShoppable = rateHotels.some(isShoppableHit);
  if (rateHotels.length >= shortlistCap && hasShoppable) {
    const sliced = rateHotels.slice(0, shortlistCap);
    return reorderByGuide ? sortByGuideQuality(sliced, party) : sliced;
  }

  const atlas = await listKbHotelsForPlaceSuggest({
    place,
    limit: Math.min(Math.max(shortlistCap * 2, limit * 4), 40),
    party,
  });
  const merged = [...rateHotels];
  // Wider pool when nothing shoppable yet so ensureShoppableInShortlist can promote one.
  const fillCap = hasShoppable ? shortlistCap : Math.max(shortlistCap * 2, 6);

  for (const hit of atlas) {
    if (merged.length >= fillCap) break;
    if (tier && hit.luxury_band && hit.luxury_band !== tier) continue;
    const atlasHotel = toFoundAtlas(hit, party);
    if (merged.some((row) => sameFoundHotel(row, atlasHotel))) continue;
    merged.push(atlasHotel);
  }

  return reorderByGuide ? sortByGuideQuality(merged, party) : merged;
}

function emptyNote(
  place: string,
  tier: HotelPriceTier | null,
  openAttempted: boolean,
  coverageOnly: boolean,
): string {
  if (coverageOnly) {
    return rateMessages.find.coverageNoPreferred;
  }
  if (openAttempted) {
    return rateMessages.find.openGdsEmpty;
  }
  return tier
    ? hotelMessages.note.hotelFindTierEmpty(tier.replaceAll("_", " "), place)
    : hotelMessages.note.hotelFindEmpty(place);
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function hotelFindCacheKey(input: FindHotelsInput): string {
  return [
    "hotel-find-v17",
    input.name?.trim().toLowerCase() ?? "",
    input.destination?.trim().toLowerCase() ?? "",
    input.tier ?? "",
    input.similarTo?.trim().toLowerCase() ?? "",
    input.priceBandLike?.trim().toLowerCase() ?? "",
    String(input.maxNightly ?? ""),
    String(input.minNightly ?? ""),
    String(input.maxStay ?? ""),
    String(input.minStay ?? ""),
    input.budgetCurrency?.trim().toUpperCase() ?? "",
    String(input.limit ?? ""),
    input.includeExperiences === false ? "0" : "1",
    input.skipOpenGds === true ? "1" : "0",
    String(input.adults ?? ""),
    String(input.children ?? ""),
    (input.childAges ?? [])
      .filter((age) => Number.isFinite(age))
      .map((age) => String(Math.floor(age)))
      .join(","),
    input.ask?.trim().toLowerCase() ?? "",
    (input.prefHints ?? []).map((hint) => hint.trim().toLowerCase()).filter(Boolean).sort().join(","),
    input.checkIn?.trim() ?? "",
    input.checkOut?.trim() ?? "",
    String(input.rooms ?? ""),
    utcToday(),
  ].join("|");
}

async function withHotelFindFromPrices(
  result: FindHotelsResult,
  input: FindHotelsInput,
  preferredCurrency?: string | null,
): Promise<FindHotelsResult> {
  if (result.hotels.length === 0) return result;
  const attached = await attachHotelFindFromPrices(result.hotels, input, {
    live: input.skipOpenGds !== true,
    preferredCurrency,
  });
  return {
    ...result,
    hotels: attached.hotels,
    starting_price_basis: attached.basis,
    note: [result.note, attached.note].filter(Boolean).join(" ") || null,
  };
}

function stripHotelFindFromPriceNotes(note: string | null | undefined): string | null {
  const drop = [
    hotelMessages.note.hotelFindFromPriceGuide,
    hotelMessages.note.hotelFindChildAgesNeeded,
    hotelMessages.note.hotelFindBudgetSkippedNoPrice,
  ];
  let next = note?.trim() ?? "";
  for (const line of drop) {
    next = next.split(line).join(" ");
  }
  next = next.replace(/\s{2,}/g, " ").trim();
  return next || null;
}

/** Retry a timed-out from-price shop. Hotel suggestions stay even if prices miss. */
async function retryTimedOutHotelFindPrices(
  result: FindHotelsResult,
  input: FindHotelsInput,
): Promise<FindHotelsResult> {
  if (result.hotels.length === 0) return result;
  if (result.starting_price_basis?.from_price_timed_out !== true) return result;
  const parsedBudget = parseHotelFindBudget(input);
  const budget = parsedBudget.ok ? parsedBudget.budget : null;
  const priced = await withHotelFindFromPrices(
    { ...result, note: stripHotelFindFromPriceNotes(result.note) },
    input,
    budget?.currency ?? null,
  );
  if (!budget || priced.starting_price_basis?.from_price_timed_out) {
    if (budget && priced.starting_price_basis?.from_price_timed_out) {
      return {
        ...priced,
        note:
          [priced.note, hotelMessages.note.hotelFindBudgetSkippedNoPrice]
            .filter(Boolean)
            .join(" ") || null,
      };
    }
    return priced;
  }
  const budgeted = filterHotelsByBudget(priced.hotels, budget);
  const mismatchNote = budgeted.currencyMismatch
    ? hotelMessages.note.hotelFindBudgetCurrencyMismatch(
        budgeted.currencyMismatch,
        budget.currency,
      )
    : null;
  const budgetNote = hotelFindBudgetNote(budgeted.unconfirmed, budgeted.hotels.length === 0);
  return {
    ...priced,
    hotels: budgeted.hotels,
    from_price_unconfirmed: budgeted.unconfirmed,
    note:
      [priced.note, budgetNote, mismatchNote].filter(Boolean).join(" ") || null,
  };
}

async function hotelFindStamp(): Promise<string> {
  const [catalog, discover] = await Promise.all([
    readHotelCatalogStamp(),
    readDiscoverPlaceStamp(),
  ]);
  return `${catalog}|${discover}`;
}

function namedCitiesDiffer(
  hits: Array<{ city?: string | null; destination?: string | null; country?: string | null }>,
): boolean {
  const cities = new Set(
    hits
      .map((hit) => hotelPlaceKey(hit.city ?? hit.destination))
      .filter(Boolean),
  );
  return cities.size > 1;
}

async function findHotelsLive(input: FindHotelsInput): Promise<FindHotelsResult> {
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_SUGGEST_LIMIT, 1), 10);
  const destination = normalizeHotelPlace(input.destination) || null;
  const name = input.name?.trim() || null;
  const similarTo = input.similarTo?.trim() || null;
  const priceBandLike = input.priceBandLike?.trim() || null;
  const tier = input.tier ?? null;
  const includeExperiences = input.includeExperiences !== false;
  const skipOpenGds = input.skipOpenGds === true;
  const askText =
    input.ask?.trim() ||
    [input.destination, input.name, input.similarTo, input.priceBandLike]
      .filter(Boolean)
      .join(" ") ||
    null;
  const party: HotelSuggestParty | null = {
    adults: input.adults ?? null,
    children: input.children ?? null,
    ask: askText,
    prefHints: input.prefHints ?? null,
  };
  const stayNeeds = stayNeedsFromRankContext(party);
  const parsedBudget = parseHotelFindBudget(input);
  if (!parsedBudget.ok) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      from_price_unconfirmed: [],
      note: parsedBudget.note,
    };
  }
  const budget = parsedBudget.budget;
  const matchPool =
    stayNeeds.length > 0 || budget
      ? Math.max(limit * 4, 24)
      : limit;

  if (!name && !destination && !similarTo && !priceBandLike && !tier) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      from_price_unconfirmed: [],
      note: hotelMessages.note.hotelFindNeedLookup,
    };
  }

  // Named lookup (exact / fuzzy / did you mean) — Rate Layer, then Atlas
  if (name && !similarTo && !priceBandLike && !tier) {
    const { hit, didYouMean } = await resolveNamedHotel(name, destination);
    if (hit) {
      const flagged = await applyShoppableFlags(await enrichRateHotels([hit], party));
      const mapped = skipOpenGds
        ? flagged
        : await mapMissingSabreCodes(
            flagged,
            destination ?? hit.city ?? hit.destination,
          );
      const hotels = withStayMatch(dedupeFoundHotels(mapped), stayNeeds);
      const note = hotels[0] && !isShoppableHit(hotels[0])
        ? rateMessages.error.pasteNeededForStay
        : null;
      return withHotelFindFromPrices(
        await attachExperiences(
          { hotels, did_you_mean: [], also_matched: [], note },
          destination ?? hit.city ?? hit.destination,
          includeExperiences,
          party,
        ),
        input,
        budget?.currency ?? null,
      );
    }
    if (didYouMean.length > 0) {
      return {
        hotels: [],
        experiences: [],
        did_you_mean: didYouMean,
        also_matched: [],
        note: hotelMessages.note.hotelFindDidYouMean,
      };
    }

    const atlas = await resolveNamedAtlasHotel(name, destination);
    if (atlas.hit) {
      const flagged = await applyShoppableFlags([toFoundAtlas(atlas.hit, party)]);
      const mapped = skipOpenGds
        ? flagged
        : await mapMissingSabreCodes(
            flagged,
            destination ?? atlas.hit.city ?? atlas.hit.country,
          );
      const hotels = withStayMatch(dedupeFoundHotels(mapped), stayNeeds);
      return withHotelFindFromPrices(
        await attachExperiences(
          {
            hotels,
            did_you_mean: [],
            also_matched: [],
            note: hotels[0] && !isShoppableHit(hotels[0])
              ? rateMessages.error.pasteNeededForStay
              : null,
          },
          destination ?? atlas.hit.city ?? atlas.hit.country,
          includeExperiences,
          party,
        ),
        input,
        budget?.currency ?? null,
      );
    }
    if (atlas.didYouMean.length > 0) {
      return {
        hotels: [],
        experiences: [],
        did_you_mean: atlas.didYouMean,
        also_matched: [],
        note: hotelMessages.note.hotelFindDidYouMean,
      };
    }

    if (!skipOpenGds) {
      const live = await findNamedOpenHotel({
        name,
        destination,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        adults: input.adults,
        children: input.children,
      });
      if (live && (live.hotels.length > 0 || live.did_you_mean.length > 0)) {
        return withHotelFindFromPrices(
          await attachExperiences(
            {
              ...live,
              hotels: withStayMatch(live.hotels, stayNeeds),
              also_matched: live.also_matched ?? [],
            },
            destination,
            includeExperiences,
            party,
          ),
          input,
          budget?.currency ?? null,
        );
      }
      if (live?.note) {
        return {
          hotels: [],
          experiences: [],
          did_you_mean: [],
          also_matched: [],
          note: live.note,
        };
      }
    }

    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      note: destination
        ? hotelMessages.note.hotelFindNamedMissInPlace(name, destination)
        : hotelMessages.note.hotelFindNamedMiss(name),
    };
  }

  // Reference hotel for similar / same tier / price band
  let reference: PropertySearchHit | null = null;
  let didYouMean: string[] = [];
  const refName = similarTo || priceBandLike || (tier && name ? name : null);
  if (refName) {
    const resolved = await resolveNamedHotel(refName, destination);
    reference = resolved.hit;
    didYouMean = resolved.didYouMean;
    if (!reference && didYouMean.length > 0) {
      return {
        hotels: [],
        experiences: [],
        did_you_mean: didYouMean,
        also_matched: [],
        note: hotelMessages.note.hotelFindDidYouMean,
      };
    }
    if (!reference) {
      // No Rate Layer reference — still try destination Atlas shortlist below
      if (!destination) {
        return {
          hotels: [],
          experiences: [],
          did_you_mean: [],
          also_matched: [],
          note: hotelMessages.note.hotelFindNamedMiss(refName),
        };
      }
    }
  }

  const place =
    destination ||
    reference?.destination ||
    reference?.country ||
    reference?.city ||
    null;

  if (!place) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      note: hotelMessages.note.hotelFindNeedDestination,
    };
  }

  const targetTier = tier ?? reference?.price_tier ?? null;
  let candidates = await listActiveHotelsInDestination({
    destination: place,
    tier: targetTier,
    excludePropertyIds: reference ? [reference.id] : [],
    limit: 40,
  });

  // Same tier as named hotel, include the named hotel first when asked by name+tier path
  if (reference && (similarTo || (name && tier))) {
    const withStyle = [...candidates].sort((a, b) => {
      const oa = overlap(reference!.style_tags, a.style_tags);
      const ob = overlap(reference!.style_tags, b.style_tags);
      return ob - oa || a.name.localeCompare(b.name);
    });
    candidates = withStyle;
  }

  if (reference && priceBandLike) {
    candidates = await hotelsNearPrice(
      reference,
      candidates,
      stayNeeds.length > 0 ? matchPool : limit,
      party,
    );
  }

  // "Six Senses and two others in the same tier" — include the named hotel
  const includeNamed = Boolean(reference && (similarTo || name || tier || priceBandLike));
  const rateHits: PropertySearchHit[] = [];
  if (includeNamed && reference) {
    rateHits.push(reference);
  }
  for (const hit of candidates) {
    if (rateHits.length >= matchPool) break;
    if (rateHits.some((h) => h.id === hit.id)) continue;
    rateHits.push(hit);
  }

  const rateFound = await applyShoppableFlags(
    await enrichRateHotels(rateHits, party),
  );
  // Price-band keeps proximity order (matrix is tie-break inside band); others full re-rank.
  const merged = await mergeAtlasFill(
    rateFound,
    place,
    limit,
    targetTier,
    party,
    !priceBandLike,
    matchPool,
  );

  // Silent coverage: preferred only. Explicit suggest: thin list → open-GDS (min rating 4).
  const {
    hotels: rawHotels,
    filled: openFilled,
    attempted: openAttempted,
  } = skipOpenGds
    ? {
        hotels: merged,
        filled: false,
        attempted: false,
      }
    : await fillOpenGdsIfThin({
        hotels: merged,
        place,
        adults: party.adults,
        children: party.children,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });

  const flagged = dropHardFails(
    withStayMatch(dedupeFoundHotels(await applyShoppableFlags(rawHotels)), stayNeeds),
    stayNeeds,
  );
  const ranked = sortShortlist(flagged, party, stayNeeds);
  let fromPriceBasis: FindHotelsResult["starting_price_basis"] = null;
  let fromPriceNote: string | null = null;
  let fromPriceTimedOut = false;
  let fromPriceLiveFailed = false;
  let priced = ranked;
  if (budget) {
    const window = ranked.slice(0, 10);
    const mappedWindow =
      skipOpenGds || window.length === 0
        ? window
        : await mapMissingSabreCodes(window, place);
    const attached = await attachHotelFindFromPrices(mappedWindow, input, {
      live: !skipOpenGds,
    });
    priced = attached.hotels;
    fromPriceBasis = attached.basis;
    fromPriceNote = attached.note;
    fromPriceTimedOut = attached.timedOut;
    fromPriceLiveFailed = attached.liveFailed;
  }
  const skipBudgetFilter = Boolean(budget && (fromPriceTimedOut || fromPriceLiveFailed));
  const budgeted = budget && !skipBudgetFilter
    ? filterHotelsByBudget(priced, budget)
    : { hotels: priced, unconfirmed: [] as string[], currencyMismatch: null };
  const pool = budgeted.hotels;
  const picked = skipOpenGds
    ? {
        hotels: sortShortlist(pool, party, stayNeeds).slice(0, limit),
        also_matched: [] as string[],
      }
    : await shoppableShortlist(
        pool,
        limit,
        place,
        skipOpenGds,
        party,
        stayNeeds,
      );
  const pickedBudget = budget && !skipBudgetFilter
    ? filterHotelsByBudget(picked.hotels, budget)
    : { hotels: picked.hotels, unconfirmed: [] as string[], currencyMismatch: null };
  const hotels = pickedBudget.hotels;
  const alsoMatched = picked.also_matched;
  const unconfirmed = [...budgeted.unconfirmed];
  for (const name of pickedBudget.unconfirmed) {
    if (!unconfirmed.some((row) => row.toLowerCase() === name.toLowerCase())) {
      unconfirmed.push(name);
    }
  }
  const currencyMismatch =
    budgeted.currencyMismatch || pickedBudget.currencyMismatch;
  const mismatchNote =
    budget && currencyMismatch
      ? hotelMessages.note.hotelFindBudgetCurrencyMismatch(
          currencyMismatch,
          budget.currency,
        )
      : null;

  if (hotels.length === 0) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      from_price_unconfirmed: unconfirmed,
      starting_price_basis: fromPriceBasis,
      note: [
        budget
          ? hotelFindBudgetNote(unconfirmed, true)
          : emptyNote(place, targetTier, openAttempted, skipOpenGds),
        mismatchNote,
        fromPriceNote,
      ]
        .filter(Boolean)
        .join(" ") || null,
    };
  }

  const anyShoppable = hotels.some(isShoppableHit);
  const onlyGuide = hotels.every((h) => !isShoppableHit(h));
  const hasOpen = hotels.some((h) => h.source === "open_gds");
  const mixed =
    hotels.some(isShoppableHit) &&
    hotels.some((h) => !isShoppableHit(h));

  let note: string | null = null;
  if (skipOpenGds && onlyGuide) {
    // Coverage: guide list exists but nothing shoppable — ask paste early.
    note = rateMessages.find.coveragePreferredNoRates;
  } else if (openFilled || hasOpen) {
    note = rateMessages.find.openGdsFilled;
  } else if (onlyGuide) {
    note = rateMessages.find.atlasOnly;
  } else if (mixed) {
    note = rateMessages.find.mixed;
  } else if (anyShoppable) {
    note = rateMessages.find.shoppableOnly;
  }
  const budgetNote = budget && !skipBudgetFilter ? hotelFindBudgetNote(unconfirmed, false) : null;
  const budgetSkipNote = skipBudgetFilter
    ? hotelMessages.note.hotelFindBudgetSkippedNoPrice
    : null;
  if (budgetNote || mismatchNote || budgetSkipNote) {
    note = [note, budgetNote, mismatchNote, budgetSkipNote].filter(Boolean).join(" ");
  }

  const shortlist = await attachExperiences(
    {
      hotels,
      did_you_mean: [],
      also_matched: alsoMatched,
      from_price_unconfirmed: unconfirmed,
      note,
    },
    place,
    includeExperiences,
    party,
  );
  if (budget) {
    return {
      ...shortlist,
      starting_price_basis: fromPriceBasis,
      note: [shortlist.note, mismatchNote, fromPriceNote].filter(Boolean).join(" ") || null,
    };
  }
  return withHotelFindFromPrices(shortlist, input, null);
}

/**
 * Find hotels by name, destination, tier, "similar to X", or price band.
 * Rate Layer (shoppable) first; Atlas preferred list fills when thin/empty.
 * Never invents names outside those two sources. Rates stay a separate ask.
 * Destination shortlists also return a curated experience slice when available.
 */
export async function findHotels(input: FindHotelsInput): Promise<FindHotelsResult> {
  const stayNeeds = stayNeedsFromRankContext({
    adults: input.adults ?? null,
    children: input.children ?? null,
    ask: input.ask ?? null,
    prefHints: input.prefHints ?? null,
  });
  const cached = await readStampedCache({
    key: hotelFindCacheKey(input),
    stamp: hotelFindStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: async () => {
      const result = await findHotelsLive(input);
      const hotels = withStayMatch(
        dedupeFoundHotels(result.hotels.map(sanitizeFoundHotelNotes)),
        stayNeeds,
      ).map(fillStayNotesFromMatch);
      return {
        ...result,
        hotels,
        from_price_unconfirmed: result.from_price_unconfirmed ?? [],
      };
    },
  });
  return retryTimedOutHotelFindPrices(cached, input);
}

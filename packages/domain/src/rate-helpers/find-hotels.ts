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
import { rateMessages } from "@pureluxe/shared";

import { filterShoppablePropertyIds } from "./property-shoppable";

import {
  type FindHotelsInput,
  type FindHotelsResult,
  type FoundExperience,
  type FoundHotel,
} from "./find-hotels-types";
import { findNamedOpenHotel } from "./find-named-open-hotel";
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
    badge: "Contracted",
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
    badge: linked ? "Contracted" : "Preferred",
    property_id: hit.property_id,
    sabre_hotel_code: null,
    area: hit.area,
    partner: hit.partner,
    why: hit.why,
    choose_if: softChooseIfForParty(hit.choose_if, party),
    guide_rating: hit.guide_score,
    guide_score_factors: hit.guide_score_factors ?? {},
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
    style_tags: hotel.style_tags.length > 0 ? hotel.style_tags : hit.style_tags,
    tier: hotel.tier ?? hit.luxury_band,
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
  result: Omit<FindHotelsResult, "experiences">,
  place: string | null,
  include: boolean,
  party?: HotelSuggestParty | null,
): Promise<FindHotelsResult> {
  const base: FindHotelsResult = {
    hotels: result.hotels,
    experiences: [],
    did_you_mean: result.did_you_mean,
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
  if (hotel.source === "open_gds" && hotel.sabre_hotel_code?.trim()) return true;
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
      hotel.property_id && shoppableIds.has(hotel.property_id),
    );
    const sabreStatus = hotel.property_id
      ? sabreStatuses.get(hotel.property_id)
      : undefined;
    return {
      ...hotel,
      shoppable,
      contracted,
      sabre_hotel_code: sabreHotelCode,
      badge: shoppable ? ("Contracted" as const) : ("Preferred" as const),
      ...(sabreStatus ? { sabre_status: sabreStatus } : {}),
    };
  });
}

/**
 * Keep shortlist size, but guarantee at least one shoppable pick when the pool has any
 * (multi-city: each stay should get a priceable option when one exists).
 */
function ensureShoppableInShortlist(
  hotels: FoundHotel[],
  limit: number,
  party?: HotelSuggestParty | null,
): FoundHotel[] {
  const sorted = sortByGuideQuality(hotels, party);
  if (sorted.length <= limit) return sorted;
  const cut = sorted.slice(0, limit);
  if (cut.some(isShoppableHit) || !sorted.some(isShoppableHit)) return cut;
  const firstShoppable = sorted.find(isShoppableHit);
  if (!firstShoppable) return cut;
  return [...cut.slice(0, Math.max(0, limit - 1)), firstShoppable];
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

function normName(value: string): string {
  return value.trim().toLowerCase();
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
): Promise<FoundHotel[]> {
  // Still pull Atlas when the Rate Layer slice has no real shoppable pick.
  const hasShoppable = rateHotels.some(isShoppableHit);
  if (rateHotels.length >= limit && hasShoppable) {
    const sliced = rateHotels.slice(0, limit);
    return reorderByGuide ? sortByGuideQuality(sliced, party) : sliced;
  }

  const atlas = await listKbHotelsForPlaceSuggest({
    place,
    limit: Math.min(limit * 4, 16),
    party,
  });
  const seen = new Set(rateHotels.map((h) => normName(h.name)));
  const merged = [...rateHotels];
  // Wider pool when nothing shoppable yet so ensureShoppableInShortlist can promote one.
  const fillCap = hasShoppable ? limit : Math.max(limit * 2, 6);

  for (const hit of atlas) {
    if (merged.length >= fillCap) break;
    if (tier && hit.luxury_band && hit.luxury_band !== tier) continue;
    const key = normName(hit.name);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(toFoundAtlas(hit, party));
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
    ? `No ${tier.replaceAll("_", " ")} hotels found in ${place}.`
    : `No hotels found in ${place}.`;
}

function hotelFindCacheKey(input: FindHotelsInput): string {
  return [
    "hotel-find",
    input.name?.trim().toLowerCase() ?? "",
    input.destination?.trim().toLowerCase() ?? "",
    input.tier ?? "",
    input.similarTo?.trim().toLowerCase() ?? "",
    input.priceBandLike?.trim().toLowerCase() ?? "",
    String(input.limit ?? ""),
    input.includeExperiences === false ? "0" : "1",
    input.skipOpenGds === true ? "1" : "0",
    String(input.adults ?? ""),
    String(input.children ?? ""),
    input.ask?.trim().toLowerCase() ?? "",
    (input.prefHints ?? []).map((hint) => hint.trim().toLowerCase()).filter(Boolean).sort().join(","),
    input.checkIn?.trim() ?? "",
    input.checkOut?.trim() ?? "",
  ].join("|");
}

async function hotelFindStamp(): Promise<string> {
  const [catalog, discover] = await Promise.all([
    readHotelCatalogStamp(),
    readDiscoverPlaceStamp(),
  ]);
  return `${catalog}|${discover}`;
}

async function findHotelsLive(input: FindHotelsInput): Promise<FindHotelsResult> {
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_SUGGEST_LIMIT, 1), 10);
  const destination = input.destination?.trim() || null;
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

  if (!name && !destination && !similarTo && !priceBandLike && !tier) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      note: "Pass a hotel name, destination, tier, similar_to, or price_band_like.",
    };
  }

  // Named lookup (exact / fuzzy / did you mean) — Rate Layer, then Atlas
  if (name && !similarTo && !priceBandLike && !tier) {
    const { hit, didYouMean } = await resolveNamedHotel(name, destination);
    if (hit) {
      const hotels = await applyShoppableFlags(
        await enrichRateHotels([hit], party),
      );
      const note = hotels[0] && !isShoppableHit(hotels[0])
        ? rateMessages.error.pasteNeededForStay
        : null;
      return attachExperiences(
        { hotels, did_you_mean: [], note },
        destination ?? hit.city ?? hit.destination,
        includeExperiences,
        party,
      );
    }
    if (didYouMean.length > 0) {
      return {
        hotels: [],
        experiences: [],
        did_you_mean: didYouMean,
        note: "Did you mean one of these?",
      };
    }

    const atlas = await resolveNamedAtlasHotel(name, destination);
    if (atlas.hit) {
      const hotels = await applyShoppableFlags([toFoundAtlas(atlas.hit, party)]);
      return attachExperiences(
        {
          hotels,
          did_you_mean: [],
          note: hotels[0] && !isShoppableHit(hotels[0])
            ? rateMessages.error.pasteNeededForStay
            : null,
        },
        destination ?? atlas.hit.city ?? atlas.hit.country,
        includeExperiences,
        party,
      );
    }
    if (atlas.didYouMean.length > 0) {
      return {
        hotels: [],
        experiences: [],
        did_you_mean: atlas.didYouMean,
        note: "Did you mean one of these?",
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
        return attachExperiences(
          live,
          destination,
          includeExperiences,
          party,
        );
      }
      if (live?.note) {
        return {
          hotels: [],
          experiences: [],
          did_you_mean: [],
          note: live.note,
        };
      }
    }

    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      note: destination
        ? `No hotel matched "${name}" in ${destination}.`
        : `No hotel matched "${name}".`,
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
        note: "Did you mean one of these?",
      };
    }
    if (!reference) {
      // No Rate Layer reference — still try destination Atlas shortlist below
      if (!destination) {
        return {
          hotels: [],
          experiences: [],
          did_you_mean: [],
          note: `No hotel matched "${refName}".`,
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
      note: "Add a destination (or name a hotel that has one) to suggest others.",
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
    candidates = await hotelsNearPrice(reference, candidates, limit, party);
  }

  // "Six Senses and two others in the same tier" — include the named hotel
  const includeNamed = Boolean(reference && (similarTo || name || tier || priceBandLike));
  const rateHits: PropertySearchHit[] = [];
  if (includeNamed && reference) {
    rateHits.push(reference);
  }
  for (const hit of candidates) {
    if (rateHits.length >= limit) break;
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

  const flagged = await applyShoppableFlags(rawHotels);
  const hotels = ensureShoppableInShortlist(flagged, limit, party);

  if (hotels.length === 0) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      note: emptyNote(place, targetTier, openAttempted, skipOpenGds),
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
  } else if (mixed || anyShoppable) {
    note = rateMessages.find.mixed;
  }

  return attachExperiences(
    {
      hotels,
      did_you_mean: [],
      note,
    },
    place,
    includeExperiences,
    party,
  );
}

/**
 * Find hotels by name, destination, tier, "similar to X", or price band.
 * Rate Layer (shoppable) first; Atlas preferred list fills when thin/empty.
 * Never invents names outside those two sources. Rates stay a separate ask.
 * Destination shortlists also return a curated experience slice when available.
 */
export async function findHotels(input: FindHotelsInput): Promise<FindHotelsResult> {
  return readStampedCache({
    key: hotelFindCacheKey(input),
    stamp: hotelFindStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => findHotelsLive(input),
  });
}

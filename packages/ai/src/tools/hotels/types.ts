import type { ClientFitResult, StayMatchResult } from "@pureluxe/domain";

export type { ClientFitResult, StayMatchResult };

/** One hotel from get_hotel. */
export type HotelBrief = {
  name: string;
  city: string | null;
  country: string | null;
  /** Rate Layer properties.id when known. Keep for later hotel_get. Never show in chat. */
  property_id?: string | null;
  /** Atlas kb_entities.id when known. Never show in chat. */
  entity_id?: string | null;
  /** True when PureLuxe has at least one active contract for the hotel. */
  contracted: boolean;
  /**
   * Check-in times, stay rules, cancellation, payment, transfers, benefits,
   * required charges, extras, offers, and minimum markup already on file.
   * Null when nothing is on file.
   */
  facts: string | null;
  /** Structured client fit when hotel_get was called with client_id / trip lead. */
  client_fit?: ClientFitResult;
};

export type HotelPriceTier = "Tier 1" | "Tier 2" | "Tier 3";

/** Internal guide matrix keys (full names) from hotel_find. */
export type HotelGuideScoreFactors = Partial<
  Record<
    | "luxury"
    | "support"
    | "rooms"
    | "food_and_beverage"
    | "neighbourhood"
    | "access"
    | "service"
    | "character"
    | "wellness"
    | "family"
    | "indian_client_fit"
    | "value"
    | "views_and_privacy"
    | "consistency",
    number
  >
>;

/** One hotel from hotel_find (suggestions and fuzzy search). */
export type HotelFindHit = {
  name: string;
  destination: string | null;
  city: string | null;
  country: string | null;
  tier: HotelPriceTier | null;
  style_tags: string[];
  /** Ranking only. Team connector may omit this. */
  score?: number;
  /**
   * True when the hotel can be priced now (live Sabre code and/or a contract).
   */
  shoppable?: boolean;
  /**
   * True only when a Rate Layer contract is on file.
   * Live Sabre / partner hotels stay false even when shoppable.
   */
  contracted: boolean;
  /** rate_layer = shoppable; atlas = guide preferred; open_gds = live discover fill. */
  source: "rate_layer" | "atlas" | "open_gds";
  /** Advisor badge: Contracted = can price; Preferred = guide; Open = GDS browse/shop. Team connector may omit this. */
  badge?: "Contracted" | "Preferred" | "Open";
  /** PureLuxe properties.id when known; null for open_gds browse. */
  property_id: string | null;
  /** Sabre hotel code for open_gds rows (Stage 5 discover / Stage 6 shop); null otherwise. */
  sabre_hotel_code: string | null;
  /** Neighbourhood / guide area when known. */
  area: string | null;
  /** Partner / consortia label when known. */
  partner: string | null;
  /** Client or stay-need fit when known, else the stored hotel note. */
  why: string | null;
  /** Who the hotel generally suits, from hotel data. Null when unknown. */
  choose_if: string | null;
  /**
   * Destination-guide internal score (typically ~1–5) when known.
   * Ranking only — never invent; never show in chat (including to advisors).
   */
  guide_rating?: number | null;
  /**
   * Internal guide matrix (full-name keys, 1–5). Use when advisor asks why / compare.
   * Never invent; never show to clients; omit empty.
   */
  guide_score_factors?: HotelGuideScoreFactors;
  /** Team connector provenance label when the shortlist is client-ranked. */
  provenance?: string;
  client_fit?: ClientFitResult;
  /** Stay-need match when client prefs, party, or ask needs are known. */
  stay_match?: StayMatchResult | null;
  /** Nightly from-price. Guide only — not a room quote. */
  starting_price?: number | null;
  starting_currency?: string | null;
  starting_price_note?: string | null;
  starting_price_source?: "contracted" | "sabre" | null;
};

/** Activity or restaurant paired with a hotel shortlist. */
export type HotelFindExperience = {
  kind: "activity" | "restaurant";
  name: string;
  city: string | null;
  guide_type: string | null;
  who_it_suits: string | null;
  lead_time: string | null;
  veg_jain: string | null;
  why: string | null;
  client_fit?: ClientFitResult;
};

export type HotelFindResult = {
  hotels: HotelFindHit[];
  /** Curated activities + restaurants for the place (empty when none / coverage check). */
  experiences: HotelFindExperience[];
  /** Suggested names when the typed name was unclear. */
  did_you_mean: string[];
  /** Matchable hotels that stayed unpriced after the shoppable shortlist. */
  also_matched?: string[];
  /** Names left out of a budget shortlist because no comparable from-price was on file. */
  from_price_unconfirmed?: string[];
  starting_price_basis?: {
    check_in: string;
    check_out: string;
    nights: number;
    adults: number;
    children: number;
    child_ages: number[];
    rooms: number;
    dates_defaulted: boolean;
    party_defaulted: boolean;
    child_ages_missing: boolean;
    from_price_timed_out: boolean;
  } | null;
  note: string | null;
  client_selected?: boolean;
  client_id?: string | null;
  client_name?: string | null;
  client_tier?: string | null;
  client_note?: string | null;
  party?: {
    adults: number | null;
    children: number | null;
    ages: number[];
  };
};

/**
 * Host callbacks for hotel lookups.
 * Studio injects these — @pureluxe/ai never hits DB.
 */
export type HotelToolHandlers = {
  getHotel: (input: {
    name?: string;
    propertyId?: string;
    entityId?: string;
    destination?: string;
    checkIn?: string;
    checkOut?: string;
    /** Research mode: plan stay-rule fit for this client without a trip. */
    clientId?: string;
    /** Named household travellers when the party is a subset of the family. */
    travellerIds?: string[];
  }) => Promise<{
    hotels: HotelBrief[];
    did_you_mean?: string[];
    note?: string | null;
    client_selected?: boolean;
    client_id?: string | null;
    client_name?: string | null;
    client_tier?: string | null;
    client_note?: string | null;
    party?: {
      adults: number | null;
      children: number | null;
      ages: number[];
    };
  }>;
  findHotels: (input: {
    name?: string;
    destination?: string;
    tier?: HotelPriceTier;
    similarTo?: string;
    priceBandLike?: string;
    maxNightly?: number;
    minNightly?: number;
    maxStay?: number;
    minStay?: number;
    budgetCurrency?: string;
    limit?: number;
    /** False skips the experience bank (silent coverage probes). Default true. */
    includeExperiences?: boolean;
    /** True = coverage probe only (no open-GDS discover fill). */
    skipOpenGds?: boolean;
    /** Trip adults — Studio injects for matrix ranking. */
    adults?: number;
    /** Trip children + infants — Studio injects for matrix ranking. */
    children?: number;
    /** Child / infant ages. Live from-price needs these when children > 0. */
    childAges?: number[];
    /** Advisor ask / query text for style tilt. */
    ask?: string;
    /** Client preference / diet labels from the lead profile. */
    prefHints?: string[];
    /** Stay check-in. Used for stay budget and live from-price. */
    checkIn?: string | null;
    /** Stay check-out. Used for stay budget and live from-price. */
    checkOut?: string | null;
    /** Rooms on this stay. Live from-price uses this count. Default 1. */
    rooms?: number;
    /** Research mode: plan for this client without a trip. */
    clientId?: string;
    /** Named household travellers when the party is a subset of the family. */
    travellerIds?: string[];
  }) => Promise<HotelFindResult>;
};

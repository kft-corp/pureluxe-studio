import type {
  HotelPriceTier,
  KbHotelGuideScoreFactors,
} from "@pureluxe/db";

import type { StayMatchResult } from "./hotel-stay-match";

export type FindHotelsInput = {
  name?: string | null;
  destination?: string | null;
  tier?: HotelPriceTier | null;
  /** Hotel name to match style and tier against. */
  similarTo?: string | null;
  /** Hotel name whose price band others should match. */
  priceBandLike?: string | null;
  /** Upper nightly budget. Compared only when the stored band currency matches. */
  maxNightly?: number | null;
  /** Lower nightly budget. */
  minNightly?: number | null;
  /** Upper stay-total budget. Needs check-in and check-out. */
  maxStay?: number | null;
  /** Lower stay-total budget. Needs check-in and check-out. */
  minStay?: number | null;
  /** ISO currency for the budget. Required when any budget bound is set. */
  budgetCurrency?: string | null;
  limit?: number;
  /** False for silent coverage probes — skip experience bank. Default true. */
  includeExperiences?: boolean;
  /**
   * True for silent coverage_check: Rate Layer + Atlas only — do not call
   * open-GDS discover. Default false (explicit suggest may fill when thin).
   */
  skipOpenGds?: boolean;
  /** Adults on the open trip — tilts matrix ranking behind the scenes. */
  adults?: number | null;
  /** Children + infants on the open trip. */
  children?: number | null;
  /** Child / infant ages. Live from-price needs these when children > 0. Never invent ages. */
  childAges?: number[] | null;
  /** Advisor ask text (or destination/query) for style tilt — romantic, spa, family, … */
  ask?: string | null;
  /** Client preference / diet labels from the lead profile. */
  prefHints?: string[] | null;
  /** Stay check-in. Used for stay budget and live from-price. Open-GDS fill ignores it. */
  checkIn?: string | null;
  /** Stay check-out. Used for stay budget and live from-price. Open-GDS fill ignores it. */
  checkOut?: string | null;
  /** Rooms on this stay. Live from-price uses this count. Default 1. */
  rooms?: number | null;
};

export type FoundHotel = {
  name: string;
  destination: string | null;
  city: string | null;
  country: string | null;
  tier: HotelPriceTier | null;
  style_tags: string[];
  score: number;
  /**
   * True when Studio can price this hotel (active live code and/or active contract).
   * False = guide-only / Preferred — paste quote (not mere Rate Layer membership).
   */
  shoppable: boolean;
  /**
   * True only when the hotel has at least one active Rate Layer contract.
   * Live Sabre / partner hotels stay false even when shoppable.
   */
  contracted: boolean;
  /** Where the hit came from. */
  source: "rate_layer" | "atlas" | "open_gds";
  /** Internal badge: Contracted = Rate Layer contract; Open = can price now; Preferred = guide. Never show in chat. */
  badge: "Contracted" | "Preferred" | "Open";
  /**
   * PureLuxe properties.id when known (Rate Layer / linked Atlas).
   * Null for open-GDS browse rows.
   */
  property_id: string | null;
  /**
   * Saved Sabre hotel code when mapped (Rate Layer / linked Atlas / open-GDS).
   * Null when the hotel has no active Sabre mapping.
   */
  sabre_hotel_code: string | null;
  /** Sabre star rating when the live lookup returns one. Never show as a guide score. */
  sabre_rating?: string | null;
  /** Sabre connectivity status when known (mapped | not_on_sabre | unchecked). */
  sabre_status?: "unchecked" | "mapped" | "not_on_sabre";
  /** Neighbourhood / guide area when known. */
  area: string | null;
  /** Partner / consortia label when known. */
  partner: string | null;
  /** Client or stay-need fit when known, else the Atlas advisor take / description. */
  why: string | null;
  /** Who the hotel generally suits, from hotel data. Null when unknown. */
  choose_if: string | null;
  /** Destination-guide internal score when known (ranking only — never show in chat). */
  guide_rating: number | null;
  /** Internal guide matrix factors (full-name keys); for why/compare — never clients. */
  guide_score_factors: KbHotelGuideScoreFactors;
  /** Stored amenities used for stay-need matching. MCP strips this. */
  amenities?: string[];
  dining_notes?: string | null;
  wellness_notes?: string | null;
  best_for?: string[];
  not_ideal_for?: string[];
  /** Stay-need match when client prefs, party, or ask needs are known. */
  stay_match?: StayMatchResult | null;
  /**
   * Nightly from-price for this shortlist. Guide only — not a room quote.
   * Contracted hotels use stored contract bands. Non-contracted hotels may use a live lowest nightly.
   */
  starting_price?: number | null;
  starting_currency?: string | null;
  starting_price_note?: string | null;
  /** contracted = stored contract band. sabre = live lowest nightly. Null when no from-price. */
  starting_price_source?: "contracted" | "sabre" | null;
};

export type FoundExperience = {
  kind: "activity" | "restaurant";
  name: string;
  city: string | null;
  guide_type: string | null;
  who_it_suits: string | null;
  lead_time: string | null;
  veg_jain: string | null;
  why: string | null;
};

export type FindHotelsResult = {
  hotels: FoundHotel[];
  /** Curated activities + restaurants for the place (empty when none / skipped). */
  experiences: FoundExperience[];
  /** Suggested names when the query was unclear. */
  did_you_mean: string[];
  /**
   * Matchable hotel names that stayed unpriced after the shoppable shortlist.
   * Empty when every matchable hotel was shoppable or already listed.
   */
  also_matched: string[];
  /**
   * Names left out of a budget shortlist because no comparable
   * from-price was on file. Empty when no budget was asked.
   */
  from_price_unconfirmed?: string[];
  /** Stay, party, and room basis used for from-prices. Null on empty named misses. */
  starting_price_basis?: HotelFindFromPriceBasis | null;
  note: string | null;
};

export type HotelFindFromPriceBasis = {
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
};

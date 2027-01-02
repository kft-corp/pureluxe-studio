import type { RateCompareCard } from "@pureluxe/shared";
import {
  findActivePropertyById,
  findActivePropertyIdBySabreCode,
  findCurrencyForDestination,
  shopCityFromStay,
  listActiveHotelsInDestination,
  listClientPreferences,
  listTripTravellers,
  type ClientPreference,
  type Property,
  type RateSearchResult,
  type StoredRateSearch,
} from "@pureluxe/db";
import {
  buildMatchingRoomOccupancies,
  needsRoomOccupancySplit,
  preferredShoppingSabreHotelCode,
  searchRatesForLeg,
  validateRoomOccupancies,
  type NormalizedRateOption,
  type SearchRatesResult,
  liveRatesOff,
} from "@pureluxe/rates";
import { AppError, rateMessages, rateSearchLimitFailure } from "@pureluxe/shared";

import {
  matchPropertyByName,
  namesLooselyMatch,
  type PropertyNameMatch,
} from "../rate-helpers/match-property";
import {
  filterShoppablePropertyIds,
  propertyHasShoppableRates,
} from "../rate-helpers/property-shoppable";
import {
  listOpenStayRateSearches,
  optionFromStoredRateRow,
  saveMultiHotelRateSearch,
  shopIsOpenForDraft,
  storedShopHasConfirmedShownRows,
} from "../rate-helpers/rate-search-store";
import { logLiveSabreHotelBestEffort } from "../rate-helpers/log-live-sabre-hotel";
import { resolveOpenHotelForRates } from "../rate-helpers/resolve-open-hotel-for-rates";

import { requireEditableTrip } from "../access/require-assigned-trip";
import { saveRatePriceCheckTickets } from "./rate-price-check-tickets";
import {
  applyStayFactsToRateOptions,
  loadHotelStayFacts,
} from "../stays/hotel-contract-facts";
import { persistStayPartyFromRatesSearch } from "../stays/persist-stay-party";
import { staysInCity } from "../stays/pick-stay";
import { loadTripStays } from "../trip/trip-detail";

import { buildRateCompare } from "./build-rate-compare";
import { confirmShownGdsRates } from "./confirm-shown-rates";
import { withContractedMissGuidance } from "./contracted-miss-guidance";
import { contractedShopMinMarkup } from "./contracted-shop-min-markup";
import { rateProgramsForHotel } from "./partner-programme-for-hotel";
import {
  compactMaxRoomsForShop,
  packTeamRateHotel,
  teamRateComparePlanning,
  type TeamRateComparePlanning,
  type TeamRateHotelFacts,
  type TeamRateOption,
  type TeamRateRoomGroup,
} from "./mcp-rate-payload";
import { loadPartyPricingContext } from "./party-pricing-context";
import {
  formatNearbyDatesHint,
  probeNearbyDateAvailability,
  type NearbyDateOption,
} from "./probe-nearby-dates";
import {
  previousSearchCoversRequest,
  storedShopFingerprintIsCurrent,
} from "./rate-search-fingerprint";

export type { NearbyDateOption };

export type ContractMissGuidance = {
  kind: "dates" | "nights";
  stay_nights: number;
  min_nights?: number;
  live_rates: "shown" | "none" | "skipped";
  nearby_source: "contract";
};

const ROOM_PREF =
  /\b(room|hotel|bed|connect|quiet|view|villa|suite|family|floor|ocean|beach|pool|transfer)\b/i;

function cleanChildAges(ages: number[] | undefined): number[] {
  return (ages ?? []).filter(
    (age) => Number.isFinite(age) && age >= 0 && age <= 17,
  );
}

function shopCurrencyKey(explicitCurrency: string | null): string {
  return explicitCurrency ?? "native";
}

/** Native hotel / destination currency unless the advisor named one. */
function resolveShopCurrency(input: {
  explicitCurrency?: string | null;
  propertyCurrency?: string | null;
  destinationCurrency?: string | null;
}): string | null {
  if (input.explicitCurrency) return input.explicitCurrency;
  const propertyCurrency = input.propertyCurrency?.trim().toUpperCase() || null;
  if (propertyCurrency && propertyCurrency !== "USD") return propertyCurrency;
  return input.destinationCurrency ?? propertyCurrency;
}

/** One short preference line for the rate compare card. */
async function loadRatePreference(tripId: string): Promise<string | null> {
  const travellers = await listTripTravellers(tripId);
  const lead = travellers.find((row) => row.role === "primary") ?? travellers[0];
  if (!lead) return null;
  const prefs = await listClientPreferences(lead.client_id, { limit: 40 });
  const active = prefs.filter((row) => row.active);
  const roomish = (row: ClientPreference) =>
    ROOM_PREF.test(row.label) || ROOM_PREF.test(row.category);
  const pick =
    active.find((row) => row.sentiment === "require" && roomish(row)) ??
    active.find((row) => row.sentiment === "prefer" && roomish(row)) ??
    active.find((row) => row.sentiment === "avoid" && roomish(row)) ??
    active.find((row) => row.sentiment === "require") ??
    active.find((row) => row.sentiment === "prefer") ??
    null;
  if (!pick) return null;
  const name = lead.display_name?.trim() || "Client";
  const verb =
    pick.sentiment === "require"
      ? "requires"
      : pick.sentiment === "avoid"
        ? "avoids"
        : "prefers";
  return `${name} ${verb} ${pick.label}.`;
}

/** Live GDS may run public + negotiated Avail/Details, including batched partner codes. */
const SEARCH_TIMEOUT_MS = 90_000;

export type HotelRateSearchStatus =
  | "ok"
  | "no_rates"
  | "not_on_sabre"
  | "not_in_pureluxe"
  | "several_matches"
  | "offline"
  | "timeout";

/**
 * Why a non-ok shop failed — agent uses this to speak sold-out vs outage
 * (never invent prices; never name the supplier brand).
 */
export type HotelRateEmptyReason =
  | "no_inventory"
  | "timeout"
  | "auth"
  | "unavailable"
  | "bad_hotel"
  | "unmapped"
  | "occupancy"
  | "restricted"
  | "negotiated_empty"
  /** Guide / Preferred — no contract sheet and no live supplier code. */
  | "preferred_no_rates"
  /** Confirmed off-Sabre / direct-only property. */
  | "not_on_sabre"
  /** Contracted hotel with no covering season / rate row. Not sold out. */
  | "contract_season"
  | "other";

export type HotelRateSearchOutcome = {
  hotel: string;
  status: HotelRateSearchStatus;
  property_id: string | null;
  options: NormalizedRateOption[];
  /** rate_search_results.id per option, same order. */
  result_ids: string[];
  min_markup_percent: number | null;
  note: string | null;
  alternatives: string[];
  /** Set when status is not ok — guides advisor-facing wording. */
  empty_reason?: HotelRateEmptyReason | null;
  /**
   * Verified nearby stay windows (suggestion only).
   * After a sold-out GDS shop these are live nearby dates.
   * After a contracted dates/nights miss these are priced contract windows.
   * Never applied to trip stays unless the advisor asks to search those dates.
   */
  nearby_dates?: NearbyDateOption[];
  /**
   * Structured contracted dates/nights miss. Skill reads these keys.
   * Nearby windows stay on nearby_dates.
   */
  contract_miss?: ContractMissGuidance;
  /** MCP planning groups: same room/bed/view with every meal rate. */
  rooms?: TeamRateRoomGroup[];
  hotel_facts?: TeamRateHotelFacts | null;
  /** Stay this shop belongs to. Pass with rate_ref on quote_add_options. */
  stay_leg_id?: string | null;
};

export type SearchRatesForHotelsInput = {
  /** Optional for ad-hoc / quick rate checks; when omitted, skips trip persistence & cache. */
  tripId?: string | null;
  destination: string;
  hotels: string[];
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
  /** Under-2 guests — contracted occupancy excludes from max_children / max_occupancy. */
  infants?: number;
  /** Stated child ages; preferred over passport DOBs when set. */
  childAges?: number[];
  /**
   * Market codes for a no-trip research shop.
   * Trip shops still load market from the trip lead.
   */
  marketCodes?: string[];
  /**
   * Guests per room when rooms > 1 and children > 0.
   * Required — Trip Builder must not invent a family split.
   */
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
  /**
   * Stage 6 — Sabre hotel codes keyed by hotel name (open-GDS / unmapped).
   * When present, shops by code with `property_id` null (no properties write).
   */
  hotelCodes?: Record<string, string>;
  /**
   * Rate Layer property ids keyed by hotel name from hotel_find.
   * When present and the name still matches, skip fuzzy name search.
   */
  propertyIds?: Record<string, string>;
  /** Explicit ISO 4217 currency override (e.g. "GBP", "JPY"). Defaults to hotel/destination native currency. */
  currency?: string;
  /** Optional programme labels to filter gds_negotiated (e.g. ["Four Seasons"]). */
  ratePrograms?: string[];
  /** When false, skip gds_negotiated and return public/contracted rates only. */
  includeNegotiated?: boolean;
  /**
   * When true, a contracted hotel also returns live rates for comparison.
   * Default false: contracted price stays the contract price.
   */
  compareGds?: boolean;
  /** Skip reuse of the last open shop — always pull live (quote-add recovery). */
  forceFresh?: boolean;
  /** When true, do not re-show the rate compare card (silent re-shop before add). */
  silent?: boolean;
  /** Skip sold-out nearby-date probes (e.g. quote-add recovery). */
  skipNearbyProbe?: boolean;
  /** MCP returns full room options. Studio keeps option_count only. */
  includeOptions?: boolean;
  /**
   * Return shop JSON and skip the rate_search_events write.
   * Quote-add uses this to re-shop one chosen room without saving the shop.
   */
  skipStore?: boolean;
  /** Compact MCP mode: lowest refundable rate per room. MCP default is false so the host sees every plan. */
  compact?: boolean;
  /** Filter to refundable rates only (defaults to true in compact mode, false in full mode). */
  refundableOnly?: boolean;
};

export type SearchRatesForHotelsResult = {
  destination: string;
  check_in: string;
  check_out: string;
  adults: number;
  children: number;
  rooms: number;
  hotels: Array<
    | HotelRateSearchOutcome
    | (Omit<HotelRateSearchOutcome, "options"> & {
        option_count: number;
        options?: TeamRateOption[];
      })
  >;
  compare: RateCompareCard;
  /** MCP hotel compare: cheapest overall vs cheapest refundable, with source. */
  compare_planning?: TeamRateComparePlanning[];
  /**
   * False when dates/party/rooms match the last open search and every requested
   * hotel was already in that search (incl. a 1-hotel re-pull after markup).
   * Studio then skips re-showing the rate card.
   */
  show_compare_card: boolean;
  notes: string;
  preference: string | null;
};

/**
 * Shop the matching stay's dates when the caller passed the whole trip window.
 * Explicit stay dates stay as given. Never invent dates.
 */
async function stayDatesForHotelShop(input: {
  tripId: string;
  destination: string;
  checkIn: string;
  checkOut: string;
}): Promise<{ checkIn: string; checkOut: string }> {
  const stays = (await loadTripStays(input.tripId)).filter(
    (stay) =>
      Boolean(stay.check_in) &&
      Boolean(stay.check_out) &&
      (stay.check_out ?? "") > (stay.check_in ?? ""),
  );
  if (stays.length === 0) {
    return { checkIn: input.checkIn, checkOut: input.checkOut };
  }
  const matched = staysInCity(stays, input.destination);
  if (matched.length > 1) {
    const window = {
      checkIn: stays.map((stay) => stay.check_in!).sort()[0]!,
      checkOut: stays.map((stay) => stay.check_out!).sort().at(-1)!,
    };
    const oneStay = matched.some(
      (stay) => stay.check_in === input.checkIn && stay.check_out === input.checkOut,
    );
    const wholeTrip =
      input.checkIn === window.checkIn && input.checkOut === window.checkOut;
    // Same city twice. Whole-trip or missing dates would price the wrong nights.
    if (!oneStay && (wholeTrip || !input.checkIn || !input.checkOut)) {
      throw new AppError({
        userMessage: rateMessages.error.rateSearchWhichStay(
          input.destination,
          matched.map((stay) => `${stay.check_in} to ${stay.check_out}`),
        ),
        code: "rates.stay_ambiguous",
        status: 409,
      });
    }
  }
  if (matched.length !== 1) {
    return { checkIn: input.checkIn, checkOut: input.checkOut };
  }
  const stayIn = matched[0]!.check_in!;
  const stayOut = matched[0]!.check_out!;
  if (input.checkIn === stayIn && input.checkOut === stayOut) {
    return { checkIn: stayIn, checkOut: stayOut };
  }
  const tripIn = [...stays.map((stay) => stay.check_in!)].sort()[0]!;
  const tripOut = [...stays.map((stay) => stay.check_out!)].sort().at(-1)!;
  const inputIsWholeTrip =
    stays.length > 1 && input.checkIn === tripIn && input.checkOut === tripOut;
  // Reversed dates stay reversed. Do not swap in stay dates and hide the miss.
  if (input.checkIn && input.checkOut && input.checkOut <= input.checkIn) {
    return { checkIn: input.checkIn, checkOut: input.checkOut };
  }
  const inputMissing = !input.checkIn || !input.checkOut;
  if (inputIsWholeTrip || inputMissing) {
    return { checkIn: stayIn, checkOut: stayOut };
  }
  return { checkIn: input.checkIn, checkOut: input.checkOut };
}

function optionFromStoredRow(
  row: RateSearchResult,
  search: StoredRateSearch,
): NormalizedRateOption {
  return optionFromStoredRateRow(row, search);
}

/**
 * Reuse a stored shop only when it is still the live confirmed shop for this ask.
 * Aged, fingerprint-missing, drifted, or incomplete shops are shopped again.
 */
function storedShopCanReuse(
  previous: StoredRateSearch,
  next: {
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
  },
  compareGds: boolean,
): boolean {
  if (!shopIsOpenForDraft(previous)) return false;
  if (!storedShopFingerprintIsCurrent(previous)) return false;
  if (!storedShopHasConfirmedShownRows(previous)) return false;
  if ((previous.event.meta?.compare_gds === true) !== compareGds) return false;
  return previousSearchCoversRequest(previous, next);
}

/** Rebuild hotel outcomes from the last open search (no live re-pull). */
async function outcomesFromStoredSearch(
  search: StoredRateSearch,
): Promise<HotelRateSearchOutcome[]> {
  const metaHotels = Array.isArray(search.event.meta?.hotels)
    ? search.event.meta.hotels.filter((name): name is string => typeof name === "string")
    : [];
  const byHotel = new Map<string, RateSearchResult[]>();
  for (const row of search.results) {
    const key = row.property_name?.trim() || "hotel";
    const list = byHotel.get(key) ?? [];
    list.push(row);
    byHotel.set(key, list);
  }

  const hotelNames =
    metaHotels.length > 0 ? metaHotels : [...byHotel.keys()];

  return Promise.all(
    hotelNames.map(async (hotel) => {
      const rows =
        [...byHotel.entries()].find(([name]) => {
          const left = name.trim().toLowerCase();
          const right = hotel.trim().toLowerCase();
          return left === right;
        })?.[1] ?? [];
      const options = rows.map((row) => optionFromStoredRow(row, search));
      const propertyId = options[0]?.property_id ?? null;
      const minMarkup = await contractedShopMinMarkup({
        propertyId,
        checkIn: search.event.check_in ?? "",
        checkOut: search.event.check_out ?? "",
        sourceCodes: options.map((option) => option.rate_source_code),
      });
      return {
        hotel,
        status: options.length > 0 ? ("ok" as const) : ("no_rates" as const),
        property_id: propertyId,
        options,
        result_ids: rows.map((row) => row.id),
        stay_leg_id: search.event.leg_id ?? null,
        min_markup_percent: minMarkup,
        note:
          options.length > 0
            ? null
            : rateMessages.error.noRatesFound,
        alternatives: [],
        empty_reason: options.length > 0 ? null : "no_inventory",
      };
    }),
  );
}

function resultFromOutcomes(input: {
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  hotels: HotelRateSearchOutcome[];
  preference: string | null;
  showCompareCard: boolean;
  notes: string;
  searchedAt: string | null;
  includeOptions?: boolean;
  keepRawOptions?: boolean;
  compact?: boolean;
  refundableOnly?: boolean;
}): SearchRatesForHotelsResult {
  const compare = buildRateCompare({
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels: input.hotels,
    preference: input.preference,
    searchedAt: input.searchedAt,
  });
  const isCompact =
    input.includeOptions === true ? input.compact === true : input.compact !== false;
  const maxRooms = isCompact
    ? compactMaxRoomsForShop(input.hotels.length)
    : undefined;
  const packedEntries = input.includeOptions
    ? input.hotels.map((hotel) => {
        const stayLegId = hotel.stay_leg_id ?? null;
        const packed = packTeamRateHotel({
          hotel: hotel.hotel,
          options: hotel.options,
          resultIds: hotel.result_ids,
          compact: isCompact,
          refundableOnly: input.refundableOnly,
          maxRooms,
        });
        const options = packed.options.map((option) => ({
          ...option,
          stay_leg_id: stayLegId,
        }));
        const rooms = packed.rooms.map((group) => ({
          ...group,
          rates: group.rates.map((rate) => ({
            ...rate,
            stay_leg_id: stayLegId,
          })),
        }));
        return {
          hotel: {
            ...hotel,
            stay_leg_id: stayLegId,
            options,
            rooms,
            hotel_facts: packed.hotel_facts,
            option_count: options.length,
            total_options: packed.total_options,
            total_rooms: packed.total_rooms,
            truncated: packed.truncated,
          },
          allOptions: packed.allOptions.map((option) => ({
            ...option,
            stay_leg_id: stayLegId,
          })),
        };
      })
    : null;
  const packedHotels = packedEntries
    ? packedEntries.map((entry) => entry.hotel)
    : input.includeOptions === true || input.keepRawOptions === true
      ? input.hotels
      : input.hotels.map(({ options, ...rest }) => ({
          ...rest,
          option_count: options.length,
        }));
  const comparePlanning = packedEntries
    ? packedEntries
        .map((entry) =>
          teamRateComparePlanning(entry.hotel.hotel, entry.allOptions),
        )
        .filter((row): row is TeamRateComparePlanning => Boolean(row))
    : undefined;
  return {
    destination: input.destination,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels: packedHotels,
    compare,
    compare_planning: comparePlanning,
    show_compare_card: input.showCompareCard,
    notes: input.notes,
    preference: input.preference,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Prefer shoppable hotels (contract and/or live code) as alternatives.
 * Falls back to any active hotel names when none are shoppable yet.
 */
async function alternativesInDestination(
  destination: string,
  excludeId: string | null,
): Promise<string[]> {
  const hotels = await listActiveHotelsInDestination({
    destination,
    excludePropertyIds: excludeId ? [excludeId] : [],
    limit: 12,
  });
  if (hotels.length === 0) return [];

  const shoppableIds = await filterShoppablePropertyIds(hotels.map((row) => row.id));
  const preferred = hotels.filter((row) => shoppableIds.has(row.id)).map((row) => row.name);
  if (preferred.length > 0) return preferred.slice(0, 3);
  return hotels.map((row) => row.name).slice(0, 3);
}

/** Advisor note when the hotel is guide-only (not sold out). */
function preferredNoRatesNote(hotel: string, alternatives: string[]): string {
  const base = `${hotel}: ${rateMessages.error.preferredNoRates}`;
  if (alternatives.length === 0) return base;
  return `${base} Try ${alternatives.join(", ")}.`;
}

function stampGdsSupplier(option: NormalizedRateOption): NormalizedRateOption {
  const raw = { ...(option.raw ?? {}) };
  // Keep GDS identity stable on the compare/snapshot path (Stage 4 / 6).
  if (
    (option.rate_source_code === "gds_public" ||
      option.rate_source_code === "gds_negotiated") &&
    raw.supplier == null
  ) {
    raw.supplier = "sabre";
  }
  return { ...option, raw };
}

/** Map adapter / Sabre team message → empty_reason for the agent. */
function emptyReasonFromNote(
  note: string | null | undefined,
  fallback: HotelRateEmptyReason = "no_inventory",
): HotelRateEmptyReason {
  const text = note?.trim() ?? "";
  if (!text) return fallback;
  if (text === rateMessages.error.sabreTimeout || /timed out/i.test(text)) {
    return "timeout";
  }
  if (
    text === rateMessages.error.sabreAuthFailed ||
    /signing in|credentials/i.test(text)
  ) {
    return "auth";
  }
  if (
    text === rateMessages.error.sabreUnavailable ||
    text === rateMessages.error.liveRatesUnavailable ||
    text === rateMessages.error.sabreFirewallBlocked ||
    /temporarily unavailable|blocked right now/i.test(text)
  ) {
    return "unavailable";
  }
  if (text === rateMessages.error.sabreBadHotelCode) {
    return "bad_hotel";
  }
  if (
    text === rateMessages.error.notOnSabre ||
    /not on sabre/i.test(text)
  ) {
    return "not_on_sabre";
  }
  if (
    text === rateMessages.error.datesReversed ||
    text === rateMessages.error.datesInvalid ||
    text === rateMessages.error.stayTooFarAhead ||
    text === rateMessages.error.stayTooLong ||
    /invalid or reversed|past that limit/i.test(text)
  ) {
    return "other";
  }
  if (
    text === rateMessages.error.sabreNoHotelCode ||
    text === rateMessages.error.preferredNoRates ||
    /rates aren't loaded/i.test(text)
  ) {
    return "preferred_no_rates";
  }
  if (text === rateMessages.error.sabrePropertyRestricted) {
    return "restricted";
  }
  if (text === rateMessages.error.sabreNoNegotiatedAvailability) {
    return "negotiated_empty";
  }
  if (
    /does not fit|no contracted room fits|occupancy|one room/i.test(text) ||
    text === rateMessages.error.sabreNoAvailabilityCrowded ||
    text === rateMessages.error.contractedOccupancyNoFit ||
    text === rateMessages.error.contractedOccupancyNoFitCrowded
  ) {
    return "occupancy";
  }
  if (
    text === rateMessages.warn.contractedSeasonGap ||
    text === rateMessages.warn.contractedDatesMissLive ||
    text === rateMessages.warn.contractedDatesMissNoLive ||
    text === rateMessages.error.contractedStayNotCovered ||
    text === rateMessages.error.contractedNightsNotCovered ||
    /season or data gap|outside the contracted season|contracted package needs at least|does not cover this stay length/i.test(
      text,
    )
  ) {
    return "contract_season";
  }
  if (
    text === rateMessages.error.sabreNoAvailability ||
    text === rateMessages.error.noRatesFound ||
    /no rates for these dates|no live rates/i.test(text)
  ) {
    return "no_inventory";
  }
  return fallback;
}

/** Advisor note when live shop returns empty — hotel-named, clear next steps. */
function noRatesNote(input: {
  hotel: string;
  rooms: number;
  adults: number;
  children: number;
  alternatives?: string[];
  adapterNote?: string | null;
}): string {
  const adapter = input.adapterNote?.trim();
  if (
    adapter &&
    (adapter.includes(rateMessages.warn.contractedSeasonGap) ||
      /season or data gap/i.test(adapter))
  ) {
    return adapter;
  }
  const alt =
    input.alternatives && input.alternatives.length > 0
      ? ` Try ${input.alternatives.join(", ")}, or paste a supplier quote.`
      : " Try another hotel, or paste a supplier quote.";

  // Prefer contracted / supplier occupancy notes when present.
  if (
    adapter &&
    (/does not fit|no contracted room fits|occupancy/i.test(adapter) ||
      adapter === rateMessages.error.contractedOccupancyNoFit ||
      adapter === rateMessages.error.contractedOccupancyNoFitCrowded)
  ) {
    return adapter;
  }
  const guests = Math.max(0, input.adults) + Math.max(0, input.children);
  // Prefer occupancy hint over generic sold-out for 1 room + 4+ guests.
  if (input.rooms === 1 && guests >= 4) {
    return rateMessages.error.sabreNoAvailabilityCrowded;
  }
  if (adapter) {
    // Adapter already has next steps — prefix hotel so multi-hotel replies stay clear.
    if (/try |paste /i.test(adapter)) {
      return `${input.hotel}: ${adapter}`;
    }
    return `${input.hotel}: ${adapter}${alt}`;
  }
  return `I don't have rates for ${input.hotel} on those dates.${alt}`;
}

async function outcomeFromSearch(
  property: Property,
  result: SearchRatesResult,
  party: { rooms: number; adults: number; children: number },
): Promise<HotelRateSearchOutcome> {
  const checkIn = result.options[0]?.check_in ?? "";
  const checkOut = result.options[0]?.check_out ?? "";
  const [facts, minMarkup] = await Promise.all([
    loadHotelStayFacts({
      propertyId: property.id,
      checkIn,
      checkOut,
      contractId: null,
    }),
    contractedShopMinMarkup({
      propertyId: property.id,
      checkIn,
      checkOut,
      sourceCodes: result.options.map((option) => option.rate_source_code),
    }),
  ]);

  if (result.status === "consultant_required") {
    return {
      hotel: property.name,
      status: "offline",
      property_id: property.id,
      options: [],
      result_ids: [],
      min_markup_percent: minMarkup,
      note: "This hotel is offline for rates. Paste a supplier quote.",
      alternatives: [],
      empty_reason: "other",
    };
  }

  if (result.options.length === 0 || result.status === "empty" || result.status === "stub") {
    const alternatives = await alternativesInDestination(
      property.destination ?? property.country ?? "",
      property.id,
    );
    const emptyReason = emptyReasonFromNote(
      result.message,
      result.status === "stub" ? "unavailable" : "no_inventory",
    );
    const note = noRatesNote({
      hotel: property.name,
      rooms: party.rooms,
      adults: party.adults,
      children: party.children,
      alternatives,
      adapterNote: result.message,
    });
    return {
      hotel: property.name,
      status: emptyReason === "timeout" ? "timeout" : "no_rates",
      property_id: property.id,
      options: [],
      result_ids: [],
      min_markup_percent: minMarkup,
      note,
      alternatives,
      empty_reason: emptyReason,
    };
  }

  const options = applyStayFactsToRateOptions(
    result.options.map((option) => {
      const stamped = stampGdsSupplier(option);
      const raw = {
        ...stamped.raw,
        sabre_hotel_code: preferredShoppingSabreHotelCode(
          typeof stamped.raw?.sabre_hotel_code === "string"
            ? stamped.raw.sabre_hotel_code
            : null,
        ),
      };
      return { ...stamped, raw };
    }),
    facts,
  );

  return {
    hotel: property.name,
    status: "ok",
    property_id: property.id,
    options,
    result_ids: [],
    min_markup_percent: minMarkup,
    // Stage 7: surface adapter heads-ups (e.g. GDS child pricing).
    note: result.message?.trim() || null,
    alternatives: [],
  };
}

/** Stage 6 — open-GDS / unmapped shop outcome (no PureLuxe property row). */
function outcomeFromOpenCode(
  hotelName: string,
  hotelCode: string,
  result: SearchRatesResult,
  party: { rooms: number; adults: number; children: number },
): HotelRateSearchOutcome {
  if (result.status === "consultant_required") {
    return {
      hotel: hotelName,
      status: "offline",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: "This hotel is offline for rates. Paste a supplier quote.",
      alternatives: [],
      empty_reason: "other",
    };
  }

  if (result.options.length === 0 || result.status === "empty" || result.status === "stub") {
    const emptyReason = emptyReasonFromNote(
      result.message,
      result.status === "stub" ? "unavailable" : "no_inventory",
    );
    const note = noRatesNote({
      hotel: hotelName,
      rooms: party.rooms,
      adults: party.adults,
      children: party.children,
      adapterNote: result.message,
    });
    return {
      hotel: hotelName,
      status: emptyReason === "timeout" ? "timeout" : "no_rates",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note,
      alternatives: [],
      empty_reason: emptyReason,
    };
  }

  const options = result.options.map((option) => {
    const stamped = stampGdsSupplier(option);
    const raw = {
      ...stamped.raw,
      sabre_hotel_code: preferredShoppingSabreHotelCode(
        typeof stamped.raw?.sabre_hotel_code === "string"
          ? stamped.raw.sabre_hotel_code
          : null,
        hotelCode,
      ),
      sabre_hotel_name:
        typeof stamped.raw?.sabre_hotel_name === "string" && stamped.raw.sabre_hotel_name.trim()
          ? stamped.raw.sabre_hotel_name
          : hotelName,
    };
    return {
      ...stamped,
      property_id: null,
      property_name: stamped.property_name?.trim() || hotelName,
      raw,
    };
  });

  return {
    hotel: hotelName,
    status: "ok",
    property_id: null,
    options,
    result_ids: [],
    min_markup_percent: null,
    note: result.message?.trim() || null,
    alternatives: [],
  };
}

function lookupHotelCode(
  hotelName: string,
  hotelCodes: Record<string, string> | undefined,
): string | null {
  if (!hotelCodes) return null;
  const direct = hotelCodes[hotelName]?.trim();
  if (direct) return direct;
  const needle = hotelName.trim().toLowerCase();
  for (const [name, code] of Object.entries(hotelCodes)) {
    if (name.trim().toLowerCase() === needle && code.trim()) return code.trim();
  }
  return null;
}

function lookupPropertyId(
  hotelName: string,
  propertyIds: Record<string, string> | undefined,
): string | null {
  return lookupHotelCode(hotelName, propertyIds);
}

async function matchKnownProperty(
  hotelName: string,
  propertyId: string | null,
): Promise<PropertyNameMatch | null> {
  const id = propertyId?.trim();
  if (!id) return null;
  const property = await findActivePropertyById(id);
  if (!property) return null;
  const typed = hotelName.trim();
  if (
    typed &&
    !namesLooselyMatch(property.name, typed) &&
    !(property.aliases ?? []).some((alias) => namesLooselyMatch(alias, typed))
  ) {
    return null;
  }
  return { status: "linked", names: [property.name], property };
}

/** Attach verified nearby windows on sold-out shops — never mutates trip stays. */
async function withNearbyDateSuggestions(
  outcome: HotelRateSearchOutcome,
  input: {
    tripId?: string | null;
    destination: string;
    checkIn: string;
    checkOut: string;
    rooms: number;
    adults: number;
    children: number;
    infants?: number;
    childAges: number[];
    roomOccupanciesPayload: Array<{
      adults: number;
      children?: number;
      child_ages?: number[];
    }>;
    marketCodes: string[];
    memberId: string;
    hotelCode?: string | null;
    skipNearbyProbe?: boolean;
  },
): Promise<HotelRateSearchOutcome> {
  if (input.skipNearbyProbe) return outcome;
  if (outcome.nearby_dates && outcome.nearby_dates.length > 0) return outcome;
  if (outcome.empty_reason !== "no_inventory") return outcome;
  if (outcome.status !== "no_rates") return outcome;

  const nearby = await probeNearbyDateAvailability({
    tripId: input.tripId,
    destination: input.destination,
    hotel: outcome.hotel,
    propertyId: outcome.property_id,
    hotelCode: input.hotelCode,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    rooms: input.rooms,
    adults: input.adults,
    children: input.children,
    infants: input.infants,
    childAges: input.childAges,
    roomOccupancies: input.roomOccupanciesPayload,
    marketCodes: input.marketCodes,
    memberId: input.memberId,
  });
  if (nearby.length === 0) return outcome;

  const hint = formatNearbyDatesHint(nearby);
  return {
    ...outcome,
    nearby_dates: nearby,
    note: `${outcome.note?.trim() ?? `I don't have rates for ${outcome.hotel} on those dates.`}${hint}`,
  };
}

async function searchOneHotel(input: {
  tripId?: string | null;
  destination: string;
  hotel: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
  infants?: number;
  childAges: number[];
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
  marketCodes: string[];
  memberId: string;
  hotelCode?: string | null;
  propertyId?: string | null;
  explicitCurrency?: string | null;
  destinationCurrency?: string | null;
  ratePrograms?: string[];
  includeNegotiated?: boolean;
  compareGds?: boolean;
  skipNearbyProbe?: boolean;
}): Promise<HotelRateSearchOutcome> {
  const infants = Math.max(0, input.infants ?? 0);
  const roomOccupanciesPayload = (input.roomOccupancies ?? []).map((row) => ({
    adults: row.adults,
    children: row.children,
    child_ages: row.childAges,
  }));
  const openCode = input.hotelCode?.trim() || null;
  const enrich = async (
    outcome: HotelRateSearchOutcome,
    nearbyHotelCode?: string | null,
  ) => {
    const guided = await withContractedMissGuidance(outcome, {
      tripId: input.tripId,
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      infants,
      childAges: input.childAges,
      roomOccupanciesPayload,
      marketCodes: input.marketCodes,
      skipNearbyProbe: input.skipNearbyProbe,
    });
    return withNearbyDateSuggestions(guided, {
      tripId: input.tripId,
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      infants,
      childAges: input.childAges,
      roomOccupanciesPayload,
      marketCodes: input.marketCodes,
      memberId: input.memberId,
      hotelCode: nearbyHotelCode ?? openCode,
      skipNearbyProbe: input.skipNearbyProbe,
    });
  };

  function liveRatesOffOutcome(hotel: string, propertyId: string | null): HotelRateSearchOutcome {
    return {
      hotel,
      status: "no_rates",
      property_id: propertyId,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: rateMessages.warn.liveRatesOff,
      alternatives: [],
      empty_reason: "other",
    };
  }

  async function shopByOpenCode(
    hotelCode: string,
    hotelLabel: string,
  ): Promise<HotelRateSearchOutcome> {
    if (await liveRatesOff({ name: hotelLabel })) return liveRatesOffOutcome(hotelLabel, null);
    try {
      const result = await withTimeout(
        searchRatesForLeg({
          ...(input.tripId ? { trip_id: input.tripId } : {}),
          destination_text: input.destination,
          property_id: null,
          supplier_hotel_code: hotelCode,
          supplier_hotel_name: hotelLabel,
          check_in: input.checkIn,
          check_out: input.checkOut,
          adults: input.adults,
          children: input.children,
          infants,
          rooms: input.rooms,
          child_ages: input.childAges,
          ...(roomOccupanciesPayload.length > 0
            ? { room_occupancies: roomOccupanciesPayload }
            : {}),
          client_market_codes: input.marketCodes,
          ...((input.explicitCurrency ?? input.destinationCurrency)
            ? { currency: (input.explicitCurrency ?? input.destinationCurrency)! }
            : {}),
          ...(input.ratePrograms?.length ? { rate_programs: input.ratePrograms } : {}),
          ...(input.includeNegotiated !== undefined
            ? { include_negotiated: input.includeNegotiated }
            : {}),
          ...(input.compareGds === true ? { compare_gds: true } : {}),
          channel: "studio",
          requested_by_id: input.memberId,
        }),
        SEARCH_TIMEOUT_MS,
      );

      const outcome = outcomeFromOpenCode(hotelLabel, hotelCode, result, {
        rooms: input.rooms,
        adults: input.adults,
        children: input.children,
      });

      if (result.status === "ok" && result.options.length > 0) {
        const loggedCode =
          preferredShoppingSabreHotelCode(
            typeof outcome.options[0]?.raw?.sabre_hotel_code === "string"
              ? outcome.options[0].raw.sabre_hotel_code
              : null,
            hotelCode,
          ) ?? hotelCode;
        const propertyId = await logLiveSabreHotelBestEffort({
          outcome: "mapped",
          hotelCode: loggedCode,
          hotelName: result.options[0]?.property_name?.trim() || hotelLabel,
          destination: input.destination,
          currency:
            input.destinationCurrency ?? result.options[0]?.currency ?? null,
          source: "rates_search",
        });
        if (propertyId && !outcome.property_id) {
          outcome.property_id = propertyId;
        }
      }

      return enrich(outcome, hotelCode);
    } catch (cause) {
      if (cause instanceof Error && cause.message === "timeout") {
        return {
          hotel: hotelLabel,
          status: "timeout",
          property_id: null,
          options: [],
          result_ids: [],
          min_markup_percent: null,
          note: rateMessages.error.sabreTimeout,
          alternatives: [],
          empty_reason: "timeout",
        };
      }
      throw cause;
    }
  }

  const known =
    (await matchKnownProperty(input.hotel, input.propertyId ?? null)) ??
    (openCode
      ? await matchKnownProperty(
          input.hotel,
          await findActivePropertyIdBySabreCode(openCode),
        )
      : null);
  const match =
    known ??
    (await matchPropertyByName(input.hotel, {
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    }));
  // A shortlist code must not skip Rate Layer routing. Contracted hotels
  // and hotels without live rates stay on the property path even when hotel_codes is present.
  if (openCode && (match.status !== "linked" || !match.property)) {
    return shopByOpenCode(openCode, input.hotel);
  }
  if (match.status === "several") {
    return {
      hotel: input.hotel,
      status: "several_matches",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: rateMessages.error.severalHotelsMatch(input.hotel, match.names),
      alternatives: match.names.slice(0, 3),
      empty_reason: "other",
    };
  }

  /**
   * Live Sabre name resolve when PureLuxe cannot shop (unmapped or Preferred-only).
   * Clear → shop by code; several → ask; none → caller handles paste/alts.
   */
  async function tryOpenResolve(hotelLabel: string): Promise<HotelRateSearchOutcome | null> {
    const resolved = await resolveOpenHotelForRates({
      destination: input.destination,
      hotelName: hotelLabel,
    });
    if (resolved.status === "clear") {
      return shopByOpenCode(
        resolved.hotelCode,
        resolved.hotelName || hotelLabel,
      );
    }
    if (resolved.status === "several") {
      const names = resolved.names.slice(0, 5);
      return {
        hotel: hotelLabel,
        status: "several_matches",
        property_id: null,
        options: [],
        result_ids: [],
        min_markup_percent: null,
        note: `${rateMessages.error.openHotelAmbiguous} Matches: ${names.join(", ")}.`,
        alternatives: names.slice(0, 3),
        empty_reason: "other",
      };
    }
    if (resolved.searched) {
      await logLiveSabreHotelBestEffort({
        outcome: "not_on_sabre",
        hotelName: hotelLabel,
        destination: input.destination,
      });
    }
    return null;
  }

  // No PureLuxe property — industry resolve: Hotel Search by destination + name, then shop.
  if (match.status === "none" || !match.property) {
    const opened = await tryOpenResolve(input.hotel);
    if (opened) return opened;
    const alternatives = await alternativesInDestination(input.destination, null);
    return {
      hotel: input.hotel,
      status: "not_in_pureluxe",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: alternatives.length
        ? `No match for "${input.hotel}". Similar: ${alternatives.join(", ")}, or paste a supplier quote.`
        : `No match for "${input.hotel}". Paste a supplier quote, or ask for suggestions.`,
      alternatives,
      empty_reason: "unmapped",
    };
  }

  const property = match.property;

  // Guide / Preferred with no contract and no live code.
  // If already confirmed off-Sabre, skip live Sabre discovery and return plain status.
  if (!(await propertyHasShoppableRates(property.id))) {
    if (property.sabre_status === "not_on_sabre") {
      const alternatives = await alternativesInDestination(
        input.destination,
        property.id,
      );
      const note = alternatives.length
        ? `${rateMessages.error.notOnSabre} Nearby alternatives: ${alternatives.join(", ")}.`
        : rateMessages.error.notOnSabre;
      return {
        hotel: property.name,
        status: "not_on_sabre",
        property_id: property.id,
        options: [],
        result_ids: [],
        min_markup_percent: null,
        note,
        alternatives,
        empty_reason: "not_on_sabre",
      };
    }

    if (property.live_rates_enabled === false) {
      return liveRatesOffOutcome(property.name, property.id);
    }

    const opened = await tryOpenResolve(property.name || input.hotel);
    if (opened) {
      return {
        ...opened,
        property_id:
          opened.status === "several_matches" ? property.id : opened.property_id,
        min_markup_percent: opened.min_markup_percent,
        hotel: opened.hotel || property.name,
      };
    }
    const alternatives = await alternativesInDestination(
      input.destination,
      property.id,
    );
    return {
      hotel: property.name,
      status: "no_rates",
      property_id: property.id,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: preferredNoRatesNote(property.name, alternatives),
      alternatives,
      empty_reason: "preferred_no_rates",
    };
  }

  const resolvedPropertyCurrency = resolveShopCurrency({
    explicitCurrency: input.explicitCurrency,
    propertyCurrency: property.default_currency,
    destinationCurrency: input.destinationCurrency,
  });

  try {
    const result = await withTimeout(
      searchRatesForLeg({
        ...(input.tripId ? { trip_id: input.tripId } : {}),
        destination_text: input.destination,
        property_id: property.id,
        check_in: input.checkIn,
        check_out: input.checkOut,
        adults: input.adults,
        children: input.children,
        infants,
        rooms: input.rooms,
        child_ages: input.childAges,
        ...(roomOccupanciesPayload.length > 0
          ? { room_occupancies: roomOccupanciesPayload }
          : {}),
        client_market_codes: input.marketCodes,
        ...(resolvedPropertyCurrency ? { currency: resolvedPropertyCurrency } : {}),
        ...(input.ratePrograms?.length ? { rate_programs: input.ratePrograms } : {}),
        ...(input.includeNegotiated !== undefined
          ? { include_negotiated: input.includeNegotiated }
          : {}),
        ...(input.compareGds === true ? { compare_gds: true } : {}),
        channel: "studio",
        requested_by_id: input.memberId,
      }),
      SEARCH_TIMEOUT_MS,
    );
    const outcome = await outcomeFromSearch(property, result, {
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
    });
    if (result.status === "ok" && result.options.length > 0) {
      const loggedCode = preferredShoppingSabreHotelCode(
        typeof outcome.options[0]?.raw?.sabre_hotel_code === "string"
          ? outcome.options[0].raw.sabre_hotel_code
          : null,
      );
      if (loggedCode) {
        await logLiveSabreHotelBestEffort({
          outcome: "mapped",
          hotelCode: loggedCode,
          hotelName: property.name,
          destination: input.destination,
          currency: property.default_currency,
          source: "rates_search",
        });
      }
    }
    return enrich(outcome);
  } catch (cause) {
    if (cause instanceof Error && cause.message === "timeout") {
      const alternatives = await alternativesInDestination(input.destination, property.id);
      return {
        hotel: property.name,
        status: "timeout",
        property_id: property.id,
        options: [],
        result_ids: [],
        min_markup_percent: null,
        note: rateMessages.error.sabreTimeout,
        alternatives,
        empty_reason: "timeout",
      };
    }
    throw cause;
  }
}

/**
 * Search rates for up to 5 hotels in parallel. No saved stay required.
 * MCP shops (`includeOptions`) save slim price-check tickets and return rate_ref.
 * Studio trip shops still persist for the in-app rate table. Same dates/party/ages/rooms/currency/programmes
 * with hotels already covered: reuse that Studio snapshot (no live pull, no new
 * card) so markup re-searches cannot re-open the table.
 */
export async function searchRatesForHotels(
  input: SearchRatesForHotelsInput,
  actor: { memberId: string },
): Promise<SearchRatesForHotelsResult> {
  const tripId = input.tripId?.trim() || null;
  if (tripId) {
    await requireEditableTrip(tripId, actor.memberId);
  }
  const hotels = [...new Set(input.hotels.map((name) => name.trim()).filter(Boolean))].slice(0, 5);
  input = {
    ...input,
    destination: shopCityFromStay(input.destination) || input.destination.trim(),
  };

  const stayDates = tripId
    ? await stayDatesForHotelShop({
        tripId,
        destination: input.destination,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      })
    : { checkIn: input.checkIn, checkOut: input.checkOut };
  const checkIn = stayDates.checkIn;
  const checkOut = stayDates.checkOut;
  const limit = rateSearchLimitFailure({
    checkIn,
    checkOut,
    rooms: input.rooms,
  });
  if (limit) {
    throw new AppError({
      userMessage: limit.message,
      code: limit.code,
      status: 400,
    });
  }

  if (input.rooms > 1 && input.adults < input.rooms) {
    throw new AppError({
      userMessage: rateMessages.error.roomAdultsPerRoom,
      code: "rates.room_adults_per_room",
      status: 400,
    });
  }

  const explicitCurrency =
    input.currency && /^[A-Za-z]{3}$/.test(input.currency.trim())
      ? input.currency.trim().toUpperCase()
      : null;

  const [party, preference, openStayShops, destinationCurrency] =
    await Promise.all([
      tripId
        ? loadPartyPricingContext({
            tripId,
            checkIn,
            childAges: input.childAges,
          })
        : Promise.resolve({
            child_ages: input.childAges ?? [],
            client_market_codes: input.marketCodes ?? [],
          }),
      tripId ? loadRatePreference(tripId) : Promise.resolve<string | null>(null),
      tripId ? listOpenStayRateSearches(tripId) : Promise.resolve([]),
      explicitCurrency
        ? Promise.resolve<string | null>(null)
        : findCurrencyForDestination(input.destination),
    ]);

  const resolvedChildAges = cleanChildAges(
    input.childAges && input.childAges.length > 0
      ? input.childAges
      : party.child_ages,
  );
  if (input.children > 0 && resolvedChildAges.length < input.children) {
    throw new AppError({
      userMessage: rateMessages.error.childAgesRequired,
      code: "rates.child_ages_required",
      status: 400,
    });
  }

  // Per-room layouts: even multi-room+kids → auto matching split; advisor-stated
  // uneven layouts (kids or adults-only) pass through — Sabre dual-shops + merges.
  let resolvedOccupancies = input.roomOccupancies;
  if (needsRoomOccupancySplit(input.rooms, input.children) && !resolvedOccupancies?.length) {
    const matching = buildMatchingRoomOccupancies({
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      childAges: resolvedChildAges,
    });
    if (matching) {
      resolvedOccupancies = matching;
    } else {
      throw new AppError({
        userMessage: rateMessages.error.roomOccupancyNotDivisible,
        code: "rates.room_occupancy_not_divisible",
        status: 400,
      });
    }
  }

  const adultsOnlyUneven =
    input.rooms > 1 &&
    input.children <= 0 &&
    input.adults % input.rooms !== 0;
  if (adultsOnlyUneven && !resolvedOccupancies?.length) {
    throw new AppError({
      userMessage: rateMessages.error.roomOccupancyNotDivisible,
      code: "rates.room_occupancy_not_divisible",
      status: 400,
    });
  }

  if (resolvedOccupancies?.length) {
    const checked = validateRoomOccupancies({
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      childAges: resolvedChildAges,
      roomOccupancies: resolvedOccupancies,
      // Mixed layouts OK — Sabre adapter groups and dual-shops.
      requireUniformPax: false,
    });
    if (!checked.ok) {
      throw new AppError({
        userMessage: `${rateMessages.error.roomOccupancyInvalid} ${checked.reason}`,
        code: "rates.room_occupancy_invalid",
        status: 400,
      });
    }
    resolvedOccupancies = checked.rooms;
  }

  const requestContext = {
    destination: input.destination,
    checkIn,
    checkOut,
    adults: input.adults,
    children: input.children,
    infants: Math.max(0, input.infants ?? 0),
    childAges: resolvedChildAges,
    rooms: input.rooms,
    roomOccupancies: resolvedOccupancies,
    hotels,
    currency: shopCurrencyKey(explicitCurrency),
    ratePrograms: input.ratePrograms ?? [],
    includeNegotiated: input.includeNegotiated !== false,
  };

  const requestedCompare = input.compareGds === true;
  const previousSearch =
    openStayShops.find((shop) =>
      storedShopCanReuse(shop, requestContext, requestedCompare),
    ) ?? null;

  if (
    input.includeOptions !== true &&
    input.skipStore !== true &&
    !input.forceFresh &&
    previousSearch &&
    hotels.length > 0
  ) {
    const reused = await outcomesFromStoredSearch(previousSearch);
    return resultFromOutcomes({
      destination: previousSearch.event.destination_text ?? input.destination,
      checkIn: previousSearch.event.check_in ?? checkIn,
      checkOut: previousSearch.event.check_out ?? checkOut,
      adults: previousSearch.event.adults ?? input.adults,
      children: previousSearch.event.children ?? input.children,
      rooms: previousSearch.event.rooms ?? input.rooms,
      hotels: reused,
      preference,
      showCompareCard: false,
      notes: rateMessages.hint.shopReused,
      searchedAt: previousSearch.event.created_at,
      includeOptions: false,
      compact: input.compact,
      refundableOnly: input.refundableOnly,
    });
  }

  const outcomes =
    hotels.length === 0
      ? []
      : await Promise.all(
          hotels.map(async (hotel) =>
            searchOneHotel({
              tripId,
              destination: input.destination,
              hotel,
              checkIn,
              checkOut,
              rooms: input.rooms,
              adults: input.adults,
              children: input.children,
              infants: input.infants,
              childAges: resolvedChildAges,
              roomOccupancies: resolvedOccupancies,
              marketCodes: party.client_market_codes,
              memberId: actor.memberId,
              hotelCode: lookupHotelCode(hotel, input.hotelCodes),
              propertyId: lookupPropertyId(hotel, input.propertyIds),
              explicitCurrency,
              destinationCurrency,
              ratePrograms:
                input.includeNegotiated === false
                  ? input.ratePrograms
                  : await rateProgramsForHotel({
                      hotelName: hotel,
                      requested: input.ratePrograms,
                    }),
              includeNegotiated: input.includeNegotiated,
              compareGds: input.compareGds,
              // Quote-add recovery / silent re-shop: no nearby-date probes.
              skipNearbyProbe: input.silent === true || input.skipNearbyProbe === true,
            }),
          ),
        );

  let confirmedOutcomes = outcomes;
  // MCP host shops return every plan. Price check stays on rates_price_check.
  if (
    input.includeOptions !== true &&
    input.skipStore !== true &&
    Boolean(tripId)
  ) {
    confirmedOutcomes = await confirmShownGdsRates(outcomes, {
      compact: input.compact,
      refundableOnly: input.refundableOnly,
      rooms: input.rooms,
      maxRooms:
        input.compact === false
          ? undefined
          : compactMaxRoomsForShop(outcomes.length),
    });
  }

  let withIds = confirmedOutcomes;
  let savedNotes: string | null = null;
  let savedSearchedAt: string | null = null;
  if (tripId) {
    await persistStayPartyFromRatesSearch({
      tripId,
      destination: input.destination,
      checkIn,
      checkOut,
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      memberId: actor.memberId,
    });

    const persistStudioShop =
      input.includeOptions !== true && input.skipStore !== true;
    if (persistStudioShop) {
      const saved = await saveMultiHotelRateSearch({
        tripId,
        memberId: actor.memberId,
        destination: input.destination,
        checkIn,
        checkOut,
        adults: input.adults,
        children: input.children,
        rooms: input.rooms,
        hotels: confirmedOutcomes,
        compareGds: requestedCompare,
        childAges: resolvedChildAges,
        currency: requestContext.currency,
        ratePrograms: input.ratePrograms ?? [],
        includeNegotiated: input.includeNegotiated !== false,
        infants: requestContext.infants,
        roomOccupancies: requestContext.roomOccupancies,
      });
      withIds = confirmedOutcomes.map((outcome, index) => ({
        ...outcome,
        result_ids: saved.hotelResultIds[index] ?? [],
        stay_leg_id: saved.stayLegId,
      }));
      savedNotes = saved.notes;
      savedSearchedAt = saved.searchedAt ?? null;
    }
  }

  if (input.includeOptions === true && input.skipStore !== true) {
    const ticketIds = await saveRatePriceCheckTickets({
      memberId: actor.memberId,
      tripId,
      destination: input.destination,
      checkIn,
      checkOut,
      adults: input.adults,
      children: input.children,
      rooms: input.rooms,
      childAges: resolvedChildAges,
      hotels: withIds,
    });
    withIds = withIds.map((outcome, index) => ({
      ...outcome,
      result_ids: ticketIds[index] ?? outcome.result_ids,
    }));
  }

  return resultFromOutcomes({
    destination: input.destination,
    checkIn,
    checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels: withIds,
    preference,
    showCompareCard: input.silent !== true,
    notes: savedNotes ?? "",
    searchedAt: savedSearchedAt ?? new Date().toISOString(),
    includeOptions: input.includeOptions === true,
    keepRawOptions: input.skipStore === true && input.includeOptions !== true,
    compact: input.compact,
    refundableOnly: input.refundableOnly,
  });
}

/**
 * Property markup floor, only when that hotel has an active contract.
 * Live / partner shops should use contractedShopMinMarkup on the shop result.
 */
export async function propertyMinMarkup(propertyId: string): Promise<number | null> {
  return contractedShopMinMarkup({
    propertyId,
    checkIn: "",
    checkOut: "",
    sourceCodes: ["offline_contracted"],
  });
}

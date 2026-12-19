import type { RateCompareCard } from "@pureluxe/shared";
import {
  findActivePropertyById,
  findCurrencyForDestination,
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
  searchRatesForLeg,
  validateRoomOccupancies,
  type NormalizedRateOption,
  type SearchRatesResult,
} from "@pureluxe/rates";
import { AppError, rateMessages } from "@pureluxe/shared";

import { matchPropertyByName } from "../rate-helpers/match-property";
import {
  filterShoppablePropertyIds,
  propertyHasShoppableRates,
} from "../rate-helpers/property-shoppable";
import {
  listOpenStayRateSearches,
  saveMultiHotelRateSearch,
} from "../rate-helpers/rate-search-store";
import { logLiveSabreHotelBestEffort } from "../rate-helpers/log-live-sabre-hotel";
import { resolveOpenHotelForRates } from "../rate-helpers/resolve-open-hotel-for-rates";

import { requireEditableTrip } from "../access/require-assigned-trip";
import { loadHotelStayFacts } from "../stays/hotel-contract-facts";
import { persistStayPartyFromRatesSearch } from "../stays/persist-stay-party";

import { buildRateCompare } from "./build-rate-compare";
import { confirmShownGdsRates } from "./confirm-shown-rates";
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
import { previousSearchCoversRequest } from "./rate-search-fingerprint";

export type { NearbyDateOption };

const ROOM_PREF =
  /\b(room|hotel|bed|connect|quiet|view|villa|suite|family|floor|ocean|beach|pool|transfer)\b/i;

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

/** Live GDS may run public + negotiated Avail/Details sequentially. */
const SEARCH_TIMEOUT_MS = 60_000;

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
   * Verified nearby stay windows after a sold-out shop (suggestion only).
   * Never applied to trip stays unless the advisor asks to search those dates.
   */
  nearby_dates?: NearbyDateOption[];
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
  /** Explicit ISO 4217 currency override (e.g. "GBP", "JPY"). Defaults to hotel/destination native currency. */
  currency?: string;
  /** Optional programme labels to filter gds_negotiated (e.g. ["Four Seasons"]). */
  ratePrograms?: string[];
  /** When false, skip gds_negotiated and return public/contracted rates only. */
  includeNegotiated?: boolean;
  /** Skip reuse of the last open shop — always pull live (quote-add recovery). */
  forceFresh?: boolean;
  /** When true, do not re-show the rate compare card (silent re-shop before add). */
  silent?: boolean;
  /** Skip sold-out nearby-date probes (e.g. quote-add recovery). */
  skipNearbyProbe?: boolean;
  /** MCP returns full room options. Studio keeps option_count only. */
  includeOptions?: boolean;
  /** Compact MCP mode: lowest refundable rate per room, capped at 20 rooms/hotel (default true when includeOptions is true). */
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

function optionFromStoredRow(
  row: RateSearchResult,
  search: StoredRateSearch,
): NormalizedRateOption {
  return {
    property_id: row.property_id,
    property_name: row.property_name,
    room_name: row.room_title,
    board: row.board,
    check_in: search.event.check_in ?? "",
    check_out: search.event.check_out ?? "",
    currency: row.currency,
    cost_internal: Number(row.team_cost),
    rate_source_code: row.rate_source_code as NormalizedRateOption["rate_source_code"],
    inclusions: row.inclusions,
    cancellation_summary: row.cancellation,
    payment_summary: row.payment,
    availability_status: row.availability_status,
    recommended: row.recommended,
    raw: row.raw,
  };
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
          return left === right || left.includes(right) || right.includes(left);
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
            : "No rates in the last search for this hotel.",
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
  const isCompact = input.compact !== false;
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
    /temporarily unavailable/i.test(text)
  ) {
    return "unavailable";
  }
  if (text === rateMessages.error.sabreBadHotelCode) {
    return "bad_hotel";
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
    text === rateMessages.error.sabreNoAvailability ||
    /sold out|no live rates|not offered/i.test(text)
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
  const alt =
    input.alternatives && input.alternatives.length > 0
      ? ` Try ${input.alternatives.join(", ")}, nearby dates (±1–2 nights), or paste a supplier quote.`
      : " Try nearby dates (±1–2 nights), another hotel, or paste a supplier quote.";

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
      status: "no_rates",
      property_id: property.id,
      options: [],
      result_ids: [],
      min_markup_percent: minMarkup,
      note,
      alternatives,
      empty_reason: emptyReasonFromNote(
        result.message,
        result.status === "stub" ? "unavailable" : "no_inventory",
      ),
    };
  }

  const options = result.options.map((option) => {
    const stamped = stampGdsSupplier(option);
    return {
      ...stamped,
      payment_summary:
        stamped.payment_summary ??
        facts?.paymentLines.map((line) => line.trim()).filter(Boolean).join(" ") ??
        null,
    };
  });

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
    const note = noRatesNote({
      hotel: hotelName,
      rooms: party.rooms,
      adults: party.adults,
      children: party.children,
      adapterNote: result.message,
    });
    return {
      hotel: hotelName,
      status: "no_rates",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note,
      alternatives: [],
      empty_reason: emptyReasonFromNote(
        result.message,
        result.status === "stub" ? "unavailable" : "no_inventory",
      ),
    };
  }

  const options = result.options.map((option) => {
    const stamped = stampGdsSupplier(option);
    const raw = {
      ...stamped.raw,
      sabre_hotel_code:
        typeof stamped.raw?.sabre_hotel_code === "string" && stamped.raw.sabre_hotel_code.trim()
          ? stamped.raw.sabre_hotel_code
          : hotelCode,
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
  explicitCurrency?: string | null;
  destinationCurrency?: string | null;
  ratePrograms?: string[];
  includeNegotiated?: boolean;
  skipNearbyProbe?: boolean;
}): Promise<HotelRateSearchOutcome> {
  const infants = Math.max(0, input.infants ?? 0);
  const roomOccupanciesPayload = (input.roomOccupancies ?? []).map((row) => ({
    adults: row.adults,
    children: row.children,
    child_ages: row.childAges,
  }));
  const openCode = input.hotelCode?.trim() || null;
  const enrich = (
    outcome: HotelRateSearchOutcome,
    nearbyHotelCode?: string | null,
  ) =>
    withNearbyDateSuggestions(outcome, {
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

  async function shopByOpenCode(
    hotelCode: string,
    hotelLabel: string,
  ): Promise<HotelRateSearchOutcome> {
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
        const propertyId = await logLiveSabreHotelBestEffort({
          outcome: "mapped",
          hotelCode,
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

  // Stage 6: code from shortlist → shop by code. Successful shops refresh the identity log.
  if (openCode) {
    return shopByOpenCode(openCode, input.hotel);
  }

  const match = await matchPropertyByName(input.hotel, {
    destination: input.destination,
  });
  if (match.status === "several") {
    return {
      hotel: input.hotel,
      status: "several_matches",
      property_id: null,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: `Several hotels match "${input.hotel}": ${match.names.join(", ")}. Say the exact name.`,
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

  const propertyCurrency = property.default_currency?.trim().toUpperCase() || null;
  const resolvedPropertyCurrency =
    input.explicitCurrency ??
    (propertyCurrency && propertyCurrency !== "USD"
      ? propertyCurrency
      : (input.destinationCurrency ?? propertyCurrency));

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
        channel: "studio",
        requested_by_id: input.memberId,
      }),
      SEARCH_TIMEOUT_MS,
    );
    return enrich(
      await outcomeFromSearch(property, result, {
        rooms: input.rooms,
        adults: input.adults,
        children: input.children,
      }),
    );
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
 * Persists one multi-hotel search event for follow-up questions.
 * Same dates/party with hotels already covered by the last search: reuse that
 * snapshot (no live pull, no new card) so markup re-searches cannot re-open the table.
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

  if (input.rooms > 1 && input.adults < input.rooms) {
    throw new AppError({
      userMessage: rateMessages.error.roomAdultsPerRoom,
      code: "rates.room_adults_per_room",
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
      childAges: input.childAges,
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
      childAges: input.childAges,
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

  const explicitCurrency =
    input.currency && /^[A-Za-z]{3}$/.test(input.currency.trim())
      ? input.currency.trim().toUpperCase()
      : null;

  const requestContext = {
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels,
  };
  const [party, preference, openStayShops, destinationCurrency] =
    await Promise.all([
      tripId
        ? loadPartyPricingContext({
            tripId,
            checkIn: input.checkIn,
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

  const hasRateFilterOverride =
    Boolean(explicitCurrency) ||
    (input.ratePrograms?.length ?? 0) > 0 ||
    input.includeNegotiated !== undefined;

  const previousSearch =
    openStayShops.find((shop) =>
      previousSearchCoversRequest(shop, requestContext),
    ) ?? null;

  if (
    !input.forceFresh &&
    !hasRateFilterOverride &&
    previousSearch &&
    hotels.length > 0 &&
    previousSearchCoversRequest(previousSearch, requestContext)
  ) {
    const reused = await outcomesFromStoredSearch(previousSearch);
    return resultFromOutcomes({
      destination: previousSearch.event.destination_text ?? input.destination,
      checkIn: previousSearch.event.check_in ?? input.checkIn,
      checkOut: previousSearch.event.check_out ?? input.checkOut,
      adults: previousSearch.event.adults ?? input.adults,
      children: previousSearch.event.children ?? input.children,
      rooms: previousSearch.event.rooms ?? input.rooms,
      hotels: reused,
      preference,
      showCompareCard: false,
      notes:
        "Same dates, party and hotels as the last rate search — reused those rates. Rate table not shown again. For markup or sell only, use quote_add_options / quote_set_client_price; do not say you refreshed rates.",
      searchedAt: previousSearch.event.created_at,
      includeOptions: input.includeOptions === true,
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
              checkIn: input.checkIn,
              checkOut: input.checkOut,
              rooms: input.rooms,
              adults: input.adults,
              children: input.children,
              infants: input.infants,
              childAges: party.child_ages,
              roomOccupancies: resolvedOccupancies,
              marketCodes: party.client_market_codes,
              memberId: actor.memberId,
              hotelCode: lookupHotelCode(hotel, input.hotelCodes),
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
              // Quote-add recovery / silent re-shop: no nearby-date probes.
              skipNearbyProbe: input.silent === true || input.skipNearbyProbe === true,
            }),
          ),
        );

  let confirmedOutcomes = outcomes;
  if (input.includeOptions === true) {
    confirmedOutcomes = await confirmShownGdsRates(outcomes, {
      compact: input.compact,
      refundableOnly: input.refundableOnly,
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
    const saved = await saveMultiHotelRateSearch({
      tripId,
      memberId: actor.memberId,
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      adults: input.adults,
      children: input.children,
      rooms: input.rooms,
      hotels: confirmedOutcomes,
    });

    await persistStayPartyFromRatesSearch({
      tripId,
      destination: input.destination,
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      memberId: actor.memberId,
    });

    withIds = confirmedOutcomes.map((outcome, index) => ({
      ...outcome,
      result_ids: saved.hotelResultIds[index] ?? [],
      stay_leg_id: saved.stayLegId,
    }));
    savedNotes = saved.notes;
    savedSearchedAt = saved.searchedAt ?? null;
  }

  return resultFromOutcomes({
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels: withIds,
    preference,
    showCompareCard: input.silent !== true,
    notes: savedNotes ?? "",
    searchedAt: savedSearchedAt ?? new Date().toISOString(),
    includeOptions: input.includeOptions === true,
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

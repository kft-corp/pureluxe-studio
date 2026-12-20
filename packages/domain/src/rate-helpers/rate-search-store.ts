import { errorCodeOf } from "@pureluxe/shared";
import type { OpenRateOffer, RateSnapshot } from "../types/brain";
import {
  expireRateSearches,
  findLatestRateSearch,
  findRecentRateSearchesForTrip,
  findRateSearchByEventId,
  findRateSearchResultById,
  insertRateSearch,
  listLatestRateSearchesForTrip,
  listOpenRateSearchesForTrip,
  type RateSearchEventStatus,
  type RateSearchResult,
  type StoredRateSearch,
} from "@pureluxe/db";
import type { NormalizedRateOption, SearchRatesResult } from "@pureluxe/rates";
import {
  RATE_SHOP_DRAFT_MS,
  RATE_SHOP_MATCH_WITHIN_HOURS,
  isRateShopOpenForDraft,
  rateMessages,
  rateShopAgeMs,
  type SearchRatesBody,
} from "@pureluxe/shared";

import { buildRateSearchNotes } from "./rate-search-pack";
import {
  groupTeamRateRooms,
  hotelFactsFromRateOptions,
  teamRateComparePlanning,
  teamRateOptionFromNormalized,
  type TeamRateComparePlanning,
  type TeamRateHotelFacts,
  type TeamRateOption,
  type TeamRateRoomGroup,
} from "../rates/mcp-rate-payload";
import {
  bestRoomMatch,
  cancelHintBonus,
  hotelNameMatch,
  roomTitleScore,
} from "./room-match";
import { loadTripStays } from "../trip/trip-detail";
import type { HotelRateSearchOutcome } from "../rates/search-rates-for-hotels";

type SearchMeta = {
  hotel_brief: string | null;
  markup: string | null;
  hotels?: string[];
};

function stayShopKey(search: StoredRateSearch): string {
  const legId = search.event.leg_id?.trim();
  if (legId) return `leg:${legId}`;
  return [
    "stay",
    search.event.check_in ?? "",
    search.event.check_out ?? "",
    (search.event.destination_text ?? "").trim().toLowerCase(),
  ].join("|");
}

function newestStayShops(searches: StoredRateSearch[]): StoredRateSearch[] {
  const seen = new Set<string>();
  const stays: StoredRateSearch[] = [];
  for (const search of searches) {
    const key = stayShopKey(search);
    if (seen.has(key)) continue;
    seen.add(key);
    stays.push(search);
  }
  return stays;
}

/** Newest open shop for each stay. Older shops on the same stay stay closed for follow-up. */
export async function listOpenStayRateSearches(
  tripId: string,
): Promise<StoredRateSearch[]> {
  return newestStayShops(await listOpenRateSearchesForTrip(tripId));
}

/** Newest shop for each stay, including shops past the draft window. */
export async function listLatestStayRateSearches(
  tripId: string,
): Promise<StoredRateSearch[]> {
  return newestStayShops(await listLatestRateSearchesForTrip(tripId));
}

/** Stay that owns this shop: unique dates first, then unique city. */
export async function legIdForRateSearch(input: {
  tripId: string;
  destination?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<string | null> {
  const stays = await loadTripStays(input.tripId);
  if (stays.length === 0) return null;

  const checkIn = input.checkIn?.trim() || null;
  const checkOut = input.checkOut?.trim() || null;
  const byDates =
    checkIn && checkOut
      ? stays.filter(
          (stay) => stay.check_in === checkIn && stay.check_out === checkOut,
        )
      : [];
  if (byDates.length === 1) return byDates[0]?.leg_id ?? null;

  const dest = input.destination?.trim().toLowerCase() ?? "";
  const pool = byDates.length > 0 ? byDates : stays;
  const byPlace = dest
    ? pool.filter((stay) => {
        const city = stay.city.trim().toLowerCase();
        return Boolean(city) && (dest.includes(city) || city.includes(dest));
      })
    : [];
  if (byPlace.length === 1) return byPlace[0]?.leg_id ?? null;
  return stays.length === 1 ? stays[0]?.leg_id ?? null : null;
}

function readMeta(meta: Record<string, unknown>): SearchMeta {
  const text = (key: string) => (typeof meta[key] === "string" ? (meta[key] as string) : null);
  const hotels = Array.isArray(meta.hotels)
    ? meta.hotels.filter((name): name is string => typeof name === "string")
    : [];
  return { hotel_brief: text("hotel_brief"), markup: text("markup"), hotels };
}

function toOption(row: RateSearchResult, search: StoredRateSearch): NormalizedRateOption {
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

function notesOf(search: StoredRateSearch): string {
  const meta = readMeta(search.event.meta);
  return buildRateSearchNotes(
    search.results.map((row) => toOption(row, search)),
    meta.hotel_brief,
    meta.markup,
  );
}

/**
 * Remember a trip's rate search for follow-up questions (any server, any reload).
 * Team cost and hotel rules are stored; bank payout never is.
 * Never throws: the advisor still gets the rates when saving them fails.
 */
export async function saveTripRateSearch(input: {
  search: SearchRatesBody;
  propertyId: string | null;
  memberId: string;
  result: SearchRatesResult;
  options: NormalizedRateOption[];
  hotelBrief: string | null;
  markup: string | null;
}): Promise<void> {
  const { search, result } = input;
  if (!search.trip_id) return;

  const legId =
    search.leg_id ??
    (await legIdForRateSearch({
      tripId: search.trip_id,
      destination: search.destination_text,
      checkIn: search.check_in,
      checkOut: search.check_out,
    }));

  const saving = insertRateSearch({
    event: {
      trip_id: search.trip_id,
      leg_id: legId,
      property_id: input.propertyId,
      requested_by_id: input.memberId,
      destination_text: search.destination_text ?? null,
      routing_layer: result.routing.layer,
      pattern: result.routing.pattern,
      sources_tried: result.routing.sources_tried,
      status: result.status as RateSearchEventStatus,
      meta: { hotel_brief: input.hotelBrief, markup: input.markup } satisfies SearchMeta,
      check_in: search.check_in,
      check_out: search.check_out,
      adults: search.adults,
      children: search.children,
      rooms: search.rooms,
      expires_at: new Date(Date.now() + RATE_SHOP_DRAFT_MS).toISOString(),
    },
    results: input.options.map((option, rank) => ({
      rank,
      property_id: option.property_id,
      property_name: option.property_name,
      room_title: option.room_name?.trim() || option.property_name?.trim() || "Room",
      board: option.board,
      team_cost: option.cost_internal,
      currency: option.currency,
      rate_source_code: option.rate_source_code,
      availability_status: option.availability_status,
      recommended: option.recommended,
      cancellation: option.cancellation_summary,
      payment: option.payment_summary,
      inclusions: option.inclusions,
      offer_rules: [],
      raw: option.raw,
    })),
  });

  try {
    await saving;
  } catch (cause) {
    console.error("[rate_search_events] save failed:", errorCodeOf(cause));
  }
}

function multiHotelNotes(hotels: HotelRateSearchOutcome[]): string {
  const lines: string[] = [];
  for (const hotel of hotels) {
    if (hotel.status !== "ok") {
      lines.push(`${hotel.hotel}: ${hotel.note ?? hotel.status}`);
      continue;
    }
    lines.push(`${hotel.hotel}:`);
    for (const option of hotel.options) {
      const scope = option.raw?.pricing_scope === "per_room" ? "per room" : "total";
      lines.push(
        `  - ${option.room_name ?? "Room"}: ${option.currency} ${option.cost_internal} (${scope})${
          option.cancellation_summary ? ` · ${option.cancellation_summary}` : ""
        }`,
      );
    }
  }
  return lines.join("\n");
}

/**
 * Persist a multi-hotel search as one event so rates_get_snapshot and quote tools
 * can resolve rate_ref ids. Returns result ids per hotel in input order.
 */
export async function saveMultiHotelRateSearch(input: {
  tripId: string;
  memberId: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  hotels: HotelRateSearchOutcome[];
}): Promise<{
  hotelResultIds: string[][];
  notes: string;
  searchedAt: string | null;
  stayLegId: string | null;
}> {
  const notes = multiHotelNotes(input.hotels);
  const legId = await legIdForRateSearch({
    tripId: input.tripId,
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  const results: Array<{
    hotelIndex: number;
    optionIndex: number;
    row: Parameters<typeof insertRateSearch>[0]["results"][number];
  }> = [];

  input.hotels.forEach((hotel, hotelIndex) => {
    hotel.options.forEach((option, optionIndex) => {
      results.push({
        hotelIndex,
        optionIndex,
        row: {
          rank: results.length,
          property_id: option.property_id,
          property_name: option.property_name ?? hotel.hotel,
          room_title: option.room_name?.trim() || option.property_name?.trim() || "Room",
          board: option.board,
          team_cost: option.cost_internal,
          currency: option.currency,
          rate_source_code: option.rate_source_code,
          availability_status: option.availability_status,
          recommended: option.recommended,
          cancellation: option.cancellation_summary,
          payment: option.payment_summary,
          inclusions: option.inclusions,
          offer_rules: [],
          raw: option.raw,
        },
      });
    });
  });

  const anyOk = input.hotels.some((hotel) => hotel.status === "ok");
  try {
    const saved = await insertRateSearch({
      event: {
        trip_id: input.tripId,
        leg_id: legId,
        property_id: null,
        requested_by_id: input.memberId,
        destination_text: input.destination,
        routing_layer: null,
        pattern: "multi_hotel",
        sources_tried: [],
        status: (anyOk ? "ok" : "empty") as RateSearchEventStatus,
        meta: {
          hotel_brief: null,
          markup: null,
          hotels: input.hotels.map((hotel) => hotel.hotel),
        } satisfies SearchMeta,
        check_in: input.checkIn,
        check_out: input.checkOut,
        adults: input.adults,
        children: input.children,
        rooms: input.rooms,
        expires_at: new Date(Date.now() + RATE_SHOP_DRAFT_MS).toISOString(),
      },
      results: results.map((item) => item.row),
    });

    const hotelResultIds = input.hotels.map(() => [] as string[]);
    results.forEach((item, index) => {
      const id = saved.results[index]?.id;
      if (id) hotelResultIds[item.hotelIndex]?.push(id);
    });
    return {
      hotelResultIds,
      notes,
      searchedAt: saved.event.created_at,
      stayLegId: saved.event.leg_id ?? legId,
    };
  } catch (cause) {
    console.error("[rate_search_events] multi-hotel save failed:", errorCodeOf(cause));
    return {
      hotelResultIds: input.hotels.map(() => []),
      notes,
      searchedAt: null,
      stayLegId: legId,
    };
  }
}

/**
 * Soft prompt when a recent shop exists but is closed (TTL aged out or stay change).
 * status none only when there was nothing to remember.
 */
async function readExpiredRateSnapshot(tripId: string): Promise<RateSnapshot> {
  const recent = await findRecentRateSearchesForTrip(tripId, {
    withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
    limit: 1,
  });
  const last = recent[0];
  if (!last) return { status: "none" };
  const ageMs = rateShopAgeMs(last.event.created_at);
  const agedOut = ageMs != null && ageMs > RATE_SHOP_DRAFT_MS;
  return {
    status: "expired",
    searched_at: last.event.created_at,
    message: agedOut ? rateMessages.error.shopExpired : rateMessages.error.shopCleared,
  };
}

/** Rooms on the open shop with rate_ref for quote_add_options. */
export function openOffersFromSearch(search: StoredRateSearch): OpenRateOffer[] {
  return search.results.slice(0, 40).map((row) => ({
    hotel: row.property_name?.trim() || "Hotel",
    room: row.room_title?.trim() || "Room",
    rate_ref: row.id,
    cancellation: row.cancellation,
    cost_internal: Number(row.team_cost),
    currency: row.currency,
    leg_id: search.event.leg_id ?? null,
    check_in: search.event.check_in ?? null,
    check_out: search.event.check_out ?? null,
  }));
}

/** Open shop offers for trip facts / agent context. Empty when the shop is closed. */
export async function listOpenRateOffers(tripId: string): Promise<OpenRateOffer[]> {
  const shops = await listOpenStayRateSearches(tripId);
  return shops.flatMap((search) => openOffersFromSearch(search)).slice(0, 120);
}

/** The last open search as the agent's rates_get_snapshot result. */
export async function readRateSnapshot(tripId: string): Promise<RateSnapshot> {
  const search = await findLatestRateSearch(tripId);
  if (!search) {
    return readExpiredRateSnapshot(tripId);
  }
  const meta = readMeta(search.event.meta);
  const hotels =
    meta.hotels && meta.hotels.length > 0
      ? meta.hotels
      : [...new Set(search.results.map((row) => row.property_name).filter(Boolean) as string[])];
  return {
    status: "found",
    searched_at: search.event.created_at,
    hotel: hotels.length === 1 ? hotels[0]! : hotels[0] ?? null,
    hotels,
    check_in: search.event.check_in,
    check_out: search.event.check_out,
    adults: search.event.adults,
    children: search.event.children,
    rooms: search.event.rooms,
    room_count: search.results.length,
    notes: notesOf(search),
    offers: openOffersFromSearch(search),
  };
}

type RateSnapshotFound = Extract<RateSnapshot, { status: "found" }>;

/** MCP snapshot with grouped rooms. `rooms` is the room-group list, not the party count. */
export type TeamRateSnapshotDetail = Omit<RateSnapshotFound, "rooms"> & {
  rooms: TeamRateRoomGroup[];
  rooms_detail: TeamRateOption[];
  hotel_facts: TeamRateHotelFacts[];
  compare_planning: TeamRateComparePlanning[];
};

export type TeamRateSnapshot = RateSnapshot | TeamRateSnapshotDetail;

export function isTeamRateSnapshotDetail(
  snapshot: TeamRateSnapshot,
): snapshot is TeamRateSnapshotDetail {
  return snapshot.status === "found" && "rooms_detail" in snapshot;
}

/** MCP snapshot with every stored room. Studio keeps the short RateSnapshot. */
export async function readTeamRateSnapshot(
  tripId: string,
): Promise<TeamRateSnapshot> {
  const shops = await listOpenStayRateSearches(tripId);
  if (shops.length === 0) {
    return readRateSnapshot(tripId);
  }
  const latest = shops[0]!;
  const hotels = [
    ...new Set(
      shops.flatMap((search) => {
        const meta = readMeta(search.event.meta);
        return meta.hotels && meta.hotels.length > 0
          ? meta.hotels
          : search.results
              .map((row) => row.property_name)
              .filter((name): name is string => Boolean(name));
      }),
    ),
  ];
  const sameDates = shops.every(
    (search) =>
      search.event.check_in === latest.event.check_in &&
      search.event.check_out === latest.event.check_out,
  );
  const snapshot: RateSnapshot = {
    status: "found",
    searched_at: latest.event.created_at,
    hotel: hotels.length === 1 ? hotels[0]! : hotels[0] ?? null,
    hotels,
    check_in: sameDates ? latest.event.check_in : null,
    check_out: sameDates ? latest.event.check_out : null,
    adults: latest.event.adults,
    children: latest.event.children,
    rooms: latest.event.rooms,
    room_count: shops.reduce((sum, search) => sum + search.results.length, 0),
    notes: shops.map((search) => notesOf(search)).filter(Boolean).join("\n"),
    offers: shops.flatMap((search) => openOffersFromSearch(search)).slice(0, 120),
  };
  const options = shops.flatMap((search) =>
    search.results.map((row) => ({
      ...teamRateOptionFromNormalized(
        {
          ...toOption(row, search),
          room_name: row.room_title,
        },
        row.id,
      ),
      stay_leg_id: search.event.leg_id ?? null,
    })),
  );
  const byHotel = new Map<string, NormalizedRateOption[]>();
  for (const search of shops) {
    for (const row of search.results) {
      const key = row.property_name?.trim() || "hotel";
      const list = byHotel.get(key) ?? [];
      list.push(toOption(row, search));
      byHotel.set(key, list);
    }
  }
  const rooms = groupTeamRateRooms(options);
  const hotel_facts = [...byHotel.entries()]
    .map(([hotel, hotelOptions]) => hotelFactsFromRateOptions(hotel, hotelOptions))
    .filter((facts): facts is TeamRateHotelFacts => Boolean(facts));
  const optionsByHotel = new Map<string, TeamRateOption[]>();
  for (const option of options) {
    const key = option.property_name?.trim() || "hotel";
    const list = optionsByHotel.get(key) ?? [];
    list.push(option);
    optionsByHotel.set(key, list);
  }
  const detail: TeamRateSnapshotDetail = {
    ...snapshot,
    rooms,
    rooms_detail: options,
    hotel_facts,
    compare_planning: [...optionsByHotel.entries()]
      .map(([hotel, hotelOptions]) => teamRateComparePlanning(hotel, hotelOptions))
      .filter((row): row is TeamRateComparePlanning => Boolean(row)),
  };
  return detail;
}

/** Load a stored offer as a NormalizedRateOption for quote_add_options. */
export async function loadStoredRateOption(
  resultId: string,
): Promise<{
  option: NormalizedRateOption;
  result: RateSearchResult;
  legId: string | null;
  destinationText: string | null;
  tripId: string | null;
  /** Shop search time — used to enforce draft freshness on add. */
  searchedAt: string | null;
} | null> {
  const result = await findRateSearchResultById(resultId);
  if (!result) return null;
  const search = await findRateSearchByEventId(result.search_event_id);
  const option: NormalizedRateOption = {
    property_id: result.property_id,
    property_name: result.property_name,
    room_name: result.room_title,
    board: result.board,
    check_in: search?.event.check_in ?? "",
    check_out: search?.event.check_out ?? "",
    currency: result.currency,
    cost_internal: Number(result.team_cost),
    rate_source_code: result.rate_source_code as NormalizedRateOption["rate_source_code"],
    inclusions: result.inclusions,
    cancellation_summary: result.cancellation,
    payment_summary: result.payment,
    availability_status: result.availability_status,
    recommended: result.recommended,
    raw: result.raw,
  };
  return {
    option,
    result,
    legId: search?.event.leg_id ?? null,
    destinationText: search?.event.destination_text ?? null,
    tripId: search?.event.trip_id ?? null,
    searchedAt: search?.event.created_at ?? null,
  };
}

function matchRoomInSearch(
  search: StoredRateSearch,
  hotel: string,
  room: string,
  excluded: Set<string>,
): {
  option: NormalizedRateOption;
  resultId: string;
  legId: string | null;
  destinationText: string | null;
} | null {
  const atHotel = search.results.filter((row) =>
    hotelNameMatch(row.property_name ?? "", hotel),
  );
  // Prefer the named hotel's rows only — never fall back to another hotel's pool.
  if (atHotel.length === 0) return null;
  const pool = atHotel.filter((row) => !excluded.has(row.id));
  if (pool.length === 0) return null;

  const hit = bestRoomMatch(
    pool,
    room,
    (row) => row.room_title,
    (row) => row.cancellation,
  );
  if (hit) {
    return {
      option: toOption(hit, search),
      resultId: hit.id,
      legId: search.event.leg_id ?? null,
      destinationText: search.event.destination_text ?? null,
    };
  }

  // Ambiguous same titles (e.g. two "Twin") — score cancel hints, else next unused by cost.
  type Scored = { row: (typeof pool)[number]; score: number };
  const scored: Scored[] = [];
  for (const row of pool) {
    const titleScore = roomTitleScore(row.room_title, room);
    if (titleScore === 0) continue;
    scored.push({
      row,
      score: titleScore + cancelHintBonus(row.cancellation, room, row.room_title),
    });
  }
  if (scored.length === 0) return null;
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Number(a.row.team_cost) - Number(b.row.team_cost);
  });

  const topScore = scored[0]!.score;
  const tied = scored.filter((entry) => entry.score === topScore);
  const pick =
    tied.length > 1
      ? // Still tied after cancel hints: cheapest unused (batch add of two Twins).
        [...tied].sort(
          (a, b) => Number(a.row.team_cost) - Number(b.row.team_cost),
        )[0]!
      : scored[0]!;

  return {
    option: toOption(pick.row, search),
    resultId: pick.row.id,
    legId: search.event.leg_id ?? null,
    destinationText: search.event.destination_text ?? null,
  };
}

export type StoredRateStayHint = {
  legId?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
};

/** True when this shop belongs to the named stay. Unscoped hints match every shop. */
export function searchMatchesStayHint(
  search: {
    event: {
      leg_id?: string | null;
      check_in?: string | null;
      check_out?: string | null;
    };
  },
  hint?: StoredRateStayHint,
): boolean {
  if (!hint) return true;
  const legId = hint.legId?.trim() || "";
  const shopLeg = search.event.leg_id?.trim() || "";
  if (legId && shopLeg && shopLeg === legId) return true;

  const checkIn = hint.checkIn?.trim() || "";
  const checkOut = hint.checkOut?.trim() || "";
  if (checkIn && checkOut) {
    return search.event.check_in === checkIn && search.event.check_out === checkOut;
  }
  return !legId;
}

/**
 * Match a hotel+room against recent searches for this trip.
 * Tries the latest open search first, then other searches from the last 12 hours
 * (so "add Hilton + Westin" still works after a later one-hotel re-search).
 * Pass excludeResultIds when adding several same-named rooms in one batch so
 * each Twin maps to a different stored rate.
 * Pass maxAgeMs (draft window) so quote_add never attaches prices past the working session.
 * Pass stay when the caller named a stay so two same-city shops do not collide.
 */
export async function findStoredRateByHotelRoom(
  tripId: string,
  hotel: string,
  room: string,
  options?: {
    excludeResultIds?: string[];
    maxAgeMs?: number;
    stay?: StoredRateStayHint;
  },
): Promise<{
  option: NormalizedRateOption;
  resultId: string;
  legId: string | null;
  destinationText: string | null;
  searchedAt: string;
  /** True when hotel+room matched more than one open stay shop. */
  ambiguousStay?: boolean;
} | null> {
  const excluded = new Set(options?.excludeResultIds ?? []);
  const maxAgeMs = options?.maxAgeMs;
  // Open search first, then other recent searches (incl. expired) for multi-hotel adds.
  const openStays = await listOpenStayRateSearches(tripId);
  const recent = await findRecentRateSearchesForTrip(tripId, {
    withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
    limit: 8,
  });
  const seen = new Set(openStays.map((row) => row.event.id));
  const searches = [
    ...openStays,
    ...recent.filter((row) => !seen.has(row.event.id)),
  ];

  const hits: Array<{
    search: StoredRateSearch;
    matched: NonNullable<ReturnType<typeof matchRoomInSearch>>;
  }> = [];
  for (const search of searches) {
    if (!searchMatchesStayHint(search, options?.stay)) continue;
    if (maxAgeMs != null) {
      const age = rateShopAgeMs(search.event.created_at);
      if (age == null || age > maxAgeMs) continue;
    }
    const matched = matchRoomInSearch(search, hotel, room, excluded);
    if (matched) hits.push({ search, matched });
  }
  const first = hits[0];
  if (!first) return null;
  const stayKeys = new Set(hits.map((hit) => stayShopKey(hit.search)));
  return {
    ...first.matched,
    searchedAt: first.search.event.created_at,
    ...(options?.stay || stayKeys.size <= 1 ? {} : { ambiguousStay: true }),
  };
}

/**
 * True when a recent shop exists but is past the draft window (advisor should refresh).
 * Used by quote_add soft prompts — distinct from "never searched".
 */
export async function hasAgedOutRateShop(tripId: string): Promise<boolean> {
  const recent = await findRecentRateSearchesForTrip(tripId, {
    withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
    limit: 1,
  });
  const last = recent[0];
  if (!last) return false;
  return !isRateShopOpenForDraft(last.event.created_at);
}

/**
 * Close the trip's open searches after the trip, a stay, or a rate is written, so
 * follow-up questions never use stale prices.
 * Never throws: the write that called this has already succeeded.
 */
export async function closeTripRateSearches(tripId: string): Promise<void> {
  try {
    await expireRateSearches(tripId);
  } catch (cause) {
    console.error("[rate_search_events] expire failed:", errorCodeOf(cause));
  }
}

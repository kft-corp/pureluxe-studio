import { AppError, errorCodeOf } from "@pureluxe/shared";
import type { OpenRateOffer, RateSnapshot } from "../types/brain";
import {
  expireRateSearches,
  expireRateSearchesByIds,
  refreshRateSearchEventWindow,
  findLatestRateSearch,
  findRecentRateSearchesForTrip,
  findRateSearchByEventId,
  findRateSearchResultById,
  insertRateSearch,
  insertRateSearchResult,
  listLatestRateSearchesForTrip,
  listOpenRateSearchesForTrip,
  updateRateSearchResult,
  type RateSearchEvent,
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
  confirmedShownRowFromOption,
  confirmedShownRowFromRaw,
  overlayConfirmedShownRow,
  packTeamRateHotel,
  teamRateComparePlanning,
  teamRateOptionFromNormalized,
  type TeamRateComparePlanning,
  type TeamRateHotelFacts,
  type TeamRateOption,
  type TeamRateRoomGroup,
} from "../rates/mcp-rate-payload";
import {
  fingerprintFromOutcomes,
  storedShopFingerprintIsCurrent,
} from "../rates/rate-search-fingerprint";
import {
  bestRoomMatch,
  cancelHintBonus,
  hotelNameMatch,
  roomTitleScore,
} from "./room-match";
import { loadTripStays } from "../trip/trip-detail";
import type { HotelRateSearchOutcome } from "../rates/search-rates-for-hotels";
import { stage5StoredOptionIndexes } from "../rates/stage5-store-filter";

type SearchMeta = {
  hotel_brief: string | null;
  markup: string | null;
  hotels?: string[];
  compare_gds?: boolean;
  child_ages?: number[];
  infants?: number;
  room_occupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
  currency?: string | null;
  rate_programs?: string[];
  include_negotiated?: boolean;
  fingerprint?: string;
  selected_quote_options?: boolean;
};

/** True when this event stores only rooms optioned to the client. */
export function isSelectedQuoteOptionsSearch(search: StoredRateSearch): boolean {
  return search.event.meta?.selected_quote_options === true;
}

function shoppingShopSearches(searches: StoredRateSearch[]): StoredRateSearch[] {
  return searches.filter((search) => !isSelectedQuoteOptionsSearch(search));
}

type StayShopIdentity = Pick<
  RateSearchEvent,
  "leg_id" | "check_in" | "check_out" | "destination_text"
>;

function stayShopKey(search: { event: StayShopIdentity }): string {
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

/** True while expires_at and the draft window still allow this shop as live. */
export function shopIsOpenForDraft(search: StoredRateSearch): boolean {
  if (!search.event.created_at || !isRateShopOpenForDraft(search.event.created_at)) {
    return false;
  }
  const expiresAt = search.event.expires_at
    ? Date.parse(search.event.expires_at)
    : Number.NaN;
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

/** Every stored room has the confirmed shown JSON saved with the shop. */
export function storedShopHasConfirmedShownRows(search: StoredRateSearch): boolean {
  if (search.results.length === 0) return false;
  return search.results.every((row) => {
    const shown = confirmedShownRowFromRaw(row.raw);
    const stayTotal = shown?.stay_total ?? shown?.cost_internal;
    return Boolean(shown && typeof stayTotal === "number" && Number.isFinite(stayTotal));
  });
}

/** Live follow-up shop: in window, fingerprint-current, and confirmed shown rows. */
export function shopIsCurrentForRead(search: StoredRateSearch): boolean {
  if (!shopIsOpenForDraft(search) || !storedShopFingerprintIsCurrent(search)) {
    return false;
  }
  return search.results.length === 0 || storedShopHasConfirmedShownRows(search);
}

function shopsShareStay(
  left: StayShopIdentity,
  right: StayShopIdentity,
): boolean {
  const leftLeg = left.leg_id?.trim() || "";
  const rightLeg = right.leg_id?.trim() || "";
  if (leftLeg && rightLeg) return leftLeg === rightLeg;
  const sameDates =
    (left.check_in ?? "") === (right.check_in ?? "") &&
    (left.check_out ?? "") === (right.check_out ?? "") &&
    Boolean(left.check_in) &&
    Boolean(left.check_out);
  const leftDest = (left.destination_text ?? "").trim().toLowerCase();
  const rightDest = (right.destination_text ?? "").trim().toLowerCase();
  if (
    sameDates &&
    leftDest &&
    rightDest &&
    (leftDest === rightDest ||
      leftDest.includes(rightDest) ||
      rightDest.includes(leftDest))
  ) {
    return true;
  }
  return stayShopKey({ event: left }) === stayShopKey({ event: right });
}

/** Newest open shop for each stay. Older shops on the same stay stay closed for follow-up. */
export async function listOpenStayRateSearches(
  tripId: string,
): Promise<StoredRateSearch[]> {
  return newestStayShops(
    shoppingShopSearches(await listOpenRateSearchesForTrip(tripId)).filter(
      shopIsCurrentForRead,
    ),
  );
}

/** Newest open selected-option bucket for each stay. These are quote rows, not a shop. */
export async function listOpenSelectedQuoteOptionSearches(
  tripId: string,
): Promise<StoredRateSearch[]> {
  return newestStayShops(
    (await listOpenRateSearchesForTrip(tripId)).filter(
      (search) =>
        isSelectedQuoteOptionsSearch(search) && shopIsOpenForDraft(search),
    ),
  );
}

/** Newest shop for each stay, including shops past the draft window. */
export async function listLatestStayRateSearches(
  tripId: string,
): Promise<StoredRateSearch[]> {
  return newestStayShops(
    shoppingShopSearches(await listLatestRateSearchesForTrip(tripId)),
  );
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

function shownText(shown: Record<string, unknown> | null, key: string): string | null {
  const value = shown?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function shownNumber(shown: Record<string, unknown> | null, key: string): number | null {
  const value = shown?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function shownLines(shown: Record<string, unknown> | null, key: string): string[] | null {
  const value = shown?.[key];
  if (!Array.isArray(value)) return null;
  return value
    .filter((line): line is string => typeof line === "string" && Boolean(line.trim()))
    .map((line) => line.trim());
}

/** Stored room as a NormalizedRateOption, preferring the confirmed shown JSON. */
export function optionFromStoredRateRow(
  row: RateSearchResult,
  search: StoredRateSearch,
): NormalizedRateOption {
  return toOption(row, search);
}

function toOption(row: RateSearchResult, search: StoredRateSearch): NormalizedRateOption {
  const shown = confirmedShownRowFromRaw(row.raw);
  return {
    property_id: row.property_id,
    property_name: row.property_name,
    room_name: shownText(shown, "room_name") ?? row.room_title,
    board: shownText(shown, "meal") ?? shownText(shown, "board") ?? row.board,
    check_in: search.event.check_in ?? "",
    check_out: search.event.check_out ?? "",
    currency: shownText(shown, "currency") ?? row.currency,
    cost_internal:
      shownNumber(shown, "stay_total") ??
      shownNumber(shown, "cost_internal") ??
      Number(row.team_cost),
    rate_source_code: row.rate_source_code as NormalizedRateOption["rate_source_code"],
    inclusions: shownLines(shown, "benefits") ?? shownLines(shown, "inclusions") ?? row.inclusions,
    cancellation_summary:
      shownText(shown, "cancellation_summary") ?? row.cancellation,
    payment_summary:
      shownText(shown, "payment") ?? shownText(shown, "payment_summary") ?? row.payment,
    availability_status: row.availability_status,
    recommended: row.recommended,
    raw: row.raw,
  };
}

function packedTeamOption(
  option: NormalizedRateOption,
  rateRef: string | null,
): TeamRateOption {
  const packed = teamRateOptionFromNormalized(option, rateRef);
  const shown = confirmedShownRowFromRaw(option.raw);
  return shown ? overlayConfirmedShownRow(packed, shown) : packed;
}

export function storedRateResultFromOption(
  option: NormalizedRateOption,
  hotelName: string | null,
  rank: number,
): Parameters<typeof insertRateSearch>[0]["results"][number] {
  return storedResultFromOption(option, hotelName, rank);
}

function storedResultFromOption(
  option: NormalizedRateOption,
  hotelName: string | null,
  rank: number,
): Parameters<typeof insertRateSearch>[0]["results"][number] {
  const packed = packedTeamOption(option, null);
  const shown = confirmedShownRowFromOption(packed);
  const raw = { ...(option.raw ?? {}), shown_row: shown };
  return {
    rank,
    property_id: option.property_id,
    property_name: option.property_name ?? hotelName,
    room_title: packed.room_name?.trim() || option.property_name?.trim() || "Room",
    board: packed.meal ?? packed.board,
    team_cost: packed.stay_total,
    currency: packed.currency,
    rate_source_code: option.rate_source_code,
    availability_status: option.availability_status,
    recommended: option.recommended,
    cancellation: packed.cancellation_summary,
    payment: packed.payment ?? packed.payment_summary,
    inclusions: packed.benefits.length > 0 ? packed.benefits : option.inclusions,
    offer_rules: [],
    raw,
  };
}

async function closePreviousStayShops(
  tripId: string,
  saved: StoredRateSearch,
): Promise<void> {
  try {
    const open = await listOpenRateSearchesForTrip(tripId);
    const staleIds = open
      .filter(
        (search) =>
          search.event.id !== saved.event.id &&
          shopsShareStay(search.event, saved.event),
      )
      .map((search) => search.event.id);
    await expireRateSearchesByIds(staleIds);
  } catch (cause) {
    console.error("[rate_search_events] stay expire failed:", errorCodeOf(cause));
  }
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
      meta: {
        hotel_brief: input.hotelBrief,
        markup: input.markup,
        hotels: input.options[0]?.property_name
          ? [input.options[0].property_name]
          : [],
        child_ages: search.child_ages ?? [],
        infants: 0,
        currency: search.currency ?? null,
        fingerprint: fingerprintFromOutcomes({
          destination: search.destination_text ?? "",
          checkIn: search.check_in,
          checkOut: search.check_out,
          adults: search.adults,
          children: search.children,
          infants: 0,
          childAges: search.child_ages,
          rooms: search.rooms,
          hotels: [
            ...new Set(
              input.options
                .map((option) => option.property_name)
                .filter((name): name is string => Boolean(name?.trim())),
            ),
          ],
          currency: search.currency ?? null,
        }),
      } satisfies SearchMeta,
      check_in: search.check_in,
      check_out: search.check_out,
      adults: search.adults,
      children: search.children,
      rooms: search.rooms,
      expires_at: new Date(Date.now() + RATE_SHOP_DRAFT_MS).toISOString(),
    },
    results: input.options.map((option, rank) =>
      storedResultFromOption(option, option.property_name, rank),
    ),
  });

  try {
    const saved = await saving;
    await closePreviousStayShops(search.trip_id, saved);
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
  compareGds?: boolean;
  childAges?: number[];
  currency?: string | null;
  ratePrograms?: string[];
  includeNegotiated?: boolean;
  infants?: number;
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
  /** MCP Stage 5: persist only the filtered rates the host skill will use. */
  storeFiltered?: boolean;
  /** Persist only rooms the advisor optioned to the client. */
  selectedQuoteOptions?: boolean;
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
    const keep =
      input.storeFiltered === true
        ? new Set(stage5StoredOptionIndexes(hotel.options))
        : null;
    hotel.options.forEach((option, optionIndex) => {
      if (keep && !keep.has(optionIndex)) return;
      results.push({
        hotelIndex,
        optionIndex,
        row: storedResultFromOption(option, hotel.hotel, results.length),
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
          compare_gds: input.compareGds === true,
          child_ages: input.childAges ?? [],
          infants: input.infants ?? 0,
          room_occupancies: input.roomOccupancies,
          currency: input.currency ?? null,
          rate_programs: input.ratePrograms ?? [],
          include_negotiated: input.includeNegotiated !== false,
          selected_quote_options: input.selectedQuoteOptions === true,
          fingerprint: fingerprintFromOutcomes({
            destination: input.destination,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            adults: input.adults,
            children: input.children,
            infants: input.infants ?? 0,
            childAges: input.childAges,
            rooms: input.rooms,
            roomOccupancies: input.roomOccupancies,
            hotels: input.hotels.map((hotel) => hotel.hotel),
            currency: input.currency ?? null,
            ratePrograms: input.ratePrograms ?? [],
            includeNegotiated: input.includeNegotiated !== false,
          }),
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

    if (input.selectedQuoteOptions !== true) {
      await closePreviousStayShops(input.tripId, saved);
    }

    const hotelResultIds = input.hotels.map((hotel) =>
      hotel.options.map(() => ""),
    );
    results.forEach((item, index) => {
      const id = saved.results[index]?.id;
      if (id) hotelResultIds[item.hotelIndex]![item.optionIndex] = id;
    });
    return {
      hotelResultIds,
      notes,
      searchedAt: saved.event.created_at,
      stayLegId: saved.event.leg_id ?? legId,
    };
  } catch (cause) {
    console.error("[rate_search_events] multi-hotel save failed:", errorCodeOf(cause));
    throw new AppError({
      userMessage: rateMessages.error.searchFailed,
      code: "rates.search_save_failed",
      status: 500,
    });
  }
}

/**
 * Soft prompt when a recent shop exists but is closed (TTL aged out or stay change).
 * status none only when there was nothing to remember.
 */
async function readExpiredRateSnapshot(tripId: string): Promise<RateSnapshot> {
  const recent = shoppingShopSearches(
    await findRecentRateSearchesForTrip(tripId, {
      withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
      limit: 8,
    }),
  );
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
  const latestShops = shoppingShopSearches(
    await findRecentRateSearchesForTrip(tripId, {
      withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
      limit: 8,
    }),
  );
  const search = latestShops[0] ?? (await findLatestRateSearch(tripId));
  if (
    !search ||
    isSelectedQuoteOptionsSearch(search) ||
    !shopIsOpenForDraft(search)
  ) {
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
  compare_planning?: TeamRateComparePlanning[];
};

export type TeamRateSnapshot = RateSnapshot | TeamRateSnapshotDetail;

export function isTeamRateSnapshotDetail(
  snapshot: TeamRateSnapshot,
): snapshot is TeamRateSnapshotDetail {
  return snapshot.status === "found" && "rooms_detail" in snapshot;
}

/** MCP snapshot with the same compact shown rows as rates_search. Studio keeps the short RateSnapshot. */
export async function readTeamRateSnapshot(
  tripId: string,
): Promise<TeamRateSnapshot> {
  const shops = await listOpenStayRateSearches(tripId);
  if (shops.length === 0) {
    return readExpiredRateSnapshot(tripId);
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
  const byHotel = new Map<
    string,
    Array<{ option: NormalizedRateOption; resultId: string; stayLegId: string | null }>
  >();
  for (const search of shops) {
    for (const row of search.results) {
      const key = row.property_name?.trim() || "hotel";
      const list = byHotel.get(key) ?? [];
      list.push({
        option: toOption(row, search),
        resultId: row.id,
        stayLegId: search.event.leg_id ?? null,
      });
      byHotel.set(key, list);
    }
  }
  const packedHotels = [...byHotel.entries()].map(([hotel, rows]) =>
    packTeamRateHotel({
      hotel,
      options: rows.map((row) => row.option),
      resultIds: rows.map((row) => row.resultId),
      compact: false,
    }),
  );
  const options = packedHotels.flatMap((packed, hotelIndex) => {
    const hotel = [...byHotel.keys()][hotelIndex] ?? "";
    const stayByRef = new Map(
      (byHotel.get(hotel) ?? []).map((row) => [row.resultId, row.stayLegId]),
    );
    return packed.options.map((option) => ({
      ...option,
      stay_leg_id: option.rate_ref ? stayByRef.get(option.rate_ref) ?? null : null,
    }));
  });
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
    room_count: options.length,
    notes: shops.map((search) => notesOf(search)).filter(Boolean).join("\n"),
    offers: shops.flatMap((search) => openOffersFromSearch(search)).slice(0, 120),
  };
  const rooms = packedHotels.flatMap((packed) => packed.rooms);
  const hotel_facts = packedHotels
    .map((packed) => packed.hotel_facts)
    .filter((facts): facts is TeamRateHotelFacts => Boolean(facts));
  const detail: TeamRateSnapshotDetail = {
    ...snapshot,
    rooms,
    rooms_detail: options,
    hotel_facts,
    compare_planning: packedHotels
      .map((packed, hotelIndex) =>
        teamRateComparePlanning(
          [...byHotel.keys()][hotelIndex] ?? "",
          packed.options,
        ),
      )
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
  /** True when this rate_ref belongs to the current open stay shop. */
  shopOpen: boolean;
} | null> {
  const result = await findRateSearchResultById(resultId);
  if (!result) return null;
  const search = await findRateSearchByEventId(result.search_event_id);
  if (!search) return null;
  const option = toOption(result, search);
  const tripId = search.event.trip_id ?? null;
  let shopOpen = shopIsOpenForDraft(search);
  if (shopOpen && tripId && !isSelectedQuoteOptionsSearch(search)) {
    const current = await listOpenStayRateSearches(tripId);
    shopOpen = current.some((shop) => shop.event.id === search.event.id);
  }
  return {
    option,
    result,
    legId: search.event.leg_id ?? null,
    destinationText: search.event.destination_text ?? null,
    tripId,
    searchedAt: search.event.created_at ?? null,
    shopOpen,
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
 * Match a hotel+room against the current open stay shops for this trip.
 * Aged or replaced shops are not used. A later stay does not hide an earlier stay.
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
  // Current open stay shops only. Aged or replaced shops are not live prices.
  const searches = await listOpenStayRateSearches(tripId);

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
  const recent = shoppingShopSearches(
    await findRecentRateSearchesForTrip(tripId, {
      withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
      limit: 8,
    }),
  );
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

/** Write confirmed price-check facts onto one stored shop row. */
export async function persistConfirmedShopRate(
  resultId: string,
  option: NormalizedRateOption,
  hotelName: string | null,
): Promise<void> {
  const raw = { ...(option.raw ?? {}) };
  delete raw.shown_row;
  const row = storedResultFromOption({ ...option, raw }, hotelName, 0);
  await updateRateSearchResult(resultId, {
    board: row.board,
    team_cost: row.team_cost,
    currency: row.currency,
    cancellation: row.cancellation,
    payment: row.payment,
    inclusions: row.inclusions,
    raw: row.raw,
  });
}

/** Save one extra host-selected plan onto the open shop. */
export async function appendHostSelectedShopRate(input: {
  eventId: string;
  option: NormalizedRateOption;
  hotelName: string | null;
  rank: number;
}): Promise<string> {
  const saved = await insertRateSearchResult(
    input.eventId,
    storedResultFromOption(input.option, input.hotelName, input.rank),
  );
  return saved.id;
}

function storedPlanName(row: RateSearchResult): string {
  const raw = row.raw && typeof row.raw === "object" ? row.raw : {};
  if (typeof raw.rate_plan_name === "string" && raw.rate_plan_name.trim()) {
    return raw.rate_plan_name.trim();
  }
  const shown = confirmedShownRowFromRaw(raw);
  return typeof shown?.rate_plan_name === "string" ? shown.rate_plan_name.trim() : "";
}

function selectedRowMatches(
  row: RateSearchResult,
  hotel: string,
  room: string,
  ratePlanName: string,
): boolean {
  if (!hotelNameMatch(row.property_name ?? "", hotel)) return false;
  const title = row.room_title?.trim() || "";
  if (roomTitleScore(title, room) <= 0 && title.trim().toLowerCase() !== room.trim().toLowerCase()) {
    return false;
  }
  const plan = storedPlanName(row).toLowerCase();
  const want = ratePlanName.trim().toLowerCase();
  if (!want) return true;
  return Boolean(plan) && plan === want;
}

/**
 * Same saved rate, for rooms added by rate_ref. Compares supplier fields exactly,
 * so two plans that share a room name never overwrite each other. A later search of
 * the same product updates its row instead of adding a second one.
 */
function isSameSavedRate(row: RateSearchResult, option: NormalizedRateOption): boolean {
  const saved = row.raw && typeof row.raw === "object" ? row.raw : {};
  const next = option.raw;
  if (saved.source_rate_ref && saved.source_rate_ref === next.source_rate_ref) return true;
  if ((row.property_name ?? "") !== (option.property_name ?? "")) return false;
  if (row.rate_source_code !== option.rate_source_code) return false;
  if ((saved.source_room_name ?? null) !== (next.source_room_name ?? null)) return false;
  return SAME_RATE_KEYS.every((key) => (saved[key] ?? null) === (next[key] ?? null));
}

const SAME_RATE_KEYS = [
  "rate_plan_code",
  "rate_plan_name",
  "product_code",
  "room_type",
  "bed_type",
  "room_view",
  "source_board",
] as const;

/**
 * Persist one quoted client-option room.
 * One open selected-option bucket per stay. A later add of the same hotel, room,
 * and plan updates that row. Shopping shops stay untouched.
 */
export async function saveSelectedQuoteOption(input: {
  tripId: string;
  memberId: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  hotel: HotelRateSearchOutcome;
  option: NormalizedRateOption;
  childAges?: number[];
  compareGds?: boolean;
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    childAges?: number[];
  }>;
}): Promise<{
  resultId: string;
  stayLegId: string | null;
  searchedAt: string | null;
}> {
  const hotelName = input.option.property_name ?? input.hotel.hotel;
  const room = input.option.room_name?.trim() || "";
  const plan =
    typeof input.option.raw?.rate_plan_name === "string"
      ? input.option.raw.rate_plan_name.trim()
      : "";
  const open = await listOpenSelectedQuoteOptionSearches(input.tripId);
  const stayEvent = {
    leg_id: null as string | null,
    check_in: input.checkIn,
    check_out: input.checkOut,
    destination_text: input.destination,
  };
  const bucket = open.find((search) => shopsShareStay(search.event, stayEvent)) ?? null;

  if (bucket) {
    const existing = bucket.results.find((row) =>
      input.option.raw.source_rate_ref
        ? isSameSavedRate(row, input.option)
        : selectedRowMatches(row, hotelName, room, plan),
    );
    if (existing) {
      await persistConfirmedShopRate(existing.id, input.option, hotelName);
      await refreshRateSearchEventWindow(bucket.event.id);
      return {
        resultId: existing.id,
        stayLegId: bucket.event.leg_id ?? null,
        searchedAt: new Date().toISOString(),
      };
    }
    const resultId = await appendHostSelectedShopRate({
      eventId: bucket.event.id,
      option: input.option,
      hotelName,
      rank: bucket.results.length,
    });
    await refreshRateSearchEventWindow(bucket.event.id);
    return {
      resultId,
      stayLegId: bucket.event.leg_id ?? null,
      searchedAt: new Date().toISOString(),
    };
  }

  const saved = await saveMultiHotelRateSearch({
    tripId: input.tripId,
    memberId: input.memberId,
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    hotels: [
      {
        ...input.hotel,
        options: [input.option],
        result_ids: [],
      },
    ],
    childAges: input.childAges,
    compareGds: input.compareGds,
    roomOccupancies: input.roomOccupancies,
    selectedQuoteOptions: true,
  });
  const resultId = saved.hotelResultIds[0]?.[0]?.trim() || "";
  return {
    resultId,
    stayLegId: saved.stayLegId,
    searchedAt: saved.searchedAt,
  };
}

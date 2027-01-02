import {
  findLatestTripQuote,
  findLatestTripQuoteContent,
  findRatePriceChecksForQuote,
  findTripQuoteVersion,
  insertTripQuote,
  listQuoteBookings,
  listTripQuoteContents,
  type QuoteBooking,
  type RatePriceCheckForQuote,
  type SavedQuote,
  type SavedQuoteRate,
  type SavedQuoteRoom,
  type TripQuote,
} from "@pureluxe/db";
import { mixedPlanComboFromRaw } from "@pureluxe/rates";
import {
  AppError,
  isRateShopFreshForSend,
  rateMessages,
  tripMessages,
  type SavedQuoteInput,
} from "@pureluxe/shared";

import { requireAssignedTrip } from "../access/require-assigned-trip";
import { isQuoteAccepted, isQuoteWithClient, isTripClosed } from "../access/trip-status";
import {
  withTripChange,
  type TripChangeContext,
  type TripChangeResult,
} from "../actions/with-trip-change";
import {
  occupancyStayOfRateOption,
  rateOptionRaw,
  stayForTicket,
} from "../rates/quote-rate-by-ref";
import { clientPriceAtMarkup, roundMoney } from "../rate-helpers/price-math";
import { reopenSentQuote } from "../stays/stay-side-effects";
import { getTripDetail } from "../trip/get-trip-detail";
import { loadQuoteTripFacts, type TripDetail } from "../trip/trip-detail";
import { setJourneyStatus } from "../trip/set-journey-status";
import { costShownInQuote } from "./cost-wording";
import { isQuoteOutOfDate, quoteTripStays, type TripNow } from "./quote-out-of-date";

/** How many places one refusal lists. The rest show on the next save. */
const MAX_COST_NOTES = 8;

type RoomInput = SavedQuoteInput["hotels"][number]["rooms"][number];
/** A saved rate before this quote's price is put on it. */
type RateSource = Omit<SavedQuoteRate, "client_price" | "client_currency" | "markup_percent">;

const LIVE_SOURCES = new Set(["gds_public", "gds_negotiated"]);

/** What the advisor may see about the rate behind one quoted room. Never keys or supplier rows. */
export type SavedQuoteRoomCheck = {
  rate_ref: string;
  hotel: string;
  room: string;
  /** Names on the saved rate, to compare with the quote's wording. */
  rate_hotel: string;
  rate_room: string;
  rate_plan: string | null;
  cost: number;
  cost_currency: string;
  markup_percent: number | null;
  client_price: number;
  client_currency: string;
  price_checked_at: string | null;
  /** A live rate that was not price-checked recently. */
  price_check_needed: boolean;
  /** Set once the advisor booked this room and it was recorded. */
  confirmation_number: string | null;
};

export type SavedQuoteView = {
  version: number;
  saved_at: string;
  sent_at: string | null;
  /** Client-facing. Build the client's document from this. */
  quote: Omit<SavedQuote, "trip_stays">;
  advisor_only: { rooms: SavedQuoteRoomCheck[] };
};

export type SaveQuoteResult = TripChangeResult & Partial<SavedQuoteView>;

/** Same content, whatever the key order: the database does not keep it. */
function sameJson(a: unknown, b: unknown): boolean {
  const sorted = (value: unknown): string =>
    JSON.stringify(value, (_key, entry: unknown) =>
      entry && typeof entry === "object" && !Array.isArray(entry)
        ? Object.fromEntries(Object.entries(entry).sort(([x], [y]) => (x < y ? -1 : 1)))
        : entry,
    );
  return sorted(a) === sorted(b);
}

function fromTicket(ticket: RatePriceCheckForQuote): RateSource {
  return {
    rate_ref: ticket.id,
    origin: "search",
    hotel: ticket.hotel_name,
    room: ticket.room_title,
    rate_plan: ticket.rate_plan_name,
    rate_source_code: ticket.rate_source_code,
    check_in: ticket.check_in,
    check_out: ticket.check_out,
    rooms: ticket.rooms,
    adults: ticket.adults,
    children: ticket.children,
    child_ages: ticket.child_ages,
    cost: ticket.cost_today ?? ticket.cost_on_file,
    currency: ticket.currency,
    searched_at: ticket.created_at,
    price_checked_at: ticket.price_checked_at,
    price_check: ticket.price_check,
    rate_option: ticket.rate_option,
    supplier_rate: ticket.supplier_rate,
  };
}

function fromSavedQuote(rate: SavedQuoteRate): RateSource {
  const {
    client_price: _price,
    client_currency: _currency,
    markup_percent: _markup,
    ...source
  } = rate;
  return source;
}

/** A pasted supplier quote becomes a saved rate with its own id. The same paste keeps its id. */
function fromSupplierQuote(
  hotel: string,
  room: RoomInput,
  pasted: NonNullable<RoomInput["supplier_quote"]>,
  earlier: SavedQuoteRate[],
): RateSource {
  const facts = {
    origin: "supplier_quote" as const,
    hotel,
    room: room.room,
    rate_plan: null,
    rate_source_code: "offline_manual",
    check_in: pasted.check_in,
    check_out: pasted.check_out,
    rooms: pasted.rooms,
    adults: pasted.adults,
    children: pasted.children,
    child_ages: [],
    cost: roundMoney(pasted.cost),
    currency: pasted.currency,
    price_checked_at: null,
    price_check: null,
    rate_option: null,
    supplier_rate: pasted.text,
  };
  const same = earlier.find((rate) => sameJson({ ...rate, ...facts }, rate));
  return {
    ...facts,
    rate_ref: same?.rate_ref ?? crypto.randomUUID(),
    searched_at: same?.searched_at ?? new Date().toISOString(),
  };
}

function unknownRate(hotel: string, room: string): AppError {
  return new AppError({
    userMessage: tripMessages.error.quoteUnknownRate(hotel, room),
    code: "trips.unknown_rate_ref",
    status: 409,
  });
}

/** A quoted rate must still match one stay on the trip, with the same dates and party. */
function requireQuotedRatesFitStays(
  trip: TripDetail,
  sources: Array<
    Pick<
      RateSource,
      "hotel" | "check_in" | "check_out" | "rooms" | "adults" | "children" | "rate_option" | "rate_ref"
    >
  >,
): void {
  const fitted = sources.map((source) => {
    if (mixedPlanComboFromRaw(rateOptionRaw(source.rate_option))) {
      throw new AppError({
        userMessage: rateMessages.error.quoteMixedPlanSeparate(source.hotel),
        code: "trips.quote_mixed_plan",
        status: 409,
      });
    }
    const stay = stayForTicket(
      {
        hotel_name: source.hotel,
        check_in: source.check_in,
        check_out: source.check_out,
        rooms: source.rooms,
        adults: source.adults,
        children: source.children,
        rate_option: source.rate_option,
      },
      trip.stays,
      null,
    );
    return {
      source,
      stay,
      occupancy: occupancyStayOfRateOption(source.rate_option),
    };
  });

  const groups = new Map<string, typeof fitted>();
  for (const row of fitted) {
    const key = [
      row.stay?.leg_id ?? "",
      row.source.hotel.trim().toLowerCase(),
      row.source.check_in,
      row.source.check_out,
    ].join("|");
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  for (const rows of groups.values()) {
    const occupancyRows = rows.filter((row) => row.occupancy);
    if (occupancyRows.length === 0) continue;
    const hotel = rows[0]!.source.hotel;
    const stay = rows[0]!.stay;
    if (occupancyRows.length !== rows.length || !stay) {
      throw new AppError({
        userMessage: rateMessages.error.quoteOccupancyRoomsIncomplete(hotel),
        code: "trips.quote_occupancy_incomplete",
        status: 409,
      });
    }
    const refs = occupancyRows.map((row) => row.source.rate_ref);
    if (new Set(refs).size !== refs.length) {
      throw new AppError({
        userMessage: rateMessages.error.quoteOccupancyRateTwice(hotel),
        code: "trips.quote_occupancy_duplicate",
        status: 409,
      });
    }
    const sum = occupancyRows.reduce(
      (total, row) => ({
        rooms: total.rooms + row.source.rooms,
        adults: total.adults + row.source.adults,
        children: total.children + row.source.children,
      }),
      { rooms: 0, adults: 0, children: 0 },
    );
    if (
      (stay.rooms != null && sum.rooms !== stay.rooms) ||
      (stay.adults != null && sum.adults !== stay.adults) ||
      (stay.children != null && sum.children !== stay.children)
    ) {
      throw new AppError({
        userMessage: rateMessages.error.quoteOccupancyRoomsIncomplete(hotel),
        code: "trips.quote_occupancy_incomplete",
        status: 409,
      });
    }
  }
}

/**
 * The rate behind each quoted room, in quote order, found by id only. A rate the
 * advisor searched is read from its ticket; one already on this trip's quote is read
 * from the saved copy when the ticket is gone or belongs to a colleague.
 */
async function rateSources(
  input: SavedQuoteInput,
  context: Pick<TripChangeContext, "tripId" | "actor">,
  earlier: SavedQuoteRate[],
): Promise<RateSource[]> {
  const rooms = input.hotels.flatMap((hotel) =>
    hotel.rooms.map((room) => ({ hotel: hotel.hotel, room })),
  );
  const refs = [...new Set(rooms.flatMap(({ room }) => (room.rate_ref ? [room.rate_ref] : [])))];
  const tickets = new Map(
    (await findRatePriceChecksForQuote(refs))
      .filter(
        (ticket) =>
          ticket.requested_by_id === context.actor.memberId &&
          (!ticket.trip_id || ticket.trip_id === context.tripId),
      )
      .map((ticket) => [ticket.id, ticket]),
  );
  return rooms.map(({ hotel, room }) => {
    if (room.supplier_quote) return fromSupplierQuote(hotel, room, room.supplier_quote, earlier);
    const ticket = room.rate_ref ? tickets.get(room.rate_ref) : undefined;
    if (ticket) return fromTicket(ticket);
    const saved = earlier.find((rate) => rate.rate_ref === room.rate_ref);
    if (saved) return fromSavedQuote(saved);
    throw unknownRate(hotel, room.room);
  });
}

function priced(room: RoomInput, source: RateSource): SavedQuoteRate {
  const markup = room.markup_percent ?? null;
  return {
    ...source,
    markup_percent: markup,
    client_price:
      markup == null ? roundMoney(room.client_price!) : clientPriceAtMarkup(source.cost, markup),
    client_currency: room.currency ?? source.currency,
  };
}

/** The client's side of one room. Dates and party come from the saved rate, never from typing. */
function clientRoom(room: RoomInput, rate: SavedQuoteRate): SavedQuoteRoom {
  return {
    rate_ref: rate.rate_ref,
    room: room.room,
    guests: room.guests ?? null,
    check_in: rate.check_in,
    check_out: rate.check_out,
    rooms: rate.rooms,
    adults: rate.adults,
    children: rate.children,
    meal: room.meal ?? null,
    inclusions: room.inclusions ?? [],
    cancellation: room.cancellation ?? null,
    payment: room.payment ?? null,
    notes: room.notes ?? [],
    client_price: rate.client_price,
    currency: rate.client_currency,
  };
}

function buildQuote(
  input: SavedQuoteInput,
  sources: RateSource[],
  tripStays: SavedQuote["trip_stays"],
): { quote: SavedQuote; rates: SavedQuoteRate[] } {
  const rates: SavedQuoteRate[] = [];
  const hotels = input.hotels.map((hotel) => ({
    hotel: hotel.hotel,
    city: hotel.city ?? null,
    about: hotel.about ?? null,
    notes: hotel.notes ?? [],
    rooms: hotel.rooms.map((room) => {
      const rate = priced(room, sources[rates.length]!);
      rates.push(rate);
      return clientRoom(room, rate);
    }),
  }));
  return {
    quote: {
      title: input.title,
      intro: input.intro ?? null,
      hotels,
      extras: (input.extras ?? []).map((extra) => ({
        title: extra.title,
        details: extra.details ?? null,
        client_price: extra.client_price ?? null,
        currency: extra.currency ?? null,
      })),
      notes: input.notes ?? [],
      ...(tripStays ? { trip_stays: tripStays } : {}),
    },
    rates,
  };
}

export function savedQuoteView(saved: TripQuote, bookings: QuoteBooking[] = []): SavedQuoteView {
  const named = saved.quote.hotels.flatMap((hotel) =>
    hotel.rooms.map((room) => ({ hotel: hotel.hotel, room: room.room })),
  );
  const { trip_stays: _tripStays, ...quote } = saved.quote;
  return {
    version: saved.version,
    saved_at: saved.created_at,
    sent_at: saved.sent_at,
    quote,
    advisor_only: {
      rooms: saved.rates.map((rate, index) => ({
        rate_ref: rate.rate_ref,
        hotel: named[index]?.hotel ?? rate.hotel,
        room: named[index]?.room ?? rate.room,
        rate_hotel: rate.hotel,
        rate_room: rate.room,
        rate_plan: rate.rate_plan,
        cost: rate.cost,
        cost_currency: rate.currency,
        markup_percent: rate.markup_percent,
        client_price: rate.client_price,
        client_currency: rate.client_currency,
        price_checked_at: rate.price_checked_at,
        price_check_needed:
          LIVE_SOURCES.has(rate.rate_source_code) &&
          !(rate.price_checked_at && isRateShopFreshForSend(rate.price_checked_at)),
        confirmation_number:
          bookings.find((row) => row.service_details.quote_rate_ref === rate.rate_ref)
            ?.supplier_ref ?? null,
      })),
    },
  };
}

/** What was saved, for the advisor: each hotel once, and any room priced below our cost. */
function savedSummary(version: number, { quote, rates }: Pick<TripQuote, "quote" | "rates">): string {
  const hotels = [...new Set(quote.hotels.map((hotel) => hotel.hotel))];
  const named = quote.hotels.flatMap((hotel) =>
    hotel.rooms.map((room) => `${room.room} at ${hotel.hotel}`),
  );
  const below = named.filter((_, index) => {
    const rate = rates[index];
    return rate && rate.client_currency === rate.currency && rate.client_price < rate.cost;
  });
  return [
    `Saved the quote as version ${version}: ${hotels.join("; ")}.`,
    ...(below.length > 0
      ? [`Check the client price: it is below our cost for ${below.join("; ")}.`]
      : []),
  ].join(" ");
}

/** A quote can change until the client says yes or the trip is cancelled. */
function requireOpenQuote(trip: TripDetail): void {
  if (isTripClosed(trip.trip.status)) {
    throw new AppError({
      userMessage: tripMessages.error.tripClosedEdit,
      code: "trips.cancelled",
      status: 409,
    });
  }
  if (trip.pricing_locked || isQuoteAccepted(trip.trip.status)) {
    throw new AppError({
      userMessage: tripMessages.error.quoteAccepted,
      code: "trips.quote_accepted",
      status: 409,
    });
  }
}

/** Add one version after `latest`. When the client has an earlier one, the trip goes back to Building. */
async function addVersion(
  context: Pick<TripChangeContext, "tripId" | "actor">,
  before: TripDetail,
  latest: TripQuote | null,
  next: Pick<TripQuote, "quote" | "rates">,
): Promise<{ saved: TripQuote; after: TripDetail; note: string }> {
  const shown = costShownInQuote(next.quote, next.rates);
  if (shown.length > 0) {
    throw new AppError({
      userMessage: tripMessages.error.quoteCostShown(shown.slice(0, MAX_COST_NOTES).join(". ")),
      code: "quotes.cost_shown",
      status: 409,
    });
  }
  const saved = await insertTripQuote({
    trip_id: context.tripId,
    version: (latest?.version ?? 0) + 1,
    quote: next.quote,
    rates: next.rates,
    saved_by_id: context.actor.memberId,
  });
  if (!saved) {
    throw new AppError({
      userMessage: tripMessages.error.quoteSaveConflict,
      code: "quotes.save_conflict",
      status: 409,
    });
  }
  if (!isQuoteWithClient(before.trip.status)) return { saved, after: before, note: "" };
  await reopenSentQuote(context.tripId);
  return {
    saved,
    after: await getTripDetail(context.tripId, context.actor),
    note: " The client has an earlier version, so the trip is back in Building until this one is sent.",
  };
}

const QUOTE_VERSION_UNDO = "trip_quote_version";

/** The Undo copy of a quote change: the version that was newest before it. */
export type QuoteVersionUndo = { kind: typeof QUOTE_VERSION_UNDO; version: number };

export function isQuoteVersionUndo(
  payload: Record<string, unknown> | null | undefined,
): payload is QuoteVersionUndo {
  return payload?.kind === QUOTE_VERSION_UNDO && typeof payload.version === "number";
}

/** How a new version is undone: by going back to the one before. A first version has none. */
function versionUndo(latest: TripQuote | null, saved: TripQuote) {
  return {
    undoable: latest != null,
    undoBefore: latest ? { kind: QUOTE_VERSION_UNDO, version: latest.version } : null,
    undoAfter: { kind: QUOTE_VERSION_UNDO, version: saved.version },
  };
}

/**
 * Save the whole quote Claude built, as one new version. Studio copies each cost,
 * date, and party from the saved rate, does the markup sum, and keeps cost apart
 * from what the client sees. It never rewrites wording and never calls a supplier.
 */
export async function saveQuote(
  context: TripChangeContext,
  input: SavedQuoteInput,
): Promise<SaveQuoteResult> {
  let saved: TripQuote | null = null;
  const change = await withTripChange(context, async (before) => {
    requireOpenQuote(before);
    const latest = await findLatestTripQuote(context.tripId);
    const sources = await rateSources(input, context, latest?.rates ?? []);
    requireQuotedRatesFitStays(before, sources);
    const next = buildQuote(input, sources, quoteTripStays(before.stays, before.travellers));
    if (latest && sameContent(next, latest)) {
      saved = latest;
      return {
        summary: `This quote is already saved as version ${latest.version}.`,
        undoable: false,
        after: null,
      };
    }
    const added = await addVersion(context, before, latest, next);
    saved = added.saved;
    return {
      summary: `${savedSummary(saved.version, next)}${added.note}`,
      ...versionUndo(latest, saved),
      after: added.after,
    };
  });
  // The same request sent twice: the first run saved it, so read it back.
  const row = saved ?? (await findLatestTripQuote(context.tripId));
  return { ...change, ...(row ? savedQuoteView(row) : {}) };
}

function sameContent(
  a: Pick<TripQuote, "quote" | "rates">,
  b: Pick<TripQuote, "quote" | "rates">,
): boolean {
  return sameJson(a.quote, b.quote) && sameJson(a.rates, b.rates);
}

async function requireVersion(tripId: string, version: number): Promise<TripQuote> {
  const found = await findTripQuoteVersion(tripId, version);
  if (found) return found;
  throw new AppError({
    userMessage: tripMessages.error.quoteVersionMissing(version),
    code: "quotes.version_not_found",
    status: 404,
  });
}

/**
 * Go back to an earlier version by saving a copy of it as the newest. Nothing is
 * deleted, so the version left behind can be brought back the same way. Prices and
 * terms are the ones saved then; no supplier is called.
 */
export async function restoreQuote(
  context: TripChangeContext,
  input: { version: number },
): Promise<SaveQuoteResult> {
  let saved: TripQuote | null = null;
  const change = await withTripChange(context, async (before) => {
    requireOpenQuote(before);
    const [target, latest] = await Promise.all([
      requireVersion(context.tripId, input.version),
      findLatestTripQuote(context.tripId),
    ]);
    if (latest && sameContent(target, latest)) {
      saved = latest;
      return {
        summary: `The newest version, ${latest.version}, already matches version ${target.version}.`,
        undoable: false,
        after: null,
      };
    }
    requireQuotedRatesFitStays(before, target.rates);
    const added = await addVersion(context, before, latest, target);
    saved = added.saved;
    const outOfDate = isQuoteOutOfDate(target.quote, {
      status: before.trip.status,
      stays: before.stays,
      travellers: before.travellers,
    });
    return {
      summary: [
        `Went back to quote version ${target.version}, saved as version ${saved.version}.${added.note}`,
        ...(outOfDate ? [tripMessages.error.savedQuoteOutOfDate] : []),
      ].join(" "),
      ...versionUndo(latest, saved),
      after: added.after,
    };
  });
  const row = saved ?? (await findLatestTripQuote(context.tripId));
  return { ...change, ...(row ? savedQuoteView(row) : {}) };
}

/** Undo a quote change: the version from before it becomes the newest again. */
export async function undoQuoteVersion(
  context: Pick<TripChangeContext, "tripId" | "actor" | "loaded">,
  undo: QuoteVersionUndo,
): Promise<TripDetail> {
  const before = context.loaded ?? (await getTripDetail(context.tripId, context.actor));
  requireOpenQuote(before);
  const [target, latest] = await Promise.all([
    requireVersion(context.tripId, undo.version),
    findLatestTripQuote(context.tripId),
  ]);
  if (latest && sameContent(target, latest)) return before;
  requireQuotedRatesFitStays(before, target.rates);
  return (await addVersion(context, before, latest, target)).after;
}

export type SavedQuoteBrief = {
  version: number;
  title: string;
  saved_at: string;
  sent_at: string | null;
  /** The trip's dates, cities, or party changed after this version was saved. */
  out_of_date: boolean;
  rooms: Array<{ hotel: string; room: string; client_price: number; currency: string }>;
};

function quoteBrief(saved: Omit<TripQuote, "rates">, trip: TripNow): SavedQuoteBrief {
  return {
    version: saved.version,
    title: saved.quote.title,
    saved_at: saved.created_at,
    sent_at: saved.sent_at,
    out_of_date: isQuoteOutOfDate(saved.quote, trip),
    rooms: saved.quote.hotels.flatMap((hotel) =>
      hotel.rooms.map((room) => ({
        hotel: hotel.hotel,
        room: room.room,
        client_price: room.client_price,
        currency: room.currency,
      })),
    ),
  };
}

/** The newest saved quote in a few lines, for a trip the caller already loaded. */
export async function getSavedQuoteBrief(
  detail: Pick<TripDetail, "trip" | "stays"> & Partial<Pick<TripDetail, "travellers">>,
): Promise<SavedQuoteBrief | null> {
  const saved = await findLatestTripQuoteContent(detail.trip.id);
  return saved
    ? quoteBrief(saved, {
        status: detail.trip.status,
        stays: detail.stays,
        travellers: detail.travellers,
      })
    : null;
}

/**
 * The newest saved quote, or the version asked for, with every version in brief,
 * newest first. Null when none was saved.
 */
export async function getSavedQuote(
  tripId: string,
  actor: { memberId: string },
  version?: number,
): Promise<(SavedQuoteView & { out_of_date: boolean; versions: SavedQuoteBrief[] }) | null> {
  const { status } = await requireAssignedTrip(tripId, actor.memberId);
  const [saved, versions, bookings, facts] = await Promise.all([
    version == null ? findLatestTripQuote(tripId) : requireVersion(tripId, version),
    listTripQuoteContents(tripId),
    listQuoteBookings(tripId),
    loadQuoteTripFacts(tripId),
  ]);
  if (!saved) return null;
  const trip = { status, stays: facts.stays, travellers: facts.travellers };
  return {
    ...savedQuoteView(saved, bookings),
    out_of_date: isQuoteOutOfDate(saved.quote, trip),
    versions: versions.map((row) => quoteBrief(row, trip)),
  };
}

/** Record that the client has the newest saved quote. Null when no quote was saved this way. */
export async function markSavedQuoteSent(
  context: TripChangeContext,
): Promise<TripChangeResult | null> {
  await requireAssignedTrip(context.tripId, context.actor.memberId);
  const [saved, loaded] = await Promise.all([
    findLatestTripQuote(context.tripId),
    context.loaded ?? getTripDetail(context.tripId, context.actor),
  ]);
  if (!saved) return null;
  return withTripChange(
    // A later version, or the same one after the trip changed and changed back, is not a repeat.
    {
      ...context,
      loaded,
      idempotencyKey: `${context.idempotencyKey}:${saved.id}:${loaded.trip.version}`,
    },
    async (before) => {
      if (saved.sent_at && isQuoteWithClient(before.trip.status)) {
        return {
          summary: `Quote version ${saved.version} is already marked as sent.`,
          undoable: false,
          after: null,
        };
      }
      await setJourneyStatus(context.tripId, "send", context.actor);
      const name = before.client?.display_name?.trim() || "the client";
      return {
        summary: `Marked quote version ${saved.version} as sent to ${name}.`,
        undoable: false,
        after: await getTripDetail(context.tripId, context.actor),
      };
    },
  );
}

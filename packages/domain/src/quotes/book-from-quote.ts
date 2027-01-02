import {
  findActivePropertyById,
  findLatestTripQuote,
  findOpenHotelBookingForTrip,
  findRatePriceChecksForQuote,
  insertBooking,
  insertBookingAuditLogs,
  listQuoteBookings,
  updateBooking,
  type QuoteBooking,
  type SavedQuoteRate,
  type SavedQuoteRoom,
} from "@pureluxe/db";
import {
  AppError,
  tripMessages,
  type RecordQuoteBookingInput,
} from "@pureluxe/shared";

import { isQuoteAccepted, isQuoteWithClient, isTripClosed } from "../access/trip-status";
import {
  withTripChange,
  type TripChangeContext,
  type TripChangeResult,
} from "../actions/with-trip-change";
import { nightsBetween } from "../bookings/booking-dates";
import {
  commissionAmount,
  sourceChannel,
  supplierForSource,
  syncBookingTravellers,
} from "../pricing/sync-trip-booking";
import { syncClientPriceFromChoices, syncTripCommercials } from "../pricing/sync-trip-totals";
import { roundMoney } from "../rate-helpers/price-math";
import { parseCancelByDate } from "../rates/build-rate-compare";
import { getTripDetail } from "../trip/get-trip-detail";
import type { TripDetail } from "../trip/trip-detail";
import { setJourneyStatus } from "../trip/set-journey-status";
import { isQuoteOutOfDate } from "./quote-out-of-date";

export type RecordedBooking = {
  confirmation_number: string;
  hotel: string;
  room: string;
  check_in: string;
  check_out: string;
  cost: number;
  cost_currency: string;
  client_price: number;
  client_currency: string;
  cancellation_deadline: string | null;
};

export type RecordQuoteBookingResult = TripChangeResult & {
  /** Our cost is in here: for the advisor only. */
  advisor_only?: { booking: RecordedBooking };
  /** Stays on the trip that have no booking yet. */
  stays_not_booked?: Array<{ leg_id: string; city: string; check_in: string | null; check_out: string | null }>;
};

function refuse(userMessage: string, code: string): AppError {
  return new AppError({ userMessage, code, status: 409 });
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function day(value: unknown): string | null {
  return typeof value === "string" ? (/^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? null) : null;
}

/** The date the supplier last confirmed, else the one searched, else the one written in the quote. */
function savedDeadline(rate: SavedQuoteRate, room: SavedQuoteRoom): string | null {
  const check = record(rate.price_check);
  const perRoom = Array.isArray(check?.room_checks) ? check.room_checks : [];
  const confirmed = [check?.confirmed, ...perRoom.map((row) => record(row)?.confirmed)]
    .map((terms) => day(record(terms)?.cancellation_deadline))
    .filter((value): value is string => value != null)
    .sort();
  return (
    confirmed[0] ?? parseCancelByDate(room.cancellation, record(record(rate.rate_option)?.raw))
  );
}

/** The trip stay this room is for. Dates decide it; the advisor decides when dates cannot. */
function stayFor(detail: TripDetail, room: SavedQuoteRoom, legId: string | undefined): string | null {
  if (detail.stays.length === 0) return null;
  if (legId) {
    if (detail.stays.some((stay) => stay.leg_id === legId)) return legId;
    throw refuse(tripMessages.error.stayUnknown, "quotes.stay_unknown");
  }
  const sameDates = detail.stays.filter(
    (stay) => stay.check_in === room.check_in && stay.check_out === room.check_out,
  );
  if (sameDates.length === 1) return sameDates[0]!.leg_id;
  if (sameDates.length === 0 && detail.stays.length === 1) return detail.stays[0]!.leg_id;
  throw refuse(
    tripMessages.error.quoteStayNeeded(room.check_in, room.check_out),
    "quotes.stay_needed",
  );
}

/**
 * The booked cost. When a later price check found another price than the quote's,
 * only the advisor knows which one was booked.
 */
async function bookedCost(rate: SavedQuoteRate, given: number | undefined): Promise<number> {
  if (given != null) return roundMoney(given);
  const [ticket] = await findRatePriceChecksForQuote([rate.rate_ref]);
  if (
    ticket?.cost_today != null &&
    (Number(ticket.cost_today) !== rate.cost || ticket.currency !== rate.currency)
  ) {
    throw refuse(
      tripMessages.error.quoteBookedCostNeeded(
        rate.currency,
        rate.cost,
        ticket.currency,
        Number(ticket.cost_today),
      ),
      "quotes.booked_cost_needed",
    );
  }
  return rate.cost;
}

function sameRef(a: string | null, b: string): boolean {
  return (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
}

function bookedRooms(bookings: QuoteBooking[], rateRef: string): QuoteBooking | undefined {
  return bookings.find((booking) => booking.service_details.quote_rate_ref === rateRef);
}

function uniqueViolation(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  return (error.cause as { code?: string } | null)?.code === "23505";
}

/**
 * Record a room the advisor has already booked with the hotel or in Sabre. Copies the
 * hotel, room, dates, party, and prices from the saved quote onto one confirmed booking.
 * Studio books nothing itself. The first booking also records that the client said yes.
 */
export async function recordQuoteBooking(
  context: TripChangeContext,
  input: RecordQuoteBookingInput,
): Promise<RecordQuoteBookingResult> {
  let recorded: RecordedBooking | null = null;
  let left: RecordQuoteBookingResult["stays_not_booked"];
  const change = await withTripChange(context, async (before) => {
    if (isTripClosed(before.trip.status)) {
      throw refuse(tripMessages.error.tripClosedEdit, "trips.cancelled");
    }
    const [saved, bookings] = await Promise.all([
      findLatestTripQuote(context.tripId),
      listQuoteBookings(context.tripId),
    ]);
    if (!saved) throw refuse(tripMessages.error.savedQuoteMissing, "quotes.none_saved");
    const index = saved.rates.findIndex((rate) => rate.rate_ref === input.rate_ref);
    const rate = saved.rates[index];
    const quoted = saved.quote.hotels.flatMap((hotel) =>
      hotel.rooms.map((room) => ({ hotel, room })),
    )[index];
    if (!rate || !quoted) {
      throw refuse(tripMessages.error.roomNotOnQuote, "quotes.room_not_on_quote");
    }
    const { hotel, room } = quoted;
    const already = bookedRooms(bookings, rate.rate_ref);
    if (already && sameRef(already.supplier_ref, input.confirmation_number)) {
      return {
        summary: `${room.room} at ${hotel.hotel} is already recorded under ${already.supplier_ref}.`,
        undoable: false,
        after: null,
      };
    }
    if (already) {
      throw refuse(
        tripMessages.error.quoteAlreadyBooked(
          room.room,
          hotel.hotel,
          already.supplier_ref ?? "a booking",
        ),
        "quotes.already_booked",
      );
    }
    if (!isQuoteAccepted(before.trip.status) && !isQuoteWithClient(before.trip.status)) {
      if (
        isQuoteOutOfDate(saved.quote, {
          status: before.trip.status,
          stays: before.stays,
          travellers: before.travellers,
        })
      ) {
        throw refuse(tripMessages.error.savedQuoteOutOfDate, "quotes.out_of_date");
      }
      throw refuse(tripMessages.error.bookNeedsSentQuote, "quotes.not_sent");
    }

    const legId = stayFor(before, room, input.leg_id);
    const cost = await bookedCost(rate, input.cost);
    const propertyId = record(rate.rate_option)?.property_id;
    const [property, pending] = await Promise.all([
      typeof propertyId === "string" ? findActivePropertyById(propertyId) : null,
      legId ? findOpenHotelBookingForTrip(context.tripId, legId) : null,
    ]);
    const sameCurrency = rate.client_currency === rate.currency;
    const reference = input.confirmation_number.trim();
    const deadline = input.cancellation_deadline ?? savedDeadline(rate, room);
    const now = new Date().toISOString();
    const fields = {
      client_id: before.client?.id ?? before.trip.primary_client_id ?? null,
      trip_id: context.tripId,
      trip_leg_id: legId,
      trip_line_item_id: null,
      relationship_owner_id: before.trip.relationship_owner_id ?? context.actor.memberId,
      booked_by_id: context.actor.memberId,
      // Bookings owns this row from here on, so it can be corrected there.
      source: "manual" as const,
      title: hotel.hotel,
      property_id: property?.id ?? null,
      hotel_name: hotel.hotel,
      city: property?.city?.trim() || hotel.city,
      country: property?.country ?? null,
      chain: property?.chain?.trim() || null,
      start_date: room.check_in,
      end_date: room.check_out,
      nights: nightsBetween(room.check_in, room.check_out),
      num_rooms: room.rooms,
      num_adults: room.adults,
      num_children: room.children,
      supplier_name: supplierForSource(rate.rate_source_code) ?? hotel.hotel,
      supplier_ref: reference,
      booking_channel: sourceChannel(rate.rate_source_code),
      currency: rate.currency,
      cost_amount: cost,
      // One booking has one currency. A client price in another is kept in the details.
      sell_amount: sameCurrency ? rate.client_price : null,
      tax_percentage: null,
      commission_expected: commissionAmount(property),
      status: "confirmed" as const,
      confirmed_at: now,
      cancellation_policy: room.cancellation,
      cancellation_deadline: deadline,
      internal_notes: [
        `Booked from saved quote version ${saved.version}.`,
        rate.rate_plan ? `Rate plan: ${rate.rate_plan}.` : null,
        sameCurrency ? null : `Client price: ${rate.client_currency} ${rate.client_price}.`,
      ]
        .filter(Boolean)
        .join("\n"),
      service_details: {
        room_type: room.room,
        ...(room.meal ? { board_basis_label: room.meal } : {}),
        ...(rate.rate_plan ? { rate_plan: rate.rate_plan } : {}),
        quote_rate_ref: rate.rate_ref,
        quote_version: saved.version,
        client_price: rate.client_price,
        client_currency: rate.client_currency,
      },
    };

    if (isQuoteWithClient(before.trip.status)) {
      await setJourneyStatus(context.tripId, "accept", context.actor);
    }
    // A room chosen in Trip Builder leaves a pending booking on the stay. This one replaces it.
    let booking;
    try {
      booking =
        pending && (pending.status === "pending" || pending.status === "on_hold")
          ? await updateBooking({ id: pending.id, ...fields })
          : await insertBooking({
              ...fields,
              service_type: "hotel",
              cancelled_at: null,
              cancellation_reason: null,
              ticket_time_limit: null,
              amended_from_id: null,
              guest_visible: false,
              guest_notes: null,
              confirmation_file_path: null,
              vip_flag: false,
              special_occasion: null,
            });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const existing = bookedRooms(await listQuoteBookings(context.tripId), rate.rate_ref);
      if (existing && sameRef(existing.supplier_ref, reference)) {
        return {
          summary: `${room.room} at ${hotel.hotel} is already recorded under ${existing.supplier_ref}.`,
          undoable: false,
          after: null,
        };
      }
      throw refuse(
        tripMessages.error.quoteAlreadyBooked(
          room.room,
          hotel.hotel,
          existing?.supplier_ref ?? "a booking",
        ),
        "quotes.already_booked",
      );
    }
    await syncBookingTravellers(booking.id, before);
    await insertBookingAuditLogs([
      {
        booking_id: booking.id,
        action: "confirmed",
        field_name: "status",
        old_value: pending?.id === booking.id ? pending.status : null,
        new_value: "confirmed",
        performed_by: "team",
        team_member_id: context.actor.memberId,
        metadata: {
          source: "saved_quote",
          trip_id: context.tripId,
          quote_version: saved.version,
          rate_ref: rate.rate_ref,
        },
      },
    ]);
    await syncClientPriceFromChoices(context.tripId);
    await syncTripCommercials(context.tripId);

    recorded = {
      confirmation_number: reference,
      hotel: hotel.hotel,
      room: room.room,
      check_in: room.check_in,
      check_out: room.check_out,
      cost,
      cost_currency: rate.currency,
      client_price: rate.client_price,
      client_currency: rate.client_currency,
      cancellation_deadline: deadline,
    };
    const covered = new Set([legId, ...bookings.map((row) => row.trip_leg_id)]);
    left = before.stays
      .filter((stay) => !covered.has(stay.leg_id))
      .map(({ leg_id, city, check_in, check_out }) => ({ leg_id, city, check_in, check_out }));
    return {
      summary: `Recorded ${room.room} at ${hotel.hotel} as booked, confirmation ${reference}.`,
      undoable: false,
      after: await getTripDetail(context.tripId, context.actor),
    };
  });
  return {
    ...change,
    ...(recorded ? { advisor_only: { booking: recorded }, stays_not_booked: left ?? [] } : {}),
  };
}

/** One room of the saved quote that is booked, for a trip the caller already loaded. */
export type BookedQuoteRoom = {
  leg_id: string | null;
  hotel: string;
  room: string | null;
  check_in: string | null;
  check_out: string | null;
  confirmation_number: string | null;
};

export async function listBookedQuoteRooms(tripId: string): Promise<BookedQuoteRoom[]> {
  return (await listQuoteBookings(tripId)).map((booking) => ({
    leg_id: booking.trip_leg_id,
    hotel: booking.hotel_name ?? booking.title,
    room:
      typeof booking.service_details.room_type === "string"
        ? booking.service_details.room_type
        : null,
    check_in: booking.start_date,
    check_out: booking.end_date,
    confirmation_number: booking.supplier_ref,
  }));
}

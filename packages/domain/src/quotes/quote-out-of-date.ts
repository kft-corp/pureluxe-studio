import { hotelPlaceKey, type SavedQuote } from "@pureluxe/db";
import { AppError } from "@pureluxe/shared";

import { isQuoteAccepted, isTripClosed } from "../access/trip-status";
import { stayForTicket } from "../rates/quote-rate-by-ref";
import type { TripDetail } from "../trip/trip-detail";

type Stay = TripDetail["stays"][number];

/** The trip as it is now: its status and stays. */
export type TripNow = { status: string; stays: Stay[] };

const MISMATCH = new Set(["trips.quote_stay_mismatch", "trips.quote_party_mismatch"]);

/** The cities and dates a quote is saved for. Undefined until every stay has dates. */
export function quoteTripStays(stays: Stay[]): SavedQuote["trip_stays"] {
  if (stays.length === 0 || stays.some((stay) => !stay.check_in || !stay.check_out)) {
    return undefined;
  }
  return stays.map((stay) => ({
    city: stay.city,
    check_in: stay.check_in!,
    check_out: stay.check_out!,
  }));
}

function plan(stays: Array<{ city: string; check_in: string | null; check_out: string | null }>) {
  return stays
    .map((stay) => `${stay.check_in}|${stay.check_out}|${hotelPlaceKey(stay.city)}`)
    .sort()
    .join("\n");
}

/**
 * True when the trip's dates, cities, or party changed after the quote was saved.
 * Worked out on every read, so putting the trip back makes the quote valid again.
 * A quote the client accepted is never out of date: its rooms are being booked.
 */
export function isQuoteOutOfDate(quote: SavedQuote, trip: TripNow): boolean {
  if (isQuoteAccepted(trip.status) || isTripClosed(trip.status)) return false;
  // Quotes saved before trip_stays existed have only their rooms to go by.
  if (quote.trip_stays && plan(quote.trip_stays) !== plan(trip.stays)) return true;
  return quote.hotels.some((hotel) =>
    hotel.rooms.some((room) => {
      try {
        stayForTicket({ ...room, hotel_name: hotel.hotel }, trip.stays, null);
        return false;
      } catch (error) {
        if (error instanceof AppError && MISMATCH.has(error.code)) return true;
        // Two stays on the same dates: unclear which one, but not out of date.
        if (error instanceof AppError) return false;
        throw error;
      }
    }),
  );
}

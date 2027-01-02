import { hotelPlaceKey, type SavedQuote } from "@pureluxe/db";
import { AppError } from "@pureluxe/shared";

import { isQuoteAccepted, isTripClosed } from "../access/trip-status";
import { isMinorPartyRole, resolveChildAge } from "../party/resolve-child-age";
import { namesLooselyMatch } from "../rate-helpers/match-property";
import { stayForTicket } from "../rates/quote-rate-by-ref";
import type { TripDetail } from "../trip/trip-detail";

type Stay = TripDetail["stays"][number];
type QuoteStay = NonNullable<SavedQuote["trip_stays"]>[number];
type QuotedHotel = SavedQuote["hotels"][number];
type QuotedRoom = QuotedHotel["rooms"][number];

/** Traveller facts used to price child ages on a stay. */
export type QuoteTraveller = {
  party_role: string;
  stated_age: number | null;
  date_of_birth: string | null;
};

/** The trip as it is now: its status, stays, and travellers when they were loaded. */
export type TripNow = {
  status: string;
  stays: Stay[];
  travellers?: QuoteTraveller[];
};

const MISMATCH = new Set(["trips.quote_stay_mismatch", "trips.quote_party_mismatch"]);

/** The trip plan a quote is saved for. Empty before any stay is added; undefined until every stay has dates. */
export function quoteTripStays(
  stays: Stay[],
  travellers: QuoteTraveller[] = [],
): SavedQuote["trip_stays"] {
  if (stays.some((stay) => !stay.check_in || !stay.check_out)) {
    return undefined;
  }
  return stays.map((stay) => ({
    city: stay.city,
    check_in: stay.check_in!,
    check_out: stay.check_out!,
    rooms: stay.rooms,
    adults: stay.adults,
    children: stay.children,
    hotel: stay.property_name,
    child_ages: childAgesOn(travellers, stay.check_in),
  }));
}

/**
 * True when the trip plan no longer matches the saved quote.
 * Worked out on every read, so putting the trip back makes the quote valid again.
 * A quote the client accepted is never out of date: its rooms are being booked.
 */
export function isQuoteOutOfDate(quote: SavedQuote, trip: TripNow): boolean {
  if (isQuoteAccepted(trip.status) || isTripClosed(trip.status)) return false;
  const saved = quote.trip_stays;
  if (trip.stays.length === 0) {
    // Saved before the trip had any stays: still as it was.
    return saved?.length !== 0 && quote.hotels.some((hotel) => hotel.rooms.length > 0);
  }
  if (saved?.length && !sameSavedPlan(saved, trip)) return true;
  // Older quotes, and ones saved before any stay, have no stay list. A dated stay with no quoted rooms means the plan grew.
  if (
    !saved?.length &&
    trip.stays.some((stay) => stayHasDates(stay) && !stayCoveredByQuote(quote, stay))
  ) {
    return true;
  }
  // The quote may offer other hotels than the one the stay named when it was saved.
  if (
    trip.stays.some(
      (stay) => !hotelAsSaved(saved ?? [], stay) && stayHotelDiffersFromQuote(quote, stay),
    )
  ) {
    return true;
  }
  return quote.hotels.some((hotel) =>
    hotel.rooms.some((room) => !quotedRoomFitsStay(quote, hotel.hotel, room, trip.stays)),
  );
}

function sameSavedPlan(saved: QuoteStay[], trip: TripNow): boolean {
  const live = quoteTripStays(trip.stays, trip.travellers ?? []);
  if (!live || saved.length !== live.length) return false;
  const left = [...saved].map(planKey).sort();
  const right = [...live].map(planKey).sort();
  if (left.join("\n") !== right.join("\n")) return false;
  return saved.every((row) => {
    const match = live.find((stay) => sameStayIdentity(row, stay));
    return match != null && sameStayFacts(row, match, trip.travellers != null);
  });
}

function planKey(stay: { city: string; check_in: string | null; check_out: string | null }) {
  return `${stay.check_in}|${stay.check_out}|${hotelPlaceKey(stay.city)}`;
}

function sameStayIdentity(
  left: { city: string; check_in: string | null; check_out: string | null },
  right: { city: string; check_in: string | null; check_out: string | null },
) {
  return planKey(left) === planKey(right);
}

function sameStayFacts(saved: QuoteStay, live: QuoteStay, checkAges: boolean): boolean {
  if (saved.rooms !== undefined && differs(live.rooms, saved.rooms)) return false;
  if (saved.adults !== undefined && differs(live.adults, saved.adults)) return false;
  if (saved.children !== undefined && differs(live.children, saved.children)) return false;
  if (checkAges && saved.child_ages && !sameAges(saved.child_ages, live.child_ages ?? [])) {
    return false;
  }
  return true;
}

function hotelAsSaved(saved: QuoteStay[], stay: Stay): boolean {
  const hotel = stay.property_name?.trim();
  return saved.some(
    (row) =>
      hotel && row.hotel && planKey(row) === planKey(stay) && namesLooselyMatch(row.hotel, hotel),
  );
}

function stayCoveredByQuote(quote: SavedQuote, stay: Stay): boolean {
  return quote.hotels.some((hotel) =>
    hotel.rooms.some((room) => roomFitsStayPlan(hotel, room, stay)),
  );
}

function stayHotelDiffersFromQuote(quote: SavedQuote, stay: Stay): boolean {
  const hotel = stay.property_name?.trim();
  if (!hotel || !stayHasDates(stay)) return false;
  const quoted = quote.hotels.filter((row) =>
    row.rooms.some((room) => roomFitsStayPlan(row, room, stay)),
  );
  if (quoted.length === 0) return false;
  return quoted.every((row) => !namesLooselyMatch(row.hotel, hotel));
}

function roomFitsStayPlan(hotel: QuotedHotel, room: QuotedRoom, stay: Stay): boolean {
  if (stay.check_in && stay.check_in !== room.check_in) return false;
  if (stay.check_out && stay.check_out !== room.check_out) return false;
  if (hotel.city && hotelPlaceKey(hotel.city) !== hotelPlaceKey(stay.city)) return false;
  return true;
}

function quotedRoomFitsStay(
  quote: SavedQuote,
  hotel: string,
  room: QuotedRoom,
  stays: Stay[],
): boolean {
  try {
    stayForTicket({ ...room, hotel_name: hotel }, stays, null);
    return true;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    // Occupancy rooms each hold that room's guests; the stay is the sum of those rooms.
    if (error.code === "trips.quote_party_mismatch") {
      return occupancyRoomsMatchStay(quote, hotel, room, stays);
    }
    if (MISMATCH.has(error.code)) return false;
    // Two stays on the same dates: unclear which one, but not out of date.
    return true;
  }
}

function occupancyRoomsMatchStay(
  quote: SavedQuote,
  hotel: string,
  room: QuotedRoom,
  stays: Stay[],
): boolean {
  const hits = stays.filter(
    (stay) =>
      (!stay.check_in || stay.check_in === room.check_in) &&
      (!stay.check_out || stay.check_out === room.check_out),
  );
  if (hits.length !== 1) return false;
  const stay = hits[0]!;
  const hotelKey = hotel.trim().toLowerCase();
  const siblings = quote.hotels
    .filter((row) => row.hotel.trim().toLowerCase() === hotelKey)
    .flatMap((row) => row.rooms)
    .filter((row) => row.check_in === room.check_in && row.check_out === room.check_out);
  const sum = siblings.reduce(
    (total, row) => ({
      rooms: total.rooms + row.rooms,
      adults: total.adults + row.adults,
      children: total.children + row.children,
    }),
    { rooms: 0, adults: 0, children: 0 },
  );
  return !(
    differs(stay.rooms, sum.rooms) ||
    differs(stay.adults, sum.adults) ||
    differs(stay.children, sum.children)
  );
}

function childAgesOn(travellers: QuoteTraveller[], onDate: string | null): number[] {
  return travellers
    .filter((row) => isMinorPartyRole(row.party_role))
    .map((row) =>
      resolveChildAge({
        statedAge: row.stated_age,
        clientDob: row.date_of_birth,
        onDate,
      }),
    )
    .filter((age): age is number => typeof age === "number")
    .sort((left, right) => left - right);
}

function sameAges(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((age, index) => age === right[index]);
}

function stayHasDates(stay: Stay): boolean {
  return Boolean(stay.check_in && stay.check_out);
}

function differs(live: number | null | undefined, saved: number | null | undefined): boolean {
  return live != null && saved != null && live !== saved;
}

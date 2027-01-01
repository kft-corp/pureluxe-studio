import {
  findLatestTripQuote,
  listQuoteBookings,
  listTripQuoteContents,
  type SavedQuote,
} from "@pureluxe/db";
import { isQuoteOutOfDate, loadStaysWithParty, savedQuoteView } from "@pureluxe/domain";

import { formatBookingDate, formatBookingMoney } from "@/lib/bookings";

export type SavedQuoteRoomModel = {
  rateRef: string;
  name: string;
  /** Dates, rooms, and guests on one line. */
  stay: string;
  checkIn: string;
  checkOut: string;
  /** Meal, inclusions, cancellation, payment, and notes, as the client reads them. */
  terms: Array<{ label: string; lines: string[] }>;
  price: string;
};

export type SavedQuoteContentModel = {
  title: string;
  intro: string | null;
  hotels: Array<{
    name: string;
    city: string | null;
    about: string | null;
    notes: string[];
    rooms: SavedQuoteRoomModel[];
  }>;
  extras: Array<{ title: string; details: string | null; price: string | null }>;
  notes: string[];
};

/** Our side of one room. Never shown to a client. */
export type SavedQuoteTeamRoom = {
  room: string;
  hotel: string;
  cost: number;
  currency: string;
  costLabel: string;
  markupLabel: string;
  ratePlan: string | null;
  checkLabel: string;
};

export type SavedQuoteModel = SavedQuoteContentModel & {
  version: number;
  savedLabel: string;
  sentLabel: string;
  /** The trip changed after this version was saved. It needs new prices before it goes out. */
  outOfDate: boolean;
  /** In the same order as the quote's rooms. */
  team: SavedQuoteTeamRoom[];
  /** Live bookings by rate_ref. */
  booked: Record<string, { bookingId: string; reference: string | null }>;
  /** Earlier versions, newest first. Client side only. */
  earlier: Array<
    SavedQuoteContentModel & { version: number; savedLabel: string; sentLabel: string }
  >;
};

const STAMP = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

function stamp(iso: string): string {
  return `${STAMP.format(new Date(iso))} IST`;
}

function count(value: number, one: string, many = `${one}s`): string {
  return `${value} ${value === 1 ? one : many}`;
}

function money(amount: number, currency: string): string {
  return formatBookingMoney(amount, currency) ?? `${currency} ${amount}`;
}

export function savedQuoteContent(quote: SavedQuote): SavedQuoteContentModel {
  return {
    title: quote.title,
    intro: quote.intro,
    hotels: quote.hotels.map((hotel) => ({
      name: hotel.hotel,
      city: hotel.city,
      about: hotel.about,
      notes: hotel.notes,
      rooms: hotel.rooms.map((room) => ({
        rateRef: room.rate_ref,
        name: room.room,
        checkIn: room.check_in,
        checkOut: room.check_out,
        stay: [
          `${formatBookingDate(room.check_in)} – ${formatBookingDate(room.check_out)}`,
          count(room.rooms, "room"),
          room.guests ??
            [
              count(room.adults, "adult"),
              room.children > 0 ? count(room.children, "child", "children") : null,
            ]
              .filter(Boolean)
              .join(", "),
        ].join(" · "),
        terms: [
          { label: "Meals", lines: room.meal ? [room.meal] : [] },
          { label: "Included", lines: room.inclusions },
          { label: "Cancellation", lines: room.cancellation ? [room.cancellation] : [] },
          { label: "Payment", lines: room.payment ? [room.payment] : [] },
          { label: "Notes", lines: room.notes },
        ].filter((term) => term.lines.length > 0),
        price: money(room.client_price, room.currency),
      })),
    })),
    extras: quote.extras.map((extra) => ({
      title: extra.title,
      details: extra.details,
      price:
        extra.client_price == null || !extra.currency
          ? null
          : money(extra.client_price, extra.currency),
    })),
    notes: quote.notes,
  };
}

/** The saved quote for the trip page, with earlier versions. Null when none was saved. */
export async function getSavedQuoteModel(
  tripId: string,
  status: string,
): Promise<SavedQuoteModel | null> {
  const latest = await findLatestTripQuote(tripId);
  if (!latest) return null;
  const [versions, bookings, stays] = await Promise.all([
    listTripQuoteContents(tripId),
    listQuoteBookings(tripId),
    loadStaysWithParty(tripId),
  ]);
  return {
    ...savedQuoteContent(latest.quote),
    version: latest.version,
    savedLabel: stamp(latest.created_at),
    sentLabel: latest.sent_at ? `Sent ${stamp(latest.sent_at)}` : "Not marked as sent",
    outOfDate: isQuoteOutOfDate(latest.quote, { status, stays }),
    team: savedQuoteView(latest).advisor_only.rooms.map((room) => ({
      room: room.room,
      hotel: room.hotel,
      cost: room.cost,
      currency: room.cost_currency,
      costLabel: money(room.cost, room.cost_currency),
      markupLabel: room.markup_percent == null ? "Own price" : `${room.markup_percent}%`,
      ratePlan: room.rate_plan,
      checkLabel: room.price_checked_at
        ? `Price checked ${stamp(room.price_checked_at)}`
        : room.price_check_needed
          ? "Price not checked live"
          : "No live check for this rate",
    })),
    booked: Object.fromEntries(
      bookings.map((row) => [
        String(row.service_details.quote_rate_ref),
        { bookingId: row.id, reference: row.supplier_ref },
      ]),
    ),
    earlier: versions
      .filter((row) => row.version < latest.version)
      .map((row) => ({
        ...savedQuoteContent(row.quote),
        version: row.version,
        savedLabel: stamp(row.created_at),
        sentLabel: row.sent_at ? `Sent ${stamp(row.sent_at)}` : "Not sent",
      })),
  };
}

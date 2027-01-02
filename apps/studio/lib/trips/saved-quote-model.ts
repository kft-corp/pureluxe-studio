import {
  findLatestTripQuote,
  findRatePriceChecksForQuote,
  listQuoteBookings,
  listTripQuoteContents,
  type SavedQuote,
} from "@pureluxe/db";
import { isQuoteOutOfDate, loadQuoteTripFacts, savedQuoteView } from "@pureluxe/domain";
import { rateSourceLabel } from "@pureluxe/shared";

import { formatBookingDate, formatBookingMoney } from "@/lib/bookings";

/** Saved-quote term label used on the client quote and the Payment tab. */
export const SAVED_QUOTE_PAYMENT_TERM = "Payment";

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
  /** Sum of room and extra client prices when every priced line shares one currency. */
  totalLabel: string | null;
  /** True when priced lines use more than one currency. */
  mixedCurrency: boolean;
};

/** Our side of one room. Never shown to a client. */
export type SavedQuoteTeamRoom = {
  rateRef: string;
  room: string;
  hotel: string;
  cost: number;
  currency: string;
  costLabel: string;
  markupLabel: string;
  sellLabel: string;
  ratePlan: string | null;
  sourceLabel: string;
  checkLabel: string;
  /** Today's checked cost, when the last live check differed from the quote. */
  checkedCostLabel: string | null;
  /** A live GDS rate. Contracted and pasted rates are false. */
  liveRate: boolean;
  /** A live rate that was not price-checked recently enough to send. */
  priceCheckNeeded: boolean;
  /** Last live check, when it found a different cost than the quote. */
  checkedCost: number | null;
  checkedCurrency: string | null;
};

export type SavedQuoteModel = SavedQuoteContentModel & {
  version: number;
  savedLabel: string;
  sentLabel: string;
  /** The trip changed after this version was saved. It needs new prices before it goes out. */
  outOfDate: boolean;
  sent: boolean;
  /** In the same order as the quote's rooms. */
  team: SavedQuoteTeamRoom[];
  /** Live bookings by rate_ref. */
  booked: Record<string, { bookingId: string; reference: string | null }>;
  /** Earlier versions, newest first. Client side only. */
  earlier: Array<
    SavedQuoteContentModel & {
      version: number;
      savedLabel: string;
      sentLabel: string;
      sent: boolean;
    }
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

/** Quote total only when every room and extra is priced in the same currency. */
function quoteTotalLabel(quote: SavedQuote): string | null {
  const lines: Array<{ amount: number; currency: string }> = [];
  for (const hotel of quote.hotels) {
    for (const room of hotel.rooms) {
      if (!Number.isFinite(room.client_price) || !room.currency.trim()) return null;
      lines.push({ amount: room.client_price, currency: room.currency.trim().toUpperCase() });
    }
  }
  for (const extra of quote.extras) {
    if (extra.client_price == null || !extra.currency?.trim()) return null;
    if (!Number.isFinite(extra.client_price)) return null;
    lines.push({
      amount: extra.client_price,
      currency: extra.currency.trim().toUpperCase(),
    });
  }
  if (lines.length === 0) return null;
  const currency = lines[0]!.currency;
  if (lines.some((line) => line.currency !== currency)) return null;
  return money(
    lines.reduce((sum, line) => sum + line.amount, 0),
    currency,
  );
}

function quoteHasMixedCurrency(quote: SavedQuote): boolean {
  const currencies = new Set<string>();
  for (const hotel of quote.hotels) {
    for (const room of hotel.rooms) {
      if (room.currency.trim()) currencies.add(room.currency.trim().toUpperCase());
    }
  }
  for (const extra of quote.extras) {
    if (extra.client_price != null && extra.currency?.trim()) {
      currencies.add(extra.currency.trim().toUpperCase());
    }
  }
  return currencies.size > 1;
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
          { label: SAVED_QUOTE_PAYMENT_TERM, lines: room.payment ? [room.payment] : [] },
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
    totalLabel: quoteTotalLabel(quote),
    mixedCurrency: quoteHasMixedCurrency(quote),
  };
}

/** The saved quote for the trip page, with earlier versions. Null when none was saved. */
export async function getSavedQuoteModel(
  tripId: string,
  status: string,
): Promise<SavedQuoteModel | null> {
  const latest = await findLatestTripQuote(tripId);
  if (!latest) return null;
  const [versions, bookings, facts, tickets] = await Promise.all([
    listTripQuoteContents(tripId),
    listQuoteBookings(tripId),
    loadQuoteTripFacts(tripId),
    findRatePriceChecksForQuote(latest.rates.map((rate) => rate.rate_ref)),
  ]);
  const ticketByRef = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  return {
    ...savedQuoteContent(latest.quote),
    version: latest.version,
    savedLabel: stamp(latest.created_at),
    sentLabel: latest.sent_at ? `Sent ${stamp(latest.sent_at)}` : "Not marked as sent",
    outOfDate: isQuoteOutOfDate(latest.quote, {
      status,
      stays: facts.stays,
      travellers: facts.travellers,
    }),
    sent: Boolean(latest.sent_at),
    team: savedQuoteView(latest).advisor_only.rooms.map((room, index) => {
      const rate = latest.rates[index];
      const ticket = rate ? ticketByRef.get(rate.rate_ref) : undefined;
      const checkedCost =
        ticket?.cost_today != null && Number.isFinite(Number(ticket.cost_today))
          ? Number(ticket.cost_today)
          : null;
      const checkedCurrency = ticket?.currency?.trim() || null;
      const costChanged =
        checkedCost != null &&
        (checkedCost !== room.cost ||
          (checkedCurrency != null && checkedCurrency !== room.cost_currency));
      return {
        rateRef: room.rate_ref,
        room: room.room,
        hotel: room.hotel,
        cost: room.cost,
        currency: room.cost_currency,
        costLabel: money(room.cost, room.cost_currency),
        markupLabel: room.markup_percent == null ? "Own price" : `${room.markup_percent}%`,
        sellLabel: money(room.client_price, room.client_currency),
        ratePlan: room.rate_plan,
        sourceLabel: rateSourceLabel(rate?.rate_source_code),
        checkLabel: room.price_checked_at
          ? `Price checked ${stamp(room.price_checked_at)}`
          : room.price_check_needed
            ? "Price not checked live"
            : "No live check for this rate",
        checkedCostLabel:
          costChanged && checkedCost != null
            ? money(checkedCost, checkedCurrency ?? room.cost_currency)
            : null,
        liveRate:
          rate?.rate_source_code === "gds_public" ||
          rate?.rate_source_code === "gds_negotiated",
        priceCheckNeeded: room.price_check_needed,
        checkedCost: costChanged ? checkedCost : null,
        checkedCurrency: costChanged ? checkedCurrency : null,
      };
    }),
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
        sent: Boolean(row.sent_at),
      })),
  };
}

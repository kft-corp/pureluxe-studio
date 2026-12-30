import {
  findTripById,
  listPricedAccommodationLineItems,
  listQuoteBookings,
  updateTrip,
  type QuoteBooking,
} from "@pureluxe/db";

import { buildTripDetail } from "../trip/trip-detail";

function money(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function asNumber(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) ? amount : null;
}

/** The booking's own client price, or the quoted one when the client pays in another currency. */
function bookedClientPrice(booking: QuoteBooking): { sell_amount: number | null; currency: string | null } {
  if (booking.sell_amount != null) {
    return { sell_amount: booking.sell_amount, currency: booking.currency };
  }
  const { client_price: price, client_currency: currency } = booking.service_details;
  return {
    sell_amount: typeof price === "number" ? price : null,
    currency: typeof currency === "string" ? currency : null,
  };
}

/**
 * Hotel net is the sum of selected stay costs in one currency.
 * Margin is the client price minus that net, and minus tax only when every
 * priced stay stored a tax percent. Mixed currencies stay empty.
 *
 * Kept free of rate-search / AI imports so Bookings can call it from the client
 * bundle boundary without pulling Node-only modules.
 */
export async function syncTripCommercials(tripId: string): Promise<void> {
  const [trip, rows, booked] = await Promise.all([
    findTripById(tripId),
    listPricedAccommodationLineItems(tripId),
    listQuoteBookings(tripId),
  ]);
  if (!trip) return;

  // What was booked from the saved quote replaces a room chosen in Trip Builder.
  const bookedStays = new Set(booked.map((row) => row.trip_leg_id));
  const priced = [
    ...rows.filter((row) => row.selected && !bookedStays.has(row.leg_id)),
    ...booked.map((row) => ({
      cost_internal: row.cost_amount,
      currency: row.currency,
      tax_percentage: null,
    })),
  ]
    .map((row) => {
      const cost = asNumber(row.cost_internal);
      if (cost == null) return null;
      const tax = asNumber(row.tax_percentage);
      return {
        cost,
        currency: row.currency?.trim().toUpperCase() ?? "",
        tax,
      };
    })
    .filter((row): row is { cost: number; currency: string; tax: number | null } => row != null);

  let costTotal: number | null = null;
  let margin: number | null = null;

  const currencies = new Set(priced.map((row) => row.currency));
  if (priced.length > 0 && currencies.size === 1) {
    const net = priced.reduce((sum, row) => sum + row.cost, 0);
    costTotal = money(net);
    const sell = asNumber(trip.sell_total);
    const sellCurrency = trip.sell_currency?.trim().toUpperCase() ?? "";
    const netCurrency = priced[0]?.currency ?? "";
    const sameCurrency = !sellCurrency || !netCurrency || sellCurrency === netCurrency;
    if (sell != null && sameCurrency) {
      const taxReady = priced.every((row) => row.tax != null);
      const tax = taxReady
        ? priced.reduce((sum, row) => sum + (row.cost * (row.tax ?? 0)) / 100, 0)
        : 0;
      margin = money(sell - net - tax);
    }
  }

  await updateTrip(tripId, {
    cost_total_internal: costTotal,
    margin_internal: margin,
  });
}

/**
 * The client price is what the quote offered for the chosen or booked rooms.
 * Written only when every stay has one with a client price in one currency,
 * so a half-chosen trip never shows a partial total.
 */
export async function syncClientPriceFromChoices(tripId: string): Promise<void> {
  const trip = await findTripById(tripId);
  if (!trip) return;
  const [detail, booked] = await Promise.all([buildTripDetail(trip), listQuoteBookings(tripId)]);
  if (detail.stays.length === 0 && booked.length === 0) return;

  const bookedStays = new Set(booked.map((row) => row.trip_leg_id));
  const chosen = [
    ...booked.map(bookedClientPrice),
    ...detail.stays
      .filter((stay) => !bookedStays.has(stay.leg_id))
      .map(
        (stay) =>
          detail.rates.candidates.find((rate) => rate.selected && rate.leg_id === stay.leg_id) ??
          null,
      ),
  ];
  const priced: { amount: number; currency: string }[] = [];
  for (const row of chosen) {
    const amount = asNumber(row?.sell_amount);
    if (!row || amount == null) return;
    priced.push({ amount, currency: row.currency?.trim().toUpperCase() ?? "" });
  }
  const currencies = new Set(priced.map((row) => row.currency));
  if (currencies.size !== 1) return;

  const total = money(priced.reduce((sum, row) => sum + row.amount, 0));
  const currency = priced[0]?.currency || null;
  const current = asNumber(trip.sell_total);
  const currentCurrency = trip.sell_currency?.trim().toUpperCase() || null;
  if (current === total && currentCurrency === currency) return;
  await updateTrip(tripId, { sell_total: total, sell_currency: currency });
}

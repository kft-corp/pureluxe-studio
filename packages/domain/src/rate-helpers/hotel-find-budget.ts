/**
 * Stored contract from-price attach and budget filter for hotel_find.
 * Compare only when the from-price currency matches the budget currency.
 * Never convert. Room quotes stay on rates_search.
 */
import { listPropertyPriceBands } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import { startingPriceFromBands } from "../access/hotel-get-detail";

import type { FindHotelsInput, FoundHotel } from "./find-hotels-types";

export type HotelFindBudget = {
  minNightly: number | null;
  maxNightly: number | null;
  currency: string;
  nights: number | null;
};

export type HotelFindBudgetParse =
  | { ok: true; budget: HotelFindBudget | null }
  | { ok: false; note: string };

const ISO_CURRENCY = /^[A-Za-z]{3}$/;

function positiveAmount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

function stayNights(
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
): number | null {
  const start = checkIn?.trim() ?? "";
  const end = checkOut?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return null;
  }
  if (!(start < end)) return null;
  const nights = Math.round(
    (Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) /
      86_400_000,
  );
  return nights > 0 ? nights : null;
}

function nightlyFromStay(amount: number, nights: number): number {
  return amount / nights;
}

/** Read a hard budget from hotel_find input. Null budget means no filter. */
export function parseHotelFindBudget(input: FindHotelsInput): HotelFindBudgetParse {
  const maxNightly = positiveAmount(input.maxNightly);
  const minNightly = positiveAmount(input.minNightly);
  const maxStay = positiveAmount(input.maxStay);
  const minStay = positiveAmount(input.minStay);
  const asked =
    input.maxNightly != null ||
    input.minNightly != null ||
    input.maxStay != null ||
    input.minStay != null;
  if (!asked) return { ok: true, budget: null };

  if (
    (input.maxNightly != null && maxNightly == null) ||
    (input.minNightly != null && minNightly == null) ||
    (input.maxStay != null && maxStay == null) ||
    (input.minStay != null && minStay == null)
  ) {
    return { ok: false, note: hotelMessages.note.hotelFindInvalidBudget };
  }

  const currency = input.budgetCurrency?.trim().toUpperCase() ?? "";
  if (!ISO_CURRENCY.test(currency)) {
    return { ok: false, note: hotelMessages.note.hotelFindNeedBudgetCurrency };
  }

  const nights = stayNights(input.checkIn, input.checkOut);
  if ((maxStay != null || minStay != null) && nights == null) {
    return { ok: false, note: hotelMessages.note.hotelFindNeedStayDates };
  }

  const maxFromStay =
    maxStay != null && nights != null ? nightlyFromStay(maxStay, nights) : null;
  const minFromStay =
    minStay != null && nights != null ? nightlyFromStay(minStay, nights) : null;
  const resolvedMin = minNightly ?? minFromStay;
  const resolvedMax = maxNightly ?? maxFromStay;
  if (
    resolvedMin != null &&
    resolvedMax != null &&
    resolvedMin > resolvedMax
  ) {
    return { ok: false, note: hotelMessages.note.hotelFindInvalidBudget };
  }

  return {
    ok: true,
    budget: {
      minNightly: resolvedMin,
      maxNightly: resolvedMax,
      currency,
      nights,
    },
  };
}

export function emptyHotelFindStartingPrice(): Pick<
  FoundHotel,
  | "starting_price"
  | "starting_currency"
  | "starting_price_note"
  | "starting_price_source"
> {
  return {
    starting_price: null,
    starting_currency: null,
    starting_price_note: null,
    starting_price_source: null,
  };
}

/**
 * Attach stored contract from-prices in one band query.
 * Non-contracted hotels stay empty here so live from-price can fill them later.
 */
export async function attachHotelFindStartingPrices(
  hotels: FoundHotel[],
  preferredCurrency?: string | null,
): Promise<FoundHotel[]> {
  if (hotels.length === 0) return hotels;
  const propertyIds = hotels
    .filter((hotel) => hotel.contracted)
    .map((hotel) => hotel.property_id?.trim() ?? "")
    .filter(Boolean);
  let bands: Awaited<ReturnType<typeof listPropertyPriceBands>> = [];
  if (propertyIds.length > 0) {
    try {
      bands = await listPropertyPriceBands(propertyIds);
    } catch {
      bands = [];
    }
  }
  const currency = preferredCurrency?.trim().toUpperCase() ?? "";
  const scoped =
    currency.length === 3
      ? bands.filter(
          (band) => band.currency.trim().toUpperCase() === currency,
        )
      : bands;
  return hotels.map((hotel) => {
    if (!hotel.contracted) return { ...hotel, ...emptyHotelFindStartingPrice() };
    const propertyId = hotel.property_id?.trim() ?? "";
    if (!propertyId) return { ...hotel, ...emptyHotelFindStartingPrice() };
    const starting =
      startingPriceFromBands(scoped, propertyId, null) ??
      (currency.length === 3
        ? null
        : startingPriceFromBands(bands, propertyId, null));
    if (!starting) return { ...hotel, ...emptyHotelFindStartingPrice() };
    const amountText = Number.isInteger(starting.amount)
      ? String(starting.amount)
      : starting.amount.toFixed(2);
    return {
      ...hotel,
      starting_price: starting.amount,
      starting_currency: starting.currency,
      starting_price_note: hotelMessages.note.hotelFindContractedFromPrice(
        amountText,
        starting.currency,
      ),
      starting_price_source: "contracted" as const,
    };
  });
}

function comparableNightly(
  hotel: FoundHotel,
  currency: string,
): number | null {
  const amount = hotel.starting_price;
  const stored = hotel.starting_currency?.trim().toUpperCase() ?? "";
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  if (stored !== currency) return null;
  return amount;
}

function inBudget(amount: number, budget: HotelFindBudget): boolean {
  if (budget.minNightly != null && amount < budget.minNightly) return false;
  if (budget.maxNightly != null && amount > budget.maxNightly) return false;
  return true;
}

/** First live or stored from-price currency on this shortlist. */
export function shortlistFromPriceCurrency(hotels: FoundHotel[]): string | null {
  for (const hotel of hotels) {
    const currency = hotel.starting_currency?.trim().toUpperCase() ?? "";
    if (currency.length === 3 && hotel.starting_price != null) return currency;
  }
  return null;
}

/**
 * Hard budget shortlist. Hotels with no matching-currency from-price
 * leave the main list and are named in unconfirmed.
 * If every from-price is in another currency, keep the priced hotels
 * so the advisor still sees the from-price. Never convert.
 */
export function filterHotelsByBudget(
  hotels: FoundHotel[],
  budget: HotelFindBudget,
): { hotels: FoundHotel[]; unconfirmed: string[]; currencyMismatch: string | null } {
  const hasBudgetCurrencyPrice = hotels.some(
    (hotel) => comparableNightly(hotel, budget.currency) != null,
  );
  const fromCurrency = shortlistFromPriceCurrency(hotels);
  if (!hasBudgetCurrencyPrice && fromCurrency && fromCurrency !== budget.currency) {
    return {
      hotels: hotels.filter(
        (hotel) => hotel.starting_price != null && hotel.starting_currency,
      ),
      unconfirmed: hotels
        .filter((hotel) => hotel.starting_price == null || !hotel.starting_currency)
        .map((hotel) => hotel.name),
      currencyMismatch: fromCurrency,
    };
  }

  const kept: FoundHotel[] = [];
  const unconfirmed: string[] = [];
  const seen = new Set<string>();
  for (const hotel of hotels) {
    const amount = comparableNightly(hotel, budget.currency);
    if (amount == null) {
      const key = hotel.name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        unconfirmed.push(hotel.name);
      }
      continue;
    }
    if (inBudget(amount, budget)) kept.push(hotel);
  }
  return { hotels: kept, unconfirmed, currencyMismatch: null };
}

export function hotelFindBudgetNote(
  unconfirmed: string[],
  empty: boolean,
): string | null {
  const missing =
    unconfirmed.length > 0
      ? hotelMessages.note.hotelFindFromPriceUnconfirmed(unconfirmed.join(", "))
      : null;
  if (empty) {
    return [hotelMessages.note.hotelFindBudgetEmpty, missing]
      .filter(Boolean)
      .join(" ");
  }
  return missing;
}

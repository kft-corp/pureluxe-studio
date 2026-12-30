/**
 * hotel_find from-price.
 * Contracted hotels use stored contract bands only.
 * Non-contracted hotels may take one light GetHotelAvail lowest nightly.
 * Never returns rooms, rate_ref, meal, or cancel tables.
 * Hotel suggestions stay the priority: a slow from-price shop times out
 * and the shortlist still returns.
 */
import { findCurrencyForDestination, listPropertiesWithoutLiveRates } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";
import {
  defaultDiscoverStayDates,
  getSabreConfig,
  isSabreConfigured,
  isListedHotel,
  mapHotelRatesToQuotes,
  searchHotelRatesByCode,
} from "@pureluxe/rates";

import { roundMoney } from "./price-math";
import {
  attachHotelFindStartingPrices,
  emptyHotelFindStartingPrice,
} from "./hotel-find-budget";
import type {
  FindHotelsInput,
  FoundHotel,
  HotelFindFromPriceBasis,
} from "./find-hotels-types";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_ADULTS = 2;
const DEFAULT_CHILDREN = 0;
const DEFAULT_ROOMS = 1;
/** One GetHotelAvail batch. Keeps hotel_find from becoming a rate shop. */
const LIVE_FROM_PRICE_CAP = 10;
/** From-price must not hold the shortlist on a slow Sabre shop. */
const LIVE_FROM_PRICE_TIMEOUT_MS = 8_000;

export type HotelFindFromPriceAttach = {
  hotels: FoundHotel[];
  basis: HotelFindFromPriceBasis;
  note: string | null;
  timedOut: boolean;
  liveFailed: boolean;
};

function isoDate(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return ISO_DATE.test(trimmed) ? trimmed : null;
}

function stayNights(checkIn: string, checkOut: string): number | null {
  if (!(checkIn < checkOut)) return null;
  const nights = Math.round(
    (Date.parse(`${checkOut}T12:00:00Z`) - Date.parse(`${checkIn}T12:00:00Z`)) /
      86_400_000,
  );
  return nights > 0 ? nights : null;
}

function positiveCount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

function validAges(ages: number[] | null | undefined): number[] {
  return (ages ?? []).filter(
    (age) => Number.isFinite(age) && age >= 0 && age <= 17,
  );
}

function amountText(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

function hotelCode(hotel: FoundHotel): string | null {
  const code = hotel.sabre_hotel_code?.trim() ?? "";
  return code ? code : null;
}

function codeKey(code: string): string {
  return code.trim().toLowerCase().replace(/^0+/, "") || code.trim().toLowerCase();
}

function isTimeoutError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /abort|timeout/i.test(message);
}

/**
 * Resolve the stay and party used for hotel_find from-prices.
 * Passed client party and stay dates win. Missing dates or party use defaults.
 * Never invents child ages.
 */
export function resolveHotelFindFromPriceBasis(
  input: FindHotelsInput,
): HotelFindFromPriceBasis {
  const passedIn = isoDate(input.checkIn);
  const passedOut = isoDate(input.checkOut);
  const passedNights =
    passedIn && passedOut ? stayNights(passedIn, passedOut) : null;
  const datesDefaulted = passedNights == null;
  const dates = datesDefaulted
    ? defaultDiscoverStayDates()
    : { checkIn: passedIn as string, checkOut: passedOut as string };
  const nights = stayNights(dates.checkIn, dates.checkOut) ?? 2;

  const statedAdults = positiveCount(input.adults);
  const statedChildren = positiveCount(input.children);
  const partyDefaulted = statedAdults == null && statedChildren == null;
  const adults =
    statedAdults != null && statedAdults > 0 ? statedAdults : DEFAULT_ADULTS;
  const children = statedChildren ?? DEFAULT_CHILDREN;
  const ages = validAges(input.childAges).slice(0, children);
  const childAgesMissing = children > 0 && ages.length < children;
  const statedRooms = positiveCount(input.rooms);
  const rooms =
    statedRooms != null && statedRooms >= 1 ? Math.min(statedRooms, 7) : DEFAULT_ROOMS;

  return {
    check_in: dates.checkIn,
    check_out: dates.checkOut,
    nights,
    adults,
    children,
    child_ages: ages,
    rooms,
    dates_defaulted: datesDefaulted,
    party_defaulted: partyDefaulted,
    child_ages_missing: childAgesMissing,
    from_price_timed_out: false,
  };
}

function quoteNightly(
  quote: {
    cost_internal?: number | null;
    currency?: string | null;
    raw?: Record<string, unknown> | null;
  },
  nights: number,
): { amount: number; currency: string } | null {
  const currency = quote.currency?.trim().toUpperCase() ?? "";
  if (currency.length !== 3) return null;
  const stored = quote.raw?.average_nightly_rate;
  if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) {
    return { amount: roundMoney(stored), currency };
  }
  const cost = quote.cost_internal;
  if (
    typeof cost !== "number" ||
    !Number.isFinite(cost) ||
    cost <= 0 ||
    nights <= 0
  ) {
    return null;
  }
  return { amount: roundMoney(cost / nights), currency };
}

function quoteHotelCode(quote: { raw?: Record<string, unknown> | null }): string | null {
  const code = quote.raw?.sabre_hotel_code;
  if (typeof code === "number" && Number.isFinite(code)) return String(code);
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  return trimmed ? trimmed : null;
}

async function shopLowestNightly(input: {
  codes: string[];
  basis: HotelFindFromPriceBasis;
  currency: string;
}): Promise<{
  lowest: Map<string, { amount: number; currency: string }>;
  timedOut: boolean;
  failed: boolean;
}> {
  const lowest = new Map<string, { amount: number; currency: string }>();
  if (input.codes.length === 0) {
    return { lowest, timedOut: false, failed: false };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const sabre = getSabreConfig();
    const shop = searchHotelRatesByCode({
      hotelCodes: input.codes,
      checkIn: input.basis.check_in,
      checkOut: input.basis.check_out,
      adults: input.basis.adults,
      children: input.basis.children,
      childAges: input.basis.child_ages,
      rooms: input.basis.rooms,
      currency: input.currency,
      pageSize: input.codes.length,
      bestOnly: "1",
      config: sabre
        ? {
            ...sabre,
            timeoutMs: Math.min(sabre.timeoutMs, LIVE_FROM_PRICE_TIMEOUT_MS),
          }
        : undefined,
    });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("from-price timeout"));
      }, LIVE_FROM_PRICE_TIMEOUT_MS);
    });
    const response = await Promise.race([shop, timeout]);
    const quotes = mapHotelRatesToQuotes({
      response,
      source: "gds_public",
      checkIn: input.basis.check_in,
      checkOut: input.basis.check_out,
      currency: input.currency,
    });
    for (const quote of quotes) {
      const code = quoteHotelCode(quote);
      const nightly = quoteNightly(quote, input.basis.nights);
      if (!code || !nightly) continue;
      const key = codeKey(code);
      const current = lowest.get(key);
      if (!current || nightly.amount < current.amount) {
        lowest.set(key, nightly);
      }
    }
    return { lowest, timedOut: false, failed: false };
  } catch (error) {
    return {
      lowest,
      timedOut: isTimeoutError(error),
      failed: true,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function liveFromPriceNote(amount: number, currency: string): string {
  return hotelMessages.note.hotelFindLiveFromPrice(amountText(amount), currency);
}

/** Same currency rule as rates_search: destination / hotel local, not a silent USD default. */
async function hotelFindShopCurrency(
  input: FindHotelsInput,
  hotels: FoundHotel[],
  preferredCurrency: string | null,
): Promise<string> {
  const destination =
    input.destination?.trim() ||
    hotels.find((hotel) => hotel.city?.trim())?.city?.trim() ||
    hotels.find((hotel) => hotel.destination?.trim())?.destination?.trim() ||
    "";
  if (destination) {
    try {
      const local = await findCurrencyForDestination(destination);
      if (local) return local;
    } catch {
      // Keep the from-price shop going if destination currency is unset.
    }
  }
  return preferredCurrency || "USD";
}

function applyLiveFromPrices(
  hotels: FoundHotel[],
  lowest: Map<string, { amount: number; currency: string }>,
): FoundHotel[] {
  return hotels.map((hotel) => {
    if (hotel.contracted) return hotel;
    const code = hotelCode(hotel);
    const nightly = code ? lowest.get(codeKey(code)) : undefined;
    if (!nightly) return { ...hotel, ...emptyHotelFindStartingPrice() };
    return {
      ...hotel,
      starting_price: nightly.amount,
      starting_currency: nightly.currency,
      starting_price_note: liveFromPriceNote(nightly.amount, nightly.currency),
      starting_price_source: "sabre" as const,
    };
  });
}

/**
 * Attach from-prices for a capped hotel list.
 * Coverage probes skip the live Sabre shop.
 * Missing dates or party still shop Sabre with defaults.
 */
export async function attachHotelFindFromPrices(
  hotels: FoundHotel[],
  input: FindHotelsInput,
  options?: {
    live?: boolean;
    preferredCurrency?: string | null;
  },
): Promise<HotelFindFromPriceAttach> {
  const basis = resolveHotelFindFromPriceBasis(input);
  const preferredCurrency =
    options?.preferredCurrency?.trim().toUpperCase() || null;
  const shopCurrency = await hotelFindShopCurrency(input, hotels, preferredCurrency);
  const contracted = await attachHotelFindStartingPrices(hotels, shopCurrency);
  const live =
    options?.live !== false &&
    input.skipOpenGds !== true &&
    isSabreConfigured();

  let priced = contracted;
  let timedOut = false;
  let liveFailed = false;
  if (live && !basis.child_ages_missing) {
    const codes: string[] = [];
    const seen = new Set<string>();
    const withoutLiveRates = await listPropertiesWithoutLiveRates();
    for (const hotel of contracted) {
      if (hotel.contracted) continue;
      if (isListedHotel({ propertyId: hotel.property_id, name: hotel.name }, withoutLiveRates)) {
        continue;
      }
      const code = hotelCode(hotel);
      if (!code) continue;
      const key = codeKey(code);
      if (seen.has(key)) continue;
      if (codes.length >= LIVE_FROM_PRICE_CAP) continue;
      seen.add(key);
      codes.push(code);
    }
    if (codes.length > 0) {
      const shopped = await shopLowestNightly({ codes, basis, currency: shopCurrency });
      timedOut = shopped.timedOut;
      liveFailed = shopped.failed;
      priced = applyLiveFromPrices(contracted, shopped.lowest);
    } else {
      priced = contracted.map((hotel) =>
        hotel.contracted ? hotel : { ...hotel, ...emptyHotelFindStartingPrice() },
      );
    }
  } else {
    priced = contracted.map((hotel) =>
      hotel.contracted ? hotel : { ...hotel, ...emptyHotelFindStartingPrice() },
    );
  }

  const anyFromPrice = priced.some(
    (hotel) => hotel.starting_price != null && hotel.starting_price_note,
  );
  const notes = [
    anyFromPrice ? hotelMessages.note.hotelFindFromPriceGuide : null,
    basis.child_ages_missing ? hotelMessages.note.hotelFindChildAgesNeeded : null,
  ].filter(Boolean);

  return {
    hotels: priced,
    basis: { ...basis, from_price_timed_out: timedOut },
    note: notes.join(" ") || null,
    timedOut,
    liveFailed,
  };
}

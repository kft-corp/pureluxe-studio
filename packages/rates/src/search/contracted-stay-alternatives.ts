import {
  listActiveContractedRatesForProperty,
  stayNightCount,
  type PropertyContractedRate,
} from "@pureluxe/db";

import { searchOfflineContracted } from "../adapters/offline-contracted";
import { listPricableRoomCategories } from "../pricing";
import {
  coversNight,
  overlapsStay,
  previousCalendarDay,
  stayNights,
} from "../pricing/dates";
import type { SearchRatesRequest } from "../types";

export type ContractedStayMissKind = "dates" | "nights";

export type ContractedStayMiss = {
  kind: ContractedStayMissKind;
  stay_nights: number;
  min_nights: number;
};

export type ContractedStayAlternative = {
  check_in: string;
  check_out: string;
  nights: number;
  from_cost: number | null;
  currency: string | null;
};

const MAX_SUGGESTIONS = 2;
const MAX_CANDIDATE_WINDOWS = 6;
/** Second window only when its check-in is this close to the asked stay. */
const NEAR_SECOND_WINDOW_DAYS = 21;

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function dayMs(iso: string): number {
  return Date.parse(`${iso}T12:00:00Z`);
}

function checkInDistanceDays(askedCheckIn: string, checkIn: string): number {
  return Math.abs(dayMs(checkIn) - dayMs(askedCheckIn)) / 86_400_000;
}

function windowNights(checkIn: string, checkOut: string): number {
  return Math.round((dayMs(checkOut) - dayMs(checkIn)) / 86_400_000);
}

function requiredStayNights(rate: PropertyContractedRate): number {
  const minNights =
    rate.min_nights != null && rate.min_nights > 0 ? rate.min_nights : 1;
  if (rate.cost_unit === "package" || rate.rate_basis === "package") {
    const packageNights =
      rate.package_nights != null && rate.package_nights > 0
        ? rate.package_nights
        : minNights;
    return Math.max(minNights, packageNights);
  }
  return minNights;
}

function hotelMinNights(rates: PropertyContractedRate[]): number {
  if (rates.length === 0) return 1;
  return Math.min(...rates.map(requiredStayNights));
}

function overlappingRates(
  rates: PropertyContractedRate[],
  checkIn: string,
  checkOut: string,
): PropertyContractedRate[] {
  const lastNight = previousCalendarDay(checkOut);
  return rates.filter((row) =>
    overlapsStay(row.valid_from, row.valid_to, checkIn, lastNight),
  );
}

function windowIsPricable(
  rates: PropertyContractedRate[],
  checkIn: string,
  checkOut: string,
): boolean {
  const covering = overlappingRates(rates, checkIn, checkOut);
  if (covering.length === 0) return false;
  return listPricableRoomCategories(covering, checkIn, checkOut).length > 0;
}

function isFutureCheckIn(checkIn: string): boolean {
  return checkIn >= utcToday();
}

/**
 * Why a contracted hotel cannot price the asked stay.
 * Occupancy misses are not a dates/nights miss.
 */
export async function inspectContractedStayMiss(input: {
  propertyId: string;
  checkIn: string;
  checkOut: string;
}): Promise<ContractedStayMiss | null> {
  const propertyId = input.propertyId.trim();
  if (!propertyId) return null;

  const rates = await listActiveContractedRatesForProperty(propertyId);
  if (rates.length === 0) return null;

  const stayNightsCount = stayNightCount(input.checkIn, input.checkOut);
  if (stayNightsCount <= 0) return null;

  const covering = overlappingRates(rates, input.checkIn, input.checkOut);
  const minNights = hotelMinNights(covering.length > 0 ? covering : rates);
  const askedNights = stayNights(input.checkIn, input.checkOut);
  const everyNightCovered =
    askedNights.length > 0 &&
    askedNights.every((night) =>
      rates.some((rate) => coversNight(rate.valid_from, rate.valid_to, night)),
    );

  if (covering.length === 0 || !everyNightCovered) {
    return {
      kind: "dates",
      stay_nights: stayNightsCount,
      min_nights: minNights,
    };
  }

  if (!windowIsPricable(rates, input.checkIn, input.checkOut)) {
    return {
      kind: "nights",
      stay_nights: stayNightsCount,
      min_nights: minNights,
    };
  }

  return null;
}

function candidateWindows(input: {
  miss: ContractedStayMiss;
  rates: PropertyContractedRate[];
  checkIn: string;
  checkOut: string;
}): Array<{ check_in: string; check_out: string }> {
  const askedKey = `${input.checkIn}|${input.checkOut}`;
  const seen = new Set<string>();
  const windows: Array<{ check_in: string; check_out: string }> = [];

  const push = (checkIn: string, nights: number) => {
    if (nights < 1 || !isFutureCheckIn(checkIn)) return;
    const checkOut = addDays(checkIn, nights);
    const key = `${checkIn}|${checkOut}`;
    if (key === askedKey || seen.has(key)) return;
    if (!windowIsPricable(input.rates, checkIn, checkOut)) return;
    seen.add(key);
    windows.push({ check_in: checkIn, check_out: checkOut });
  };

  if (input.miss.kind === "nights") {
    push(input.checkIn, input.miss.min_nights);
    push(input.checkIn, input.miss.min_nights + 1);
    return windows;
  }

  const askedNights = input.miss.stay_nights;
  const bands = new Map<string, PropertyContractedRate[]>();
  for (const rate of input.rates) {
    const key = `${rate.valid_from ?? ""}|${rate.valid_to ?? ""}`;
    const group = bands.get(key) ?? [];
    group.push(rate);
    bands.set(key, group);
  }

  const ordered = [...bands.values()].sort((left, right) => {
    const leftFrom = left[0]?.valid_from ?? input.checkIn;
    const rightFrom = right[0]?.valid_from ?? input.checkIn;
    const asked = dayMs(input.checkIn);
    return Math.abs(dayMs(leftFrom) - asked) - Math.abs(dayMs(rightFrom) - asked);
  });

  for (const band of ordered) {
    const minNights = hotelMinNights(band);
    const nights = askedNights >= minNights ? askedNights : minNights;
    const validFrom = band[0]?.valid_from;
    const validTo = band[0]?.valid_to;

    if (
      validFrom &&
      input.checkIn >= validFrom &&
      (!validTo || previousCalendarDay(addDays(input.checkIn, nights)) <= validTo)
    ) {
      push(input.checkIn, nights);
    }
    if (validFrom) push(validFrom, nights);
    if (validTo) {
      const alignedOut = addDays(validTo, 1);
      push(addDays(alignedOut, -nights), nights);
    }
  }

  return windows.sort(
    (left, right) =>
      checkInDistanceDays(input.checkIn, left.check_in) -
      checkInDistanceDays(input.checkIn, right.check_in),
  );
}

async function priceContractWindow(
  request: SearchRatesRequest,
  window: { check_in: string; check_out: string },
  rates: PropertyContractedRate[],
): Promise<ContractedStayAlternative | null> {
  const covering = overlappingRates(rates, window.check_in, window.check_out);
  const result = await searchOfflineContracted({
    request: {
      ...request,
      check_in: window.check_in,
      check_out: window.check_out,
      compare_gds: false,
    },
    contracted_rates: covering,
  });
  if (result.status !== "ok" || result.quotes.length === 0) return null;

  const costs = result.quotes
    .map((quote) => quote.cost_internal)
    .filter((amount): amount is number => typeof amount === "number" && amount > 0);
  const currency =
    result.quotes.find((quote) => quote.currency?.trim())?.currency?.trim() ??
    null;

  return {
    check_in: window.check_in,
    check_out: window.check_out,
    nights: windowNights(window.check_in, window.check_out),
    from_cost: costs.length > 0 ? Math.min(...costs) : null,
    currency,
  };
}

/**
 * Priced contract windows near a dates/nights miss.
 * Contract math only — never shops Sabre for these alternatives.
 */
export async function suggestContractedStayAlternatives(input: {
  request: SearchRatesRequest;
  miss: ContractedStayMiss;
}): Promise<ContractedStayAlternative[]> {
  const propertyId = input.request.property_id?.trim();
  if (!propertyId) return [];

  const rates = await listActiveContractedRatesForProperty(propertyId);
  if (rates.length === 0) return [];

  const windows = candidateWindows({
    miss: input.miss,
    rates,
    checkIn: input.request.check_in,
    checkOut: input.request.check_out,
  }).slice(0, MAX_CANDIDATE_WINDOWS);

  const priced: ContractedStayAlternative[] = [];
  for (const window of windows) {
    if (priced.length >= MAX_SUGGESTIONS) break;
    const row = await priceContractWindow(input.request, window, rates);
    if (!row) continue;
    if (priced.length === 0) {
      priced.push(row);
      continue;
    }
    const nearAsked =
      input.miss.kind === "nights" ||
      checkInDistanceDays(input.request.check_in, row.check_in) <=
        NEAR_SECOND_WINDOW_DAYS;
    if (!nearAsked) break;
    priced.push(row);
  }
  return priced;
}

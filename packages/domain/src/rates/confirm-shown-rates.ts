import {
  combineOccupancyRooms,
  occupancyRoomsOf,
  priceCheckLooksLikeOneRoom,
  priceCheckSabreRate,
  textIndicatesBreakfastIncluded,
  type NormalizedRateOption,
  type OccupancyRoomRate,
  type SabrePriceCheckConfirmed,
  type SabrePriceCheckMapped,
} from "@pureluxe/rates";
import { rateMessages } from "@pureluxe/shared";

import { packTeamRateHotel } from "./mcp-rate-payload";
import { PRICE_CHECK_BATCH_SIZE, takePriceCheckBudget } from "./price-check-budget";
import {
  benefitLinesFromPriceCheck,
  filterLinesForConfirmedMeal,
} from "./rate-benefit-lines";
import type { HotelRateSearchOutcome } from "./search-rates-for-hotels";

type ConfirmShownRatesInput = {
  compact?: boolean;
  refundableOnly?: boolean;
  maxRooms?: number;
  rooms?: number;
};

function rawOf(option: NormalizedRateOption): Record<string, unknown> {
  return option.raw && typeof option.raw === "object" ? option.raw : {};
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normPlan(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

function samePlanName(
  shopped: string | null,
  confirmed: string | null,
): boolean {
  if (!shopped || !confirmed) return false;
  return normPlan(shopped) === normPlan(confirmed);
}

function isLiveGds(option: NormalizedRateOption): boolean {
  return (
    option.rate_source_code === "gds_public" ||
    option.rate_source_code === "gds_negotiated"
  );
}

function isRoomOnlyMeal(value: string | null | undefined): boolean {
  const text = (value ?? "").trim().replace(/\s+/g, " ");
  return !text || /^(ro|room only|room-only)$/i.test(text);
}

/** One board set for the host table. Unknown leftover text stays as returned. */
function canonicalKnownBoard(value: string | null | undefined): string | null {
  const text = (value ?? "").trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (/all[\s-]?inclus/i.test(text)) return "All inclusive";
  if (/full[\s-]?board/i.test(text)) return "Full board";
  if (/half[\s-]?board/i.test(text) || /modified\s+american/i.test(text)) {
    return "Half board";
  }
  if (isRoomOnlyMeal(text)) return "Room only";
  if (
    /breakfast/i.test(text) ||
    /^(bb|bnb)$/i.test(text.replace(/\s+/g, ""))
  ) {
    return "Breakfast";
  }
  return null;
}

function confirmedBreakfastHay(
  confirmed: SabrePriceCheckConfirmed,
  option: NormalizedRateOption,
): string {
  return [
    confirmed.meal_plan_description,
    confirmed.rate_plan_name,
    confirmed.rate_plan_description,
    confirmed.room_description,
    textValue(rawOf(option).rate_plan_name),
    option.board,
    ...confirmed.inclusions,
  ]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");
}

function confirmedBreakfastIncluded(
  confirmed: SabrePriceCheckConfirmed,
  option: NormalizedRateOption,
): boolean {
  if (textIndicatesBreakfastIncluded(confirmed.rate_plan_name)) return true;
  if (textIndicatesBreakfastIncluded(textValue(rawOf(option).rate_plan_name))) {
    return true;
  }
  if (textIndicatesBreakfastIncluded(confirmed.meal_plan_description)) return true;
  if (confirmed.inclusions.some((line) => textIndicatesBreakfastIncluded(line))) {
    return true;
  }
  if (textIndicatesBreakfastIncluded(confirmed.rate_plan_description)) return true;
  if (textIndicatesBreakfastIncluded(confirmed.room_description)) return true;
  return textIndicatesBreakfastIncluded(confirmedBreakfastHay(confirmed, option));
}

function partnerBreakfastText(confirmed: SabrePriceCheckConfirmed): boolean {
  const hay = [
    confirmed.meal_plan_description,
    confirmed.rate_plan_name,
    confirmed.rate_plan_description,
    confirmed.room_description,
    ...confirmed.inclusions,
  ]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");
  return textIndicatesBreakfastIncluded(hay);
}

function boardFromConfirmed(
  confirmed: SabrePriceCheckConfirmed,
  option: NormalizedRateOption,
): string | null {
  const meals = confirmed.meals_included;
  const meal = confirmed.meal_plan_description?.trim() || "";
  const publicRate = option.rate_source_code === "gds_public";
  const fromMeal = canonicalKnownBoard(meal);
  const breakfastInText = confirmedBreakfastIncluded(confirmed, option);

  if (meals?.breakfast === true && meals.lunch === true && meals.dinner === true) {
    return "Full board";
  }
  if (meals?.breakfast === true && meals.dinner === true) return "Half board";
  if (
    fromMeal === "All inclusive" ||
    fromMeal === "Full board" ||
    fromMeal === "Half board"
  ) {
    return fromMeal;
  }

  if (meals?.breakfast === true || fromMeal === "Breakfast") return "Breakfast";
  // Plan name / INCL BKFST / Bed and Breakfast win over a Sabre RO meal flag.
  if (breakfastInText) return "Breakfast";
  if (option.rate_source_code === "gds_negotiated" && partnerBreakfastText(confirmed)) {
    return "Breakfast";
  }

  // Public room-only stays Room only when breakfast is not confirmed on the check.
  if (
    publicRate &&
    (meals?.breakfast === false ||
      fromMeal === "Room only" ||
      /^(ro|room only|room-only)$/i.test(meal))
  ) {
    return "Room only";
  }

  if (fromMeal) return fromMeal;
  if (meals?.breakfast === false && meals.lunch !== true && meals.dinner !== true) {
    return "Room only";
  }

  const fallback = canonicalKnownBoard(option.board) ?? option.board;
  if (
    publicRate &&
    fallback === "Breakfast" &&
    (!meal || isRoomOnlyMeal(meal))
  ) {
    return "Room only";
  }
  return fallback;
}

function boardFromShop(option: NormalizedRateOption): string | null {
  return canonicalKnownBoard(option.board) ?? option.board;
}

function appendRateNote(notes: string[], note: string): string[] {
  if (notes.some((row) => row === note)) return notes;
  return [...notes, note];
}

function rateHasFreeNight(
  nightly: Array<{ amount: number }>,
  texts: Array<string | null | undefined>,
): boolean {
  if (nightly.some((row) => row.amount === 0)) return true;
  return texts.some(
    (text) => Boolean(text && /\bfree night|complimentary night|night free\b/i.test(text)),
  );
}

function optionMatchKey(option: {
  room_name?: string | null;
  board?: string | null;
  cost_internal: number;
  rate_plan_name?: string | null;
  programme?: string | null;
}): string {
  return [
    (option.room_name ?? "").trim().toLowerCase(),
    (option.board ?? "").trim().toLowerCase(),
    String(option.cost_internal),
    (option.rate_plan_name ?? "").trim().toLowerCase(),
    (option.programme ?? "").trim().toLowerCase(),
  ].join("|");
}

function shownOptionIndexes(
  hotel: HotelRateSearchOutcome,
  input: ConfirmShownRatesInput,
): number[] {
  const packed = packTeamRateHotel({
    hotel: hotel.hotel,
    options: hotel.options,
    resultIds: hotel.result_ids,
    compact: input.compact !== false,
    refundableOnly: input.refundableOnly,
    maxRooms: input.maxRooms,
  });
  const used = new Set<number>();
  const indexes: number[] = [];
  for (const shown of packed.options) {
    const key = optionMatchKey({
      room_name: shown.room_type ?? shown.room_name,
      board: shown.board,
      cost_internal: shown.cost_internal,
      rate_plan_name: shown.rate_plan_name,
      programme: shown.programme,
    });
    const index = hotel.options.findIndex((option, optionIndex) => {
      if (used.has(optionIndex)) return false;
      const raw = rawOf(option);
      return (
        optionMatchKey({
          room_name: textValue(raw.room_type) ?? option.room_name,
          board: option.board,
          cost_internal: option.cost_internal,
          rate_plan_name: textValue(raw.rate_plan_name),
          programme: textValue(raw.programme),
        }) === key
      );
    });
    if (index < 0) continue;
    used.add(index);
    indexes.push(index);
  }
  return indexes;
}

function markPriceCheckUnconfirmed(
  option: NormalizedRateOption,
): NormalizedRateOption {
  const raw = { ...rawOf(option), price_checked: false };
  return { ...option, board: boardFromShop(option), raw };
}

export function applyConfirmedRate(
  option: NormalizedRateOption,
  check: SabrePriceCheckMapped,
  refundableOnly: boolean,
  /** The check ran on this rate's own key, so differently worded plan names are fine. */
  sameKey = false,
): NormalizedRateOption | null {
  const confirmed = check.confirmed;
  if (!check.ok || !confirmed) return markPriceCheckUnconfirmed(option);
  const shoppedPlan = textValue(rawOf(option).rate_plan_name);
  if (!sameKey && shoppedPlan && !samePlanName(shoppedPlan, confirmed.rate_plan_name)) {
    // Keep the shopped row. Do not copy facts from a different Sabre plan.
    return markPriceCheckUnconfirmed(option);
  }
  if (refundableOnly && confirmed.refundable === false) return null;

  const raw = { ...rawOf(option) };
  const board = boardFromConfirmed(confirmed, option);
  const inclusions = filterLinesForConfirmedMeal(
    confirmed.inclusions.length > 0 ? confirmed.inclusions : option.inclusions,
    board,
    confirmed.meals_included,
  );
  const benefits = benefitLinesFromPriceCheck({
    roomDescription: [confirmed.rate_plan_description, confirmed.room_description]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(" - "),
    inclusions,
    checkIn: option.check_in,
    checkOut: option.check_out,
    board,
    mealsIncluded: confirmed.meals_included,
  });
  const sameCurrency =
    Boolean(check.currency) &&
    check.currency!.trim().toUpperCase() === option.currency.trim().toUpperCase();
  const nightlySameCurrency =
    confirmed.nightly_rates.length > 0 &&
    confirmed.nightly_rates.every(
      (row) =>
        row.currency.trim().toUpperCase() === option.currency.trim().toUpperCase(),
    );
  const shopNotes = Array.isArray(raw.rate_notes)
    ? raw.rate_notes.filter((row): row is string => typeof row === "string")
    : [];
  let rateNotes =
    confirmed.rate_notes.length > 0 ? confirmed.rate_notes.slice() : shopNotes;
  const nightlyForFreeNight = nightlySameCurrency
    ? confirmed.nightly_rates
    : Array.isArray(raw.nightly_rates)
      ? (raw.nightly_rates as Array<{ amount: number }>)
      : [];
  if (
    rateHasFreeNight(nightlyForFreeNight, [
      confirmed.rate_plan_name,
      confirmed.rate_plan_description,
      confirmed.room_description,
      ...rateNotes,
    ])
  ) {
    rateNotes = appendRateNote(rateNotes, rateMessages.warn.freeNightOnRate);
  }

  raw.price_checked = true;
  raw.benefits = benefits;
  if (confirmed.room_description) raw.room_description = confirmed.room_description;
  if (confirmed.rate_plan_description) {
    raw.rate_plan_description = confirmed.rate_plan_description;
  }
  if (confirmed.meal_plan_description) {
    raw.meal_plan_description = confirmed.meal_plan_description;
  }
  if (confirmed.meals_included) raw.meals_included = confirmed.meals_included;
  if (confirmed.refundable != null) raw.refundable = confirmed.refundable;
  // The check can find a shopped "refundable" rate is not. Its old date goes too.
  if (confirmed.refundable === false) raw.cancel_deadline = null;
  if (confirmed.cancellation_deadline) {
    raw.cancel_deadline = confirmed.cancellation_deadline;
  }
  if (confirmed.cancel_penalty_nights != null) {
    raw.cancel_penalty_nights = confirmed.cancel_penalty_nights;
  }
  if (confirmed.cancel_penalty_amount != null) {
    raw.cancel_penalty_amount = confirmed.cancel_penalty_amount;
    if (confirmed.cancel_penalty_currency) {
      raw.cancel_penalty_currency = confirmed.cancel_penalty_currency;
    }
  }
  if (confirmed.guarantee_rule) raw.guarantee_rule = confirmed.guarantee_rule;
  if (confirmed.commission) {
    raw.commission = confirmed.commission;
    raw.commissionable =
      confirmed.commission.percent != null || confirmed.commission.amount != null;
  }
  if (nightlySameCurrency) raw.nightly_rates = confirmed.nightly_rates;
  if (sameCurrency) {
    if (confirmed.amount_before_tax != null) {
      raw.amount_before_tax = confirmed.amount_before_tax;
    }
    if (confirmed.amount_after_tax != null) {
      raw.amount_after_tax = confirmed.amount_after_tax;
    }
  }
  if (confirmed.tax_amount != null) {
    raw.tax_amount = confirmed.tax_amount;
    if (confirmed.tax_currency) raw.tax_currency = confirmed.tax_currency;
  }
  if (confirmed.fee_amount != null) {
    raw.fee_amount = confirmed.fee_amount;
    if (confirmed.fee_currency) raw.fee_currency = confirmed.fee_currency;
  }
  // Tax included vs extra follows the flag / notes, not a present tax amount.
  if (confirmed.tax_inclusive != null) raw.tax_inclusive = confirmed.tax_inclusive;
  if (confirmed.fees_inclusive != null) raw.fees_inclusive = confirmed.fees_inclusive;
  if (rateNotes.length > 0) raw.rate_notes = rateNotes;

  return {
    ...option,
    board,
    cost_internal:
      sameCurrency && check.costInternal != null
        ? check.costInternal
        : option.cost_internal,
    inclusions,
    cancellation_summary:
      confirmed.cancellation_policy ?? option.cancellation_summary,
    payment_summary: confirmed.guarantee_rule ?? option.payment_summary,
    raw,
  };
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function scaleConfirmedNumber(value: unknown, rooms: number): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? roundMoney(value * rooms)
    : null;
}

/** Keep the stay total for the requested rooms when the check priced one room. */
export function keepRequestedRoomStayTotal(
  shopped: NormalizedRateOption,
  confirmed: NormalizedRateOption,
  rooms: number,
): NormalizedRateOption {
  const shopRooms =
    typeof rawOf(shopped).rooms_shopped === "number"
      ? Number(rawOf(shopped).rooms_shopped)
      : rooms;
  if (
    !priceCheckLooksLikeOneRoom({
      shoppedTotal: shopped.cost_internal,
      checkedTotal: confirmed.cost_internal,
      rooms: shopRooms,
    })
  ) {
    return confirmed;
  }
  const raw = { ...rawOf(confirmed) };
  const taxAmount = scaleConfirmedNumber(raw.tax_amount, shopRooms);
  const feeAmount = scaleConfirmedNumber(raw.fee_amount, shopRooms);
  const amountAfterTax = scaleConfirmedNumber(raw.amount_after_tax, shopRooms);
  const amountBeforeTax = scaleConfirmedNumber(raw.amount_before_tax, shopRooms);
  const averageNightly = scaleConfirmedNumber(raw.average_nightly_rate, shopRooms);
  const penaltyAmount = scaleConfirmedNumber(raw.cancel_penalty_amount, shopRooms);
  if (taxAmount != null) raw.tax_amount = taxAmount;
  if (feeAmount != null) raw.fee_amount = feeAmount;
  if (amountAfterTax != null) raw.amount_after_tax = amountAfterTax;
  if (amountBeforeTax != null) raw.amount_before_tax = amountBeforeTax;
  if (averageNightly != null) raw.average_nightly_rate = averageNightly;
  if (penaltyAmount != null) raw.cancel_penalty_amount = penaltyAmount;
  if (Array.isArray(raw.nightly_rates)) {
    raw.nightly_rates = raw.nightly_rates.map((row) => {
      if (!row || typeof row !== "object") return row;
      const rec = row as Record<string, unknown>;
      return typeof rec.amount === "number"
        ? { ...rec, amount: roundMoney(rec.amount * shopRooms) }
        : row;
    });
  }
  raw.rooms_shopped = shopRooms;
  raw.pricing_scope = "total";
  return {
    ...confirmed,
    cost_internal: roundMoney(confirmed.cost_internal * shopRooms),
    raw,
  };
}

/**
 * Put checked rooms back on their combined row. Every room keeps its own confirmed
 * price, tax, meal, and cancellation terms, and the stay total is their sum.
 * Null when a room's check did not confirm that room.
 */
export function applyConfirmedRooms(
  option: NormalizedRateOption,
  checks: SabrePriceCheckMapped[],
  sameKey: boolean,
): NormalizedRateOption | null {
  const rooms = occupancyRoomsOf(option);
  if (!rooms || rooms.length !== checks.length) return null;
  const checked: OccupancyRoomRate[] = [];
  for (const [index, { group, quote }] of rooms.entries()) {
    const check = checks[index]!;
    const confirmed = applyConfirmedRate(quote, check, false, sameKey);
    if (!confirmed || confirmed.raw.price_checked !== true) return null;
    const kept = keepRequestedRoomStayTotal(quote, confirmed, group.rooms);
    checked.push({
      group,
      quote: {
        ...kept,
        raw: {
          ...kept.raw,
          rate_key: check.rateKey || quote.raw.rate_key,
          booking_key: check.bookingKey ?? null,
        },
      },
    });
  }
  const stay = combineOccupancyRooms(checked);
  return {
    ...option,
    board: stay.board ?? null,
    cost_internal: stay.cost_internal ?? option.cost_internal,
    inclusions: Array.isArray(stay.inclusions) ? stay.inclusions : option.inclusions,
    cancellation_summary: stay.cancellation_summary ?? null,
    payment_summary: stay.payment_summary ?? null,
    raw: { ...option.raw, ...stay.raw },
  };
}

async function confirmMergedOccupancy(
  option: NormalizedRateOption,
  refundableOnly: boolean,
): Promise<NormalizedRateOption | null> {
  const rooms = occupancyRoomsOf(option);
  if (!rooms) return markPriceCheckUnconfirmed(option);
  const checks: SabrePriceCheckMapped[] = [];
  for (const { quote } of rooms) {
    const rateKey = textValue(quote.raw.rate_key);
    if (!rateKey || !takePriceCheckBudget()) return markPriceCheckUnconfirmed(option);
    let result = await priceCheckSabreRate({
      rateKey,
      currency: option.currency,
      checkIn: option.check_in,
    });
    if (
      result.status !== "ok" &&
      result.reason !== "rate_gone" &&
      takePriceCheckBudget()
    ) {
      result = await priceCheckSabreRate({
        rateKey,
        currency: option.currency,
        checkIn: option.check_in,
      });
    }
    if (result.status !== "ok" || !result.check.ok || !result.check.confirmed) {
      return markPriceCheckUnconfirmed(option);
    }
    if (refundableOnly && result.check.confirmed.refundable === false) return null;
    checks.push(result.check);
  }
  return applyConfirmedRooms(option, checks, true) ?? markPriceCheckUnconfirmed(option);
}

async function confirmOne(
  option: NormalizedRateOption,
  refundableOnly: boolean,
  rooms: number,
): Promise<NormalizedRateOption | null> {
  const rateKey = textValue(rawOf(option).rate_key);
  if (!rateKey) return confirmMergedOccupancy(option, refundableOnly);
  if (!takePriceCheckBudget()) return markPriceCheckUnconfirmed(option);

  let result = await priceCheckSabreRate({
    rateKey,
    currency: option.currency,
    checkIn: option.check_in,
  });
  // Old skill: if the price check returns no result, retry once.
  if (
    result.status !== "ok" &&
    result.reason !== "rate_gone" &&
    takePriceCheckBudget()
  ) {
    result = await priceCheckSabreRate({
      rateKey,
      currency: option.currency,
      checkIn: option.check_in,
    });
  }
  if (result.status !== "ok") return markPriceCheckUnconfirmed(option);
  const confirmed = applyConfirmedRate(option, result.check, refundableOnly);
  if (!confirmed) return null;
  return keepRequestedRoomStayTotal(option, confirmed, rooms);
}

/**
 * Confirm compact/full shown GDS rates with Price Check.
 * Meal, benefits, cancel, commission, and matching-currency cost come from the check.
 * RateKey stays on raw only.
 */
export async function confirmShownGdsRates(
  hotels: HotelRateSearchOutcome[],
  input: ConfirmShownRatesInput,
): Promise<HotelRateSearchOutcome[]> {
  const next = hotels.map((hotel) => ({
    ...hotel,
    options: hotel.options.slice(),
  }));

  const refundableOnly =
    input.refundableOnly !== undefined
      ? input.refundableOnly
      : input.compact !== false;
  const jobs: Array<{ hotelIndex: number; optionIndex: number }> = [];
  const shownGdsByHotel = next.map((hotel) => {
    if (hotel.status !== "ok") return [] as number[];
    return shownOptionIndexes(hotel, input).filter((optionIndex) => {
      const option = hotel.options[optionIndex];
      return Boolean(option && isLiveGds(option));
    });
  });
  shownGdsByHotel.forEach((indexes, hotelIndex) => {
    for (const optionIndex of indexes) {
      jobs.push({ hotelIndex, optionIndex });
    }
  });

  const skippedByHotel = next.map(() => false);
  for (let i = 0; i < jobs.length; i += PRICE_CHECK_BATCH_SIZE) {
    const batch = jobs.slice(i, i + PRICE_CHECK_BATCH_SIZE);
    const confirmed = await Promise.all(
      batch.map(async (job) => {
        const option = next[job.hotelIndex]?.options[job.optionIndex];
        if (!option) return { job, option: null as NormalizedRateOption | null };
        const checked = await confirmOne(
          option,
          refundableOnly,
          input.rooms ?? 1,
        );
        return { job, option: checked };
      }),
    );
    for (const row of confirmed) {
      const hotel = next[row.job.hotelIndex];
      if (!hotel) continue;
      if (row.option == null) {
        // Confirmed non-refundable on a refundable-only shop: drop the row.
        hotel.options[row.job.optionIndex] = {
          ...hotel.options[row.job.optionIndex]!,
          availability_status: "unavailable",
        };
        continue;
      }
      if (row.option.raw?.price_checked !== true) {
        skippedByHotel[row.job.hotelIndex] = true;
      }
      hotel.options[row.job.optionIndex] = row.option;
    }
  }

  return next.map((hotel, hotelIndex) => {
    const shown = new Set(shownGdsByHotel[hotelIndex] ?? []);
    hotel.options = hotel.options.map((option, optionIndex) => {
      if (!shown.has(optionIndex) || !isLiveGds(option)) return option;
      if (option.availability_status === "unavailable") return option;
      if (option.raw?.price_checked === true) return option;
      skippedByHotel[hotelIndex] = true;
      return markPriceCheckUnconfirmed(option);
    });
    const options = hotel.options.filter((option) => {
      if (option.availability_status !== "unavailable") return true;
      // Contracted / pasted rooms stay even when a live check found no rooms.
      return (
        option.rate_source_code === "offline_contracted" ||
        option.rate_source_code === "offline_manual"
      );
    });
    const note =
      skippedByHotel[hotelIndex] && hotel.status === "ok"
        ? [hotel.note, rateMessages.error.rateBenefitsUnconfirmed]
            .filter((part): part is string => Boolean(part?.trim()))
            .join(" ")
        : hotel.note;
    return {
      ...hotel,
      options,
      note,
      status: options.length === 0 && hotel.status === "ok" ? "no_rates" : hotel.status,
      empty_reason:
        options.length === 0 && hotel.status === "ok"
          ? "other"
          : hotel.empty_reason,
    };
  });
}

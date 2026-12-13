import {
  priceCheckSabreRate,
  textIndicatesBreakfastIncluded,
  type NormalizedRateOption,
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

function boardFromConfirmed(
  confirmed: SabrePriceCheckConfirmed,
  fallback: string | null,
): string | null {
  const meals = confirmed.meals_included;
  if (meals?.breakfast === true && meals.lunch === true && meals.dinner === true) {
    return "Full board";
  }
  if (meals?.breakfast === true && meals.dinner === true) return "Half board";
  if (meals?.breakfast === true) return "Breakfast";
  const meal = confirmed.meal_plan_description?.trim() || "";
  if (/breakfast/i.test(meal)) return "Breakfast";
  if (/half[\s-]?board/i.test(meal)) return "Half board";
  if (/full[\s-]?board/i.test(meal)) return "Full board";
  if (/all[\s-]?inclus/i.test(meal)) return "All inclusive";
  if (meal) return meal;
  if (meals?.breakfast === false && meals.lunch !== true && meals.dinner !== true) {
    return "Room only";
  }
  const hay = [confirmed.rate_plan_description, confirmed.room_description]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");
  if (textIndicatesBreakfastIncluded(hay)) return "Breakfast";
  return fallback;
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
      room_name: shown.room_name,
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
          room_name: option.room_name,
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

function applyConfirmedRate(
  option: NormalizedRateOption,
  check: SabrePriceCheckMapped,
  refundableOnly: boolean,
): NormalizedRateOption | null {
  const confirmed = check.confirmed;
  if (!check.ok || !confirmed) return null;
  const shoppedPlan = textValue(rawOf(option).rate_plan_name);
  if (shoppedPlan && !samePlanName(shoppedPlan, confirmed.rate_plan_name)) {
    return null;
  }
  if (refundableOnly && confirmed.refundable === false) return null;

  const raw = { ...rawOf(option) };
  const board = boardFromConfirmed(confirmed, option.board);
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
  if (confirmed.cancellation_deadline) {
    raw.cancel_deadline = confirmed.cancellation_deadline;
  }
  if (confirmed.commission) {
    raw.commission = confirmed.commission;
    raw.commissionable =
      confirmed.commission.percent != null || confirmed.commission.amount != null;
  }
  if (nightlySameCurrency) raw.nightly_rates = confirmed.nightly_rates;
  if (confirmed.rate_notes.length > 0) raw.rate_notes = confirmed.rate_notes;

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

async function confirmOne(
  option: NormalizedRateOption,
  refundableOnly: boolean,
): Promise<NormalizedRateOption | null> {
  const rateKey = textValue(rawOf(option).rate_key);
  if (!rateKey) return option;
  if (!takePriceCheckBudget()) return option;

  const result = await priceCheckSabreRate({
    rateKey,
    currency: option.currency,
  });
  if (result.status !== "ok") return option;
  return applyConfirmedRate(option, result.check, refundableOnly);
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
  next.forEach((hotel, hotelIndex) => {
    if (hotel.status !== "ok") return;
    for (const optionIndex of shownOptionIndexes(hotel, input)) {
      const option = hotel.options[optionIndex];
      if (!option || !isLiveGds(option)) continue;
      if (!textValue(rawOf(option).rate_key)) continue;
      jobs.push({ hotelIndex, optionIndex });
    }
  });

  let skipped = false;
  for (let i = 0; i < jobs.length; i += PRICE_CHECK_BATCH_SIZE) {
    const batch = jobs.slice(i, i + PRICE_CHECK_BATCH_SIZE);
    const confirmed = await Promise.all(
      batch.map(async (job) => {
        const option = next[job.hotelIndex]?.options[job.optionIndex];
        if (!option) return { job, option: null as NormalizedRateOption | null };
        const checked = await confirmOne(option, refundableOnly);
        return { job, option: checked };
      }),
    );
    for (const row of confirmed) {
      const hotel = next[row.job.hotelIndex];
      if (!hotel) continue;
      if (row.option == null) {
        skipped = true;
        hotel.options[row.job.optionIndex] = {
          ...hotel.options[row.job.optionIndex]!,
          availability_status: "unavailable",
        };
        continue;
      }
      if (row.option.raw?.price_checked !== true) skipped = true;
      hotel.options[row.job.optionIndex] = row.option;
    }
  }

  return next.map((hotel) => {
    const options = hotel.options.filter(
      (option) => option.availability_status !== "unavailable",
    );
    const note =
      skipped && hotel.status === "ok"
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
          ? "no_inventory"
          : hotel.empty_reason,
    };
  });
}

import { asArray, asNumber, asRecord, asString } from "../helpers";
import {
  pickCancelDeadline,
  pickCancellation,
  pickCommissionFacts,
  pickMealsIncluded,
  pickNightlyRates,
  pickRefundable,
} from "./rate-fields";

/** Why a Price Check failed or needs a new shop. */
export type SabrePriceCheckFailureReason =
  | "rate_gone"
  | "no_result"
  | "error";

/** Normalized Sabre Price Check outcome for Trip Builder. */
export type SabrePriceCheckMapped = {
  ok: boolean;
  priceChanged: boolean;
  priceDifference: number | null;
  currency: string | null;
  /** Stay total after tax when Sabre returns one. */
  costInternal: number | null;
  bookingKey: string | null;
  rateKey: string | null;
  message: string | null;
  /** Set when ok is false — rate gone vs generic error. */
  failureReason: SabrePriceCheckFailureReason | null;
  /** True when Sabre says the product must be re-shopped. */
  requiresReshop: boolean;
  raw: Record<string, unknown>;
  /** Confirmed planning facts from Price Check. Keys stay off this object. */
  confirmed: SabrePriceCheckConfirmed | null;
};

export type SabrePriceCheckConfirmed = {
  amount_before_tax: number | null;
  amount_after_tax: number | null;
  currency: string | null;
  rate_plan_name: string | null;
  meal_plan_description: string | null;
  meals_included: {
    breakfast: boolean | null;
    lunch: boolean | null;
    dinner: boolean | null;
  } | null;
  inclusions: string[];
  refundable: boolean | null;
  cancellation_deadline: string | null;
  cancellation_policy: string | null;
  guarantee_rule: string | null;
  rate_notes: string[];
  nightly_rates: Array<{ start: string; end: string; amount: number; currency: string }>;
  commission: {
    percent: number | null;
    amount: number | null;
    type: string | null;
    description: string | null;
  } | null;
  room_description: string | null;
  rate_plan_description: string | null;
};

/** Studio shops Sabre in USD — prefer converted totals when Sabre returns both. */
const PREFERRED_CURRENCY = "USD";

function firstConvertedRateInfo(
  hotelRateInfo: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!hotelRateInfo) return null;
  const rateInfos = asRecord(hotelRateInfo.RateInfos ?? hotelRateInfo.rateInfos);
  if (!rateInfos) return null;
  const list = asArray(
    rateInfos.ConvertedRateInfo ?? rateInfos.convertedRateInfo,
  );
  return asRecord(list[0]);
}

function firstLocalRateInfo(
  hotelRateInfo: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!hotelRateInfo) return null;
  const rateInfos = asRecord(hotelRateInfo.RateInfos ?? hotelRateInfo.rateInfos);
  const list = asArray(rateInfos?.RateInfo ?? rateInfos?.rateInfo);
  return asRecord(list[0]);
}

function deepAmount(record: Record<string, unknown> | null): number | null {
  if (!record) return null;
  const direct =
    asNumber(record.AmountAfterTax) ??
    asNumber(record.amountAfterTax) ??
    asNumber(record.ApproxTotalPrice) ??
    asNumber(record.approxTotalPrice) ??
    asNumber(record.ConvertedAmountAfterTax) ??
    asNumber(record.convertedAmountAfterTax) ??
    asNumber(record.TotalPrice) ??
    asNumber(record.totalPrice) ??
    asNumber(record.AmountBeforeTax) ??
    asNumber(record.amountBeforeTax);
  if (direct != null) return direct;

  // Nested ConvertedRateInfo / Total shapes.
  for (const key of [
    "ConvertedRateInfo",
    "convertedRateInfo",
    "Total",
    "total",
    "RateTotalAmount",
    "rateTotalAmount",
  ]) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    const amount =
      asNumber(nested.AmountAfterTax) ??
      asNumber(nested.amountAfterTax) ??
      asNumber(nested.ApproxTotalPrice) ??
      asNumber(nested.approxTotalPrice) ??
      asNumber(nested.Amount) ??
      asNumber(nested.amount) ??
      asNumber(nested.value);
    if (amount != null) return amount;
  }
  return null;
}

/**
 * Prefer Sabre converted USD (ConvertedRateInfo / ConvertedCurrencyCode).
 * Fall back to local RateInfo only when converted totals are missing.
 */
function readPreferredAmountAndCurrency(
  info: Record<string, unknown> | null,
  hotelRateInfo: Record<string, unknown> | null,
): { amount: number | null; currency: string | null } {
  const converted = firstConvertedRateInfo(hotelRateInfo);
  const convertedAmount = deepAmount(converted);
  const convertedCurrency =
    asString(converted?.CurrencyCode) ??
    asString(converted?.currencyCode) ??
    asString(info?.ConvertedCurrencyCode) ??
    asString(info?.convertedCurrencyCode);

  if (convertedAmount != null) {
    return {
      amount: convertedAmount,
      currency: (convertedCurrency ?? PREFERRED_CURRENCY).toUpperCase(),
    };
  }

  // Nested ConvertedRateInfo on the local RateInfo row (some Sabre shapes).
  const local = firstLocalRateInfo(hotelRateInfo);
  const nestedConverted = asRecord(
    local?.ConvertedRateInfo ?? local?.convertedRateInfo,
  );
  const nestedAmount = deepAmount(nestedConverted);
  if (nestedAmount != null) {
    const nestedCurrency =
      asString(nestedConverted?.CurrencyCode) ??
      asString(nestedConverted?.currencyCode) ??
      asString(info?.ConvertedCurrencyCode) ??
      PREFERRED_CURRENCY;
    return { amount: nestedAmount, currency: nestedCurrency.toUpperCase() };
  }

  const localAmount = deepAmount(local) ?? deepAmount(info);
  const localCurrency =
    asString(info?.ConvertedCurrencyCode) ??
    asString(info?.convertedCurrencyCode) ??
    asString(local?.CurrencyCode) ??
    asString(local?.currencyCode) ??
    asString(info?.CurrencyCode) ??
    asString(info?.currencyCode);

  return {
    amount: localAmount,
    currency: localCurrency ? localCurrency.toUpperCase() : null,
  };
}

function collectErrorText(errors: unknown[]): string {
  const parts: string[] = [];
  for (const row of errors) {
    const first = asRecord(row);
    if (!first) continue;
    const system = asRecord(
      asArray(first.SystemSpecificResults ?? first.systemSpecificResults)[0],
    );
    const msg =
      asString(asRecord(asArray(system?.Message ?? system?.message)[0])?.value) ??
      asString(first.shortText) ??
      asString(first.ShortText) ??
      asString(first.message) ??
      asString(first.Message);
    if (msg) parts.push(msg);
    const code = asString(first.code) ?? asString(first.Code);
    if (code) parts.push(code);
  }
  return parts.join(" ").trim();
}

function textList(value: unknown): string[] {
  const out: string[] = [];
  for (const row of asArray(value)) {
    if (typeof row === "string" && row.trim()) {
      out.push(row.trim());
      continue;
    }
    const rec = asRecord(row);
    const text =
      asString(rec?.Text) ??
      asString(rec?.value) ??
      asString(rec?.Value) ??
      asString(row);
    if (text) out.push(text);
  }
  return out;
}

function flattenPriceCheckRate(
  info: Record<string, unknown>,
): Record<string, unknown> | null {
  const hotelRateInfo =
    asRecord(info.HotelRateInfo) ?? asRecord(info.hotelRateInfo);
  const rooms = asArray(
    asRecord(hotelRateInfo?.Rooms ?? hotelRateInfo?.rooms)?.Room ??
      asRecord(hotelRateInfo?.Rooms ?? hotelRateInfo?.rooms)?.room,
  );
  const room = asRecord(rooms[0]);
  const plans = asArray(
    asRecord(room?.RatePlans ?? room?.ratePlans)?.RatePlan ??
      asRecord(room?.RatePlans ?? room?.ratePlans)?.ratePlan,
  );
  const plan = asRecord(plans[0]);
  if (!plan) return null;
  const money =
    asRecord(plan.ConvertedRateInfo) ??
    asRecord(plan.convertedRateInfo) ??
    asRecord(plan.RateInfo) ??
    asRecord(plan.rateInfo) ??
    plan;
  const convertedInfo = firstConvertedRateInfo(hotelRateInfo);
  const localInfo = firstLocalRateInfo(hotelRateInfo);
  return {
    ...money,
    RatePlanName: asString(plan.RatePlanName) ?? asString(plan.ratePlanName),
    RatePlanDescriptionTexts: textList(
      asRecord(plan.RatePlanDescription)?.Text ??
        asRecord(plan.ratePlanDescription)?.text,
    ),
    RoomDescriptionTexts: textList(
      asRecord(room?.RoomDescription)?.Text ??
        asRecord(room?.roomDescription)?.text,
    ),
    RatePlanInclusions: plan.RatePlanInclusions ?? plan.ratePlanInclusions,
    MealsIncluded: plan.MealsIncluded ?? plan.mealsIncluded ?? money.MealsIncluded,
    CancelPenalties: money.CancelPenalties ?? plan.CancelPenalties,
    Guarantee: money.Guarantee ?? plan.Guarantee,
    Commission:
      money.Commission ??
      plan.Commission ??
      convertedInfo?.Commission ??
      localInfo?.Commission,
    AdditionalDetails: money.AdditionalDetails ?? plan.AdditionalDetails,
    Rates: money.Rates ?? plan.Rates,
  };
}

function confirmedFromPriceCheck(
  info: Record<string, unknown>,
): SabrePriceCheckConfirmed | null {
  const rate = flattenPriceCheckRate(info);
  if (!rate) return null;
  const inclusions = asArray(
    asRecord(rate.RatePlanInclusions)?.RatePlanInclusion ?? rate.RatePlanInclusion,
  )
    .map((row) => asString(asRecord(row)?.Description) ?? asString(row))
    .filter((row): row is string => Boolean(row));
  const notes: string[] = [];
  for (const row of asArray(
    asRecord(rate.AdditionalDetails)?.AdditionalDetail ?? rate.AdditionalDetail,
  )) {
    const item = asRecord(row);
    const text =
      textList(asRecord(item?.Text)?.Text ?? item?.Text)[0] ?? asString(item?.Text);
    if (text) notes.push(`${asString(item?.Description) ?? "Note"}: ${text}`);
  }
  const meals = pickMealsIncluded(rate);
  return {
    amount_before_tax: asNumber(rate.AmountBeforeTax),
    amount_after_tax: asNumber(rate.AmountAfterTax),
    currency: asString(rate.CurrencyCode),
    rate_plan_name: asString(rate.RatePlanName),
    meal_plan_description:
      asString(asRecord(rate.MealsIncluded)?.MealPlanDescription) ??
      asString(rate.MealPlanDescription),
    meals_included: meals,
    inclusions,
    refundable: pickRefundable(rate),
    cancellation_deadline: pickCancelDeadline(rate),
    cancellation_policy: pickCancellation(rate),
    guarantee_rule:
      textList(asRecord(asRecord(rate.Guarantee)?.GuaranteeDescription)?.Text)[0] ??
      asString(asRecord(rate.Guarantee)?.GuaranteeDescription) ??
      null,
    rate_notes: notes,
    nightly_rates: pickNightlyRates(rate),
    commission: pickCommissionFacts(rate),
    room_description: textList(rate.RoomDescriptionTexts).join(" ").trim() || null,
    rate_plan_description:
      textList(rate.RatePlanDescriptionTexts).join(" ").trim() || null,
  };
}

/** Sabre wording that means the shopped product is gone / must re-shop. */
export function isSabreReshopSignal(text: string): boolean {
  const blob = text.toLowerCase();
  return (
    /re-?shop|reshop|shop again|new shop|rate.?key.*(invalid|expired|not.?found)|product.*(not.?available|unavailable|no longer)|no longer available|rate.*(not.?available|unavailable|expired)|unable to match|cannot match|not the same|inventory.*not|sold out/.test(
      blob,
    )
  );
}

/**
 * Map HotelPriceCheckRS (Pascal or camel) into a stable Studio shape.
 */
export function mapHotelPriceCheckResponse(
  response: unknown,
  rateKey: string,
): SabrePriceCheckMapped {
  const root = asRecord(response) ?? {};
  const rs =
    asRecord(root.HotelPriceCheckRS) ??
    asRecord(root.hotelPriceCheckRs) ??
    root;

  const appResults =
    asRecord(rs.ApplicationResults) ?? asRecord(rs.applicationResults);
  const errors = asArray(appResults?.Error ?? appResults?.error);
  const warnings = asArray(appResults?.Warning ?? appResults?.warning);
  if (errors.length > 0) {
    const msg = collectErrorText(errors) || "Live GDS price check failed.";
    const requiresReshop = isSabreReshopSignal(msg);
    return {
      ok: false,
      priceChanged: false,
      priceDifference: null,
      currency: null,
      costInternal: null,
      bookingKey: null,
      rateKey,
      message: msg,
      failureReason: requiresReshop ? "rate_gone" : "error",
      requiresReshop,
      raw: root,
      confirmed: null,
    };
  }

  const info =
    asRecord(rs.PriceCheckInfo) ?? asRecord(rs.priceCheckInfo) ?? null;
  if (!info) {
    const warnText = collectErrorText(warnings);
    const requiresReshop = isSabreReshopSignal(warnText);
    return {
      ok: false,
      priceChanged: false,
      priceDifference: null,
      currency: null,
      costInternal: null,
      bookingKey: null,
      rateKey,
      message:
        warnText ||
        (requiresReshop
          ? "This GDS rate is no longer available."
          : "Live GDS did not return a price check result."),
      failureReason: requiresReshop ? "rate_gone" : "no_result",
      requiresReshop,
      raw: root,
      confirmed: null,
    };
  }

  const hotelRateInfo =
    asRecord(info.HotelRateInfo) ?? asRecord(info.hotelRateInfo);
  const preferred = readPreferredAmountAndCurrency(info, hotelRateInfo);
  const costInternal = preferred.amount;
  const currency = preferred.currency;
  // Prefer converted price-change flags when we are quoting in USD.
  const priceChanged =
    info.ConvertedPriceChange === true ||
    info.convertedPriceChange === true ||
    info.PriceChange === true ||
    info.priceChange === true;
  const priceDifference =
    asNumber(info.ConvertedPriceDifference) ??
    asNumber(info.convertedPriceDifference) ??
    asNumber(info.PriceDifference) ??
    asNumber(info.priceDifference);

  const warnText = collectErrorText(warnings);
  const requiresReshop = isSabreReshopSignal(warnText);

  // Successful match but Sabre warned to re-shop — treat as rate gone.
  if (requiresReshop && !asString(info.BookingKey) && !asString(info.bookingKey)) {
    return {
      ok: false,
      priceChanged,
      priceDifference,
      currency,
      costInternal,
      bookingKey: null,
      rateKey,
      message: warnText || "This GDS rate is no longer available.",
      failureReason: "rate_gone",
      requiresReshop: true,
      raw: root,
      confirmed: confirmedFromPriceCheck(info),
    };
  }

  return {
    ok: true,
    priceChanged,
    priceDifference,
    currency,
    costInternal,
    bookingKey:
      asString(info.BookingKey) ?? asString(info.bookingKey),
    rateKey,
    message: null,
    failureReason: null,
    requiresReshop: false,
    raw: root,
    confirmed: confirmedFromPriceCheck(info),
  };
}

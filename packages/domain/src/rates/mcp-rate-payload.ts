import type { NormalizedRateOption } from "@pureluxe/rates";
import {
  mcpRateKindLabel,
  mcpRateKindOrder,
  mcpRateMealOrder,
  mcpRateSourceLabel,
  mcpRateTableLabel,
  rateMessages,
} from "@pureluxe/shared";
import { nightsBetween } from "../bookings/booking-dates";
import {
  filterLinesForConfirmedMeal,
  shortUniqueBenefitLines,
} from "./rate-benefit-lines";

export type TeamRateMealsIncluded = {
  breakfast: boolean | null;
  lunch: boolean | null;
  dinner: boolean | null;
};

export type TeamRateNightly = {
  start: string;
  end: string;
  amount: number;
  currency: string;
};

export type TeamRateCommission = {
  percent: number | null;
  amount: number | null;
  type: string | null;
  description: string | null;
};

/** One stored shop rate with advisor planning fields. Cost stays team-only. */
export type TeamRateOption = {
  property_id: string | null;
  property_name: string | null;
  room_name: string | null;
  room_label: string | null;
  room_type: string | null;
  bed: string | null;
  view: string | null;
  room_description: string | null;
  room_amenities: string[];
  accessible_room: boolean | null;
  board: string | null;
  check_in: string;
  check_out: string;
  currency: string;
  cost_internal: number;
  rate_source_code: NormalizedRateOption["rate_source_code"];
  rate_source_label: string;
  /** Advisor Rate column: Regular, Free cancel, programme name, Package, or Prepaid. */
  rate_kind: string;
  /** Advisor Rate cell: programme (partner rate), Public, Contracted, or other source. */
  rate_label: string;
  programme: string | null;
  rate_plan_type: string | null;
  rate_plan_description: string | null;
  inclusions: string[];
  cancellation_summary: string | null;
  payment_summary: string | null;
  availability_status: NormalizedRateOption["availability_status"];
  recommended: boolean;
  rate_ref: string | null;
  /** Stay this shop belongs to. Pass with rate_ref on quote_add_options. */
  stay_leg_id?: string | null;
  rate_plan_name: string | null;
  product_code: string | null;
  meal_plan_code: string | null;
  meal_plan_description: string | null;
  meals_included: TeamRateMealsIncluded | null;
  amount_before_tax: number | null;
  amount_after_tax: number | null;
  average_nightly_rate: number | null;
  highest_nightly_rate: number | null;
  tax_amount: number | null;
  fee_amount: number | null;
  tax_inclusive: boolean | null;
  fees_inclusive: boolean | null;
  refundable: boolean | null;
  cancel_deadline: string | null;
  cancel_penalty_nights: number | null;
  prepaid: boolean | null;
  payment_timing: string | null;
  guarantee_type: string | null;
  guarantee_rule: string | null;
  accepted_payment_cards: string[];
  commissionable: boolean | null;
  commission: TeamRateCommission | null;
  extras: string[];
  benefits: string[];
  fee_lines: string[];
  nightly_rates: TeamRateNightly[];
  rate_terms: string | null;
  rate_notes: string[];
  limited_availability: boolean | null;
  advance_purchase: boolean | null;
  occupancy_adults: number | null;
  occupancy_children: number | null;
  max_occupancy: number | null;
  supplier_currency: string | null;
  supplier_amount_after_tax: number | null;
  default_meal: string | null;
  upgrade_from: string | null;
  upgrade_delta: number | null;
};

export type TeamRateRoomGroup = {
  room_label: string;
  room_type: string | null;
  bed: string | null;
  view: string | null;
  room_amenities: string[];
  accessible_room: boolean | null;
  default_meal: string | null;
  default_cost: number | null;
  currency: string | null;
  rate_source_label: string | null;
  programme: string | null;
  rates: Array<{
    rate_ref: string | null;
    stay_leg_id?: string | null;
    board: string | null;
    meal_plan_description: string | null;
    cost_internal: number;
    upgrade_from: string | null;
    upgrade_delta: number | null;
    refundable: boolean | null;
    cancel_deadline: string | null;
    cancellation_summary: string | null;
    payment_summary: string | null;
    payment_timing: string | null;
    prepaid: boolean | null;
    tax_inclusive: boolean | null;
    tax_amount: number | null;
    fees_inclusive: boolean | null;
    amount_after_tax: number | null;
    guarantee_type: string | null;
    guarantee_rule: string | null;
    inclusions: string[];
    benefits: string[];
    room_description: string | null;
    rate_plan_name: string | null;
    rate_plan_description: string | null;
    rate_terms: string | null;
    rate_source_label: string;
    rate_kind: string;
    rate_label: string;
    programme: string | null;
    average_nightly_rate: number | null;
    extras: string[];
    nightly_rates: TeamRateNightly[];
    rate_notes: string[];
    commissionable: boolean | null;
    commission: TeamRateCommission | null;
  }>;
};

export type TeamRateComparePlanning = {
  hotel: string | null;
  rate_source_label: string | null;
  programme: string | null;
  cheapest_overall: number | null;
  cheapest_refundable: number | null;
  average_nightly: number | null;
  currency: string | null;
  refundable: boolean | null;
  cancellation_deadline: string | null;
  breakfast: boolean | null;
  default_meal: string | null;
};

export type TeamRateHotelFacts = {
  hotel: string | null;
  sabre_hotel_code: string | null;
  chain_name: string | null;
  brand_name: string | null;
  rating: string | null;
  quality: string | null;
  property_type: string | null;
  city: string | null;
  address: string | null;
  phone: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  amenities: string[];
  amenity_details: Array<{ label: string; complimentary: boolean | null }>;
  images: string[];
  cancellation_policy: string | null;
  guarantee_policy: string | null;
  deposit_policy: string | null;
  rate_from: number | null;
  rate_to: number | null;
  currency: string | null;
};

function rawOf(option: NormalizedRateOption): Record<string, unknown> {
  return option.raw && typeof option.raw === "object" ? option.raw : {};
}

function asRawString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asRawNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asRawBool(value: unknown): boolean | null {
  if (value === true || value === "true" || value === "True") return true;
  if (value === false || value === "false" || value === "False") return false;
  return null;
}

function asRawStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row): row is string => typeof row === "string" && Boolean(row.trim()))
    .map((row) => row.trim());
}

function nightlyFromRaw(value: unknown): TeamRateNightly[] {
  if (!Array.isArray(value)) return [];
  const out: TeamRateNightly[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const start = asRawString(rec.start);
    const end = asRawString(rec.end);
    const amount = asRawNumber(rec.amount);
    const currency = asRawString(rec.currency);
    if (!start || !end || amount == null || !currency) continue;
    out.push({ start, end, amount, currency });
  }
  return out;
}

function commissionFromRaw(value: unknown): TeamRateCommission | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  const percent = asRawNumber(rec.percent);
  const amount = asRawNumber(rec.amount);
  const type = asRawString(rec.type);
  const description = asRawString(rec.description);
  if (percent == null && amount == null && !type && !description) return null;
  return { percent, amount, type, description };
}

function mealsFromRaw(raw: Record<string, unknown>): TeamRateMealsIncluded | null {
  const meals = raw.meals_included;
  if (!meals || typeof meals !== "object" || Array.isArray(meals)) return null;
  const row = meals as Record<string, unknown>;
  return {
    breakfast: asRawBool(row.breakfast),
    lunch: asRawBool(row.lunch),
    dinner: asRawBool(row.dinner),
  };
}

/** True when the stored rate is a stay package, not a nightly BAR. */
function isPackageRate(
  raw: Record<string, unknown>,
  option: {
    rate_plan_type: string | null;
    rate_plan_name: string | null;
    rate_plan_description: string | null;
  },
): boolean {
  if ((asRawString(raw.rate_basis) ?? "").toLowerCase() === "package") return true;
  const packageNights = asRawNumber(raw.package_nights);
  if (packageNights != null && packageNights > 0) return true;
  const typeCode = asRawString(raw.rate_plan_type);
  const type = option.rate_plan_type?.trim() ?? "";
  if (typeCode === "12" || type === "12") return true;
  const blob = [
    type,
    asRawString(raw.rate_plan_type_description),
    option.rate_plan_name,
    option.rate_plan_description,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" ");
  return /\bpackage\b/i.test(blob);
}

function amenityDetailsFromRaw(
  value: unknown,
): Array<{ label: string; complimentary: boolean | null }> {
  if (!Array.isArray(value)) return [];
  const out: Array<{ label: string; complimentary: boolean | null }> = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const label = asRawString(rec.label);
    if (!label) continue;
    out.push({ label, complimentary: asRawBool(rec.complimentary) });
  }
  return out;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Stored average nightly when it still matches the stay total.
 * After a price check, or if the stored figure is in another currency,
 * fall back to stay total divided by nights.
 */
function averageNightlyRate(
  cost: number,
  checkIn: string,
  checkOut: string,
  stored: number | null,
): number | null {
  const nights = nightsBetween(checkIn, checkOut);
  const stayNights = nights != null && nights > 0 ? nights : null;
  const computed =
    stayNights != null && Number.isFinite(cost) ? roundMoney(cost / stayNights) : null;
  if (stored != null && Number.isFinite(stored) && stored > 0) {
    const rounded = roundMoney(stored);
    if (computed == null || stayNights == null) return rounded;
    if (Math.abs(rounded * stayNights - cost) <= Math.max(1, stayNights * 0.05)) {
      return rounded;
    }
  }
  return computed;
}

/** Display label: room type, bed, view, and distinct room amenities. */
export function teamRateRoomLabel(option: {
  room_name?: string | null;
  room_type?: string | null;
  bed?: string | null;
  view?: string | null;
  room_amenities?: string[] | null;
}): string {
  const parts = [
    option.room_type?.trim() || option.room_name?.trim() || "Room",
    option.bed?.trim() || null,
    option.view?.trim() || null,
    ...(option.room_amenities ?? []).map((row) => row.trim()).filter(Boolean),
  ].filter((part): part is string => Boolean(part));
  return parts.join(" · ");
}

function groupKey(option: TeamRateOption): string {
  return [
    (option.property_name ?? "").trim().toLowerCase(),
    (option.room_type ?? option.room_name ?? "room").trim().toLowerCase(),
    (option.bed ?? "").trim().toLowerCase(),
    (option.view ?? "").trim().toLowerCase(),
    option.room_amenities
      .map((row) => row.trim().toLowerCase())
      .sort()
      .join(","),
  ].join("|");
}

/** Pack one stored option for MCP. Drops opaque supplier raw. */
export function teamRateOptionFromNormalized(
  option: NormalizedRateOption,
  rateRef: string | null,
): TeamRateOption {
  const raw = rawOf(option);
  const roomType = asRawString(raw.room_type) ?? option.room_name;
  const bed = asRawString(raw.bed_type);
  const view = asRawString(raw.room_view);
  const roomAmenities = asRawStringList(raw.room_amenities);
  const programme = asRawString(raw.programme);
  const ratePlanType =
    asRawString(raw.rate_plan_type_description) ?? asRawString(raw.rate_plan_type);
  const ratePlanName = asRawString(raw.rate_plan_name);
  const ratePlanDescription = asRawString(raw.rate_plan_description);
  const prepaid = asRawBool(raw.prepaid);
  const paymentTiming = asRawString(raw.payment_timing);
  const refundable = asRawBool(raw.refundable);
  const packageRate = isPackageRate(raw, {
    rate_plan_type: ratePlanType,
    rate_plan_name: ratePlanName,
    rate_plan_description: ratePlanDescription,
  });
  return {
    property_id: option.property_id,
    property_name: option.property_name,
    room_name: option.room_name,
    room_label: teamRateRoomLabel({
      room_name: option.room_name,
      room_type: roomType,
      bed,
      view,
      room_amenities: roomAmenities,
    }),
    room_type: roomType,
    bed,
    view,
    room_description: asRawString(raw.room_description),
    room_amenities: roomAmenities,
    accessible_room: asRawBool(raw.accessible_room),
    board: option.board,
    check_in: option.check_in,
    check_out: option.check_out,
    currency: option.currency,
    cost_internal: option.cost_internal,
    rate_source_code: option.rate_source_code,
    rate_source_label: mcpRateSourceLabel(option.rate_source_code),
    rate_kind: mcpRateKindLabel({
      programme,
      prepaid,
      payment_timing: paymentTiming,
      package_rate: packageRate,
      refundable,
    }),
    rate_label: mcpRateTableLabel({
      programme,
      rate_source_code: option.rate_source_code,
      package_rate: packageRate,
      prepaid,
      payment_timing: paymentTiming,
    }),
    programme,
    rate_plan_type: ratePlanType,
    rate_plan_description: ratePlanDescription,
    inclusions: option.inclusions,
    cancellation_summary: option.cancellation_summary,
    payment_summary: option.payment_summary,
    availability_status: option.availability_status,
    recommended: option.recommended,
    rate_ref: rateRef,
    rate_plan_name: ratePlanName,
    product_code: asRawString(raw.product_code),
    meal_plan_code: asRawString(raw.meal_plan_code),
    meal_plan_description: asRawString(raw.meal_plan_description),
    meals_included: mealsFromRaw(raw),
    amount_before_tax: asRawNumber(raw.amount_before_tax),
    amount_after_tax: asRawNumber(raw.amount_after_tax),
    average_nightly_rate: averageNightlyRate(
      option.cost_internal,
      option.check_in,
      option.check_out,
      asRawNumber(raw.average_nightly_rate),
    ),
    highest_nightly_rate: asRawNumber(raw.highest_nightly_rate),
    tax_amount: asRawNumber(raw.tax_amount),
    fee_amount: asRawNumber(raw.fee_amount),
    tax_inclusive: asRawBool(raw.tax_inclusive),
    fees_inclusive: asRawBool(raw.fees_inclusive),
    refundable,
    cancel_deadline: asRawString(raw.cancel_deadline),
    cancel_penalty_nights: asRawNumber(raw.cancel_penalty_nights),
    prepaid,
    payment_timing: paymentTiming,
    guarantee_type: asRawString(raw.guarantee_type),
    guarantee_rule: asRawString(raw.guarantee_rule),
    accepted_payment_cards: asRawStringList(raw.accepted_payment_cards),
    commissionable: asRawBool(raw.commissionable),
    commission: commissionFromRaw(raw.commission),
    extras: asRawStringList(raw.room_extra_lines),
    benefits: shortUniqueBenefitLines(
      filterLinesForConfirmedMeal(
        asRawStringList(raw.benefits),
        option.board,
        mealsFromRaw(raw),
      ),
    ),
    fee_lines: asRawStringList(raw.fee_lines),
    nightly_rates: nightlyFromRaw(raw.nightly_rates),
    rate_terms: asRawString(raw.rate_terms),
    rate_notes: asRawStringList(raw.rate_notes),
    limited_availability: asRawBool(raw.limited_availability),
    advance_purchase: asRawBool(raw.advance_purchase),
    occupancy_adults: asRawNumber(raw.occupancy_adults),
    occupancy_children: asRawNumber(raw.occupancy_children),
    max_occupancy: asRawNumber(raw.max_occupancy),
    supplier_currency: asRawString(raw.supplier_currency),
    supplier_amount_after_tax: asRawNumber(raw.supplier_amount_after_tax),
    default_meal: null,
    upgrade_from: null,
    upgrade_delta: null,
  };
}

/** Same room + bed + view + amenities, cheapest meal is the default. */
export function groupTeamRateRooms(options: TeamRateOption[]): TeamRateRoomGroup[] {
  const groups = new Map<string, TeamRateOption[]>();
  for (const option of options) {
    const key = groupKey(option);
    const list = groups.get(key) ?? [];
    list.push(option);
    groups.set(key, list);
  }

  const grouped = [...groups.values()].map((rows) => {
    const byCost = rows
      .slice()
      .sort((a, b) => a.cost_internal - b.cost_internal);
    const base = byCost[0]!;
    const defaultMeal = base.board;
    const defaultCost = base.cost_internal;
    for (const row of rows) {
      row.default_meal = defaultMeal;
      row.upgrade_from = row === base ? null : defaultMeal;
      row.upgrade_delta =
        row === base ? 0 : roundMoney(row.cost_internal - defaultCost);
    }
    const ordered = rows.slice().sort((a, b) => {
      const kind = mcpRateKindOrder(a.rate_kind) - mcpRateKindOrder(b.rate_kind);
      if (kind !== 0) return kind;
      const meal =
        mcpRateMealOrder(a.meal_plan_description ?? a.board) -
        mcpRateMealOrder(b.meal_plan_description ?? b.board);
      if (meal !== 0) return meal;
      return a.cost_internal - b.cost_internal;
    });
    return {
      room_label: base.room_label ?? teamRateRoomLabel(base),
      room_type: base.room_type,
      bed: base.bed,
      view: base.view,
      room_amenities: base.room_amenities,
      accessible_room: base.accessible_room,
      default_meal: defaultMeal,
      default_cost: defaultCost,
      currency: base.currency,
      rate_source_label: base.rate_source_label,
      programme: base.programme,
      rates: ordered.map((row) => ({
        rate_ref: row.rate_ref,
        stay_leg_id: row.stay_leg_id ?? null,
        board: row.board,
        meal_plan_description: row.meal_plan_description,
        cost_internal: row.cost_internal,
        upgrade_from: row.upgrade_from,
        upgrade_delta: row.upgrade_delta,
        refundable: row.refundable,
        cancel_deadline: row.cancel_deadline,
        cancellation_summary: row.cancellation_summary,
        payment_summary: row.payment_summary,
        payment_timing: row.payment_timing,
        prepaid: row.prepaid,
        tax_inclusive: row.tax_inclusive,
        tax_amount: row.tax_amount,
        fees_inclusive: row.fees_inclusive,
        amount_after_tax: row.amount_after_tax,
        guarantee_type: row.guarantee_type,
        guarantee_rule: row.guarantee_rule,
        inclusions: row.inclusions,
        benefits: row.benefits,
        room_description: row.room_description,
        rate_plan_name: row.rate_plan_name,
        rate_plan_description: row.rate_plan_description,
        rate_terms: row.rate_terms,
        rate_source_label: row.rate_source_label,
        rate_kind: row.rate_kind,
        rate_label: row.rate_label,
        programme: row.programme,
        average_nightly_rate: row.average_nightly_rate,
        extras: row.extras,
        nightly_rates: row.nightly_rates,
        rate_notes: row.rate_notes,
        commissionable: row.commissionable,
        commission: row.commission,
      })),
    };
  });
  return grouped.sort(
    (a, b) => (a.default_cost ?? Number.POSITIVE_INFINITY) - (b.default_cost ?? Number.POSITIVE_INFINITY),
  );
}

export function hotelFactsFromRateOptions(
  hotel: string,
  options: NormalizedRateOption[],
): TeamRateHotelFacts | null {
  if (options.length === 0) return null;
  const raw = rawOf(options[0]!);
  const costs = options
    .map((row) => row.cost_internal)
    .filter((cost) => Number.isFinite(cost));
  const checkInTime =
    options
      .map((row) => asRawString(rawOf(row).hotel_check_in_time))
      .find((value): value is string => Boolean(value)) ?? null;
  const checkOutTime =
    options
      .map((row) => asRawString(rawOf(row).hotel_check_out_time))
      .find((value): value is string => Boolean(value)) ?? null;
  return {
    hotel: options[0]?.property_name ?? hotel,
    sabre_hotel_code: asRawString(raw.sabre_hotel_code),
    chain_name: asRawString(raw.hotel_chain_name),
    brand_name: asRawString(raw.hotel_brand_name),
    rating: asRawString(raw.hotel_rating),
    quality: asRawString(raw.hotel_quality),
    property_type: asRawString(raw.hotel_property_type),
    city: asRawString(raw.hotel_city),
    address: asRawString(raw.hotel_address),
    phone: asRawString(raw.hotel_phone),
    check_in_time: checkInTime,
    check_out_time: checkOutTime,
    amenities: asRawStringList(raw.hotel_amenities),
    amenity_details: amenityDetailsFromRaw(raw.hotel_amenity_details),
    images: asRawStringList(raw.hotel_images),
    cancellation_policy: asRawString(raw.hotel_cancellation_policy),
    guarantee_policy: asRawString(raw.hotel_guarantee_policy),
    deposit_policy: asRawString(raw.hotel_deposit_policy),
    rate_from: costs.length > 0 ? Math.min(...costs) : null,
    rate_to: costs.length > 0 ? Math.max(...costs) : null,
    currency: options[0]?.currency ?? null,
  };
}

export const MAX_COMPACT_ROOMS_PER_HOTEL = 20;
/** Compact multi-hotel shops keep fewer rooms so the MCP chat payload stays readable. */
export const MAX_COMPACT_ROOMS_MULTI_HOTEL = 8;

/** Compact room cap: 20 for one hotel, 8 when two or more hotels are shopped. */
export function compactMaxRoomsForShop(hotelCount: number): number {
  return hotelCount > 1
    ? MAX_COMPACT_ROOMS_MULTI_HOTEL
    : MAX_COMPACT_ROOMS_PER_HOTEL;
}

function toCompactOption(option: TeamRateOption): TeamRateOption {
  return {
    ...option,
    nightly_rates: [],
    room_amenities: [],
    extras: [],
    fee_lines: [],
    accepted_payment_cards: [],
    room_description: option.room_description,
    rate_plan_description: option.rate_plan_description,
    rate_terms: option.rate_terms,
  };
}

function toCompactRoomRate(
  rate: TeamRateRoomGroup["rates"][number],
): TeamRateRoomGroup["rates"][number] {
  return {
    ...rate,
    nightly_rates: [],
    extras: [],
    room_description: rate.room_description,
    rate_plan_description: rate.rate_plan_description,
    rate_terms: rate.rate_terms,
  };
}

function compactHotelFacts(
  facts: TeamRateHotelFacts | null,
): TeamRateHotelFacts | null {
  if (!facts) return null;
  return {
    ...facts,
    amenities: facts.amenities.slice(0, 12),
    amenity_details: facts.amenity_details.slice(0, 8),
    images: [],
  };
}

function isPartnerRate(rate: {
  programme?: string | null;
  rate_kind?: string | null;
}): boolean {
  if (rate.programme?.trim()) return true;
  const kind = rate.rate_kind?.trim() ?? "";
  if (!kind) return false;
  return (
    kind !== rateMessages.mcpRateKind.regular &&
    kind !== rateMessages.mcpRateKind.free_cancel &&
    kind !== rateMessages.mcpRateKind.package &&
    kind !== rateMessages.mcpRateKind.prepaid
  );
}

/** Compact keeps the lowest refundable rate, and keeps partner when it equals or beats public. */
function pickCompactShownRate(
  rates: TeamRateRoomGroup["rates"],
): TeamRateRoomGroup["rates"][number] | null {
  if (rates.length === 0) return null;
  const cheapestCost = Math.min(...rates.map((rate) => rate.cost_internal));
  const partners = rates
    .filter(
      (rate) =>
        isPartnerRate(rate) && rate.cost_internal <= cheapestCost + 0.009,
    )
    .sort((a, b) => {
      const byCost = a.cost_internal - b.cost_internal;
      if (byCost !== 0) return byCost;
      return (b.benefits?.length ?? 0) - (a.benefits?.length ?? 0);
    });
  if (partners[0]) return partners[0];
  return (
    rates
      .slice()
      .sort((a, b) => a.cost_internal - b.cost_internal)[0] ?? null
  );
}

export function packTeamRateHotel(input: {
  hotel: string;
  options: NormalizedRateOption[];
  resultIds: string[];
  compact?: boolean;
  refundableOnly?: boolean;
  maxRooms?: number;
}): {
  options: TeamRateOption[];
  allOptions: TeamRateOption[];
  rooms: TeamRateRoomGroup[];
  hotel_facts: TeamRateHotelFacts | null;
  total_options: number;
  total_rooms: number;
  truncated: boolean;
} {
  const allOptions = input.options.map((option, index) =>
    teamRateOptionFromNormalized(option, input.resultIds[index] ?? null),
  );

  const isCompact = input.compact === true;
  const refundableOnly =
    input.refundableOnly !== undefined ? input.refundableOnly : isCompact;

  const filtered = refundableOnly
    ? allOptions.filter((option) => option.refundable === true)
    : allOptions;

  if (!isCompact) {
    const rooms = groupTeamRateRooms(filtered);
    return {
      options: filtered,
      allOptions,
      rooms,
      hotel_facts: hotelFactsFromRateOptions(input.hotel, input.options),
      total_options: allOptions.length,
      total_rooms: rooms.length,
      truncated: false,
    };
  }

  const grouped = groupTeamRateRooms(filtered);
  const maxRooms = Math.max(1, input.maxRooms ?? MAX_COMPACT_ROOMS_PER_HOTEL);
  const totalRooms = grouped.length;
  const truncated = totalRooms > maxRooms;

  const compactRooms: TeamRateRoomGroup[] = grouped
    .slice(0, maxRooms)
    .map((group) => {
      const shownRate = pickCompactShownRate(group.rates);
      return {
        ...group,
        room_amenities: [],
        rates: shownRate ? [toCompactRoomRate(shownRate)] : [],
        meal_upgrades: [],
      };
    })
    .sort(
      (a, b) =>
        (a.rates[0]?.cost_internal ?? Number.POSITIVE_INFINITY) -
        (b.rates[0]?.cost_internal ?? Number.POSITIVE_INFINITY),
    );

  // Keep the compact shown option per capped room group for flat consumers.
  const used = new Set<TeamRateOption>();
  const compactOptions: TeamRateOption[] = [];
  for (const group of compactRooms) {
    const shown = group.rates[0];
    if (!shown) continue;
    const match = filtered.find((option) => {
      if (used.has(option)) return false;
      if (shown.rate_ref && option.rate_ref) return option.rate_ref === shown.rate_ref;
      return (
        (option.room_label ?? "") === (group.room_label ?? "") &&
        option.cost_internal === shown.cost_internal &&
        (option.board ?? "") === (shown.board ?? "") &&
        (option.rate_plan_name ?? "") === (shown.rate_plan_name ?? "") &&
        (option.programme ?? "") === (shown.programme ?? "") &&
        (option.rate_label ?? "") === (shown.rate_label ?? "") &&
        option.rate_source_label === shown.rate_source_label
      );
    });
    if (!match) continue;
    used.add(match);
    compactOptions.push(toCompactOption(match));
  }

  return {
    options: compactOptions,
    allOptions,
    rooms: compactRooms,
    hotel_facts: compactHotelFacts(
      hotelFactsFromRateOptions(input.hotel, input.options),
    ),
    total_options: allOptions.length,
    total_rooms: totalRooms,
    truncated,
  };
}

/** Cheapest overall vs cheapest refundable for MCP hotel compare. */
export function teamRateComparePlanning(
  hotel: string,
  options: TeamRateOption[],
): TeamRateComparePlanning | null {
  if (options.length === 0) return null;
  const ordered = options
    .slice()
    .sort((a, b) => a.cost_internal - b.cost_internal);
  const cheapest = ordered[0]!;
  const refundable = ordered.find((row) => row.refundable === true) ?? null;
  return {
    hotel: cheapest.property_name ?? hotel,
    rate_source_label: cheapest.rate_source_label,
    programme: cheapest.programme,
    cheapest_overall: cheapest.cost_internal,
    cheapest_refundable: refundable?.cost_internal ?? null,
    average_nightly: cheapest.average_nightly_rate,
    currency: cheapest.currency,
    refundable: cheapest.refundable,
    cancellation_deadline: cheapest.cancel_deadline,
    breakfast: cheapest.meals_included?.breakfast ?? null,
    default_meal: cheapest.board,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function slimMcpCommission(value: unknown): {
  percent: number | null;
  amount: number | null;
} | null {
  const row = asRecord(value);
  if (!row) return null;
  const percent = typeof row.percent === "number" ? row.percent : null;
  const amount = typeof row.amount === "number" ? row.amount : null;
  if (percent == null && amount == null) return null;
  return { percent, amount };
}

const MCP_SHOWN_RATE_KEYS = [
  "rate_label",
  "programme",
  "board",
  "refundable",
  "cancel_deadline",
  "cancellation_summary",
  "payment_timing",
  "prepaid",
  "tax_inclusive",
  "tax_amount",
  "fees_inclusive",
  "commissionable",
  "currency",
] as const;

function omitEmptyFields(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function shownRatesOf(
  rooms: Record<string, unknown>[],
): Record<string, unknown>[] {
  const rates: Record<string, unknown>[] = [];
  for (const group of rooms) {
    if (!Array.isArray(group.rates)) continue;
    for (const rate of group.rates) {
      const row = asRecord(rate);
      if (!row) continue;
      rates.push({
        ...row,
        currency: row.currency ?? group.currency ?? null,
        commission: slimMcpCommission(row.commission),
      });
    }
  }
  return rates;
}

function uniformShownValue(
  rates: Record<string, unknown>[],
  key: string,
): unknown {
  if (rates.length === 0) return undefined;
  const first = rates[0]?.[key];
  return rates.every((rate) => sameJson(rate[key], first)) ? first : undefined;
}

function benefitSetId(
  benefits: unknown,
  sets: Record<string, string[]>,
  index: { next: number },
): string | null {
  const lines = Array.isArray(benefits)
    ? benefits.filter((line): line is string => typeof line === "string" && Boolean(line.trim()))
    : [];
  if (lines.length === 0) return null;
  const key = JSON.stringify(lines);
  const existing = Object.entries(sets).find(([, value]) => JSON.stringify(value) === key);
  if (existing) return existing[0];
  const id = `b${index.next}`;
  index.next += 1;
  sets[id] = lines;
  return id;
}

function uniqueRoomDescription(
  roomDescription: unknown,
  planDescription: unknown,
  rateTerms: unknown,
): string | null {
  if (typeof roomDescription !== "string" || !roomDescription.trim()) return null;
  const room = roomDescription.trim();
  const plan = typeof planDescription === "string" ? planDescription.trim() : "";
  const terms = typeof rateTerms === "string" ? rateTerms.trim() : "";
  if (plan && terms && (room === `${plan} ${terms}` || room === `${plan}. ${terms}`)) {
    return null;
  }
  if (terms && room === terms) return null;
  if (plan && room === plan) return null;
  return room;
}

function compactMcpRoomRate(
  rate: Record<string, unknown>,
  shownRate: Record<string, unknown>,
  hotelPlan: string | null,
  benefitSets: Record<string, string[]>,
  benefitIndex: { next: number },
): Record<string, unknown> {
  const commission = slimMcpCommission(rate.commission);
  const plan =
    typeof rate.rate_plan_description === "string"
      ? rate.rate_plan_description.trim()
      : "";
  const terms =
    typeof rate.rate_terms === "string" ? rate.rate_terms.trim() : "";
  const row: Record<string, unknown> = {
    rate_ref: rate.rate_ref,
    stay_leg_id: rate.stay_leg_id,
    cost_internal: rate.cost_internal,
    average_nightly_rate: rate.average_nightly_rate,
    benefit_set: benefitSetId(rate.benefits, benefitSets, benefitIndex),
    rate_terms: terms || null,
    room_description: uniqueRoomDescription(
      rate.room_description,
      hotelPlan ?? plan,
      terms,
    ),
  };
  for (const key of MCP_SHOWN_RATE_KEYS) {
    if (key === "currency") continue;
    if (!sameJson(rate[key], shownRate[key])) row[key] = rate[key];
  }
  if (!sameJson(commission, shownRate.commission)) row.commission = commission;
  if (plan && plan !== hotelPlan) row.rate_plan_description = plan;
  if (
    typeof rate.meal_plan_description === "string" &&
    rate.meal_plan_description.trim() &&
    rate.meal_plan_description.trim() !== String(rate.board ?? shownRate.board ?? "")
  ) {
    row.meal_plan_description = rate.meal_plan_description.trim();
  }
  const compact = omitEmptyFields(row);
  if (typeof rate.cost_internal === "number") compact.cost_internal = rate.cost_internal;
  if (typeof rate.rate_ref === "string" && rate.rate_ref.trim()) {
    compact.rate_ref = rate.rate_ref.trim();
  }
  return compact;
}

function compactMcpHotelRooms(hotel: McpRateSearchHotel): {
  shown_rate?: Record<string, unknown>;
  benefit_sets?: Record<string, string[]>;
  rate_plan_description?: string;
  rooms: unknown;
} {
  if (!Array.isArray(hotel.rooms)) {
    return { rooms: hotel.rooms };
  }
  const groups = hotel.rooms
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => Boolean(row));
  const rates = shownRatesOf(groups);
  const shownRate = omitEmptyFields({
    ...Object.fromEntries(
      MCP_SHOWN_RATE_KEYS.map((key) => [key, uniformShownValue(rates, key)]),
    ),
    commission: uniformShownValue(rates, "commission"),
  });
  const hotelPlanValue = uniformShownValue(rates, "rate_plan_description");
  const hotelPlan =
    typeof hotelPlanValue === "string" && hotelPlanValue.trim()
      ? hotelPlanValue.trim()
      : null;
  const benefitSets: Record<string, string[]> = {};
  const benefitIndex = { next: 1 };
  const rooms = groups.map((group) => {
    const compactRates = Array.isArray(group.rates)
      ? group.rates
          .map((row) => asRecord(row))
          .filter((row): row is Record<string, unknown> => Boolean(row))
          .map((rate) =>
            compactMcpRoomRate(
              {
                ...rate,
                currency: rate.currency ?? group.currency ?? null,
              },
              shownRate,
              hotelPlan,
              benefitSets,
              benefitIndex,
            ),
          )
      : [];
    return omitEmptyFields({
      room_label: group.room_label,
      client_fit: group.client_fit,
      recommended_for_client: group.recommended_for_client,
      rates: compactRates,
    });
  });
  return {
    ...(Object.keys(shownRate).length > 0 ? { shown_rate: shownRate } : {}),
    ...(Object.keys(benefitSets).length > 0 ? { benefit_sets: benefitSets } : {}),
    ...(hotelPlan ? { rate_plan_description: hotelPlan } : {}),
    rooms,
  };
}

function slimMcpHotelFacts(facts: unknown): Record<string, unknown> | null {
  const row = asRecord(facts);
  if (!row) return null;
  return {
    hotel: row.hotel ?? null,
    address: row.address ?? null,
    city: row.city ?? null,
    check_in_time: row.check_in_time ?? null,
    check_out_time: row.check_out_time ?? null,
    currency: row.currency ?? null,
    rate_from: row.rate_from ?? null,
    rate_to: row.rate_to ?? null,
  };
}

type McpRateSearchHotel = {
  options?: unknown;
  rooms?: unknown;
  hotel_facts?: unknown;
  result_ids?: unknown;
};

/** MCP rates_search JSON: compact shown rows, no repeated hotel facts. */
export function slimTeamMcpRateSearchHotels<T extends McpRateSearchHotel>(
  hotels: T[],
): Array<
  Omit<T, "options" | "rooms" | "hotel_facts" | "result_ids"> & {
    rooms: unknown;
    hotel_facts: T["hotel_facts"];
    shown_rate?: Record<string, unknown>;
    benefit_sets?: Record<string, string[]>;
    rate_plan_description?: string;
  }
> {
  return hotels.map((hotel) => {
    const compact = compactMcpHotelRooms(hotel);
    const {
      result_ids: _resultIds,
      options: _options,
      rooms: _rooms,
      hotel_facts: _facts,
      ...rest
    } = hotel;
    const { rooms, ...compactRest } = compact;
    return {
      ...rest,
      ...compactRest,
      hotel_facts: (() => {
        const facts = slimMcpHotelFacts(hotel.hotel_facts);
        return facts ? omitEmptyFields(facts) : facts;
      })(),
      rooms,
    };
  });
}

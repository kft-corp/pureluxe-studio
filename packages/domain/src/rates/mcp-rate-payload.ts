import {
  occupancyRoomLabel,
  occupancyRoomStayFromRaw,
  occupancyRoomsOf,
  perRoomText,
  textIndicatesBreakfastIncluded,
  type NormalizedRateOption,
} from "@pureluxe/rates";
import {
  advisorCancelText,
  cancelTermsToday,
  mcpRateKindLabel,
  mcpRateKindOrder,
  mcpRateMealOrder,
  mcpRateSourceLabel,
  mcpRateTableLabel,
  rateMessages,
} from "@pureluxe/shared";
import { shareRateFacts } from "./share-rate-facts";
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
  /** Size from Sabre room text, such as 34 m² / 366 sq ft. */
  room_size: string | null;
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
  /** Same as board. 7.4 shown-row meal. */
  meal: string | null;
  /** Same as cost_internal. 7.4 stay total. */
  stay_total: number;
  /** Same as average_nightly_rate. 7.4 nightly average. */
  average_nightly: number | null;
  /** Payment text from the shop / price check. */
  payment: string | null;
  /** True after a matching GDS price check. */
  price_checked: boolean | null;
  /** False when a live GDS row was not confirmed by price check. */
  benefits_confirmed: boolean;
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
  /** Set when tax/fee amounts are missing from the stay currency, or the split does not add up. */
  tax_amount_note: string | null;
  fee_amount: number | null;
  tax_inclusive: boolean | null;
  fees_inclusive: boolean | null;
  refundable: boolean | null;
  cancel_deadline: string | null;
  cancel_penalty_nights: number | null;
  cancel_penalty_amount: number | null;
  prepaid: boolean | null;
  payment_timing: string | null;
  guarantee_type: string | null;
  guarantee_rule: string | null;
  accepted_payment_cards: string[];
  commissionable: boolean | null;
  commission: TeamRateCommission | null;
  extras: string[];
  benefits: string[];
  /** Contract extras that need a condition. Not room inclusions. */
  conditional_offers: string[];
  /** Contract offers that cover these dates but failed a stored eligibility rule. */
  offers_not_applied: string[];
  fee_lines: string[];
  nightly_rates: TeamRateNightly[];
  rate_terms: string | null;
  rate_notes: string[];
  limited_availability: boolean | null;
  advance_purchase: boolean | null;
  occupancy_adults: number | null;
  occupancy_children: number | null;
  /** True when this rate is one room (or one guest layout) of a mixed stay. */
  occupancy_room: boolean | null;
  occupancy_guests: string | null;
  occupancy_party_rooms: number | null;
  occupancy_party_adults: number | null;
  occupancy_party_children: number | null;
  max_occupancy: number | null;
  supplier_currency: string | null;
  supplier_amount_after_tax: number | null;
  default_meal: string | null;
  upgrade_from: string | null;
  upgrade_delta: number | null;
  /** Set when rooms have different guests: each room's own rate, tax, and terms. */
  room_rates?: TeamRoomRate[];
};

/** One room's own rate on a stay whose rooms have different guests. */
export type TeamRoomRate = Pick<
  TeamRateOption,
  | "room_name"
  | "bed"
  | "view"
  | "room_size"
  | "rate_plan_name"
  | "rate_label"
  | "programme"
  | "meal"
  | "stay_total"
  | "average_nightly"
  | "currency"
  | "refundable"
  | "cancel_deadline"
  | "cancellation_summary"
  | "cancel_penalty_nights"
  | "cancel_penalty_amount"
  | "payment"
  | "prepaid"
  | "guarantee_rule"
  | "amount_before_tax"
  | "amount_after_tax"
  | "tax_amount"
  | "tax_amount_note"
  | "tax_inclusive"
  | "fee_amount"
  | "fee_lines"
  | "fees_inclusive"
  | "benefits"
  | "room_description"
  | "rate_plan_description"
  | "commission"
> & {
  /** "Room for 2 adults". */
  guests: string;
  rooms: number;
  adults: number;
  children: number;
};

export type TeamRateRoomGroup = {
  room_name: string | null;
  room_label: string;
  room_type: string | null;
  bed: string | null;
  view: string | null;
  room_size: string | null;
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
    occupancy_room?: boolean | null;
    occupancy_guests?: string | null;
    room_name: string | null;
    board: string | null;
    meal: string | null;
    meal_plan_description: string | null;
    cost_internal: number;
    stay_total: number;
    currency: string;
    payment: string | null;
    price_checked: boolean | null;
    benefits_confirmed: boolean;
    upgrade_from: string | null;
    upgrade_delta: number | null;
    refundable: boolean | null;
    cancel_deadline: string | null;
    cancel_penalty_nights: number | null;
    cancel_penalty_amount: number | null;
    cancellation_summary: string | null;
    payment_summary: string | null;
    payment_timing: string | null;
    prepaid: boolean | null;
    tax_inclusive: boolean | null;
    tax_amount: number | null;
    tax_amount_note: string | null;
    fee_amount: number | null;
    fee_lines: string[];
    fees_inclusive: boolean | null;
    amount_before_tax: number | null;
    amount_after_tax: number | null;
    guarantee_type: string | null;
    guarantee_rule: string | null;
    inclusions: string[];
    benefits: string[];
    conditional_offers: string[];
    offers_not_applied: string[];
    room_description: string | null;
    rate_plan_name: string | null;
    rate_plan_description: string | null;
    rate_terms: string | null;
    rate_source_label: string;
    rate_kind: string;
    rate_label: string;
    programme: string | null;
    average_nightly_rate: number | null;
    average_nightly: number | null;
    extras: string[];
    nightly_rates: TeamRateNightly[];
    rate_notes: string[];
    commissionable: boolean | null;
    commission: TeamRateCommission | null;
    room_rates?: TeamRoomRate[];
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

function isLiveGdsSource(
  code: NormalizedRateOption["rate_source_code"],
): boolean {
  return code === "gds_public" || code === "gds_negotiated";
}

/**
 * Shown benefits stay in source wording.
 * GDS rows use the price-check list. Contract / paste use that source.
 * Hotel amenities are not copied in as filler.
 */
function shownBenefitLines(
  option: NormalizedRateOption,
  raw: Record<string, unknown>,
): string[] {
  if (isLiveGdsSource(option.rate_source_code)) {
    if (asRawBool(raw.price_checked) !== true) return [];
    return shortUniqueBenefitLines(
      filterLinesForConfirmedMeal(
        asRawStringList(raw.benefits),
        option.board,
        mealsFromRaw(raw),
      ),
    );
  }
  const sourceLines =
    asRawStringList(raw.benefits).length > 0
      ? asRawStringList(raw.benefits)
      : option.inclusions;
  return shortUniqueBenefitLines(
    filterLinesForConfirmedMeal(sourceLines, option.board, mealsFromRaw(raw)),
  );
}

/**
 * Tax amount only when stored in the stay currency.
 * A mismatched amount is left off. The note says why, so a missing amount
 * is not read as no tax.
 */
function taxAmountForShownRow(
  raw: Record<string, unknown>,
  stayCurrency: string,
): { amount: number | null; note: string | null } {
  const amount = asRawNumber(raw.tax_amount) ?? asRawNumber(raw.tax);
  if (amount == null) return { amount: null, note: null };
  const taxInclusive =
    asRawBool(raw.tax_inclusive) ?? asRawBool(raw.taxes_included);
  if (taxInclusive === true && amount === 0) {
    return { amount: null, note: null };
  }
  const taxCurrency = asRawString(raw.tax_currency);
  const stay = stayCurrency.trim().toUpperCase();
  if (taxCurrency && taxCurrency.trim().toUpperCase() !== stay) {
    return {
      amount: null,
      note: rateMessages.warn.taxAmountNotInStayCurrency(
        taxCurrency.trim().toUpperCase(),
        stay,
      ),
    };
  }
  return { amount, note: null };
}

/** Fee amount only when stored in the stay currency. */
function feeAmountForShownRow(
  raw: Record<string, unknown>,
  stayCurrency: string,
): { amount: number | null; note: string | null } {
  const amount = asRawNumber(raw.fee_amount);
  if (amount == null || amount === 0) return { amount: null, note: null };
  const feeCurrency = asRawString(raw.fee_currency);
  const stay = stayCurrency.trim().toUpperCase();
  if (feeCurrency && feeCurrency.trim().toUpperCase() !== stay) {
    return {
      amount: null,
      note: rateMessages.warn.feeAmountNotInStayCurrency(
        feeCurrency.trim().toUpperCase(),
        stay,
      ),
    };
  }
  return { amount, note: null };
}

function moneyNear(left: number, right: number): boolean {
  return Math.abs(left - right) <= 0.05;
}

/**
 * Stay total stays Sabre after-tax. If before + tax + fees does not reach
 * that total, keep the stay total and mark the split unconfirmed.
 */
function stayMoneySplitNote(input: {
  stayTotal: number;
  amountBeforeTax: number | null;
  amountAfterTax: number | null;
  taxAmount: number | null;
  feeAmount: number | null;
}): string | null {
  const after = input.amountAfterTax ?? input.stayTotal;
  if (!Number.isFinite(after) || input.amountBeforeTax == null) return null;
  const tax = input.taxAmount ?? 0;
  const fees = input.feeAmount ?? 0;
  const before = input.amountBeforeTax;
  if (
    moneyNear(before + tax, after) ||
    moneyNear(before + tax + fees, after)
  ) {
    return null;
  }
  return rateMessages.warn.taxFeeSplitUnconfirmed;
}

function joinMoneyNotes(
  ...notes: Array<string | null | undefined>
): string | null {
  const unique: string[] = [];
  for (const note of notes) {
    const text = note?.trim() ?? "";
    if (!text || unique.includes(text)) continue;
    unique.push(text);
  }
  return unique.length > 0 ? unique.join(" ") : null;
}

function notesWithTaxNote(
  notes: string[],
  taxNote: string | null,
): string[] {
  if (!taxNote) return notes;
  if (notes.some((note) => note === taxNote)) return notes;
  return [...notes, taxNote];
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

/**
 * Room cell uses the returned room_name.
 * Type, bed, and view stay on their own fields.
 */
export function teamRateRoomLabel(option: {
  room_name?: string | null;
  room_type?: string | null;
  bed?: string | null;
  view?: string | null;
  room_amenities?: string[] | null;
}): string {
  return option.room_name?.trim() || option.room_type?.trim() || "Room";
}

function titleCaseRoomCategory(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/**
 * Hotel category from Sabre room text, such as Hyde Park Suite.
 * RoomType alone collapses Belgravia and Hyde Park when bed and view match.
 */
export function hotelRoomCategoryName(
  roomDescription: string | null | undefined,
): string | null {
  const text = roomDescription?.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const match = text.match(
    /\b((?:[A-Za-z0-9][A-Za-z0-9' ]{0,48}?)(?:Junior Suite|Suite|Room))\b/i,
  );
  const raw = match?.[1]?.trim() ?? "";
  if (!raw || raw.length < 4 || raw.length > 48) return null;
  if (/^(CONNECTING|ACCESSIBLE)\b/i.test(raw)) return null;
  return titleCaseRoomCategory(raw);
}

/**
 * Sabre often glues a floor label onto the size:
 * "FLR 3-9.269 SQFT" is floors 3-9 and 269 sq ft, not 9.269.
 * Split lists use the same glue: "FLR 3-4 AND 6-8.603 SQFT" is 603 sq ft.
 * Strip that prefix before reading size.
 */
const FLOOR_TOKEN = String.raw`\d+(?:\s*[-–]\s*\d+)?`;
const FLOOR_LIST = String.raw`${FLOOR_TOKEN}(?:\s*(?:AND|&|,)\s*${FLOOR_TOKEN})*`;
const FLOOR_SIZE_PREFIX_RE = new RegExp(
  String.raw`\b(?:floors?|flrs?|fl)\.?\s*${FLOOR_LIST}\.(?=\d)`,
  "gi",
);

/**
 * Room size from Sabre room text. Uses only figures Sabre wrote.
 */
export function hotelRoomSize(
  roomDescription: string | null | undefined,
): string | null {
  const text = roomDescription
    ?.replace(/\s+/g, " ")
    .replace(FLOOR_SIZE_PREFIX_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  const both = text.match(
    /(\d+(?:\.\d+)?)\s*(?:M2|SQM|SQ\.?\s*M)\s*[-/]?\s*(\d+(?:\.\d+)?)\s*(?:FT2|SQFT|SQ\.?\s*FT)/i,
  );
  if (both?.[1] && both[2]) return `${both[1]} m² / ${both[2]} sq ft`;
  const metric = text.match(/(\d+(?:\.\d+)?)\s*(?:M2|SQM|SQ\.?\s*M)\b/i);
  const imperial = text.match(/(\d+(?:\.\d+)?)\s*(?:FT2|SQFT|SQ\.?\s*FT)\b/i);
  if (metric?.[1] && imperial?.[1]) return `${metric[1]} m² / ${imperial[1]} sq ft`;
  if (metric?.[1]) return `${metric[1]} m²`;
  if (imperial?.[1]) return `${imperial[1]} sq ft`;
  return null;
}

/** Sabre lists bed choices. Show them as or, not as beds in the same room. */
export function shownBedChoice(bed: string | null | undefined): string | null {
  const text = bed?.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (/\bor\b/i.test(text)) return text;
  const parts = text
    .split(/\s*,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts.join(" or ") : text;
}

function groupKey(option: TeamRateOption): string {
  return [
    (option.property_name ?? "").trim().toLowerCase(),
    (option.room_name ?? option.room_type ?? "room").trim().toLowerCase(),
    (option.bed ?? "").trim().toLowerCase(),
    (option.view ?? "").trim().toLowerCase(),
    (option.room_size ?? "").trim().toLowerCase(),
    option.occupancy_room
      ? `${option.occupancy_party_rooms ?? ""}|${option.occupancy_party_adults ?? ""}|${option.occupancy_party_children ?? ""}`
      : "",
  ].join("|");
}

function teamRoomRates(option: NormalizedRateOption): TeamRoomRate[] | undefined {
  return occupancyRoomsOf(option)?.map(({ group, quote }) => {
    const row = teamRateOptionFromNormalized(quote, null);
    return {
      guests: occupancyRoomLabel(group),
      rooms: group.rooms,
      adults: group.adults,
      children: group.children,
      room_name: row.room_name,
      bed: row.bed,
      view: row.view,
      room_size: row.room_size,
      rate_plan_name: row.rate_plan_name,
      rate_label: row.rate_label,
      programme: row.programme,
      meal: row.meal,
      stay_total: row.stay_total,
      average_nightly: row.average_nightly,
      currency: row.currency,
      refundable: row.refundable,
      cancel_deadline: row.cancel_deadline,
      cancellation_summary: row.cancellation_summary,
      cancel_penalty_nights: row.cancel_penalty_nights,
      cancel_penalty_amount: row.cancel_penalty_amount,
      payment: row.payment,
      prepaid: row.prepaid,
      guarantee_rule: row.guarantee_rule,
      amount_before_tax: row.amount_before_tax,
      amount_after_tax: row.amount_after_tax,
      tax_amount: row.tax_amount,
      tax_amount_note: row.tax_amount_note,
      tax_inclusive: row.tax_inclusive,
      fee_amount: row.fee_amount,
      fee_lines: row.fee_lines,
      fees_inclusive: row.fees_inclusive,
      benefits: row.benefits,
      room_description: row.room_description,
      rate_plan_description: row.rate_plan_description,
      commission: row.commission,
    };
  });
}

/** Pack one stored option for MCP. Drops opaque supplier raw. */
export function teamRateOptionFromNormalized(
  option: NormalizedRateOption,
  rateRef: string | null,
): TeamRateOption {
  const raw = rawOf(option);
  const roomRates = teamRoomRates(option);
  const occupancyRoom = occupancyRoomStayFromRaw(raw);
  const occupancyGuests = occupancyRoom
    ? occupancyRoomLabel({
        adults: Math.max(1, Math.round(occupancyRoom.adults / occupancyRoom.rooms)),
        children: Math.max(0, Math.round(occupancyRoom.children / occupancyRoom.rooms)),
        rooms: occupancyRoom.rooms,
      })
    : null;
  // Keep Sabre RoomType separate from the returned room name.
  const roomType = asRawString(raw.room_type);
  const bed = shownBedChoice(asRawString(raw.bed_type));
  const view = asRawString(raw.room_view);
  const roomAmenities = asRawStringList(raw.room_amenities);
  const programme = asRawString(raw.programme);
  const ratePlanType =
    asRawString(raw.rate_plan_type_description) ?? asRawString(raw.rate_plan_type);
  const ratePlanName = asRawString(raw.rate_plan_name);
  const mappedRoom = option.room_name?.trim() ?? "";
  const roomDescription = asRawString(raw.room_description);
  const categoryRoom = hotelRoomCategoryName(roomDescription);
  const roomName =
    categoryRoom ||
    (mappedRoom &&
    ratePlanName &&
    mappedRoom.toLowerCase() === ratePlanName.toLowerCase()
      ? roomType || mappedRoom
      : option.room_name);
  const ratePlanDescription = asRawString(raw.rate_plan_description);
  const prepaid = asRawBool(raw.prepaid);
  const paymentTiming = asRawString(raw.payment_timing);
  const cancelFacts = {
    refundable: asRawBool(raw.refundable),
    deadline: asRawString(raw.cancel_deadline),
    summary: option.cancellation_summary,
    penaltyNights: asRawNumber(raw.cancel_penalty_nights),
  };
  // Stated as of today. The saved row keeps the supplier's own flag and deadline.
  const refundable = cancelTermsToday(cancelFacts).refundable;
  const packageRate = isPackageRate(raw, {
    rate_plan_type: ratePlanType,
    rate_plan_name: ratePlanName,
    rate_plan_description: ratePlanDescription,
  });
  const taxShown = taxAmountForShownRow(raw, option.currency);
  const feeShown = feeAmountForShownRow(raw, option.currency);
  const moneyNote = joinMoneyNotes(
    taxShown.note,
    feeShown.note,
    stayMoneySplitNote({
      stayTotal: option.cost_internal,
      amountBeforeTax: asRawNumber(raw.amount_before_tax),
      amountAfterTax: asRawNumber(raw.amount_after_tax),
      taxAmount: taxShown.amount,
      feeAmount: feeShown.amount,
    }),
  );
  return {
    property_id: option.property_id,
    property_name: option.property_name,
    room_name: roomName,
    room_label: occupancyGuests
      ? `${teamRateRoomLabel({ room_name: roomName, room_type: roomType })} · ${occupancyGuests}`
      : teamRateRoomLabel({
          room_name: roomName,
          room_type: roomType,
        }),
    room_type: roomType,
    bed,
    view,
    room_size: hotelRoomSize(roomDescription),
    room_description: roomDescription,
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
      cancel_deadline: asRawString(raw.cancel_deadline),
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
    cancellation_summary: roomRates
      ? perRoomText(
          roomRates.map((room) => ({ label: room.guests, text: room.cancellation_summary })),
        )
      : advisorCancelText(cancelFacts),
    payment_summary: option.payment_summary,
    availability_status: option.availability_status,
    recommended: option.recommended,
    rate_ref: rateRef,
    meal: option.board,
    stay_total: option.cost_internal,
    average_nightly: averageNightlyRate(
      option.cost_internal,
      option.check_in,
      option.check_out,
      asRawNumber(raw.average_nightly_rate),
    ),
    payment: option.payment_summary,
    price_checked: asRawBool(raw.price_checked),
    benefits_confirmed: isLiveGdsSource(option.rate_source_code)
      ? asRawBool(raw.price_checked) === true
      : true,
    rate_plan_name: ratePlanName,
    product_code: null,
    meal_plan_code: null,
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
    tax_amount: taxShown.amount,
    tax_amount_note: moneyNote,
    fee_amount: feeShown.amount,
    tax_inclusive:
      asRawBool(raw.tax_inclusive) ?? asRawBool(raw.taxes_included),
    fees_inclusive: asRawBool(raw.fees_inclusive),
    refundable,
    cancel_deadline: asRawString(raw.cancel_deadline),
    cancel_penalty_nights: asRawNumber(raw.cancel_penalty_nights),
    cancel_penalty_amount: asRawNumber(raw.cancel_penalty_amount),
    prepaid,
    payment_timing: paymentTiming,
    guarantee_type: asRawString(raw.guarantee_type),
    guarantee_rule: asRawString(raw.guarantee_rule),
    accepted_payment_cards: asRawStringList(raw.accepted_payment_cards),
    commissionable: asRawBool(raw.commissionable),
    commission: commissionFromRaw(raw.commission),
    extras: asRawStringList(raw.room_extra_lines),
    benefits: shownBenefitLines(option, raw),
    conditional_offers: asRawStringList(raw.conditional_offers),
    offers_not_applied: asRawStringList(raw.offers_not_applied),
    fee_lines: asRawStringList(raw.fee_lines),
    nightly_rates: nightlyFromRaw(raw.nightly_rates),
    rate_terms: asRawString(raw.rate_terms),
    rate_notes: notesWithTaxNote(asRawStringList(raw.rate_notes), moneyNote),
    limited_availability: asRawBool(raw.limited_availability),
    advance_purchase: asRawBool(raw.advance_purchase),
    occupancy_adults: asRawNumber(raw.occupancy_adults),
    occupancy_children: asRawNumber(raw.occupancy_children),
    occupancy_room: occupancyRoom ? true : null,
    occupancy_guests: occupancyGuests,
    occupancy_party_rooms: occupancyRoom?.rooms ?? null,
    occupancy_party_adults: occupancyRoom?.adults ?? null,
    occupancy_party_children: occupancyRoom?.children ?? null,
    max_occupancy: asRawNumber(raw.max_occupancy),
    supplier_currency: asRawString(raw.supplier_currency),
    supplier_amount_after_tax: asRawNumber(raw.supplier_amount_after_tax),
    default_meal: null,
    upgrade_from: null,
    upgrade_delta: null,
    ...(roomRates ? { room_rates: roomRates } : {}),
  };
}

/** Same returned room name, bed, and view. Cheapest meal is the default. */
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
    const categoryName = base.room_name?.trim() || base.room_type;
    return {
      room_name: categoryName,
      room_label: base.occupancy_guests
        ? `${teamRateRoomLabel({
            room_name: categoryName,
            room_type: base.room_type,
          })} · ${base.occupancy_guests}`
        : teamRateRoomLabel({
            room_name: categoryName,
            room_type: base.room_type,
          }),
      room_type: base.room_type,
      bed: base.bed,
      view: base.view,
      room_size: base.room_size,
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
        occupancy_room: row.occupancy_room,
        occupancy_guests: row.occupancy_guests,
        room_name: categoryName ?? row.room_name,
        board: row.board,
        meal: row.meal,
        meal_plan_description: row.meal_plan_description,
        cost_internal: row.cost_internal,
        stay_total: row.stay_total,
        currency: row.currency,
        payment: row.payment,
        price_checked: row.price_checked,
        benefits_confirmed: row.benefits_confirmed,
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
        tax_amount_note: row.tax_amount_note,
        fee_amount: row.fee_amount,
        fee_lines: row.fee_lines,
        fees_inclusive: row.fees_inclusive,
        amount_before_tax: row.amount_before_tax,
        amount_after_tax: row.amount_after_tax,
        cancel_penalty_nights: row.cancel_penalty_nights,
        cancel_penalty_amount: row.cancel_penalty_amount,
        guarantee_type: row.guarantee_type,
        guarantee_rule: row.guarantee_rule,
        inclusions: row.inclusions,
        benefits: row.benefits,
        conditional_offers: row.conditional_offers,
        offers_not_applied: row.offers_not_applied,
        room_description: row.room_description,
        rate_plan_name: row.rate_plan_name,
        rate_plan_description: row.rate_plan_description,
        rate_terms: row.rate_terms,
        rate_source_label: row.rate_source_label,
        rate_kind: row.rate_kind,
        rate_label: row.rate_label,
        programme: row.programme,
        average_nightly_rate: row.average_nightly_rate,
        average_nightly: row.average_nightly,
        extras: row.extras,
        nightly_rates: row.nightly_rates,
        rate_notes: row.rate_notes,
        commissionable: row.commissionable,
        commission: row.commission,
        ...(row.room_rates ? { room_rates: row.room_rates } : {}),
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
    teamRateOptionFromNormalized(
      option,
      input.resultIds[index]?.trim() ? input.resultIds[index]! : null,
    ),
  );

  const isCompact = input.compact === true;
  const refundableOnly =
    input.refundableOnly !== undefined ? input.refundableOnly : isCompact;

  const stillRefundable = refundableOnly
    ? allOptions.filter((option) => option.refundable !== false)
    : allOptions;
  // Close to arrival nothing may be refundable any more. Those rates still sell.
  const filtered = stillRefundable.length > 0 ? stillRefundable : allOptions;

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
      const optionRoom = (option.room_name ?? option.room_type ?? "")
        .trim()
        .toLowerCase();
      const shownRoom = (group.room_name ?? group.room_type ?? shown.room_name ?? "")
        .trim()
        .toLowerCase();
      return (
        optionRoom === shownRoom &&
        (option.bed ?? "") === (group.bed ?? "") &&
        (option.view ?? "") === (group.view ?? "") &&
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

function comparePlanningOrder(a: TeamRateOption, b: TeamRateOption): number {
  const byCost = a.cost_internal - b.cost_internal;
  if (byCost !== 0) return byCost;
  // Same stay total: keep the partner row that compact actually shows.
  return Number(isPartnerRate(b)) - Number(isPartnerRate(a));
}

function compareBreakfastFlag(option: TeamRateOption): boolean | null {
  if (option.meals_included?.breakfast === true) return true;
  const meal = (option.board ?? option.meal ?? "").trim();
  if (/breakfast|half[\s-]?board|full[\s-]?board|all[\s-]?inclus/i.test(meal)) {
    return true;
  }
  if (option.meals_included?.breakfast === false) return false;
  if (/^(ro|room only|room-only)$/i.test(meal)) return false;
  return option.meals_included?.breakfast ?? null;
}

/** Cheapest overall vs cheapest refundable for MCP hotel compare. */
export function teamRateComparePlanning(
  hotel: string,
  options: TeamRateOption[],
): TeamRateComparePlanning | null {
  if (options.length === 0) return null;
  const ordered = options.slice().sort(comparePlanningOrder);
  const cheapest = ordered[0]!;
  const refundable = ordered.find((row) => row.refundable === true) ?? null;
  const shown = refundable ?? cheapest;
  return {
    hotel: shown.property_name ?? hotel,
    rate_source_label: shown.rate_source_label,
    programme: shown.programme,
    cheapest_overall: cheapest.cost_internal,
    cheapest_refundable: refundable?.cost_internal ?? null,
    average_nightly: shown.average_nightly_rate,
    currency: shown.currency,
    refundable: shown.refundable,
    cancellation_deadline: shown.cancel_deadline,
    breakfast: compareBreakfastFlag(shown),
    default_meal: shown.board,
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

function asBenefitLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((line): line is string => typeof line === "string" && Boolean(line.trim()))
    .map((line) => line.trim());
}

function sameBenefitLines(left: string[], right: string[]): boolean {
  if (left.length === 0 || left.length !== right.length) return false;
  return left.every(
    (line, index) => line.toLowerCase() === (right[index] ?? "").toLowerCase(),
  );
}

function asNightlyRates(value: unknown): TeamRateNightly[] {
  return nightlyFromRaw(value);
}

function isRoomOnlyMeal(value: string | null): boolean {
  return !value || /^(ro|room only|room-only)$/i.test(value);
}

function shownBoardLabel(value: string | null): string | null {
  const raw = value?.trim() || null;
  if (!raw) return null;
  const key = raw.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (key === "ro" || key === "room only" || key === "roomonly") return "Room only";
  if (
    key === "bb" ||
    key === "bed and breakfast" ||
    key === "breakfast" ||
    key === "b&b"
  ) {
    return "Breakfast";
  }
  if (key === "hb" || key === "half board") return "Half board";
  if (key === "fb" || key === "full board") return "Full board";
  if (key === "ai" || key === "all inclusive" || key === "allinclusive") {
    return "All inclusive";
  }
  return raw;
}

/** Plan name / English breakfast win over a stored Room only meal. */
function shownMealFromRate(rate: Record<string, unknown>): string | null {
  const meal = shownBoardLabel(
    (typeof rate.meal === "string" && rate.meal.trim()) ||
      (typeof rate.board === "string" && rate.board.trim()) ||
      null,
  );
  // Joined plan names cover every room, so breakfast in one is not breakfast in all.
  if (Array.isArray(rate.room_rates)) return meal;
  const planName =
    typeof rate.rate_plan_name === "string" ? rate.rate_plan_name.trim() : "";
  const planDesc =
    typeof rate.rate_plan_description === "string"
      ? rate.rate_plan_description.trim()
      : "";
  const mealDesc =
    typeof rate.meal_plan_description === "string"
      ? rate.meal_plan_description.trim()
      : "";
  const roomName =
    typeof rate.room_name === "string" ? rate.room_name.trim() : "";
  const roomDesc =
    typeof rate.room_description === "string"
      ? rate.room_description.trim()
      : "";
  const breakfast =
    textIndicatesBreakfastIncluded(planName) ||
    textIndicatesBreakfastIncluded(roomName) ||
    textIndicatesBreakfastIncluded(roomDesc) ||
    textIndicatesBreakfastIncluded(mealDesc) ||
    textIndicatesBreakfastIncluded(planDesc);
  if (breakfast && isRoomOnlyMeal(meal)) return "Breakfast";
  return meal;
}

function shownCategoryRoomName(
  rateRoom: string,
  planName: string,
  roomType: string,
  groupRoom: string,
): string | null {
  if (
    rateRoom &&
    planName &&
    rateRoom.toLowerCase() === planName.toLowerCase()
  ) {
    return roomType || groupRoom || rateRoom;
  }
  if (
    groupRoom &&
    planName &&
    groupRoom.toLowerCase() === planName.toLowerCase()
  ) {
    return roomType || rateRoom || groupRoom;
  }
  return rateRoom || groupRoom || roomType || null;
}

/**
 * One shown MCP rate. Facts stay on this row.
 * Missing Sabre fields are left out. They are not copied from the hotel.
 */
function shownMcpRoomRate(
  rate: Record<string, unknown>,
  group: Record<string, unknown>,
): Record<string, unknown> {
  const rateRoom =
    typeof rate.room_name === "string" ? rate.room_name.trim() : "";
  const planName =
    typeof rate.rate_plan_name === "string" ? rate.rate_plan_name.trim() : "";
  const groupRoom =
    typeof group.room_name === "string" ? group.room_name.trim() : "";
  const roomType =
    (typeof group.room_type === "string" && group.room_type.trim()) ||
    (typeof rate.room_type === "string" && rate.room_type.trim()) ||
    "";
  const roomDescription =
    typeof rate.room_description === "string" ? rate.room_description : null;
  const roomName =
    hotelRoomCategoryName(roomDescription) ||
    shownCategoryRoomName(rateRoom, planName, roomType, groupRoom);
  const roomSize =
    (typeof rate.room_size === "string" && rate.room_size.trim()) ||
    hotelRoomSize(roomDescription) ||
    (typeof group.room_size === "string" && group.room_size.trim()) ||
    null;
  const stayTotal =
    typeof rate.stay_total === "number"
      ? rate.stay_total
      : typeof rate.cost_internal === "number"
        ? rate.cost_internal
        : null;
  const meal = shownMealFromRate(rate);
  const payment =
    (typeof rate.payment === "string" && rate.payment.trim()) ||
    (typeof rate.payment_summary === "string" && rate.payment_summary.trim()) ||
    null;
  const averageNightly =
    typeof rate.average_nightly === "number"
      ? rate.average_nightly
      : typeof rate.average_nightly_rate === "number"
        ? rate.average_nightly_rate
        : null;
  const benefits = shortUniqueBenefitLines(asBenefitLines(rate.benefits));
  const nightly = asNightlyRates(rate.nightly_rates);
  const row = omitEmptyFields({
    room_name: roomName,
    room_type: roomType || null,
    bed: shownBedChoice(
      (typeof group.bed === "string" && group.bed) ||
        (typeof rate.bed === "string" && rate.bed) ||
        null,
    ),
    view: group.view ?? rate.view ?? null,
    room_size: roomSize,
    rate_ref: rate.rate_ref,
    stay_leg_id: rate.stay_leg_id,
    occupancy_room: rate.occupancy_room === true ? true : group.occupancy_room === true ? true : null,
    occupancy_guests:
      (typeof rate.occupancy_guests === "string" && rate.occupancy_guests.trim()) ||
      (typeof group.occupancy_guests === "string" && group.occupancy_guests.trim()) ||
      null,
    stay_total: stayTotal,
    average_nightly: averageNightly,
    currency: rate.currency ?? group.currency ?? null,
    meal,
    meal_plan_description: rate.meal_plan_description,
    refundable: rate.refundable,
    cancel_deadline: rate.cancel_deadline,
    cancellation_summary: rate.cancellation_summary,
    payment,
    payment_timing: rate.payment_timing,
    prepaid: rate.prepaid,
    amount_before_tax: rate.amount_before_tax,
    amount_after_tax: rate.amount_after_tax,
    tax_amount: rate.tax_amount,
    tax_amount_note: rate.tax_amount_note,
    fee_amount: rate.fee_amount,
    fee_lines: asBenefitLines(rate.fee_lines),
    tax_inclusive: rate.tax_inclusive,
    fees_inclusive: rate.fees_inclusive,
    guarantee_type: rate.guarantee_type,
    guarantee_rule: rate.guarantee_rule,
    cancel_penalty_nights: rate.cancel_penalty_nights,
    cancel_penalty_amount: rate.cancel_penalty_amount,
    benefits,
    conditional_offers: asBenefitLines(rate.conditional_offers),
    offers_not_applied: asBenefitLines(rate.offers_not_applied),
    benefits_confirmed: rate.benefits_confirmed,
    price_checked: rate.price_checked,
    room_description: rate.room_description,
    rate_plan_name: rate.rate_plan_name,
    rate_plan_description: rate.rate_plan_description,
    rate_terms: rate.rate_terms,
    rate_label: rate.rate_label,
    rate_kind: rate.rate_kind,
    rate_source_label: rate.rate_source_label,
    programme: rate.programme,
    commissionable: rate.commissionable,
    commission: slimMcpCommission(rate.commission),
    inclusions:
      (typeof rate.rate_source_label === "string" &&
        /contracted/i.test(rate.rate_source_label)) ||
      sameBenefitLines(asBenefitLines(rate.inclusions), benefits)
        ? undefined
        : asBenefitLines(rate.inclusions),
    rate_notes: asBenefitLines(rate.rate_notes),
    extras: asBenefitLines(rate.extras),
    nightly_rates: nightly,
    room_rates: Array.isArray(rate.room_rates)
      ? rate.room_rates.map((room) => omitEmptyFields(room as Record<string, unknown>))
      : null,
    client_fit: rate.client_fit ?? group.client_fit,
    recommended_for_client:
      rate.recommended_for_client ?? group.recommended_for_client,
  });
  // Empty benefits are a real shop fact. Do not hide them.
  row.benefits = benefits;
  if (typeof rate.benefits_confirmed === "boolean") {
    row.benefits_confirmed = rate.benefits_confirmed;
  }
  if (stayTotal != null) {
    row.stay_total = stayTotal;
  }
  if (typeof rate.rate_ref === "string" && rate.rate_ref.trim()) {
    row.rate_ref = rate.rate_ref.trim();
  }
  if (rate.refundable === false) row.refundable = false;
  if (rate.tax_inclusive === false) row.tax_inclusive = false;
  if (typeof rate.tax_amount_note === "string" && rate.tax_amount_note.trim()) {
    row.tax_amount_note = rate.tax_amount_note.trim();
  }
  if (rate.prepaid === false) row.prepaid = false;
  return row;
}

function asShownString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asShownNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asShownBool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asShownStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter((line): line is string => typeof line === "string" && Boolean(line.trim()))
    .map((line) => line.trim());
}

/**
 * Confirmed shown-row JSON stored on the shop.
 * rate_ref is attached later from the result id.
 */
export function confirmedShownRowFromOption(
  option: TeamRateOption,
): Record<string, unknown> {
  const shown = shownMcpRoomRate(
    option as unknown as Record<string, unknown>,
    option as unknown as Record<string, unknown>,
  );
  delete shown.rate_ref;
  delete shown.client_fit;
  delete shown.recommended_for_client;
  delete shown.stay_leg_id;
  return shown;
}

/** Stored shown-row JSON, or null when this shop predates confirmed-row storage. */
export function confirmedShownRowFromRaw(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  return asRecord(raw.shown_row);
}

/**
 * Overlay the stored confirmed shown row onto a rebuilt option.
 * Snapshot and cache reuse must copy these fields, not rebuild them.
 */
export function overlayConfirmedShownRow(
  option: TeamRateOption,
  shown: Record<string, unknown>,
): TeamRateOption {
  const storedRoom = asShownString(shown.room_name) ?? option.room_name;
  const planName = asShownString(shown.rate_plan_name) ?? option.rate_plan_name;
  const roomType = asShownString(shown.room_type) ?? option.room_type;
  const categoryRoom = hotelRoomCategoryName(
    asShownString(shown.room_description) ?? option.room_description,
  );
  const roomName =
    categoryRoom ||
    (storedRoom &&
    planName &&
    storedRoom.toLowerCase() === planName.toLowerCase()
      ? roomType || storedRoom
      : storedRoom);
  const meal =
    shownMealFromRate({
      meal: asShownString(shown.meal) ?? option.meal,
      board: asShownString(shown.board) ?? option.board,
      room_name: roomName,
      room_description:
        asShownString(shown.room_description) ?? option.room_description,
      rate_plan_name: planName,
      rate_plan_description:
        asShownString(shown.rate_plan_description) ?? option.rate_plan_description,
      meal_plan_description:
        asShownString(shown.meal_plan_description) ?? option.meal_plan_description,
      room_rates: option.room_rates,
    }) ?? option.board;
  const stayTotal =
    asShownNumber(shown.stay_total) ??
    asShownNumber(shown.cost_internal) ??
    option.cost_internal;
  const averageNightly =
    asShownNumber(shown.average_nightly) ??
    asShownNumber(shown.average_nightly_rate) ??
    option.average_nightly_rate;
  const benefits = asShownStringList(shown.benefits);
  const inclusions = asShownStringList(shown.inclusions);
  return {
    ...option,
    room_name: roomName,
    room_label:
      asShownString(shown.room_label) &&
      planName &&
      asShownString(shown.room_label)!.toLowerCase() === planName.toLowerCase()
        ? roomName
        : (asShownString(shown.room_label) ?? roomName ?? option.room_label),
    room_type: asShownString(shown.room_type) ?? option.room_type,
    bed: shownBedChoice(asShownString(shown.bed) ?? option.bed),
    view: asShownString(shown.view) ?? option.view,
    room_size:
      asShownString(shown.room_size) ??
      hotelRoomSize(asShownString(shown.room_description) ?? option.room_description) ??
      option.room_size,
    room_description: asShownString(shown.room_description) ?? option.room_description,
    board: meal,
    meal,
    meal_plan_description:
      asShownString(shown.meal_plan_description) ?? option.meal_plan_description,
    currency: asShownString(shown.currency) ?? option.currency,
    cost_internal: stayTotal,
    stay_total: stayTotal,
    average_nightly: averageNightly,
    average_nightly_rate: averageNightly,
    refundable: asShownBool(shown.refundable) ?? option.refundable,
    cancel_deadline: asShownString(shown.cancel_deadline) ?? option.cancel_deadline,
    cancel_penalty_nights:
      asShownNumber(shown.cancel_penalty_nights) ?? option.cancel_penalty_nights,
    cancel_penalty_amount:
      asShownNumber(shown.cancel_penalty_amount) ?? option.cancel_penalty_amount,
    cancellation_summary:
      asShownString(shown.cancellation_summary) ?? option.cancellation_summary,
    payment: asShownString(shown.payment) ?? option.payment,
    payment_summary:
      asShownString(shown.payment_summary) ??
      asShownString(shown.payment) ??
      option.payment_summary,
    payment_timing: asShownString(shown.payment_timing) ?? option.payment_timing,
    prepaid: asShownBool(shown.prepaid) ?? option.prepaid,
    amount_before_tax:
      asShownNumber(shown.amount_before_tax) ?? option.amount_before_tax,
    amount_after_tax:
      asShownNumber(shown.amount_after_tax) ?? option.amount_after_tax,
    tax_amount: asShownNumber(shown.tax_amount) ?? option.tax_amount,
    tax_amount_note: asShownString(shown.tax_amount_note) ?? option.tax_amount_note,
    fee_amount: asShownNumber(shown.fee_amount) ?? option.fee_amount,
    fee_lines: asShownStringList(shown.fee_lines) ?? option.fee_lines,
    tax_inclusive: asShownBool(shown.tax_inclusive) ?? option.tax_inclusive,
    fees_inclusive: asShownBool(shown.fees_inclusive) ?? option.fees_inclusive,
    guarantee_type: asShownString(shown.guarantee_type) ?? option.guarantee_type,
    guarantee_rule: asShownString(shown.guarantee_rule) ?? option.guarantee_rule,
    benefits: benefits ? shortUniqueBenefitLines(benefits) : option.benefits,
    conditional_offers:
      asShownStringList(shown.conditional_offers) ??
      option.conditional_offers ??
      [],
    offers_not_applied:
      asShownStringList(shown.offers_not_applied) ??
      option.offers_not_applied ??
      [],
    benefits_confirmed:
      asShownBool(shown.benefits_confirmed) ?? option.benefits_confirmed,
    price_checked: asShownBool(shown.price_checked) ?? option.price_checked,
    rate_plan_name: asShownString(shown.rate_plan_name) ?? option.rate_plan_name,
    rate_plan_description:
      asShownString(shown.rate_plan_description) ?? option.rate_plan_description,
    rate_terms: asShownString(shown.rate_terms) ?? option.rate_terms,
    rate_label: asShownString(shown.rate_label) ?? option.rate_label,
    rate_kind: asShownString(shown.rate_kind) ?? option.rate_kind,
    rate_source_label:
      asShownString(shown.rate_source_label) ?? option.rate_source_label,
    programme: asShownString(shown.programme) ?? option.programme,
    commissionable: asShownBool(shown.commissionable) ?? option.commissionable,
    inclusions: inclusions ?? benefits ?? option.inclusions,
    nightly_rates:
      Array.isArray(shown.nightly_rates) && shown.nightly_rates.length > 0
        ? nightlyFromRaw(shown.nightly_rates)
        : option.nightly_rates,
    extras: asShownStringList(shown.extras) ?? option.extras,
    rate_notes: asShownStringList(shown.rate_notes) ?? option.rate_notes,
  };
}

/** One MCP shown rate from a packed or stored row. */
export function shownTeamMcpRate(
  rate: Record<string, unknown>,
): Record<string, unknown> {
  return shownMcpRoomRate(rate, rate);
}

/** Snapshot room groups in the same shown-row shape as rates_search. */
export function slimTeamMcpRateGroups(rooms: unknown): unknown {
  return shownMcpHotelRooms({ rooms });
}

function shownMcpHotelRooms(hotel: McpRateSearchHotel): unknown {
  if (!Array.isArray(hotel.rooms)) return hotel.rooms;
  return hotel.rooms
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((group) => {
      const rates = Array.isArray(group.rates)
        ? group.rates
            .map((row) => asRecord(row))
            .filter((row): row is Record<string, unknown> => Boolean(row))
            .map((rate) => shownMcpRoomRate(rate, group))
        : [];
      const groupRoom =
        typeof group.room_name === "string" ? group.room_name.trim() : "";
      const groupType =
        typeof group.room_type === "string" ? group.room_type.trim() : "";
      const planNamedGroup = rates.some((rate) => {
        const plan =
          typeof rate.rate_plan_name === "string" ? rate.rate_plan_name.trim() : "";
        return Boolean(plan && groupRoom && plan.toLowerCase() === groupRoom.toLowerCase());
      });
      const categoryName = planNamedGroup ? groupRoom || groupType : groupRoom || groupType;
      const shownRoomName = categoryName || group.room_name;
      const firstRate = rates[0];
      const shown = omitEmptyFields({
        room_name: shownRoomName,
        room_type: groupType || group.room_type,
        bed: shownBedChoice(typeof group.bed === "string" ? group.bed : null),
        view: group.view,
        room_size:
          (typeof group.room_size === "string" && group.room_size.trim()) ||
          (typeof firstRate?.room_size === "string" && firstRate.room_size.trim()) ||
          hotelRoomSize(
            typeof firstRate?.room_description === "string"
              ? firstRate.room_description
              : null,
          ),
        client_fit: group.client_fit,
        recommended_for_client: group.recommended_for_client,
      });
      shown.rates = rates;
      return shown;
    });
}

/** Every room and rate, with repeated facts said once. */
function sharedHotelRates(hotel: McpRateSearchHotel): {
  rooms: unknown;
  every_rate?: Record<string, unknown>;
  plans?: Record<string, Record<string, unknown>>;
} {
  const rooms = shownMcpHotelRooms(hotel);
  return Array.isArray(rooms) ? shareRateFacts(rooms) : { rooms };
}

/** Drop empty Studio leftovers from the MCP rates_search host JSON. */
export function slimMcpRateSearchContext<T extends Record<string, unknown>>(
  result: T,
): T {
  const next = { ...result };
  if (typeof next.notes !== "string" || !next.notes.trim()) {
    delete next.notes;
  }
  if (typeof next.preference !== "string" || !next.preference.trim()) {
    delete next.preference;
  }
  if (
    next.client_note == null ||
    (typeof next.client_note === "string" && !next.client_note.trim())
  ) {
    delete next.client_note;
  }
  return next;
}

export function slimMcpHotelFacts(facts: unknown): Record<string, unknown> | null {
  const row = asRecord(facts);
  if (!row) return null;
  return {
    hotel: row.hotel ?? null,
    sabre_hotel_code: row.sabre_hotel_code ?? null,
    chain_name: row.chain_name ?? null,
    brand_name: row.brand_name ?? null,
    rating: row.rating ?? null,
    address: row.address ?? null,
    city: row.city ?? null,
    phone: row.phone ?? null,
    check_in_time: row.check_in_time ?? null,
    check_out_time: row.check_out_time ?? null,
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    cancellation_policy: row.cancellation_policy ?? null,
    guarantee_policy: row.guarantee_policy ?? null,
    deposit_policy: row.deposit_policy ?? null,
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

/** MCP rates_search JSON: shown rows with confirmed facts on each rate. */
export function slimTeamMcpRateSearchHotels<T extends McpRateSearchHotel>(
  hotels: T[],
): Array<
  Omit<
    T,
    | "options"
    | "rooms"
    | "hotel_facts"
    | "result_ids"
    | "shown_rate"
    | "benefit_sets"
  > & {
    rooms: unknown;
    every_rate?: Record<string, unknown>;
    plans?: Record<string, Record<string, unknown>>;
    hotel_facts: Record<string, unknown> | null;
  }
> {
  return hotels.map((hotel) => {
    const {
      result_ids: _resultIds,
      options: _options,
      rooms: _rooms,
      hotel_facts: _facts,
      shown_rate: _shownRate,
      benefit_sets: _benefitSets,
      ...rest
    } = hotel as T & {
      shown_rate?: unknown;
      benefit_sets?: unknown;
    };
    const contractMiss = asRecord(
      (hotel as T & { contract_miss?: unknown }).contract_miss,
    );
    const nearby = (rest as { nearby_dates?: unknown }).nearby_dates;
    const slimHotel = {
      ...rest,
      hotel_facts: (() => {
        const facts = slimMcpHotelFacts(hotel.hotel_facts);
        return facts ? omitEmptyFields(facts) : facts;
      })(),
      ...sharedHotelRates(hotel),
      ...(contractMiss ? { contract_miss: omitEmptyFields(contractMiss) } : {}),
      ...(Array.isArray(nearby)
        ? {
            nearby_dates: nearby.flatMap((row) => {
              const window = asRecord(row);
              return window ? [omitEmptyFields(window)] : [];
            }),
          }
        : {}),
    };
    if (contractMiss) {
      delete (slimHotel as { note?: unknown }).note;
    }
    return slimHotel;
  });
}

function slimMcpPriceCheckCommission(
  value: unknown,
): Record<string, unknown> | null {
  const row = asRecord(value);
  if (!row) return null;
  const slim = omitEmptyFields({
    percent: row.percent ?? null,
    amount: row.amount ?? null,
    type: row.type ?? null,
    description: row.description ?? null,
  });
  return Object.keys(slim).length > 0 ? slim : null;
}

/** Old-connector confirmed facts for the MCP host. Missing fields stay off. */
function slimMcpPriceCheckConfirmed(
  value: unknown,
): Record<string, unknown> | null {
  const row = asRecord(value);
  if (!row) return null;
  const meal =
    (typeof row.meal_plan_description === "string" &&
      row.meal_plan_description.trim()) ||
    (typeof row.meal_plan === "string" && row.meal_plan.trim()) ||
    null;
  const taxAmount = typeof row.tax_amount === "number" ? row.tax_amount : null;
  const cancelFacts = {
    refundable: typeof row.refundable === "boolean" ? row.refundable : null,
    deadline:
      typeof row.cancellation_deadline === "string" ? row.cancellation_deadline : null,
    summary:
      typeof row.cancellation_policy === "string" ? row.cancellation_policy : null,
  };
  return omitEmptyFields({
    amount_before_tax: row.amount_before_tax ?? null,
    amount_after_tax: row.amount_after_tax ?? null,
    currency: row.currency ?? null,
    rate_plan: row.rate_plan_name ?? row.rate_plan ?? null,
    meal_plan: meal,
    inclusions: Array.isArray(row.inclusions) ? row.inclusions : [],
    refundable: cancelTermsToday(cancelFacts).refundable,
    cancellation_deadline: row.cancellation_deadline ?? null,
    cancellation_policy: advisorCancelText(cancelFacts),
    cancel_penalty_nights: row.cancel_penalty_nights ?? null,
    cancel_penalty_amount: row.cancel_penalty_amount ?? null,
    cancel_penalty_currency: row.cancel_penalty_currency ?? null,
    guarantee_rule: row.guarantee_rule ?? null,
    rate_notes: Array.isArray(row.rate_notes) ? row.rate_notes : [],
    nightly_rates: Array.isArray(row.nightly_rates) ? row.nightly_rates : [],
    tax_amount: taxAmount,
    tax_currency: taxAmount != null ? (row.tax_currency ?? null) : null,
    fee_amount: typeof row.fee_amount === "number" ? row.fee_amount : null,
    fee_currency:
      typeof row.fee_amount === "number" ? (row.fee_currency ?? null) : null,
    tax_inclusive: row.tax_inclusive ?? null,
    fees_inclusive: row.fees_inclusive ?? null,
    commission: slimMcpPriceCheckCommission(row.commission),
    room_description: row.room_description ?? null,
    rate_plan_description: row.rate_plan_description ?? null,
  });
}

function slimMcpPriceCheckRow(
  row: Record<string, unknown>,
): Record<string, unknown> {
  return omitEmptyFields({
    status: row.status ?? null,
    note: row.note ?? null,
    rate_source_code: row.rate_source_code ?? null,
    rate_source_label: row.rate_source_label ?? null,
    hotel: row.hotel ?? null,
    room: row.room ?? null,
    cost_on_file: row.cost_on_file ?? null,
    currency_on_file: row.currency_on_file ?? null,
    cost_today: row.cost_today ?? null,
    currency_today: row.currency_today ?? null,
    update: row.update ?? null,
    needs_live_check: row.needs_live_check ?? null,
    requires_reshop: row.requires_reshop ?? null,
    price_changed: row.price_changed ?? null,
    price_difference: row.price_difference ?? null,
    confirmed: slimMcpPriceCheckConfirmed(row.confirmed),
    room_checks: Array.isArray(row.room_checks)
      ? row.room_checks.map((value) => {
          const room = asRecord(value) ?? {};
          return omitEmptyFields({
            ...room,
            confirmed: slimMcpPriceCheckConfirmed(room.confirmed),
          });
        })
      : null,
    availability_status: row.availability_status ?? null,
    rate_ref: row.rate_ref ?? null,
  });
}

/**
 * MCP rates_price_check host JSON.
 * Old connector names, Sabre room / plan text as returned, no empty leftovers.
 */
export function slimMcpPriceCheckResult(
  result: Record<string, unknown>,
): Record<string, unknown> {
  if (Array.isArray(result.results)) {
    return {
      ...result,
      results: result.results.map((row) =>
        asRecord(row) ? slimMcpPriceCheckRow(row) : row,
      ),
    };
  }
  return slimMcpPriceCheckRow(result);
}

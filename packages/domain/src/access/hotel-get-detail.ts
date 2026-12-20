/**
 * hotel_get detail fill.
 * Contracted hotels stay on stored contract + Atlas facts.
 * Sabre content is used only when the hotel is not contracted.
 * Room search stays on rates_search.
 */
import {
  findActiveKbEntityById,
  findActiveKbEntityByPropertyId,
  findActivePropertyById,
  findKbHotelDetails,
  findKbHotelStayInfo,
  listPropertyPriceBands,
  type PropertyPriceBand,
} from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";
import {
  defaultDiscoverStayDates,
  extractHotelAdvisorFacts,
  isSabreConfigured,
  searchHotelDetailsByCode,
} from "@pureluxe/rates";

export type HotelGetStoredContent = {
  entity_id: string | null;
  address: string | null;
  phone: string | null;
  area: string | null;
  brand: string | null;
  about: string | null;
  amenities: string[];
  dining_notes: string | null;
  wellness_notes: string | null;
  stayRules: string[];
  checkIn: string | null;
  checkOut: string | null;
  currency: string | null;
};

export type HotelGetSabreContent = {
  address: string | null;
  phone: string | null;
  brand: string | null;
  amenities: string[];
  checkIn: string | null;
  checkOut: string | null;
  cancellation: string[];
  payment: string[];
  rating: string | null;
};

export type HotelGetStartingPrice = {
  amount: number;
  currency: string;
  note: string;
};

const PLACEHOLDER_NOTE =
  /^(quoted to clients|placeholder only|not yet contracted|placeholder|not contracted)$/i;

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

const INTERNAL_HOTEL_ABOUT =
  /\b(?:sabre cert smoke|property_supplier_codes|auto-discovered via sabre|named live lookup found no sabre|contracted seasons optional|japan priority seed|link atlas preferred|internal score|clients never see scores)\b/i;

function publicAbout(value: string | null | undefined): string | null {
  const trimmed = text(value);
  if (!trimmed || PLACEHOLDER_NOTE.test(trimmed)) return null;
  if (/\bplaceholder\b/i.test(trimmed)) return null;
  const cleaned = trimmed
    .replace(/\bGuide proposed[^.;]*[.;]?/gi, " ")
    .replace(/\bquoted to clients\b[.;]?/gi, " ")
    .replace(/\bInternal score\b[^.]*\.?/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\s*\(\s*clients never see scores\s*\)/gi, " ")
    .replace(INTERNAL_HOTEL_ABOUT, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;])/g, "$1")
    .replace(/[;,:]\s*$/g, "")
    .trim();
  if (!cleaned || INTERNAL_HOTEL_ABOUT.test(cleaned)) return null;
  return cleaned;
}

function uniqueLines(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const line = text(raw);
    if (!line) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

function atlasStayRules(stay: {
  min_age: number | null;
  pets_allowed: boolean | null;
  smoking_policy: string | null;
  id_requirements: string | null;
  couple_policy: string | null;
} | null): string[] {
  if (!stay) return [];
  const rules: string[] = [];
  if (typeof stay.min_age === "number" && Number.isFinite(stay.min_age) && stay.min_age > 0) {
    rules.push(hotelMessages.note.hotelGetMinAge(stay.min_age));
  }
  if (stay.pets_allowed === true) rules.push(hotelMessages.note.hotelGetPetsAllowed);
  if (stay.pets_allowed === false) rules.push(hotelMessages.note.hotelGetPetsNotAllowed);
  const smoking = text(stay.smoking_policy);
  if (smoking) rules.push(hotelMessages.note.hotelGetSmoking(smoking));
  const idReq = text(stay.id_requirements);
  if (idReq) rules.push(hotelMessages.note.hotelGetIdRequirements(idReq));
  const couple = text(stay.couple_policy);
  if (couple) rules.push(hotelMessages.note.hotelGetCouplePolicy(couple));
  return rules;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stayDatesForHotelTimes(
  checkIn?: string,
  checkOut?: string,
): { checkIn: string; checkOut: string } {
  const start = checkIn?.trim() ?? "";
  const end = checkOut?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end > start) {
    return { checkIn: start, checkOut: end };
  }
  return defaultDiscoverStayDates();
}

/** Stored Rate Layer + Atlas hotel content. No Sabre. */
export async function loadHotelGetStoredContent(
  propertyId: string,
): Promise<HotelGetStoredContent> {
  const empty: HotelGetStoredContent = {
    entity_id: null,
    address: null,
    phone: null,
    area: null,
    brand: null,
    about: null,
    amenities: [],
    dining_notes: null,
    wellness_notes: null,
    stayRules: [],
    checkIn: null,
    checkOut: null,
    currency: null,
  };
  try {
    const property = await findActivePropertyById(propertyId);
    const entity = await findActiveKbEntityByPropertyId(propertyId);
    const details = entity ? await findKbHotelDetails(entity.id) : null;
    const stay = entity ? await findKbHotelStayInfo(entity.id) : null;
    const address = uniqueLines([
      entity?.address_line_1,
      entity?.address_line_2,
    ]).join(", ");
    return {
      entity_id: entity?.id ?? null,
      address: address || null,
      phone: text(property?.general_phone),
      area: text(details?.guide_area),
      brand: text(entity?.brand) ?? text(property?.brand) ?? text(property?.chain),
      about: publicAbout(entity?.advisor_take) ?? publicAbout(entity?.description),
      amenities: uniqueLines(details?.amenities ?? []),
      dining_notes: publicAbout(details?.dining_notes),
      wellness_notes: publicAbout(details?.wellness_notes),
      stayRules: atlasStayRules(stay),
      checkIn: text(stay?.check_in_time),
      checkOut: text(stay?.check_out_time),
      currency: text(property?.default_currency),
    };
  } catch {
    return empty;
  }
}

/** Atlas hotel content when the guide row is not linked to Rate Layer. */
export async function loadHotelGetContentByEntityId(
  entityId: string,
): Promise<HotelGetStoredContent> {
  const empty: HotelGetStoredContent = {
    entity_id: null,
    address: null,
    phone: null,
    area: null,
    brand: null,
    about: null,
    amenities: [],
    dining_notes: null,
    wellness_notes: null,
    stayRules: [],
    checkIn: null,
    checkOut: null,
    currency: null,
  };
  try {
    const entity = await findActiveKbEntityById(entityId);
    if (!entity || entity.entity_type !== "hotel") return empty;
    const details = await findKbHotelDetails(entity.id);
    const stay = await findKbHotelStayInfo(entity.id);
    const address = uniqueLines([
      entity.address_line_1,
      entity.address_line_2,
    ]).join(", ");
    return {
      entity_id: entity.id,
      address: address || null,
      phone: null,
      area: text(details?.guide_area),
      brand: text(entity.brand),
      about: publicAbout(entity.advisor_take) ?? publicAbout(entity.description),
      amenities: uniqueLines(details?.amenities ?? []),
      dining_notes: publicAbout(details?.dining_notes),
      wellness_notes: publicAbout(details?.wellness_notes),
      stayRules: atlasStayRules(stay),
      checkIn: text(stay?.check_in_time),
      checkOut: text(stay?.check_out_time),
      currency: null,
    };
  } catch {
    return empty;
  }
}

/** Lowest stored nightly band. Guide price only — not a live shop. */
export async function loadHotelGetStartingPrice(
  propertyId: string,
  fallbackCurrency: string | null,
): Promise<HotelGetStartingPrice | null> {
  try {
    const bands = await listPropertyPriceBands([propertyId]);
    return startingPriceFromBands(bands, propertyId, fallbackCurrency);
  } catch {
    return null;
  }
}

export function startingPriceFromBands(
  bands: PropertyPriceBand[],
  propertyId: string,
  fallbackCurrency: string | null,
): HotelGetStartingPrice | null {
  const rows = bands.filter((band) => band.property_id === propertyId);
  let best: { amount: number; currency: string } | null = null;
  for (const row of rows) {
    const min = Number(row.min_nightly);
    const typical = Number(row.typical_nightly);
    const amount =
      Number.isFinite(min) && min > 0
        ? min
        : Number.isFinite(typical) && typical > 0
          ? typical
          : null;
    if (amount == null) continue;
    const currency = text(row.currency) ?? fallbackCurrency;
    if (!currency) continue;
    if (!best || amount < best.amount) best = { amount, currency };
  }
  if (!best) return null;
  const amountText = Number.isInteger(best.amount)
    ? String(best.amount)
    : best.amount.toFixed(2);
  return {
    amount: best.amount,
    currency: best.currency,
    note: hotelMessages.note.hotelGetStartingPrice(amountText, best.currency),
  };
}

/** Sabre hotel content only. Caller must skip this for contracted hotels. */
export async function loadSabreHotelContent(input: {
  hotelCode: string;
  checkIn?: string;
  checkOut?: string;
}): Promise<HotelGetSabreContent | null> {
  if (!isSabreConfigured()) return null;
  const hotelCode = input.hotelCode.trim();
  if (!hotelCode) return null;
  try {
    const stay = stayDatesForHotelTimes(input.checkIn, input.checkOut);
    const response = await searchHotelDetailsByCode({
      hotelCode,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      adults: 2,
      children: 0,
      rooms: 1,
    });
    const root = asRecord(response);
    const rs = asRecord(root?.GetHotelDetailsRS) ?? root;
    const details = asRecord(rs?.HotelDetailsInfo) ?? rs;
    const facts = extractHotelAdvisorFacts(
      asRecord(details?.HotelInfo),
      asRecord(details?.HotelDescriptiveInfo),
    );
    return {
      address: text(facts.address),
      phone: text(facts.phone),
      brand: text(facts.brand_name) ?? text(facts.chain_name),
      amenities: uniqueLines(facts.amenities),
      checkIn: text(facts.check_in_time),
      checkOut: text(facts.check_out_time),
      cancellation: uniqueLines([facts.cancellation_policy]),
      payment: uniqueLines([facts.guarantee_policy, facts.deposit_policy]),
      rating: text(facts.rating),
    };
  } catch {
    return null;
  }
}

export function mergeHotelGetLines(
  stored: string[] | undefined,
  extra: string[],
): string[] {
  return uniqueLines([...(stored ?? []), ...extra]);
}

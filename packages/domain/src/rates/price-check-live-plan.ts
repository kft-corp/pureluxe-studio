import {
  findSupplierCode,
  listActivePropertyContractsForProperty,
  shopCityFromStay,
} from "@pureluxe/db";
import {
  isWaldorfAstoriaMaldives,
  mapHotelDetailsToQuotes,
  normalizeRate,
  preferredShoppingSabreHotelCode,
  priceCheckSabreRate,
  searchHotelDetailsByCode,
  type NormalizedRateOption,
  type RawRateInput,
} from "@pureluxe/rates";
import { AppError, rateMessages, rateSourceLabel } from "@pureluxe/shared";

import { matchPropertyByName } from "../rate-helpers/match-property";
import { resolveOpenHotelForRates } from "../rate-helpers/resolve-open-hotel-for-rates";
import {
  applyConfirmedRate,
  keepRequestedRoomStayTotal,
} from "./confirm-shown-rates";
import { contractedAvailabilityPriceCheck } from "./contracted-availability-check";
import type { PriceRecheckResult } from "./recheck-chosen-rate";


export type LivePlanPriceCheckInput = {
  destination?: string | null;
  hotel: string;
  room: string;
  ratePlanName?: string | null;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children?: number;
  childAges?: number[];
  currency?: string | null;
};

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function money(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "not set";
  const code = currency?.trim().toUpperCase() || "";
  try {
    return new Intl.NumberFormat("en-US", {
      style: code ? "currency" : "decimal",
      currency: code || undefined,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return code ? `${code} ${amount}` : String(amount);
  }
}

function planNameOf(quote: RawRateInput): string {
  const raw = quote.raw && typeof quote.raw === "object" ? quote.raw : {};
  return typeof raw.rate_plan_name === "string" ? raw.rate_plan_name.trim() : "";
}

function matchLiveQuote(
  quotes: RawRateInput[],
  room: string,
  ratePlanName?: string | null,
): RawRateInput | null {
  const wantRoom = norm(room);
  const wantPlan = ratePlanName?.trim() ? norm(ratePlanName) : "";
  const roomHits = quotes.filter((quote) => {
    const name = norm(quote.room_name ?? "");
    return Boolean(name) && (name === wantRoom || name.includes(wantRoom) || wantRoom.includes(name));
  });
  const pool = roomHits.length > 0 ? roomHits : quotes;
  if (wantPlan) {
    const exact = pool.filter((quote) => norm(planNameOf(quote)) === wantPlan);
    if (exact.length === 1) return exact[0] ?? null;
    if (exact.length > 1) return null;
    const close = pool.filter((quote) => {
      const plan = norm(planNameOf(quote));
      return Boolean(plan) && (plan.includes(wantPlan) || wantPlan.includes(plan));
    });
    return close.length === 1 ? close[0] ?? null : null;
  }
  if (pool.length === 1) return pool[0] ?? null;
  return null;
}

async function resolveHotelCode(input: {
  destination?: string | null;
  hotel: string;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<{
  hotelCode: string;
  hotelName: string;
  propertyId: string | null;
  contracted: boolean;
  waldorf: boolean;
}> {
  const match = await matchPropertyByName(input.hotel, {
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  if (match.status === "several") {
    throw new AppError({
      userMessage: rateMessages.error.severalHotelsMatch(input.hotel, match.names),
      code: "rates.several_matches",
      status: 409,
    });
  }
  if (match.status === "linked" && match.property) {
    const waldorf = isWaldorfAstoriaMaldives(
      match.property.name,
      match.property.aliases,
    );
    const contracts = await listActivePropertyContractsForProperty(match.property.id);
    const supplier = await findSupplierCode(match.property.id, "sabre");
    const hotelCode = preferredShoppingSabreHotelCode(
      supplier?.supplier_property_code,
    );
    if (!hotelCode && (contracts.length > 0 || waldorf)) {
      return {
        hotelCode: "",
        hotelName: match.property.name,
        propertyId: match.property.id,
        contracted: true,
        waldorf,
      };
    }
    if (!hotelCode) {
      throw new AppError({
        userMessage: rateMessages.error.sabreNoHotelCode,
        code: "rates.no_hotel_code",
        status: 404,
      });
    }
    return {
      hotelCode,
      hotelName: match.property.name,
      propertyId: match.property.id,
      contracted: contracts.length > 0,
      waldorf,
    };
  }
  const open = await resolveOpenHotelForRates({
    destination: input.destination?.trim() || "",
    hotelName: input.hotel,
  });
  if (open.status === "several") {
    throw new AppError({
      userMessage: rateMessages.error.severalHotelsMatch(input.hotel, open.names),
      code: "rates.several_matches",
      status: 409,
    });
  }
  if (open.status !== "clear") {
    throw new AppError({
      userMessage: rateMessages.error.sabreNoHotelCode,
      code: "rates.no_hotel_code",
      status: 404,
    });
  }
  return {
    hotelCode: open.hotelCode,
    hotelName: open.hotelName,
    propertyId: null,
    contracted: false,
    waldorf: isWaldorfAstoriaMaldives(open.hotelName),
  };
}

/** Research / unnamed-plan last look. Re-fetches details, then Price Check. */
export async function priceCheckLivePlan(
  input: LivePlanPriceCheckInput,
): Promise<{ result: PriceRecheckResult; option: NormalizedRateOption | null }> {
  const hotel = input.hotel.trim();
  const room = input.room.trim();
  if (!hotel || !room || !input.checkIn || !input.checkOut || input.adults < 1) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckNeedStay,
      code: "rates.price_check_need_stay",
      status: 400,
    });
  }

  const destination =
    shopCityFromStay(input.destination) || input.destination;
  const resolved = await resolveHotelCode({
    destination,
    hotel,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  if (resolved.waldorf || resolved.contracted) {
    const header = `**Price check · ${room}** · ${resolved.hotelName}`;
    return {
      result: await contractedAvailabilityPriceCheck({
        hotel: resolved.hotelName,
        room,
        propertyId: resolved.propertyId,
        destination,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        adults: input.adults,
        children: input.children ?? 0,
        rooms: input.rooms,
        childAges: input.childAges,
        currency: input.currency,
        costOnFile: null,
        currencyOnFile: input.currency?.trim().toUpperCase() || null,
        header,
      }),
      option: null,
    };
  }

  const currency = input.currency?.trim().toUpperCase() || undefined;
  const response = await searchHotelDetailsByCode({
    hotelCode: resolved.hotelCode,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children ?? 0,
    childAges: input.childAges,
    rooms: input.rooms,
    ...(currency ? { currency } : {}),
  });
  const quotes = mapHotelDetailsToQuotes({
    response,
    source: "gds_public",
    propertyId: resolved.propertyId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    currency: currency ?? "USD",
    hotelCode: resolved.hotelCode,
    rooms: input.rooms,
  });
  const matched = matchLiveQuote(quotes, room, input.ratePlanName);
  if (!matched) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckPlanMissing(null),
      code: "rates.price_check_plan_missing",
      status: 409,
    });
  }
  const option = normalizeRate(matched, {
    check_in: input.checkIn,
    check_out: input.checkOut,
    currency: currency ?? matched.currency ?? "USD",
    property_id: resolved.propertyId,
  });
  const rateKey =
    typeof option.raw?.rate_key === "string" ? option.raw.rate_key.trim() : "";
  if (!rateKey) {
    throw new AppError({
      userMessage: rateMessages.error.sabrePriceCheckRateGone,
      code: "rates.price_check_plan_missing",
      status: 409,
    });
  }
  const checked = await priceCheckSabreRate({
    rateKey,
    currency: option.currency,
    checkIn: option.check_in,
  });
  const header = `**Price check · ${option.room_name ?? room}** · ${resolved.hotelName}`;
  if (checked.status !== "ok") {
    return {
      result: {
        status: checked.status === "error" ? "error" : "unavailable",
        note: `${header}\n\n${checked.message}`,
        rate_source_code: option.rate_source_code,
        rate_source_label: rateSourceLabel(option.rate_source_code),
        hotel: resolved.hotelName,
        room: option.room_name ?? room,
        cost_on_file: option.cost_internal,
        currency_on_file: option.currency,
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: true,
        requires_reshop: checked.status === "unavailable",
        price_changed: null,
        price_difference: null,
        confirmed: null,
      },
      option: null,
    };
  }
  const confirmed = applyConfirmedRate(option, checked.check, false);
  if (!confirmed) {
    throw new AppError({
      userMessage: rateMessages.error.sabrePriceCheckRateGone,
      code: "rates.price_check_plan_missing",
      status: 409,
    });
  }
  const kept = keepRequestedRoomStayTotal(option, confirmed, input.rooms);
  const todayCost = kept.cost_internal;
  const moved = Math.abs(todayCost - option.cost_internal) >= 0.01;
  return {
    result: {
      status: moved ? "changed" : "unchanged",
      note: moved
        ? `${header}\n\nCost on file **${money(option.cost_internal, option.currency)}**. Today: cost **${money(todayCost, kept.currency)}**. The cost has changed.`
        : `${header}\n\nCost on file **${money(option.cost_internal, option.currency)}**. Today: cost **${money(todayCost, kept.currency)}** — unchanged.`,
      rate_source_code: kept.rate_source_code,
      rate_source_label: rateSourceLabel(kept.rate_source_code),
      hotel: resolved.hotelName,
      room: kept.room_name ?? room,
      cost_on_file: option.cost_internal,
      currency_on_file: option.currency,
      cost_today: todayCost,
      currency_today: kept.currency,
      update: null,
      needs_live_check: true,
      requires_reshop: false,
      price_changed: checked.check.priceChanged,
      price_difference: todayCost - option.cost_internal,
      confirmed: checked.check.confirmed ?? null,
    },
    option: kept,
  };
}

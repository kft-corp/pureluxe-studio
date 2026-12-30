import { getRateSourcesSetting } from "@pureluxe/db";
import {
  checkOfflineAvailability,
  liveRatesOff,
  type OfflineAvailabilityResult,
} from "@pureluxe/rates";
import { rateMessages, rateSourceLabel } from "@pureluxe/shared";

import { matchPropertyByName } from "../rate-helpers/match-property";
import type { PriceRecheckResult } from "./recheck-chosen-rate";

function rawNumber(raw: Record<string, unknown> | null | undefined, key: string): number | null {
  const value = raw?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function rawAges(raw: Record<string, unknown> | null | undefined): number[] | undefined {
  const value = raw?.child_ages;
  if (!Array.isArray(value)) return undefined;
  const ages = value.filter(
    (age): age is number => typeof age === "number" && Number.isFinite(age),
  );
  return ages.length > 0 ? ages : undefined;
}

async function propertyIdForHotel(input: {
  propertyId?: string | null;
  hotelName: string;
  destination?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<string | null> {
  const known = input.propertyId?.trim();
  if (known) return known;
  const match = await matchPropertyByName(input.hotelName, {
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  return match.status === "linked" ? (match.property?.id ?? null) : null;
}

/** Availability-only look for a contracted stay. Never returns Sabre commercial facts. */
export async function checkContractedStayAvailability(input: {
  propertyId?: string | null;
  hotelName: string;
  destination?: string | null;
  checkIn: string;
  checkOut: string;
  adults?: number | null;
  children?: number | null;
  rooms?: number | null;
  childAges?: number[];
  currency?: string | null;
  raw?: Record<string, unknown> | null;
}): Promise<OfflineAvailabilityResult> {
  if (await liveRatesOff({ propertyId: input.propertyId, name: input.hotelName })) {
    return {
      status: "unknown",
      message: rateMessages.warn.liveRatesOff,
    };
  }

  const setting = await getRateSourcesSetting();
  const propertyId = await propertyIdForHotel({
    propertyId: input.propertyId,
    hotelName: input.hotelName,
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  return checkOfflineAvailability({
    property_id: propertyId,
    check_in: input.checkIn,
    check_out: input.checkOut,
    setting,
    adults: input.adults ?? rawNumber(input.raw, "adults") ?? 2,
    children: input.children ?? rawNumber(input.raw, "children") ?? 0,
    rooms: input.rooms ?? rawNumber(input.raw, "rooms") ?? 1,
    child_ages: input.childAges ?? rawAges(input.raw),
    currency: input.currency ?? undefined,
  });
}

/** Contracted rates_price_check: cost stays on file, confirmed stays empty. */
export async function contractedAvailabilityPriceCheck(input: {
  hotel: string | null;
  room: string;
  propertyId?: string | null;
  destination?: string | null;
  checkIn: string;
  checkOut: string;
  adults?: number | null;
  children?: number | null;
  rooms?: number | null;
  childAges?: number[];
  currency?: string | null;
  raw?: Record<string, unknown> | null;
  costOnFile: number | null;
  currencyOnFile: string | null;
  rateRef?: string | null;
  header: string;
}): Promise<PriceRecheckResult> {
  const hotelName = input.hotel?.trim() || "";
  const check = await checkContractedStayAvailability({
    propertyId: input.propertyId,
    hotelName,
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    rooms: input.rooms,
    childAges: input.childAges,
    currency: input.currency ?? input.currencyOnFile,
    raw: input.raw,
  });
  const contractOnly = await liveRatesOff({ propertyId: input.propertyId, name: hotelName });
  return {
    status: "skipped",
    note: `${input.header}\n\n${
      contractOnly
        ? rateMessages.error.priceCheckLiveRatesOff
        : `${rateMessages.error.priceCheckContractedAvailability}\n\n${check.message}`
    }`,
    rate_source_code: "offline_contracted",
    rate_source_label: rateSourceLabel("offline_contracted"),
    hotel: input.hotel,
    room: input.room,
    cost_on_file: input.costOnFile,
    currency_on_file: input.currencyOnFile,
    cost_today: null,
    currency_today: null,
    update: null,
    needs_live_check: false,
    requires_reshop: false,
    price_changed: null,
    price_difference: null,
    confirmed: null,
    availability_status: check.status,
    ...(input.rateRef ? { rate_ref: input.rateRef } : {}),
  };
}

import {
  findActivePropertyById,
  listActiveSupplierCodesForProperty,
  type RateSourcesSetting,
} from "@pureluxe/db";
import { rateMessages } from "@pureluxe/shared";

import { searchHotelRatesByCode } from "../suppliers/sabre/api/hotel-rates-by-code";
import { getConfig, isConfigured } from "../suppliers/sabre/config";
import { mapHotelRatesToQuotes } from "../suppliers/sabre/mappers/hotel-rates-to-quotes";
import { isWaldorfAstoriaMaldives } from "./waldorf-gds-block";

export type OfflineAvailabilityInput = {
  property_id?: string | null;
  check_in: string;
  check_out: string;
  setting: RateSourcesSetting;
  adults?: number;
  children?: number;
  rooms?: number;
  child_ages?: number[];
  currency?: string;
};

export type OfflineAvailabilityResult = {
  status: "available" | "unavailable" | "unknown" | "skipped" | "stub";
  message: string;
};

function notChecked(message: string): OfflineAvailabilityResult {
  return { status: "unknown", message };
}

function isCertSabre(): boolean {
  const baseUrl = getConfig()?.baseUrl.toLowerCase() ?? "";
  return baseUrl.includes("cert");
}

/**
 * GDS availability-only check for a contracted / pasted stay.
 * Does not return GDS prices. A GDS gap is not proof the hotel is full.
 */
export async function checkOfflineAvailability(
  input: OfflineAvailabilityInput,
): Promise<OfflineAvailabilityResult> {
  if (!input.setting.offline_availability_check) {
    return {
      status: "skipped",
      message: rateMessages.warn.contractAvailabilityNotChecked,
    };
  }

  if (!input.property_id) {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }

  const property = await findActivePropertyById(input.property_id);
  if (!property) {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }

  if (isWaldorfAstoriaMaldives(property.name, property.aliases)) {
    return notChecked(rateMessages.warn.waldorfNoGds);
  }

  if (property.sabre_status === "not_on_sabre") {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }

  if (!isConfigured() || isCertSabre()) {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }

  const codes = await listActiveSupplierCodesForProperty(property.id);
  const hotelCode = codes
    .find((row) => row.supplier_key === "sabre")
    ?.supplier_property_code?.trim();
  if (!hotelCode) {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }

  try {
    const response = await searchHotelRatesByCode({
      hotelCodes: [hotelCode],
      checkIn: input.check_in,
      checkOut: input.check_out,
      adults: input.adults && input.adults > 0 ? input.adults : 2,
      children: input.children ?? 0,
      rooms: input.rooms && input.rooms > 0 ? input.rooms : 1,
      childAges: input.child_ages,
      currency: input.currency,
    });
    const quotes = mapHotelRatesToQuotes({
      response,
      source: "gds_public",
      propertyId: property.id,
      checkIn: input.check_in,
      checkOut: input.check_out,
      currency: input.currency,
    });
    if (quotes.length > 0) {
      return {
        status: "available",
        message: rateMessages.warn.contractAvailabilityAvailable,
      };
    }
    return {
      status: "unavailable",
      message: rateMessages.warn.contractAvailabilityUnavailable,
    };
  } catch {
    return notChecked(rateMessages.warn.contractAvailabilityNotChecked);
  }
}

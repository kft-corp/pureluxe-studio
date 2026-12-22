import type { RawRateInput } from "../../../results";
import type { RateSourceCode } from "../../../types";
import { asRecord, asString, shoppingSabreHotelCode } from "../helpers";
import {
  extractHotelAdvisorFacts,
  extractHotelImages,
  extractPricedRateRows,
  hotelLeadAmountFromRateInfo,
  mapRateInfosToQuotes,
} from "./rate-fields";

export type SabreHotelDetailsIdentity = {
  hotelCode: string;
  hotelName: string;
  chainName: string | null;
  sabreRating: string | null;
  city: string | null;
};

export type MapHotelDetailsToQuotesInput = {
  response: unknown;
  source: Extract<RateSourceCode, "gds_public" | "gds_negotiated">;
  propertyId?: string | null;
  checkIn: string;
  checkOut: string;
  currency?: string;
  /** Fallback when Details omits HotelInfo.HotelCode. */
  hotelCode?: string | null;
  rooms?: number;
};

/** Hotel identity from GetHotelDetails, even when the stay has no rooms. */
export function mapHotelDetailsIdentity(
  response: unknown,
  fallbackCode?: string | null,
): SabreHotelDetailsIdentity | null {
  const root = asRecord(response);
  const rs = asRecord(root?.GetHotelDetailsRS) ?? root;
  if (!rs) return null;
  const details = asRecord(rs.HotelDetailsInfo) ?? rs;
  const hotelInfo = asRecord(details.HotelInfo) ?? {};
  const facts = extractHotelAdvisorFacts(
    hotelInfo,
    asRecord(details.HotelDescriptiveInfo),
  );
  const hotelCode = shoppingSabreHotelCode(hotelInfo, fallbackCode);
  const hotelName = asString(hotelInfo.HotelName);
  if (!hotelCode || !hotelName) return null;
  return {
    hotelCode,
    hotelName,
    chainName: facts.chain_name,
    sabreRating: facts.rating,
    city: facts.city,
  };
}

/**
 * Map Sabre GetHotelDetailsRS → RawRateInput[].
 * Same Rooms → RatePlans extraction as Avail for advisor-usable rows.
 */
export function mapHotelDetailsToQuotes(
  input: MapHotelDetailsToQuotesInput,
): RawRateInput[] {
  const root = asRecord(input.response);
  const rs = asRecord(root?.GetHotelDetailsRS) ?? root;
  if (!rs) return [];

  const details = asRecord(rs.HotelDetailsInfo) ?? rs;
  const hotelInfo = asRecord(details.HotelInfo) ?? {};
  const descriptiveInfo = asRecord(details.HotelDescriptiveInfo);
  const hotelCode = shoppingSabreHotelCode(hotelInfo, input.hotelCode);
  const hotelName = asString(hotelInfo.HotelName);
  const hotelRateInfo = asRecord(details.HotelRateInfo);

  return mapRateInfosToQuotes({
    source: input.source,
    propertyId: input.propertyId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    currency: input.currency,
    hotelCode,
    hotelName,
    rates: extractPricedRateRows(details),
    shopStep: "details",
    hotelFacts: {
      ...extractHotelAdvisorFacts(hotelInfo, descriptiveInfo),
      images: extractHotelImages(details),
    },
    rooms: input.rooms,
    hotelLeadAmount: hotelLeadAmountFromRateInfo(hotelRateInfo),
  });
}

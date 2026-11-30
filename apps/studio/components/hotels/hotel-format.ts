import type { HotelDirectoryRow } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

const EMPTY = hotelMessages.ui.noValue;

export function hotelPlaceLabel(hotel: HotelDirectoryRow): string {
  const parts = [hotel.city_name, hotel.country_name].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

/** Street lines only (no city/country). */
export function hotelStreetAddress(hotel: HotelDirectoryRow): string {
  const parts = [hotel.address_line_1, hotel.address_line_2]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

/** Street + city + country for detail pages. */
export function hotelFullAddress(hotel: HotelDirectoryRow): string {
  const street = hotelStreetAddress(hotel);
  const place = hotelPlaceLabel(hotel);
  const parts = [
    street !== EMPTY ? street : null,
    place !== EMPTY ? place : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

export function hotelContractLabel(
  status: HotelDirectoryRow["contract_status"],
): string {
  switch (status) {
    case "contracted":
      return hotelMessages.ui.contractContracted;
    case "not_yet_contracted":
      return hotelMessages.ui.contractNotYet;
    default:
      return hotelMessages.ui.contractUnknown;
  }
}

export function hotelPricingLabel(hotel: HotelDirectoryRow): string {
  return hotel.property_id
    ? hotelMessages.ui.linkedForPricing
    : hotelMessages.ui.notLinkedForPricing;
}

export function hotelPricingShortLabel(linked: boolean): string {
  return linked
    ? hotelMessages.ui.filterLinked
    : hotelMessages.ui.filterUnlinked;
}

export function hotelReadyLabel(ready: boolean): string {
  return ready ? hotelMessages.ui.readyYes : hotelMessages.ui.readyNo;
}

export function hotelMetaLine(hotel: HotelDirectoryRow): string {
  const parts = [
    hotelPlaceLabel(hotel) !== EMPTY ? hotelPlaceLabel(hotel) : null,
    hotel.brand?.trim() || null,
    hotel.external_key?.trim() || null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : EMPTY;
}

export function hotelSecondaryLabel(hotel: HotelDirectoryRow): string {
  return hotel.brand?.trim() || hotel.external_key?.trim() || EMPTY;
}

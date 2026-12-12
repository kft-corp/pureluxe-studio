import { findRecentRateSearchesForTrip } from "@pureluxe/db";
import { RATE_SHOP_MATCH_WITHIN_HOURS } from "@pureluxe/shared";

import {
  hasAgedOutRateShop,
  listOpenRateOffers,
  listOpenStayRateSearches,
} from "../rate-helpers/rate-search-store";

import type { TripDetail } from "../trip/trip-detail";
import { defaultRoomCount } from "../trip/resolve-dates";
import { searchRatesForHotels } from "./search-rates-for-hotels";

function listedStays(detail: TripDetail) {
  return detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
}

/** Stay / last-shop params needed to re-shop before quote_add recovery. */
export type QuoteAddShopParams = {
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
};

/**
 * Prefer the last shop's dates/party; else the stay that matches a hotel city / first dated stay.
 */
export async function resolveShopParamsForAdd(
  tripId: string,
  detail: TripDetail,
  hotels: string[],
): Promise<QuoteAddShopParams | null> {
  const openShops = await listOpenStayRateSearches(tripId);
  const recent = await findRecentRateSearchesForTrip(tripId, {
    withinHours: RATE_SHOP_MATCH_WITHIN_HOURS,
    limit: 8,
  });
  const shops = openShops.length > 0 ? openShops : recent;
  const hotelNeedles = hotels.map((name) => name.toLowerCase());
  const matchedShop = shops.find((search) =>
    search.results.some((row) => {
      const name = row.property_name?.trim().toLowerCase() ?? "";
      return hotelNeedles.some(
        (hotel) => name && (name.includes(hotel) || hotel.includes(name)),
      );
    }),
  );
  const last = matchedShop?.event ?? shops[0]?.event;
  if (last?.check_in && last.check_out) {
    const adults = last.adults != null && last.adults > 0 ? last.adults : 2;
    const children = last.children != null && last.children >= 0 ? last.children : 0;
    const rooms =
      last.rooms != null && last.rooms > 0 ? last.rooms : defaultRoomCount(adults);
    return {
      destination: last.destination_text?.trim() || stayDestination(detail, hotels),
      checkIn: last.check_in,
      checkOut: last.check_out,
      adults,
      children,
      rooms,
    };
  }

  const stays = listedStays(detail);
  const needle = hotels.map((name) => name.toLowerCase());
  const byHotel = stays.find((stay) => {
    const city = stay.city?.toLowerCase() ?? "";
    const property = stay.property_name?.toLowerCase() ?? "";
    return needle.some(
      (hotel) =>
        (city && hotel.includes(city)) ||
        (property && (property.includes(hotel) || hotel.includes(property))),
    );
  });
  const stay =
    byHotel ??
    stays.find((row) => row.check_in && row.check_out) ??
    null;
  if (!stay?.check_in || !stay.check_out) return null;
  const adults = stay.adults != null && stay.adults > 0 ? stay.adults : 2;
  const children = stay.children != null && stay.children >= 0 ? stay.children : 0;
  const rooms =
    stay.rooms != null && stay.rooms > 0 ? stay.rooms : defaultRoomCount(adults);
  return {
    destination: stay.city?.trim() || stayDestination(detail, hotels),
    checkIn: stay.check_in,
    checkOut: stay.check_out,
    adults,
    children,
    rooms,
  };
}

function stayDestination(detail: TripDetail, hotels: string[]): string {
  const stays = listedStays(detail);
  const city = stays.find((stay) => stay.city?.trim())?.city?.trim();
  if (city) return city;
  return hotels[0]?.trim() || "Stay";
}

/**
 * When the draft shop aged out (or there is no open shop), pull a silent fresh
 * search for the missing hotels so quote_add can remap rate_ref once.
 * Returns true when a live search ran.
 */
export async function refreshShopForQuoteAdd(input: {
  tripId: string;
  detail: TripDetail;
  hotels: string[];
  actor: { memberId: string };
}): Promise<{ refreshed: boolean }> {
  const hotels = [...new Set(input.hotels.map((name) => name.trim()).filter(Boolean))];
  if (hotels.length === 0) return { refreshed: false };

  // Open draft shop still usable — caller should pass rate_ref, not re-shop.
  if ((await listOpenStayRateSearches(input.tripId)).length > 0) {
    return { refreshed: false };
  }
  if (!(await hasAgedOutRateShop(input.tripId))) return { refreshed: false };

  const params = await resolveShopParamsForAdd(input.tripId, input.detail, hotels);
  if (!params) return { refreshed: false };

  await searchRatesForHotels(
    {
      tripId: input.tripId,
      destination: params.destination,
      hotels,
      checkIn: params.checkIn,
      checkOut: params.checkOut,
      adults: params.adults,
      children: params.children,
      rooms: params.rooms,
      forceFresh: true,
      silent: true,
      skipNearbyProbe: true,
    },
    input.actor,
  );
  return { refreshed: true };
}

/** Compact open-offer lines for tool summaries when name match fails. */
export async function formatOpenOffersHint(tripId: string): Promise<string> {
  const offers = await listOpenRateOffers(tripId);
  if (offers.length === 0) return "";
  const lines = offers.slice(0, 12).map(
    (row) =>
      `${row.hotel} · ${row.room}${row.cancellation ? ` (${row.cancellation})` : ""}${row.leg_id ? ` · stay ${row.leg_id}` : ""} → rate_ref ${row.rate_ref}`,
  );
  const more = offers.length > lines.length ? ` (+${offers.length - lines.length} more)` : "";
  return ` Open rate offers:${more} ${lines.join("; ")}.`;
}

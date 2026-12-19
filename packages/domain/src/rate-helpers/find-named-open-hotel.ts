import {
  defaultDiscoverStayDates,
  isSabreOpenGdsBrowseEnabled,
  mapHotelDetailsIdentity,
  searchHotelDetailsByCode,
  type SabreDiscoverHotel,
} from "@pureluxe/rates";
import { rateMessages } from "@pureluxe/shared";

import type { FindHotelsResult, FoundHotel } from "./find-hotels-types";
import {
  discoverOpenHotelsByNameDetailed,
  foundHotelFromDetailsIdentity,
  resolveDiscoverPlace,
} from "./open-gds-fill";
import { knownSabreHotelsForName } from "./known-sabre-hotel";
import { logLiveSabreHotelBestEffort } from "./log-live-sabre-hotel";
import { pickOpenHotelMatch } from "./resolve-open-hotel-for-rates";

function stayDates(checkIn?: string | null, checkOut?: string | null): {
  checkIn: string;
  checkOut: string;
} {
  const start = checkIn?.trim() ?? "";
  const end = checkOut?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end > start) {
    return { checkIn: start, checkOut: end };
  }
  return defaultDiscoverStayDates();
}

function foundFromDiscover(
  hit: SabreDiscoverHotel,
  destination: string,
  countryName: string | null,
): FoundHotel {
  return {
    name: hit.hotelName,
    destination,
    city: hit.city ?? destination,
    country: countryName,
    tier: null,
    style_tags: hit.quality ? [hit.quality] : [],
    score: 0,
    shoppable: Boolean(hit.hotelCode.trim()),
    contracted: false,
    source: "open_gds",
    badge: "Open",
    property_id: null,
    sabre_hotel_code: hit.hotelCode,
    sabre_rating: hit.sabreRating,
    sabre_status: hit.hotelCode.trim() ? "mapped" : "unchecked",
    area: hit.city ?? destination,
    partner: hit.chainName,
    why: hit.city ? `Hotel in ${hit.city}.` : `Hotel in ${destination}.`,
    choose_if: `Choose if a stay in ${hit.city ?? destination} fits this party.`,
    guide_rating: null,
    guide_score_factors: {},
  };
}

async function detailsIdentity(
  hotelCode: string,
  input: {
    checkIn?: string | null;
    checkOut?: string | null;
    adults?: number | null;
    children?: number | null;
  },
) {
  const stay = stayDates(input.checkIn, input.checkOut);
  const response = await searchHotelDetailsByCode({
    hotelCode,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    adults: Math.max(1, input.adults ?? 2),
    children: Math.max(0, input.children ?? 0),
    rooms: 1,
  });
  return mapHotelDetailsIdentity(response, hotelCode);
}

async function attachLoggedProperty(
  hotel: FoundHotel,
  destination: string,
): Promise<FoundHotel> {
  const hotelCode = hotel.sabre_hotel_code?.trim() || "";
  if (!hotelCode) return hotel;
  const propertyId = await logLiveSabreHotelBestEffort({
    outcome: "mapped",
    hotelCode,
    hotelName: hotel.name,
    destination,
    city: hotel.city,
    country: hotel.country,
    chain: hotel.partner,
    source: "hotel_find",
  });
  if (!propertyId) return hotel;
  return { ...hotel, property_id: propertyId, sabre_status: "mapped" };
}

/**
 * Named hotel_find miss: live Sabre Hotel Search by city + name.
 * If that is empty, retry GetHotelDetails with a known code.
 * One clear live hotel is logged. Several matches are not written.
 * A genuine named miss is logged as not_on_sabre.
 */
export async function findNamedOpenHotel(input: {
  name: string;
  destination: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  adults?: number | null;
  children?: number | null;
}): Promise<FindHotelsResult | null> {
  const name = input.name.trim();
  const destination = input.destination?.trim() || null;
  if (!isSabreOpenGdsBrowseEnabled()) return null;
  if (!destination) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: [],
      also_matched: [],
      note: rateMessages.find.namedOpenNeedCity,
    };
  }

  const discovered = await discoverOpenHotelsByNameDetailed({
    place: destination,
    hotelName: name,
    maxResults: 5,
  });
  const hits = discovered.hits;
  const picked = pickOpenHotelMatch(name, hits);
  const place = await resolveDiscoverPlace(destination);

  if (picked.status === "several") {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: picked.names,
      also_matched: [],
      note: "Did you mean one of these?",
    };
  }

  if (picked.status === "clear") {
    const hit = hits.find(
      (row) => row.hotelCode.trim() === picked.hotelCode,
    );
    if (hit) {
      const hotel = await attachLoggedProperty(
        foundFromDiscover(hit, destination, place?.countryName ?? null),
        destination,
      );
      return {
        hotels: [hotel],
        experiences: [],
        did_you_mean: [],
        also_matched: [],
        note: rateMessages.find.namedOpenLive,
      };
    }
  }

  const known = await knownSabreHotelsForName({
    hotelName: name,
    destination,
  });
  if (known.length > 1) {
    return {
      hotels: [],
      experiences: [],
      did_you_mean: known.map((row) => row.hotelName).slice(0, 5),
      also_matched: [],
      note: "Did you mean one of these?",
    };
  }
  if (known.length === 0) {
    if (discovered.searched) {
      await logLiveSabreHotelBestEffort({
        outcome: "not_on_sabre",
        hotelName: name,
        destination,
        city: place?.city.name ?? destination,
        country: place?.countryName ?? null,
      });
      return {
        hotels: [],
        experiences: [],
        did_you_mean: [],
        also_matched: [],
        note: rateMessages.error.notOnSabre,
      };
    }
    return null;
  }

  const knownHit = known[0]!;
  try {
    const identity = await detailsIdentity(knownHit.hotelCode, input);
    if (identity) {
      const hotel = await attachLoggedProperty(
        foundHotelFromDetailsIdentity(identity, destination),
        destination,
      );
      return {
        hotels: [hotel],
        experiences: [],
        did_you_mean: [],
        also_matched: [],
        note: rateMessages.find.namedOpenLive,
      };
    }
  } catch {
    // Details is a confirm step; a known code can still be priced on rates_search.
  }

  const fallback = foundHotelFromDetailsIdentity(
    {
      hotelCode: knownHit.hotelCode,
      hotelName: knownHit.hotelName,
      chainName: null,
      sabreRating: null,
      city: destination,
    },
    destination,
  );
  const hotel = await attachLoggedProperty(fallback, destination);
  return {
    hotels: [hotel],
    experiences: [],
    did_you_mean: [],
    also_matched: [],
    note: rateMessages.find.namedOpenLive,
  };
}

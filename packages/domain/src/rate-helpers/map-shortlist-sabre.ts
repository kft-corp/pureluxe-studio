import type { FoundHotel } from "./find-hotels-types";
import { logLiveSabreHotelBestEffort } from "./log-live-sabre-hotel";
import { resolveOpenHotelForRates } from "./resolve-open-hotel-for-rates";

/** Cap live name lookups so one shortlist cannot fan out unbounded Sabre calls. */
const MAP_SHORTLIST_CAP = 10;
const MAP_SHORTLIST_CONCURRENCY = 3;

function isAlreadyShoppable(hotel: FoundHotel): boolean {
  if (hotel.shoppable) return true;
  if (hotel.contracted) return true;
  if (hotel.sabre_hotel_code?.trim()) return true;
  return false;
}

function placeForHotel(hotel: FoundHotel, destination: string | null): string | null {
  return (
    hotel.city?.trim() ||
    hotel.destination?.trim() ||
    destination?.trim() ||
    null
  );
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await worker(items[index]!);
    }
  }
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => run(),
  );
  await Promise.all(runners);
  return out;
}

async function mapOneHotel(
  hotel: FoundHotel,
  destination: string | null,
): Promise<FoundHotel> {
  if (isAlreadyShoppable(hotel)) return hotel;
  const name = hotel.name.trim();
  const place = placeForHotel(hotel, destination);
  if (name.length < 2 || !place) return hotel;

  try {
    const resolved = await resolveOpenHotelForRates({
      destination: place,
      hotelName: name,
    });
    if (resolved.status === "clear" && resolved.hotelCode.trim()) {
      const hotelCode = resolved.hotelCode.trim();
      const propertyId = await logLiveSabreHotelBestEffort({
        outcome: "mapped",
        hotelCode,
        hotelName: hotel.name,
        destination: place,
        city: hotel.city,
        country: hotel.country,
        chain: hotel.partner,
        source: "hotel_find",
      });
      return {
        ...hotel,
        shoppable: true,
        contracted: hotel.contracted,
        sabre_hotel_code: hotelCode,
        sabre_status: "mapped",
        property_id: hotel.property_id ?? propertyId,
      };
    }
    if (resolved.status === "none" && resolved.searched) {
      // A shortlist name miss is weaker than a named lookup. Do not persist not_on_sabre.
      return {
        ...hotel,
        shoppable: hotel.contracted,
        sabre_status: "not_on_sabre",
      };
    }
    return hotel;
  } catch {
    return hotel;
  }
}

/**
 * For shortlist hotels with no stored Sabre code or contract, look up a live
 * code by city + name. A clear match becomes shoppable. Several matches stay
 * unmapped. Coverage checks skip this path.
 */
export async function mapMissingSabreCodes(
  hotels: FoundHotel[],
  destination: string | null,
): Promise<FoundHotel[]> {
  if (hotels.length === 0) return hotels;
  const missing = hotels
    .map((hotel, index) => ({ hotel, index }))
    .filter((row) => !isAlreadyShoppable(row.hotel))
    .sort((a, b) => {
      const match =
        (b.hotel.stay_match?.percent ?? -1) - (a.hotel.stay_match?.percent ?? -1);
      if (match !== 0) return match;
      return a.hotel.name.localeCompare(b.hotel.name);
    })
    .slice(0, MAP_SHORTLIST_CAP);
  if (missing.length === 0) return hotels;

  const mapped = await mapPool(missing, MAP_SHORTLIST_CONCURRENCY, (row) =>
    mapOneHotel(row.hotel, destination),
  );
  const next = [...hotels];
  missing.forEach((row, i) => {
    next[row.index] = mapped[i] ?? row.hotel;
  });
  return next;
}

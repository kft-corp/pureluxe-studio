import { hotelPlaceKey } from "@pureluxe/db";

/** The parts of a trip stay needed to tell one stay from another. */
export type PickableStay = {
  city?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  property_name?: string | null;
};

export type PickStayInput = {
  destination?: string | null;
  /** Hotel name. Matches the stay's saved hotel, or a city inside the name. */
  hotel?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
};

function lower(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

function overlapsEitherWay(left: string, right: string): boolean {
  return Boolean(left && right) && (left.includes(right) || right.includes(left));
}

/** Stays in the asked city. "Tokyo (arrival)" is Tokyo. An exact city beats a partial one. */
export function staysInCity<T extends PickableStay>(
  stays: readonly T[],
  destination: string | null | undefined,
): T[] {
  const place = hotelPlaceKey(destination);
  if (!place) return [];
  const exact = stays.filter((stay) => hotelPlaceKey(stay.city) === place);
  if (exact.length > 0) return exact;
  return stays.filter((stay) => overlapsEitherWay(hotelPlaceKey(stay.city), place));
}

function staysForHotel<T extends PickableStay>(
  stays: readonly T[],
  hotel: string | null | undefined,
): T[] {
  const name = lower(hotel);
  if (!name) return [];
  const saved = stays.filter((stay) =>
    overlapsEitherWay(lower(stay.property_name), name),
  );
  if (saved.length > 0) return saved;
  return stays.filter((stay) => {
    const city = hotelPlaceKey(stay.city);
    return Boolean(city) && name.includes(city);
  });
}

/**
 * The one stay a search, price check, or quote add belongs to.
 * Exact dates decide first, then the hotel or city, then overlapping dates.
 * Null when no stay fits or more than one does, such as Tokyo at both ends of a
 * trip. Callers must then ask or leave the stays alone, never use the first stay.
 */
export function pickStay<T extends PickableStay>(
  stays: readonly T[],
  input: PickStayInput,
): T | null {
  if (stays.length === 0) return null;
  const checkIn = input.checkIn?.trim() || "";
  const checkOut = input.checkOut?.trim() || "";
  const hasDates = Boolean(checkIn && checkOut && checkOut > checkIn);

  const sameDates = hasDates
    ? stays.filter((stay) => stay.check_in === checkIn && stay.check_out === checkOut)
    : [];
  if (sameDates.length === 1) {
    // Kyoto asked with Tokyo's dates. The two facts disagree, so no stay is clear.
    const inCity = staysInCity(stays, input.destination);
    return inCity.length > 0 && !inCity.includes(sameDates[0]!) ? null : sameDates[0]!;
  }

  const pool = sameDates.length > 0 ? sameDates : stays;
  const byHotel = staysForHotel(pool, input.hotel);
  if (byHotel.length === 1) return byHotel[0]!;

  const byCity = staysInCity(byHotel.length > 0 ? byHotel : pool, input.destination);
  if (byCity.length === 1) return byCity[0]!;

  const left = byCity.length > 0 ? byCity : byHotel;
  if (left.length > 1 && hasDates && sameDates.length === 0) {
    const overlapping = left.filter(
      (stay) =>
        Boolean(stay.check_in && stay.check_out) &&
        stay.check_in! < checkOut &&
        stay.check_out! > checkIn,
    );
    if (overlapping.length === 1) return overlapping[0]!;
  }
  return left.length === 0 && stays.length === 1 ? stays[0]! : null;
}

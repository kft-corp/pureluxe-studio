import { listPropertiesWithoutLiveRates, type Property } from "@pureluxe/db";

type HotelRef = { propertyId?: string | null; name?: string | null };

function words(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Is this hotel on the list of hotels without live rates? By id when it is known.
 * A hotel known only by name matches when its name contains a listed name or
 * alias. A one-word alias must be the whole name.
 */
export function isListedHotel(
  hotel: HotelRef,
  listed: Array<Pick<Property, "id" | "name" | "aliases">>,
): boolean {
  const id = hotel.propertyId?.trim();
  if (id) return listed.some((row) => row.id === id);
  const name = words(hotel.name ?? "");
  if (!name) return false;
  return listed
    .flatMap((row) => [row.name, ...(row.aliases ?? [])])
    .map(words)
    .some((known) =>
      known.includes(" ") ? ` ${name} `.includes(` ${known} `) : known !== "" && known === name,
    );
}

/** True when live rates are switched off for this hotel, so Sabre must not be asked. */
export async function liveRatesOff(hotel: HotelRef): Promise<boolean> {
  return isListedHotel(hotel, await listPropertiesWithoutLiveRates());
}

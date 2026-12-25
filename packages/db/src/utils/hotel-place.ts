/** City / country match and advisor smoke-hotel filters for hotel search. */

const SMOKE_HOTEL_NAME = /\b(?:demo|cert)\b/i;
const SMOKE_EXTERNAL_KEY = /^(?:pldemo-|sabre-cert-)/i;

/**
 * Trailing stay-role labels only. "Tokyo (arrival)" is still Tokyo.
 * Place text such as "Tokyo (Shinjuku)" stays unchanged.
 */
const TRAILING_STAY_LABEL =
  /\s*(?:[\(\[]\s*(?:arrival|arriving|return|returning|departure|departing|depart|first(?:\s+stay)?|second(?:\s+stay)?|third(?:\s+stay)?|last(?:\s+stay)?|outbound|inbound|start|end|stay\s*\d+)\s*[\)\]]|[-–—]\s*(?:arrival|return|departure|first(?:\s+stay)?|second(?:\s+stay)?|last(?:\s+stay)?))\s*$/i;

/**
 * City used to shop hotels and rates.
 * Stay labels stay on the trip for display; search uses this shop city.
 */
export function shopCityFromStay(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return "";
  const stripped = trimmed.replace(TRAILING_STAY_LABEL, "").trim();
  return stripped || trimmed;
}

/** First place token: "London, UK" → "London". Stay labels are dropped first. */
export function normalizeHotelPlace(value: string | null | undefined): string {
  const trimmed = shopCityFromStay(value);
  if (!trimmed) return "";
  return (trimmed.split(",")[0] ?? trimmed).trim();
}

/** Folded city key so London and London, UK count as the same stay city. */
export function hotelPlaceKey(value: string | null | undefined): string {
  return foldPlace(value);
}

function foldPlace(value: string | null | undefined): string {
  return normalizeHotelPlace(value)
    .toLowerCase()
    .replace(/^(?:greater|central)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when the hotel sits in the asked city or country.
 * "London, UK" matches city London. Country uses an exact name, not a short code.
 * A short city name does not match a longer city that only contains it.
 */
export function hotelPlaceMatches(
  fields: {
    city?: string | null;
    country?: string | null;
    destination?: string | null;
  },
  destination: string | null | undefined,
): boolean {
  const needle = foldPlace(destination);
  if (!needle) return true;
  const city = foldPlace(fields.city);
  const country = (fields.country ?? "").trim().toLowerCase();
  const dest = foldPlace(fields.destination);
  if (city && city === needle) return true;
  if (dest && dest === needle) return true;
  if (country && country === needle) return true;
  return false;
}

/** DEMO / CERT smoke rows stay out of advisor hotel search. Real names stay. */
export function isAdvisorSmokeHotel(input: {
  name?: string | null;
  externalKey?: string | null;
}): boolean {
  const name = input.name?.trim() ?? "";
  if (name && SMOKE_HOTEL_NAME.test(name)) return true;
  const key = input.externalKey?.trim() ?? "";
  return Boolean(key && SMOKE_EXTERNAL_KEY.test(key));
}

/** Default label when a trip has no client or place yet. */
export const NEW_TRIP_TITLE = "New trip";

export type TripTitleParts = {
  clientName?: string | null;
  city?: string | null;
  /** Stay cities in trip order. Multi-city titles name every city. */
  cities?: Array<string | null | undefined> | null;
  hotel?: string | null;
};

function uniqueCities(parts: TripTitleParts): string[] {
  const fromList = (parts.cities ?? [])
    .map((city) => city?.trim() || "")
    .filter(Boolean);
  const source = fromList.length > 0 ? fromList : [parts.city?.trim() || ""].filter(Boolean);
  const seen = new Set<string>();
  const cities: string[] = [];
  for (const city of source) {
    const key = city.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cities.push(city);
  }
  return cities;
}

function placeLabel(parts: TripTitleParts): string | null {
  const cities = uniqueCities(parts);
  if (cities.length > 0) return cities.join(" · ");
  return parts.hotel?.trim() || null;
}

/**
 * Build an auto trip title.
 * Prefer Client · City, or Client · City · City for multi-city.
 * Else Client · Hotel, else Client, else place, else "New trip".
 */
export function buildTripAutoTitle(parts: TripTitleParts): string {
  const client = parts.clientName?.trim() || null;
  const place = placeLabel(parts);

  if (client && place) return `${client} · ${place}`;
  if (client) return client;
  if (place) return place;
  return NEW_TRIP_TITLE;
}

/** True when the stored title looks system-generated and may be upgraded. */
function shouldReplaceTripTitle(
  current: string | null | undefined,
  parts: TripTitleParts,
): boolean {
  const cur = current?.trim() || "";
  if (!cur) return true;
  if (cur === NEW_TRIP_TITLE || cur === "Untitled trip") return true;

  const client = parts.clientName?.trim() || null;
  if (client && (cur === client || cur.startsWith(`${client} · `))) {
    return true;
  }

  const place = placeLabel(parts);
  if (place && cur === place) return true;
  // Auto titles are "{lead} · {cities}". A lead change must still replace that form.
  if (place && cur.endsWith(` · ${place}`)) return true;
  const city = parts.city?.trim() || null;
  if (city && cur === city) return true;

  return false;
}

/**
 * Next title to persist, or null if the current title should be left alone
 * (manual title, or already matches the auto form).
 */
export function nextTripTitle(
  current: string | null | undefined,
  parts: TripTitleParts,
): string | null {
  const next = buildTripAutoTitle(parts);
  if (!shouldReplaceTripTitle(current, parts)) return null;
  if ((current?.trim() || "") === next) return null;
  return next;
}

/** Primary label for history / switcher rows. */
export function displayTripTitle(trip: {
  title?: string | null;
  client_display_name?: string | null;
}): string {
  return (
    trip.title?.trim() ||
    trip.client_display_name?.trim() ||
    NEW_TRIP_TITLE
  );
}

/**
 * Secondary line for history rows — last message preview only.
 * Empty when there is no chat yet (no placeholder copy).
 */
export function displayTripSubtitle(trip: {
  last_studio_message_preview?: string | null;
}): string {
  return trip.last_studio_message_preview?.trim() || "";
}

/** One or two letters for the history avatar. */
export function tripTitleInitial(trip: {
  title?: string | null;
  client_display_name?: string | null;
}): string {
  const source =
    trip.client_display_name?.trim() ||
    displayTripTitle(trip).replace(/\s*·\s*/g, " ");
  const parts = source.split(/\s+/).filter((part) => part && part !== "·");
  if (parts.length >= 2) {
    const a = parts[0]?.[0];
    const b = parts[1]?.[0];
    if (a && b) return `${a}${b}`.toUpperCase();
  }
  return (parts[0]?.[0] ?? "T").toUpperCase();
}

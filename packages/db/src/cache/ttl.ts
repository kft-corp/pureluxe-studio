/** Connector member and role-grant cache. Access changes must drop quickly. */
export const CACHE_TTL_ACCESS_MS = 60_000;

/** Hotel find, hotel get, hotel match, and Sabre code/status lookups. */
export const CACHE_TTL_HOTEL_MS = 5 * 60_000;

/** Atlas place notes. */
export const CACHE_TTL_PLACE_NOTES_MS = 10 * 60_000;

/** Native destination currency. */
export const CACHE_TTL_CURRENCY_MS = 15 * 60_000;

/** Active negotiated / partner programme codes. */
export const CACHE_TTL_PROGRAMME_MS = 2 * 60_000;

/** Sabre Hotel Search discover. Content can change without a Studio write. */
export const CACHE_TTL_SABRE_DISCOVER_MS = 10 * 60_000;

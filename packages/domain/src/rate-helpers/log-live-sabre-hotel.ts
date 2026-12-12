import {
  logSabreHotelIdentity,
  type LogSabreHotelIdentityInput,
} from "@pureluxe/db";

/**
 * Best-effort identity log. Never fail hotel_find / rates_search on a DB write.
 */
export async function logLiveSabreHotelBestEffort(
  input: LogSabreHotelIdentityInput,
): Promise<string | null> {
  try {
    const logged = await logSabreHotelIdentity(input);
    return logged?.propertyId ?? null;
  } catch {
    return null;
  }
}

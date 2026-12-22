import { asString } from "./json";

/** Short Sabre property codes are 1–6 digits and shop with CodeContext SABRE. */
const SHORT_SABRE_HOTEL_CODE = /^\d{1,6}$/;

export function isShortSabreHotelCode(code: string): boolean {
  return SHORT_SABRE_HOTEL_CODE.test(code.trim());
}

/**
 * Shopping code is the long Sabre HotelCode when Sabre returns one.
 * Short SabreHotelCode is kept only when no long code is present.
 */
export function shoppingSabreHotelCode(
  hotelInfo: Record<string, unknown> | null | undefined,
  fallback?: string | null,
): string | null {
  const info = hotelInfo ?? {};
  const hotelCode = asString(info.HotelCode);
  if (hotelCode) return hotelCode;

  const short = asString(info.SabreHotelCode);
  if (short) return short;

  return fallback?.trim() || null;
}

/** Prefer a long Sabre HotelCode when several candidate codes are present. */
export function preferredShoppingSabreHotelCode(
  ...codes: Array<string | null | undefined>
): string | null {
  const cleaned = codes
    .map((code) => code?.trim() || "")
    .filter(Boolean);
  return cleaned.find((code) => !isShortSabreHotelCode(code)) ?? cleaned[0] ?? null;
}

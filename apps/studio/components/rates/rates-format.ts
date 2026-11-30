import { ratesAdminMessages } from "@pureluxe/shared";

const EMPTY = ratesAdminMessages.ui.noValue;

type PlaceFields = { city: string | null; country: string | null };
type SecondaryFields = { brand: string | null; external_key: string | null };

export function ratesPlaceLabel(property: PlaceFields): string {
  const parts = [property.city, property.country]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

type StreetFields = {
  address_line_1: string | null;
  address_line_2: string | null;
};

/** Street lines from linked Atlas hotel (properties have no address columns). */
export function ratesStreetAddress(
  hotelAddress: StreetFields | null | undefined,
): string {
  if (!hotelAddress) return EMPTY;
  const parts = [hotelAddress.address_line_1, hotelAddress.address_line_2]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

/** Street (Atlas) + city/country (property) for rates detail. */
export function ratesFullAddress(
  property: PlaceFields,
  hotelAddress: StreetFields | null | undefined,
): string {
  const street = ratesStreetAddress(hotelAddress);
  const place = ratesPlaceLabel(property);
  const parts = [
    street !== EMPTY ? street : null,
    place !== EMPTY ? place : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : EMPTY;
}

export function ratesSecondaryLabel(property: SecondaryFields): string {
  return property.brand?.trim() || property.external_key?.trim() || EMPTY;
}

export function ratesMetaLine(
  property: PlaceFields & SecondaryFields,
): string {
  const place = ratesPlaceLabel(property);
  const parts = [
    place !== EMPTY ? place : null,
    property.brand?.trim() || null,
    property.external_key?.trim() || null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : EMPTY;
}

export function ratesDateRange(
  from: string | null,
  to: string | null,
): string {
  if (!from && !to) return EMPTY;
  return `${from ?? "…"} → ${to ?? "…"}`;
}

export function ratesMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export function ratesContractsLabel(count: number | undefined): string {
  if (!count) return ratesAdminMessages.ui.contractsNone;
  if (count === 1) return ratesAdminMessages.ui.contractsCountOne;
  return ratesAdminMessages.ui.contractsCount.replace("{n}", String(count));
}

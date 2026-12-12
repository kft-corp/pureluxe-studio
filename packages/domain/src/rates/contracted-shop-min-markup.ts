import {
  findActivePropertyById,
  listActiveContractedRatesOverlappingStay,
  listActivePropertyContractsForProperty,
} from "@pureluxe/db";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function markupNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function previousCalendarDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function datesOk(checkIn: string, checkOut: string): boolean {
  return ISO_DATE.test(checkIn) && ISO_DATE.test(checkOut) && checkOut > checkIn;
}

function contractOverlapsStay(
  validFrom: string | null,
  validTo: string | null,
  checkIn: string,
  lastNight: string,
): boolean {
  const fromOk = validFrom == null || validFrom <= lastNight;
  const toOk = validTo == null || validTo >= checkIn;
  return fromOk && toOk;
}

/** True when this shop priced the stay from contracted rate rows. */
export function shopUsedContractedRates(
  sourceCodes: Array<string | null | undefined>,
): boolean {
  return sourceCodes.some((code) => code === "offline_contracted");
}

/**
 * Sell-markup floor for a rates_search hotel.
 * Returned only when the shop used contracted rates. Live GDS, partner,
 * paste, and empty shops stay null. Covering contract floor wins over the
 * property default. Differing covering floors use the highest stored value.
 */
export async function contractedShopMinMarkup(input: {
  propertyId: string | null | undefined;
  checkIn: string;
  checkOut: string;
  sourceCodes: Array<string | null | undefined>;
}): Promise<number | null> {
  const propertyId = input.propertyId?.trim() || "";
  if (!propertyId || !shopUsedContractedRates(input.sourceCodes)) return null;

  const property = await findActivePropertyById(propertyId);
  if (!property) return null;

  const [contracts, rates] = await Promise.all([
    listActivePropertyContractsForProperty(propertyId),
    datesOk(input.checkIn, input.checkOut)
      ? listActiveContractedRatesOverlappingStay({
          property_id: propertyId,
          check_in: input.checkIn,
          check_out: input.checkOut,
        })
      : Promise.resolve([]),
  ]);

  if (contracts.length === 0) return null;

  if (rates.length === 0) {
    return markupNumber(property.min_markup_percent);
  }

  const lastNight = previousCalendarDay(input.checkOut);
  const coveringIds = new Set(
    rates
      .map((row) => row.contract_id?.trim() || "")
      .filter(Boolean),
  );
  const floors = contracts
    .filter(
      (contract) =>
        coveringIds.has(contract.id) &&
        contractOverlapsStay(
          contract.valid_from,
          contract.valid_to,
          input.checkIn,
          lastNight,
        ),
    )
    .map((contract) => markupNumber(contract.min_markup_percent))
    .filter((value): value is number => value != null);

  if (floors.length === 0) {
    return markupNumber(property.min_markup_percent);
  }
  return Math.max(...floors);
}

import { searchRatesForLeg } from "@pureluxe/rates";

/** Verified alternate stay window — suggestion only; never writes trip stays. */
export type NearbyDateOption = {
  check_in: string;
  check_out: string;
  nights?: number | null;
  from_cost: number | null;
  currency: string | null;
};

const PROBE_TIMEOUT_MS = 25_000;
/** Prefer ±1 first; only widen to ±2 when ±1 is empty. */
const PHASE_OFFSETS: number[][] = [
  [-1, 1],
  [-2, 2],
];
const MAX_SUGGESTIONS = 2;

function parseIsoDay(iso: string): number | null {
  const ms = Date.parse(`${iso.trim()}T12:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function toIsoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function stayNights(checkIn: string, checkOut: string): number | null {
  const from = parseIsoDay(checkIn);
  const to = parseIsoDay(checkOut);
  if (from == null || to == null || to <= from) return null;
  return Math.round((to - from) / 86_400_000);
}

function windowForOffset(
  checkIn: string,
  checkOut: string,
  offsetDays: number,
): { check_in: string; check_out: string } | null {
  const nights = stayNights(checkIn, checkOut);
  const from = parseIsoDay(checkIn);
  if (nights == null || nights < 1 || from == null) return null;
  const nextIn = from + offsetDays * 86_400_000;
  // Skip past check-ins (today UTC noon baseline).
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
  if (Number.isFinite(today) && nextIn < today) return null;
  return {
    check_in: toIsoDay(nextIn),
    check_out: toIsoDay(nextIn + nights * 86_400_000),
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function formatMoney(amount: number, currency: string | null): string {
  const code = currency?.trim().toUpperCase() || "";
  try {
    return new Intl.NumberFormat("en-US", {
      style: code ? "currency" : "decimal",
      currency: code || undefined,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return code ? `${code} ${amount}` : String(amount);
  }
}

/** Advisor line: verified windows only — trip dates stay unchanged. */
export function formatNearbyDatesHint(options: NearbyDateOption[]): string {
  if (options.length === 0) return "";
  const parts = options.map((row) => {
    const window = `${row.check_in} → ${row.check_out}`;
    if (row.from_cost != null && Number.isFinite(row.from_cost)) {
      return `${window} (from ${formatMoney(row.from_cost, row.currency)})`;
    }
    return window;
  });
  return ` Verified availability nearby: ${parts.join("; ")}. Trip dates are unchanged — say if you want rates for one of those windows.`;
}

/**
 * Silent availability probe for sold-out / no-inventory shops.
 * Does not write trip stays or rate_search_events — suggestion only.
 * Optimized: ±1 in parallel first; ±2 only if needed; max 2 suggestions.
 */
export async function probeNearbyDateAvailability(input: {
  tripId?: string | null;
  destination: string;
  hotel: string;
  propertyId: string | null;
  hotelCode?: string | null;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
  infants?: number;
  childAges?: number[];
  roomOccupancies?: Array<{
    adults: number;
    children?: number;
    child_ages?: number[];
  }>;
  marketCodes?: string[];
  memberId: string;
}): Promise<NearbyDateOption[]> {
  const found: NearbyDateOption[] = [];
  const seen = new Set<string>();

  for (const offsets of PHASE_OFFSETS) {
    if (found.length >= MAX_SUGGESTIONS) break;

    const windows = offsets
      .map((offset) => windowForOffset(input.checkIn, input.checkOut, offset))
      .filter((row): row is { check_in: string; check_out: string } => row != null)
      .filter((row) => {
        const key = `${row.check_in}|${row.check_out}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    if (windows.length === 0) continue;

    const results = await Promise.all(
      windows.map(async (window) => {
        try {
          const result = await withTimeout(
            searchRatesForLeg({
              ...(input.tripId ? { trip_id: input.tripId } : {}),
              destination_text: input.destination,
              property_id: input.propertyId,
              ...(input.hotelCode
                ? {
                    supplier_hotel_code: input.hotelCode,
                    supplier_hotel_name: input.hotel,
                  }
                : {}),
              check_in: window.check_in,
              check_out: window.check_out,
              adults: input.adults,
              children: input.children,
              infants: input.infants ?? 0,
              rooms: input.rooms,
              child_ages: input.childAges,
              ...(input.roomOccupancies && input.roomOccupancies.length > 0
                ? { room_occupancies: input.roomOccupancies }
                : {}),
              client_market_codes: input.marketCodes ?? [],
              channel: "studio",
              requested_by_id: input.memberId,
            }),
            PROBE_TIMEOUT_MS,
          );
          if (result.status !== "ok" || result.options.length === 0) return null;
          const costs = result.options
            .map((row) => row.cost_internal)
            .filter((n) => Number.isFinite(n) && n > 0);
          const from = costs.length > 0 ? Math.min(...costs) : null;
          const currency =
            result.options.find((row) => row.currency?.trim())?.currency ?? null;
          return {
            check_in: window.check_in,
            check_out: window.check_out,
            nights: stayNights(window.check_in, window.check_out),
            from_cost: from,
            currency,
          } satisfies NearbyDateOption;
        } catch {
          return null;
        }
      }),
    );

    for (const row of results) {
      if (!row) continue;
      found.push(row);
      if (found.length >= MAX_SUGGESTIONS) break;
    }
  }

  return found;
}

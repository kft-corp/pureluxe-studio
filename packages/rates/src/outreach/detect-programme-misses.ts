import type { NegotiatedRateCode } from "@pureluxe/db";

import type { AdapterResult } from "../adapters/types";

/** One programme whose rate Sabre did not return for a hotel it can sell. */
export type ProgrammeRateMiss = {
  /** Sabre rate access code, upper-cased (e.g. V2M). */
  programme_code: string;
  /** Display label from negotiated_rate_codes (e.g. Serandipians). */
  programme_label: string;
  sabre_hotel_code: string;
  /** Sellable public rates Sabre returned in the same search. */
  public_rate_count: number;
};

function labelFor(code: string, rows: NegotiatedRateCode[]): string {
  const row = rows.find(
    (item) => (item.code ?? "").trim().toUpperCase() === code,
  );
  return row?.label?.trim() || code;
}

/**
 * Confirmed programme-rate misses from one rate search.
 *
 * A miss is reported only when ALL of these hold — anything less is treated
 * as "can't tell" and never triggers outreach:
 * - The public Sabre shop answered with sellable rates for a resolved hotel
 *   code (so the hotel is on Sabre and has inventory for these dates).
 * - The negotiated shop ran for the same hotel code, asked Sabre for the
 *   programme code, and Sabre answered cleanly (no timeout, HTTP error, bad
 *   hotel code, or failed Details call).
 * - Every negotiated rate carried a RatePlanCode (so we can tell programmes
 *   apart), it was a single shop (not an uneven-occupancy multi shop), and
 *   none of the returned rates — public or negotiated — is the programme code.
 */
export function detectProgrammeRateMisses(input: {
  results: AdapterResult[];
  programme_codes: string[];
  negotiated_rate_codes: NegotiatedRateCode[];
}): ProgrammeRateMiss[] {
  const wanted = [
    ...new Set(
      input.programme_codes
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
  if (wanted.length === 0) return [];

  const pub = input.results.find((row) => row.source === "gds_public");
  const neg = input.results.find((row) => row.source === "gds_negotiated");
  if (!pub?.sabre || !neg?.sabre) return [];

  const sellablePublic = pub.quotes.filter(
    (quote) => (quote.availability_status ?? "unknown") !== "unavailable",
  ).length;

  if (
    pub.status !== "ok" ||
    pub.sabre.outcome !== "rates" ||
    sellablePublic === 0 ||
    pub.sabre.multi_shop
  ) {
    return [];
  }

  if (
    neg.sabre.multi_shop ||
    neg.sabre.outcome === "error" ||
    neg.sabre.unlabelled_quotes > 0 ||
    neg.sabre.hotel_code !== pub.sabre.hotel_code
  ) {
    return [];
  }

  const returned = new Set([
    ...neg.sabre.returned_plan_codes,
    ...pub.sabre.returned_plan_codes,
  ]);
  const requested = new Set(neg.sabre.requested_plan_codes);

  return wanted
    .filter((code) => requested.has(code) && !returned.has(code))
    .map((code) => ({
      programme_code: code,
      programme_label: labelFor(code, input.negotiated_rate_codes),
      sabre_hotel_code: pub.sabre!.hotel_code,
      public_rate_count: sellablePublic,
    }));
}

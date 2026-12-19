import type {
  DestinationWholesaler,
  NegotiatedRateCode,
  PropertyContractedRate,
} from "@pureluxe/db";

import type { RawRateInput } from "../results";
import type { RateSourceCode, SearchRatesRequest } from "../types";

/** Shared input every adapter receives (ids come from the request, not invented). */
export type AdapterContext = {
  request: SearchRatesRequest;
  /** Layer 1 covering rates from resolve (skips a second DB read). */
  contracted_rates?: PropertyContractedRate[];
  wholesalers?: DestinationWholesaler[];
  /** Prefetched active negotiated / consortia codes (Stage 3 Sabre). */
  negotiated_rate_codes?: NegotiatedRateCode[];
};

export type AdapterResultStatus = "ok" | "empty" | "stub" | "needs_paste";

/**
 * Facts from one live Sabre shop, kept so the programme-outreach detector can
 * tell "Sabre answered and the programme rate is not there" apart from
 * errors, bad codes, and hotels that are not on Sabre at all.
 */
export type SabreShopDiagnostic = {
  hotel_code: string;
  /**
   * rates    — Sabre answered with at least one rate
   * no_rates — Sabre answered cleanly with none (no error, code was valid)
   * error    — timeout / HTTP / bad hotel code / Details failed with no rates
   */
  outcome: "rates" | "no_rates" | "error";
  /** RatePlanCandidates sent (negotiated shop only). */
  requested_plan_codes: string[];
  /** Upper-cased RatePlanCodes on returned rates, before the shortlist. */
  returned_plan_codes: string[];
  /** Returned rates with no RatePlanCode (programme cannot be told). */
  unlabelled_quotes: number;
  /** Uneven-occupancy multi shop. Never used for outreach. */
  multi_shop: boolean;
};

/** One adapter call — raw quotes before normalizeRate. */
export type AdapterResult = {
  source: RateSourceCode;
  status: AdapterResultStatus;
  quotes: RawRateInput[];
  message?: string;
  /** Set by the Sabre adapter when a live shop ran for a resolved hotel code. */
  sabre?: SabreShopDiagnostic;
};

export type RateAdapter = {
  source: RateSourceCode;
  search(ctx: AdapterContext): Promise<AdapterResult>;
};

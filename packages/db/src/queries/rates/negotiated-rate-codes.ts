import { readStampedCache } from "../../cache/stamped-cache";
import { CACHE_TTL_PROGRAMME_MS } from "../../cache/ttl";
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { NegotiatedRateCode } from "../../schema";
import { readNegotiatedCodesStamp } from "../core/table-stamp";

async function loadActiveNegotiatedRateCodes(): Promise<NegotiatedRateCode[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("negotiated_rate_codes")
      .select("*")
      .eq("active", true)
      .order("label", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as NegotiatedRateCode[];
}

/** Active negotiated / consortia GDS codes for adapters. */
export async function listActiveNegotiatedRateCodes(): Promise<
  NegotiatedRateCode[]
> {
  return readStampedCache({
    key: "negotiated-rate-codes:active",
    stamp: readNegotiatedCodesStamp,
    maxAgeMs: CACHE_TTL_PROGRAMME_MS,
    load: loadActiveNegotiatedRateCodes,
  });
}

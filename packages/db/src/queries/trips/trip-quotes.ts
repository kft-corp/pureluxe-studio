import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { TripQuote } from "../../schema";

const QUOTE_COLUMNS = "id, trip_id, version, quote, rates, saved_by_id, sent_at, created_at";

/** The newest saved quote on a trip, with the team-only rates behind it. */
export async function findLatestTripQuote(tripId: string): Promise<TripQuote | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("trip_quotes")
      .select(QUOTE_COLUMNS)
      .eq("trip_id", tripId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return data as unknown as TripQuote | null;
}

/** One saved version, with the team-only rates behind it. */
export async function findTripQuoteVersion(
  tripId: string,
  version: number,
): Promise<TripQuote | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("trip_quotes")
      .select(QUOTE_COLUMNS)
      .eq("trip_id", tripId)
      .eq("version", version)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return data as unknown as TripQuote | null;
}

/** The newest saved quote without the rates behind it, which are large. */
export async function findLatestTripQuoteContent(
  tripId: string,
): Promise<Omit<TripQuote, "rates"> | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("trip_quotes")
      .select("id, trip_id, version, quote, saved_by_id, sent_at, created_at")
      .eq("trip_id", tripId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return data as unknown as Omit<TripQuote, "rates"> | null;
}

/** Every saved version, newest first, without the rates behind them. */
export async function listTripQuoteContents(tripId: string): Promise<Array<Omit<TripQuote, "rates">>> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("trip_quotes")
      .select("id, trip_id, version, quote, saved_by_id, sent_at, created_at")
      .eq("trip_id", tripId)
      .order("version", { ascending: false })
      .limit(50),
  );
  if (error) throw dbQueryError(error);
  return (data ?? []) as unknown as Array<Omit<TripQuote, "rates">>;
}

/** True when Claude has saved a quote on this trip. */
export async function hasTripQuote(tripId: string): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("trip_quotes").select("id").eq("trip_id", tripId).limit(1),
  );
  if (error) throw dbQueryError(error);
  return (data?.length ?? 0) > 0;
}

/** Add one version. Null when another save took that version number first. */
export async function insertTripQuote(
  input: Pick<TripQuote, "trip_id" | "version" | "quote" | "rates" | "saved_by_id">,
): Promise<TripQuote | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("trip_quotes").insert(input).select(QUOTE_COLUMNS).single(),
  );
  if (error?.code === "23505") return null;
  if (error) throw dbQueryError(error);
  return data as unknown as TripQuote;
}

export async function markTripQuoteSent(id: string, sentAt: string): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.from("trip_quotes").update({ sent_at: sentAt }).eq("id", id),
  );
  if (error) throw dbQueryError(error);
}

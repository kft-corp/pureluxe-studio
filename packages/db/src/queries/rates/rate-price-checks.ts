import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { RatePriceCheck, RatePriceCheckComboKey } from "../../schema";

const TICKET_COLUMNS = [
  "id",
  "shop_id",
  "requested_by_id",
  "trip_id",
  "destination_text",
  "sabre_hotel_code",
  "hotel_name",
  "room_title",
  "rate_plan_name",
  "rate_key",
  "combo_rate_keys",
  "currency",
  "cost_on_file",
  "check_in",
  "check_out",
  "adults",
  "children",
  "rooms",
  "child_ages",
  "rate_source_code",
  "booking_key",
  "cost_today",
  "price_checked_at",
  "expires_at",
  "created_at",
  "hotel_index",
  "option_index",
].join(", ");

/** One ticket read also loads the full rate. Bulk saves skip it to stay light. */
const TICKET_DETAIL_COLUMNS = `${TICKET_COLUMNS}, rate_option`;

/** Everything a saved quote keeps, since tickets are deleted after 14 days. */
const TICKET_QUOTE_COLUMNS = `${TICKET_DETAIL_COLUMNS}, supplier_rate, price_check`;

export type RatePriceCheckForQuote = RatePriceCheck & {
  supplier_rate: unknown;
  price_check: unknown;
};

const INSERT_CHUNK = 100;

export type InsertRatePriceCheckInput = Omit<
  RatePriceCheck,
  "id" | "created_at" | "booking_key" | "cost_today" | "price_checked_at"
> & {
  booking_key?: string | null;
  cost_today?: number | null;
  price_checked_at?: string | null;
  /** The supplier row exactly as sent. Write-only: no query returns it to a door. */
  supplier_rate: unknown;
};

export type UpdateRatePriceCheckInput = {
  rate_key?: string | null;
  booking_key?: string | null;
  cost_today?: number | null;
  currency?: string;
  price_checked_at?: string | null;
  combo_rate_keys?: RatePriceCheckComboKey[];
  rate_option?: Record<string, unknown>;
  supplier_rate?: unknown;
  /** What the supplier confirmed: terms, and each room when guests differ. */
  price_check?: unknown;
};

function asTicket(row: unknown): RatePriceCheck {
  const ticket = row as RatePriceCheck;
  return {
    ...ticket,
    cost_on_file: Number(ticket.cost_on_file),
    cost_today: ticket.cost_today == null ? null : Number(ticket.cost_today),
    combo_rate_keys: Array.isArray(ticket.combo_rate_keys)
      ? ticket.combo_rate_keys
      : [],
    child_ages: Array.isArray(ticket.child_ages) ? ticket.child_ages : [],
    rate_option: ticket.rate_option ?? null,
  };
}

/** Save one MCP shop as slim price-check tickets. Returns rows in insert order groups. */
export async function insertRatePriceChecks(
  rows: InsertRatePriceCheckInput[],
): Promise<RatePriceCheck[]> {
  if (rows.length === 0) return [];
  const supabase = getServiceClient();
  const saved: RatePriceCheck[] = [];

  for (let offset = 0; offset < rows.length; offset += INSERT_CHUNK) {
    const chunk = rows.slice(offset, offset + INSERT_CHUNK);
    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("rate_price_checks").insert(chunk).select(TICKET_COLUMNS),
    );
    if (error) {
      const shopId = rows[0]?.shop_id;
      if (shopId) {
        await runSupabaseQuery(() =>
          supabase.from("rate_price_checks").delete().eq("shop_id", shopId),
        );
      }
      throw dbQueryError(error);
    }
    saved.push(...(((data as unknown as RatePriceCheck[]) ?? []).map(asTicket)));
  }

  return saved.sort((left, right) => {
    if (left.hotel_index !== right.hotel_index) {
      return left.hotel_index - right.hotel_index;
    }
    return left.option_index - right.option_index;
  });
}

export async function findRatePriceCheckById(
  id: string,
): Promise<RatePriceCheck | null> {
  const ticketId = id.trim();
  if (!ticketId) return null;
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_price_checks")
      .select(TICKET_DETAIL_COLUMNS)
      .eq("id", ticketId)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return data ? asTicket(data) : null;
}

/** The tickets behind a quote, with the full supplier rate. For saving only, not for replies. */
export async function findRatePriceChecksForQuote(
  ids: string[],
): Promise<RatePriceCheckForQuote[]> {
  if (ids.length === 0) return [];
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("rate_price_checks").select(TICKET_QUOTE_COLUMNS).in("id", ids),
  );
  if (error) throw dbQueryError(error);
  return ((data as unknown as RatePriceCheckForQuote[] | null) ?? []).map((row) => ({
    ...row,
    ...asTicket(row),
  }));
}

export async function updateRatePriceCheck(
  id: string,
  patch: UpdateRatePriceCheckInput,
): Promise<void> {
  const ticketId = id.trim();
  if (!ticketId) return;
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.from("rate_price_checks").update(patch).eq("id", ticketId),
  );
  if (error) throw dbQueryError(error);
}

/** Close earlier open tickets for this member and stay so price check uses the latest shop. */
export async function expireRatePriceChecksForStay(input: {
  memberId: string;
  tripId: string | null;
  destination: string;
  checkIn: string;
  checkOut: string;
  keepShopId?: string;
}): Promise<void> {
  const memberId = input.memberId.trim();
  if (!memberId) return;
  const supabase = getServiceClient();
  const now = new Date().toISOString();
  let query = supabase
    .from("rate_price_checks")
    .update({ expires_at: now })
    .eq("requested_by_id", memberId)
    .eq("check_in", input.checkIn)
    .eq("check_out", input.checkOut)
    .gt("expires_at", now);

  if (input.keepShopId?.trim()) {
    query = query.neq("shop_id", input.keepShopId.trim());
  }
  if (input.tripId) {
    query = query.eq("trip_id", input.tripId);
  } else {
    query = query.is("trip_id", null).eq("destination_text", input.destination);
  }

  const { error } = await runSupabaseQuery(() => query);
  if (error) throw dbQueryError(error);
}

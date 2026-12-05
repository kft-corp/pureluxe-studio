import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  ClientSafeKbEntity,
  ClientSafeTrip,
  ClientSafeTripLineItem,
} from "../../schema/client-safe";

const CLIENT_TRIP_COLUMNS =
  "id, primary_client_id, title, starts_on, ends_on, status, client_visibility, sell_total, sell_currency, published_at, created_at, updated_at";

const CLIENT_LINE_ITEM_COLUMNS =
  "id, trip_id, leg_id, category, title, subtitle, details, property_id, property_name, kb_entity_id, kb_tier, unit, quantity, unit_count, rate_per_unit, tax_percentage, currency, sell_amount, inclusions, cancellation_policy, payment_policy, status, selected, guest_leaning, availability_status";

const CLIENT_KB_ENTITY_COLUMNS =
  "id, entity_type, name, brand, description, kb_tier, provenance, region_id, country_id, city_id, address_line_1, address_line_2, latitude, longitude, website_url, property_id, client_ready, active";

/** Shared trips a client may see. Reads the gross-only view. */
export async function listClientSafeTrips(input: {
  clientId: string;
  limit?: number;
}): Promise<ClientSafeTrip[]> {
  const supabase = getServiceClient();
  const limit = input.limit && input.limit > 0 ? Math.min(input.limit, 100) : 50;

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("client_trips_safe")
      .select(CLIENT_TRIP_COLUMNS)
      .eq("primary_client_id", input.clientId)
      .order("updated_at", { ascending: false })
      .limit(limit),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ClientSafeTrip[];
}

/** One shared trip for a client, or null. */
export async function findClientSafeTrip(input: {
  tripId: string;
  clientId: string;
}): Promise<ClientSafeTrip | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("client_trips_safe")
      .select(CLIENT_TRIP_COLUMNS)
      .eq("id", input.tripId)
      .eq("primary_client_id", input.clientId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ClientSafeTrip | null;
}

/** Gross-only quote lines for a shared trip. */
export async function listClientSafeTripLineItems(
  tripId: string,
): Promise<ClientSafeTripLineItem[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("client_trip_line_items_safe")
      .select(CLIENT_LINE_ITEM_COLUMNS)
      .eq("trip_id", tripId)
      .order("title", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ClientSafeTripLineItem[];
}

/** Client-ready KB entities. No internal notes. */
export async function listClientSafeKbEntities(input: {
  entityType?: string;
  cityId?: string;
  limit?: number;
} = {}): Promise<ClientSafeKbEntity[]> {
  const supabase = getServiceClient();
  const limit = input.limit && input.limit > 0 ? Math.min(input.limit, 100) : 50;

  let query = supabase
    .from("client_kb_entities_safe")
    .select(CLIENT_KB_ENTITY_COLUMNS)
    .order("name", { ascending: true })
    .limit(limit);

  if (input.entityType) {
    query = query.eq("entity_type", input.entityType);
  }
  if (input.cityId) {
    query = query.eq("city_id", input.cityId);
  }

  const { data, error } = await runSupabaseQuery(() => query);

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ClientSafeKbEntity[];
}

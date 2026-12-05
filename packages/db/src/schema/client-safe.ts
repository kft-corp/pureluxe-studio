/** Row from public.client_trips_safe. Gross sell totals only. */
export type ClientSafeTrip = {
  id: string;
  primary_client_id: string | null;
  title: string | null;
  starts_on: string | null;
  ends_on: string | null;
  status: string;
  client_visibility: string;
  sell_total: number | null;
  sell_currency: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Row from public.client_trip_line_items_safe. sell_amount only. */
export type ClientSafeTripLineItem = {
  id: string;
  trip_id: string;
  leg_id: string | null;
  category: string;
  title: string;
  subtitle: string | null;
  details: string | null;
  property_id: string | null;
  property_name: string | null;
  kb_entity_id: string | null;
  kb_tier: string | null;
  unit: string | null;
  quantity: number | null;
  unit_count: number;
  rate_per_unit: number | null;
  tax_percentage: number | null;
  currency: string | null;
  sell_amount: number | null;
  inclusions: unknown[];
  cancellation_policy: string | null;
  payment_policy: string | null;
  status: string;
  selected: boolean;
  guest_leaning: boolean;
  availability_status: string | null;
};

/** Row from public.client_kb_entities_safe. */
export type ClientSafeKbEntity = {
  id: string;
  entity_type: string;
  name: string;
  brand: string | null;
  description: string | null;
  kb_tier: string;
  provenance: string;
  region_id: string | null;
  country_id: string | null;
  city_id: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  latitude: number | null;
  longitude: number | null;
  website_url: string | null;
  property_id: string | null;
  client_ready: boolean;
  active: boolean;
};

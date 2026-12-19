/**
 * Type-specific child rows for one kb_entity (hotel / restaurant / …).
 * Loaded with the entity for studio detail cards — no prices.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  KbActivityDetails,
  KbHotelConsortia,
  KbHotelDetails,
  KbHotelRoomCategory,
  KbRestaurantDetails,
  KbVendorDetails,
} from "../../schema";

/** 1:1 hotel amenities / dining / wellness. */
export async function findKbHotelDetails(
  entityId: string,
): Promise<KbHotelDetails | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_details")
      .select("*")
      .eq("entity_id", entityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelDetails | null;
}

/** Batch hotel details for shortlist enrich. Missing ids stay absent. */
export async function listKbHotelDetailsByEntityIds(
  entityIds: string[],
): Promise<Map<string, KbHotelDetails>> {
  const out = new Map<string, KbHotelDetails>();
  const ids = [...new Set(entityIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return out;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("kb_hotel_details").select("*").in("entity_id", ids),
  );
  if (error) throw dbQueryError(error);

  for (const row of (data ?? []) as KbHotelDetails[]) {
    const id = row.entity_id?.trim();
    if (id && !out.has(id)) out.set(id, row);
  }
  return out;
}

export type UpsertKbHotelDetailsInput = {
  entity_id: string;
  dining_notes?: string | null;
  wellness_notes?: string | null;
  style_tags?: string[];
  luxury_band?: KbHotelDetails["luxury_band"];
  guide_area?: string | null;
  guide_partner?: string | null;
  guide_score?: number | null;
  guide_score_factors?: KbHotelDetails["guide_score_factors"];
  best_for?: string[];
  not_ideal_for?: string[];
  /** When true, only patch keys that are present (not undefined). */
  present_only?: boolean;
};

/**
 * Upsert hotel details for import. Omits undefined fields when present_only
 * (Excel: only columns that had a value).
 */
export async function upsertKbHotelDetails(
  input: UpsertKbHotelDetailsInput,
): Promise<KbHotelDetails> {
  const existing = await findKbHotelDetails(input.entity_id);
  const presentOnly = input.present_only ?? true;

  const row: Record<string, unknown> = { entity_id: input.entity_id };

  const maybeSet = (key: string, value: unknown) => {
    if (value !== undefined) {
      row[key] = value;
    } else if (!presentOnly && !existing) {
      // insert defaults handled below
    }
  };

  maybeSet("dining_notes", input.dining_notes);
  maybeSet("wellness_notes", input.wellness_notes);
  maybeSet("style_tags", input.style_tags);
  maybeSet("luxury_band", input.luxury_band);
  maybeSet("guide_area", input.guide_area);
  maybeSet("guide_partner", input.guide_partner);
  maybeSet("guide_score", input.guide_score);
  maybeSet("guide_score_factors", input.guide_score_factors);
  maybeSet("best_for", input.best_for);
  maybeSet("not_ideal_for", input.not_ideal_for);

  if (!existing) {
    row.dining_notes = input.dining_notes ?? null;
    row.wellness_notes = input.wellness_notes ?? null;
    row.style_tags = input.style_tags ?? [];
    row.luxury_band = input.luxury_band ?? null;
    row.guide_area = input.guide_area ?? null;
    row.guide_partner = input.guide_partner ?? null;
    row.guide_score = input.guide_score ?? null;
    row.guide_score_factors = input.guide_score_factors ?? {};
    row.best_for = input.best_for ?? [];
    row.not_ideal_for = input.not_ideal_for ?? [];
    row.amenities = [];
  }

  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("kb_hotel_details").insert(row).select("*").single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbHotelDetails;
  }

  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "entity_id") continue;
    if (value !== undefined) patch[key] = value;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_details")
      .update(patch)
      .eq("entity_id", input.entity_id)
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelDetails;
}

type KbGuideDetailsInput = {
  entity_id: string;
  who_it_suits?: string | null;
  lead_time?: string | null;
  veg_jain_notes?: string | null;
  guide_type?: string | null;
  seen_in?: string | null;
};

function guideDetailsPatch(input: KbGuideDetailsInput): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const keys = [
    "who_it_suits",
    "lead_time",
    "veg_jain_notes",
    "guide_type",
    "seen_in",
  ] as const;
  for (const key of keys) {
    if (input[key] !== undefined) patch[key] = input[key];
  }
  return patch;
}

export type UpsertKbActivityDetailsInput = KbGuideDetailsInput;

/** Upsert activity guide fields (present-only on update). */
export async function upsertKbActivityDetails(
  input: UpsertKbActivityDetailsInput,
): Promise<KbActivityDetails> {
  const existing = await findKbActivityDetails(input.entity_id);
  const patch = guideDetailsPatch(input);
  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_activity_details")
        .insert({
          category: null,
          operator_name: null,
          vendor_entity_id: null,
          duration_text: null,
          price_tier: null,
          who_it_suits: null,
          lead_time: null,
          veg_jain_notes: null,
          guide_type: null,
          seen_in: null,
          ...patch,
          entity_id: input.entity_id,
        })
        .select("*")
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbActivityDetails;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_activity_details")
      .update(patch)
      .eq("entity_id", input.entity_id)
      .select("*")
      .single(),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return data as KbActivityDetails;
}

export type UpsertKbRestaurantDetailsInput = KbGuideDetailsInput;

/** Upsert restaurant guide fields (present-only on update). */
export async function upsertKbRestaurantDetails(
  input: UpsertKbRestaurantDetailsInput,
): Promise<KbRestaurantDetails> {
  const existing = await findKbRestaurantDetails(input.entity_id);
  const patch = guideDetailsPatch(input);
  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_restaurant_details")
        .insert({
          cuisine: null,
          price_tier: null,
          awards: [],
          who_it_suits: null,
          lead_time: null,
          veg_jain_notes: null,
          guide_type: null,
          seen_in: null,
          ...patch,
          entity_id: input.entity_id,
        })
        .select("*")
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbRestaurantDetails;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_restaurant_details")
      .update(patch)
      .eq("entity_id", input.entity_id)
      .select("*")
      .single(),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return data as KbRestaurantDetails;
}

/** Active room categories for a hotel (no rates). */
export async function listActiveKbHotelRoomCategories(
  entityId: string,
): Promise<KbHotelRoomCategory[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_room_categories")
      .select("*")
      .eq("entity_id", entityId)
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbHotelRoomCategory[];
}

/** Partner clubs for a hotel (Rate Layer reads negotiated_rate_code_id after select). */
export async function listKbHotelConsortia(
  entityId: string,
): Promise<KbHotelConsortia[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_consortia")
      .select("*")
      .eq("entity_id", entityId)
      .order("club_name", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbHotelConsortia[];
}

/** Batch consortia rows for shortlist enrich. */
export async function listKbHotelConsortiaByEntityIds(
  entityIds: string[],
): Promise<Map<string, KbHotelConsortia[]>> {
  const out = new Map<string, KbHotelConsortia[]>();
  const ids = [...new Set(entityIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return out;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_consortia")
      .select("*")
      .in("entity_id", ids)
      .order("club_name", { ascending: true }),
  );
  if (error) throw dbQueryError(error);

  for (const row of (data ?? []) as KbHotelConsortia[]) {
    const id = row.entity_id?.trim();
    if (!id) continue;
    const list = out.get(id) ?? [];
    list.push(row);
    out.set(id, list);
  }
  return out;
}

export async function findKbRestaurantDetails(
  entityId: string,
): Promise<KbRestaurantDetails | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_restaurant_details")
      .select("*")
      .eq("entity_id", entityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbRestaurantDetails | null;
}

export async function findKbActivityDetails(
  entityId: string,
): Promise<KbActivityDetails | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_activity_details")
      .select("*")
      .eq("entity_id", entityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbActivityDetails | null;
}

export async function findKbVendorDetails(
  entityId: string,
): Promise<KbVendorDetails | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_vendor_details")
      .select("*")
      .eq("entity_id", entityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbVendorDetails | null;
}

export type KbHotelDetailBundle = {
  details: KbHotelDetails | null;
  rooms: KbHotelRoomCategory[];
  consortia: KbHotelConsortia[];
};

/** Parallel load for hotel studio/client detail. */
export async function loadKbHotelDetailBundle(
  entityId: string,
): Promise<KbHotelDetailBundle> {
  const [details, rooms, consortia] = await Promise.all([
    findKbHotelDetails(entityId),
    listActiveKbHotelRoomCategories(entityId),
    listKbHotelConsortia(entityId),
  ]);

  return { details, rooms, consortia };
}

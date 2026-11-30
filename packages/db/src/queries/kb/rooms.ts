/**
 * Hotel room categories — list / match / insert / update for Atlas Rooms import.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbHotelRoomCategory } from "../../schema";

/** All rooms for a hotel (active + inactive), sort_order then name. */
export async function listKbHotelRoomCategories(
  entityId: string,
  options?: { activeOnly?: boolean },
): Promise<KbHotelRoomCategory[]> {
  const supabase = getServiceClient();
  const activeOnly = options?.activeOnly ?? false;

  const { data, error } = await runSupabaseQuery(() => {
    let request = supabase
      .from("kb_hotel_room_categories")
      .select("*")
      .eq("entity_id", entityId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (activeOnly) {
      request = request.eq("active", true);
    }
    return request;
  });

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbHotelRoomCategory[];
}

/** Match by exact lower(trim(name)) on hotel — preferred upsert path. */
export async function findKbHotelRoomCategoryByName(input: {
  entity_id: string;
  name: string;
}): Promise<KbHotelRoomCategory | null> {
  const name = input.name.trim();
  if (!name) return null;

  const rooms = await listKbHotelRoomCategories(input.entity_id);
  const lower = name.toLowerCase();
  const matches = rooms.filter((r) => r.name.trim().toLowerCase() === lower);
  if (matches.length === 0) return null;
  // Prefer active when duplicates exist
  return matches.find((r) => r.active) ?? matches[0] ?? null;
}

export async function findKbHotelRoomCategoryByExternalKey(input: {
  entity_id: string;
  external_key: string;
}): Promise<KbHotelRoomCategory | null> {
  const key = input.external_key.trim().toLowerCase();
  if (!key) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_room_categories")
      .select("*")
      .eq("entity_id", input.entity_id)
      .eq("external_key", key)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelRoomCategory | null;
}

export type InsertKbHotelRoomCategoryInput = {
  entity_id: string;
  name: string;
  external_key: string;
  room_size?: string | null;
  bed_type?: string | null;
  room_view?: string | null;
  description?: string | null;
  max_adults?: number | null;
  max_children?: number | null;
  amenities?: string[];
  sort_order?: number;
  active?: boolean;
};

export async function insertKbHotelRoomCategory(
  input: InsertKbHotelRoomCategoryInput,
): Promise<KbHotelRoomCategory> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_room_categories")
      .insert({
        entity_id: input.entity_id,
        name: input.name.trim(),
        external_key: input.external_key.trim().toLowerCase(),
        room_size: input.room_size ?? null,
        bed_type: input.bed_type ?? null,
        room_view: input.room_view ?? null,
        description: input.description ?? null,
        max_adults: input.max_adults ?? null,
        max_children: input.max_children ?? null,
        amenities: input.amenities ?? [],
        sort_order: input.sort_order ?? 0,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelRoomCategory;
}

export type UpdateKbHotelRoomCategoryInput = {
  id: string;
  name?: string;
  room_size?: string | null;
  bed_type?: string | null;
  room_view?: string | null;
  description?: string | null;
  max_adults?: number | null;
  max_children?: number | null;
  amenities?: string[];
  sort_order?: number;
  active?: boolean;
  /** Only for legacy key match path — normally frozen. */
  external_key?: string | null;
};

export async function updateKbHotelRoomCategory(
  input: UpdateKbHotelRoomCategoryInput,
): Promise<KbHotelRoomCategory | null> {
  const { id, ...rest } = input;
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) {
      if (key === "name" && typeof value === "string") {
        patch[key] = value.trim();
      } else if (key === "external_key" && typeof value === "string") {
        patch[key] = value.trim().toLowerCase() || null;
      } else {
        patch[key] = value;
      }
    }
  }

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_hotel_room_categories")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    );
    if (error) throw dbQueryError(error);
    return data as KbHotelRoomCategory | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_room_categories")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelRoomCategory | null;
}

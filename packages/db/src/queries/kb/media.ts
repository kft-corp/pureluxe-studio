/**
 * Hotel media — list / match by url / insert / update for Atlas Media import.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbEntityMedia, KbEntityMediaKind, KbTier } from "../../schema";

export async function listKbEntityMedia(
  entityId: string,
  options?: { activeOnly?: boolean },
): Promise<KbEntityMedia[]> {
  const supabase = getServiceClient();
  const activeOnly = options?.activeOnly ?? false;

  const { data, error } = await runSupabaseQuery(() => {
    let request = supabase
      .from("kb_entity_media")
      .select("*")
      .eq("entity_id", entityId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (activeOnly) {
      request = request.eq("active", true);
    }
    return request;
  });

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbEntityMedia[];
}

export async function findKbEntityMediaByUrl(input: {
  entity_id: string;
  url: string;
}): Promise<KbEntityMedia | null> {
  const url = input.url.trim();
  if (!url) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_media")
      .select("*")
      .eq("entity_id", input.entity_id)
      .eq("url", url)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbEntityMedia | null;
}

export type InsertKbEntityMediaInput = {
  entity_id: string;
  kind: KbEntityMediaKind;
  url: string;
  caption?: string | null;
  room_category_id?: string | null;
  sort_order?: number;
  source?: string | null;
  kb_tier?: KbTier;
  active?: boolean;
};

export async function insertKbEntityMedia(
  input: InsertKbEntityMediaInput,
): Promise<KbEntityMedia> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_media")
      .insert({
        entity_id: input.entity_id,
        kind: input.kind,
        url: input.url.trim(),
        caption: input.caption ?? null,
        room_category_id: input.room_category_id ?? null,
        sort_order: input.sort_order ?? 0,
        source: input.source ?? null,
        kb_tier: input.kb_tier ?? "kb_scraped",
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbEntityMedia;
}

export type UpdateKbEntityMediaInput = {
  id: string;
  kind?: KbEntityMediaKind;
  caption?: string | null;
  room_category_id?: string | null;
  sort_order?: number;
  source?: string | null;
  kb_tier?: KbTier;
  active?: boolean;
};

export async function updateKbEntityMedia(
  input: UpdateKbEntityMediaInput,
): Promise<KbEntityMedia | null> {
  const { id, ...rest } = input;
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) patch[key] = value;
  }

  const supabase = getServiceClient();
  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("kb_entity_media").select("*").eq("id", id).maybeSingle(),
    );
    if (error) throw dbQueryError(error);
    return data as KbEntityMedia | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_media")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbEntityMedia | null;
}

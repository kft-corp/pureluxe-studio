/**
 * Hotel stay info — 1:1 find / upsert for Atlas Stay_Info import.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbHotelStayInfo, KbTier } from "../../schema";

export async function findKbHotelStayInfo(
  entityId: string,
): Promise<KbHotelStayInfo | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_stay_info")
      .select("*")
      .eq("entity_id", entityId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelStayInfo | null;
}

export type UpsertKbHotelStayInfoInput = {
  entity_id: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  min_age?: number | null;
  pets_allowed?: boolean | null;
  smoking_policy?: string | null;
  id_requirements?: string | null;
  couple_policy?: string | null;
  kb_tier?: KbTier;
  /** When true, only patch keys that are present (not undefined). */
  present_only?: boolean;
};

export async function upsertKbHotelStayInfo(
  input: UpsertKbHotelStayInfoInput,
): Promise<KbHotelStayInfo> {
  const existing = await findKbHotelStayInfo(input.entity_id);
  const presentOnly = input.present_only ?? true;

  const row: Record<string, unknown> = { entity_id: input.entity_id };

  const maybeSet = (key: string, value: unknown) => {
    if (value !== undefined) {
      row[key] = value;
    }
  };

  maybeSet("check_in_time", input.check_in_time);
  maybeSet("check_out_time", input.check_out_time);
  maybeSet("min_age", input.min_age);
  maybeSet("pets_allowed", input.pets_allowed);
  maybeSet("smoking_policy", input.smoking_policy);
  maybeSet("id_requirements", input.id_requirements);
  maybeSet("couple_policy", input.couple_policy);
  maybeSet("kb_tier", input.kb_tier);

  const supabase = getServiceClient();

  if (!existing) {
    row.check_in_time = input.check_in_time ?? null;
    row.check_out_time = input.check_out_time ?? null;
    row.min_age = input.min_age ?? null;
    row.pets_allowed = input.pets_allowed ?? null;
    row.smoking_policy = input.smoking_policy ?? null;
    row.id_requirements = input.id_requirements ?? null;
    row.couple_policy = input.couple_policy ?? null;
    row.extra_rules = {};
    row.kb_tier = input.kb_tier ?? "kb_scraped";

    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("kb_hotel_stay_info").insert(row).select("*").single(),
    );
    if (error) throw dbQueryError(error);
    return data as KbHotelStayInfo;
  }

  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "entity_id") continue;
    if (value !== undefined) patch[key] = value;
  }

  if (presentOnly && Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_stay_info")
      .update(patch)
      .eq("entity_id", input.entity_id)
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelStayInfo;
}

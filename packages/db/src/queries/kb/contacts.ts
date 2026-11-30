/**
 * Hotel staff contacts — list / insert / soft-deactivate for Atlas Contacts import.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { KbEntityContact, KbTier } from "../../schema";

/** Contacts for a hotel (active + inactive by default). */
export async function listKbEntityContacts(
  entityId: string,
  options?: { activeOnly?: boolean },
): Promise<KbEntityContact[]> {
  const supabase = getServiceClient();
  const activeOnly = options?.activeOnly ?? false;

  const { data, error } = await runSupabaseQuery(() => {
    let request = supabase
      .from("kb_entity_contacts")
      .select("*")
      .eq("entity_id", entityId)
      .order("name", { ascending: true, nullsFirst: false });
    if (activeOnly) {
      request = request.eq("active", true);
    }
    return request;
  });

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbEntityContact[];
}

/** Soft-deactivate all active contacts for a hotel (replace-by-hotel). */
export async function deactivateKbEntityContactsForEntity(
  entityId: string,
): Promise<number> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_contacts")
      .update({ active: false })
      .eq("entity_id", entityId)
      .eq("active", true)
      .select("id"),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []).length;
}

/**
 * Soft-deactivate active contacts for a hotel except keepIds.
 * Used after insert-then-deactivate replace so a failed insert never leaves zero contacts.
 */
export async function deactivateKbEntityContactsExcept(
  entityId: string,
  keepIds: readonly string[],
): Promise<number> {
  if (keepIds.length === 0) {
    return deactivateKbEntityContactsForEntity(entityId);
  }

  const keep = new Set(keepIds);
  const active = await listKbEntityContacts(entityId, { activeOnly: true });
  const toDeactivate = active.filter((row) => !keep.has(row.id)).map((r) => r.id);
  if (toDeactivate.length === 0) {
    return 0;
  }

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_contacts")
      .update({ active: false })
      .in("id", toDeactivate)
      .select("id"),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []).length;
}

export type InsertKbEntityContactInput = {
  entity_id: string;
  title?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  role_tags?: string[];
  source?: string | null;
  kb_tier?: KbTier;
  active?: boolean;
};

export async function insertKbEntityContact(
  input: InsertKbEntityContactInput,
): Promise<KbEntityContact> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_contacts")
      .insert({
        entity_id: input.entity_id,
        title: input.title ?? null,
        name: input.name ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        mobile: input.mobile ?? null,
        role_tags: input.role_tags ?? [],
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

  return data as KbEntityContact;
}

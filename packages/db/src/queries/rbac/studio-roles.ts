import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { StudioRoleRecord } from "../../schema/studio-roles";

const STUDIO_ROLE_COLUMNS =
  "slug, label, description, active, studio_login, sort_order, created_at, updated_at";

/** Active Studio login roles for invite UI and RBAC — ordered by sort_order. */
export async function listActiveStudioRoles(): Promise<StudioRoleRecord[]> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("studio_roles")
      .select(STUDIO_ROLE_COLUMNS)
      .eq("active", true)
      .eq("studio_login", true)
      .order("sort_order", { ascending: true }),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as StudioRoleRecord[];
}

/** Look up a Studio login role — null if missing, inactive, or identity-only. */
export async function findActiveStudioRoleBySlug(
  slug: string,
): Promise<StudioRoleRecord | null> {
  const supabase = getServiceClient();
  const normalized = slug.trim().toLowerCase();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("studio_roles")
      .select(STUDIO_ROLE_COLUMNS)
      .eq("slug", normalized)
      .eq("active", true)
      .eq("studio_login", true)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as StudioRoleRecord | null;
}

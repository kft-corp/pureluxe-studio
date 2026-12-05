/** Built-in Studio login roles. Identity-only roles are seeded separately. */
export const DEFAULT_STUDIO_ROLE_SLUGS = [
  "super_admin",
  "advisor",
  "ops",
  "finance",
  "admin",
] as const;

export type DefaultStudioRoleSlug = (typeof DEFAULT_STUDIO_ROLE_SLUGS)[number];

/** Role slug stored on team_members.role — references studio_roles.slug. */
export type StudioRole = string;

/** Row from studio_roles — admin can add more over time. */
export type StudioRoleRecord = {
  slug: string;
  label: string;
  description: string | null;
  active: boolean;
  studio_login: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

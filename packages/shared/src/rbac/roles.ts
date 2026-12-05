/** Signed Brain + Doors roles. Keep slugs stable. */
export const SIGNED_ROLE_SLUGS = [
  "super_admin",
  "admin",
  "advisor",
  "ops",
  "finance",
  "client",
  "client_assistant",
  "partner",
  "companion",
] as const;

export type SignedRoleSlug = (typeof SIGNED_ROLE_SLUGS)[number];

/** Roles that may sign in to Studio. */
export const STUDIO_LOGIN_ROLE_SLUGS = [
  "super_admin",
  "admin",
  "advisor",
  "ops",
  "finance",
] as const;

export type StudioLoginRoleSlug = (typeof STUDIO_LOGIN_ROLE_SLUGS)[number];

/** Identity roles that must not sign in to Studio or receive Studio invites. */
export const IDENTITY_ONLY_ROLE_SLUGS = [
  "client",
  "client_assistant",
  "partner",
  "companion",
] as const;

export type IdentityOnlyRoleSlug = (typeof IDENTITY_ONLY_ROLE_SLUGS)[number];

const STUDIO_LOGIN_ROLE_SET = new Set<string>(STUDIO_LOGIN_ROLE_SLUGS);

/** True when this role may use Studio login, invites, and team role changes. */
export function isStudioLoginRole(role: string): boolean {
  return STUDIO_LOGIN_ROLE_SET.has(role.trim().toLowerCase());
}

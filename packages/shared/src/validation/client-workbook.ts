/**
 * PureLuxe_Clients.xlsx contract — Lists dropdowns + import mapping helpers.
 * Keep in sync with docs/excel sheets/templates/generate_clients_template.py
 */

import { z } from "zod";

/** Mirrors CLIENT_FAMILY_MEMBER_ROLES — kept local to avoid circular imports. */
const FAMILY_MEMBER_ROLES = [
  "primary",
  "spouse",
  "partner",
  "child",
  "parent",
  "member",
] as const;

type FamilyMemberRole = (typeof FAMILY_MEMBER_ROLES)[number];

/** Families.family_category / Lists.family_category (exact labels). */
export const CLIENT_WORKBOOK_FAMILY_CATEGORIES = [
  "Regular",
  "VIP",
  "VVIP",
  "Corporate",
  "Other",
] as const;

export type ClientWorkbookFamilyCategory =
  (typeof CLIENT_WORKBOOK_FAMILY_CATEGORIES)[number];

export const clientWorkbookFamilyCategorySchema = z.enum(
  CLIENT_WORKBOOK_FAMILY_CATEGORIES,
  { errorMap: () => ({ message: "Choose a valid family category" }) },
);

/**
 * Full client_tiers.slug catalog (migration 045).
 * Matches Excel family_category 1:1 (Regular → regular).
 */
export const CLIENT_TIER_SLUGS = [
  "regular",
  "vip",
  "vvip",
  "corporate",
  "other",
] as const;

export type ClientTierSlug = (typeof CLIENT_TIER_SLUGS)[number];

export const clientTierSlugSchema = z.enum(CLIENT_TIER_SLUGS, {
  errorMap: () => ({ message: "Choose a valid guest tier" }),
});

/** Excel family_category → client_tiers.slug (1:1 labels → lowercase slug). */
export const FAMILY_CATEGORY_TO_TIER_SLUG: Record<
  ClientWorkbookFamilyCategory,
  ClientTierSlug
> = {
  Regular: "regular",
  VIP: "vip",
  VVIP: "vvip",
  Corporate: "corporate",
  Other: "other",
};

/** Inverse for UI / export hints. */
export const TIER_SLUG_TO_FAMILY_CATEGORY: Record<
  ClientTierSlug,
  ClientWorkbookFamilyCategory
> = {
  regular: "Regular",
  vip: "VIP",
  vvip: "VVIP",
  corporate: "Corporate",
  other: "Other",
};

export function mapFamilyCategoryToTierSlug(
  category: string | null | undefined,
): ClientTierSlug {
  const key = (category ?? "").trim() as ClientWorkbookFamilyCategory;
  if (key in FAMILY_CATEGORY_TO_TIER_SLUG) {
    return FAMILY_CATEGORY_TO_TIER_SLUG[key];
  }
  return "regular";
}

/** Clients.relationship_to_family / Lists values. */
export const CLIENT_WORKBOOK_RELATIONSHIPS = [
  "Head of Family",
  "Spouse",
  "Partner",
  "Son",
  "Daughter",
  "Father",
  "Mother",
  "Brother",
  "Sister",
  "Grandparent",
  "Other",
] as const;

export type ClientWorkbookRelationship =
  (typeof CLIENT_WORKBOOK_RELATIONSHIPS)[number];

export const clientWorkbookRelationshipSchema = z.enum(
  CLIENT_WORKBOOK_RELATIONSHIPS,
  { errorMap: () => ({ message: "Choose a valid household relationship" }) },
);

/** Excel relationship → family_members.role (+ is_primary for Head). */
export const WORKBOOK_RELATIONSHIP_TO_FAMILY_ROLE: Record<
  ClientWorkbookRelationship,
  { role: FamilyMemberRole; is_primary: boolean; contact_optional: boolean }
> = {
  "Head of Family": {
    role: "primary",
    is_primary: true,
    contact_optional: false,
  },
  Spouse: { role: "spouse", is_primary: false, contact_optional: false },
  Partner: { role: "partner", is_primary: false, contact_optional: false },
  Son: { role: "child", is_primary: false, contact_optional: true },
  Daughter: { role: "child", is_primary: false, contact_optional: true },
  Father: { role: "parent", is_primary: false, contact_optional: false },
  Mother: { role: "parent", is_primary: false, contact_optional: false },
  Brother: { role: "member", is_primary: false, contact_optional: false },
  Sister: { role: "member", is_primary: false, contact_optional: false },
  Grandparent: { role: "member", is_primary: false, contact_optional: false },
  Other: { role: "member", is_primary: false, contact_optional: false },
};

export function mapWorkbookRelationship(
  relationship: string | null | undefined,
): {
  role: FamilyMemberRole;
  is_primary: boolean;
  contact_optional: boolean;
} {
  const key = (relationship ?? "").trim() as ClientWorkbookRelationship;
  if (key in WORKBOOK_RELATIONSHIP_TO_FAMILY_ROLE) {
    return WORKBOOK_RELATIONSHIP_TO_FAMILY_ROLE[key];
  }
  return { role: "member", is_primary: false, contact_optional: false };
}

/** Agency ID patterns from the workbook (KFTC000001 / KFTF000001). */
export const AGENCY_CLIENT_CODE_PATTERN = /^[A-Z]{2,4}C[0-9]{6}$/;
export const AGENCY_FAMILY_CODE_PATTERN = /^[A-Z]{2,4}F[0-9]{6}$/;

export const agencyClientCodeSchema = z
  .string()
  .trim()
  .regex(AGENCY_CLIENT_CODE_PATTERN, {
    message: "Use {AGENCY}C###### (e.g. KFTC000001)",
  });

export const agencyFamilyCodeSchema = z
  .string()
  .trim()
  .regex(AGENCY_FAMILY_CODE_PATTERN, {
    message: "Use {AGENCY}F###### (e.g. KFTF000001)",
  });

/** Lists values mirrored for validation / import (not DB enums). */
export const CLIENT_WORKBOOK_TITLES = [
  "Mr.",
  "Mrs.",
  "Ms.",
  "Dr.",
  "Master",
  "Miss",
  "Mx.",
] as const;

export const CLIENT_WORKBOOK_SEATS = [
  "Window",
  "Aisle",
  "Middle",
  "No Preference",
] as const;

export const CLIENT_WORKBOOK_MEALS = [
  "Vegetarian",
  "Jain Vegetarian",
  "Vegan",
  "Non-Vegetarian",
  "Kosher",
  "Halal",
  "Gluten-Free",
  "No Preference",
  "Other",
] as const;

export const CLIENT_WORKBOOK_WHEELCHAIR = [
  "No",
  "Yes - WCHR",
  "Yes - WCHS",
  "Yes - WCHC",
  "Other Assistance",
] as const;

export const CLIENT_WORKBOOK_NATIONALITIES = [
  "IN",
  "AE",
  "US",
  "GB",
  "SG",
  "Other",
] as const;

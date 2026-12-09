import type { ClientSearchHit } from "@/lib/api";

export function makeClientHit(
  partial: Partial<ClientSearchHit> & { id: string; display_name: string },
): ClientSearchHit {
  return {
    email: null,
    phone: null,
    tier_id: "tier-regular",
    tier: { id: "tier-regular", slug: "regular", label: "Regular", rank: 1 },
    review_status: "approved",
    family_id: null,
    ...partial,
  };
}

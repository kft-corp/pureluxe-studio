import { listClientDirectoryFilterValues } from "@pureluxe/db";

import {
  EMPTY_CLIENT_DIRECTORY_FILTERS,
  type ClientDirectoryFilters,
  type RelationshipOwnerOption,
} from "./client-filters";
import { getActiveClientTiers } from "./client-tiers";

type CurrentOwner = {
  memberId: string;
  name: string;
};

function meOwnerLabel(name: string | null | undefined): string {
  const trimmed = name?.trim();
  return trimmed ? `Me (${trimmed})` : "Me";
}

/** Active team members available as account / relationship owners. */
export async function listRelationshipOwnerOptions(): Promise<
  RelationshipOwnerOption[]
> {
  const values = await listClientDirectoryFilterValues();
  return values.owners;
}

/** Filter catalog for the directory dialog. */
export async function getClientDirectoryFilters(
  currentOwner?: CurrentOwner | null,
): Promise<ClientDirectoryFilters> {
  const [values, tiers] = await Promise.all([
    listClientDirectoryFilterValues(),
    getActiveClientTiers(),
  ]);

  const currentMemberId = currentOwner?.memberId;
  const owners = currentMemberId
    ? values.owners.filter((member) => member.id !== currentMemberId)
    : values.owners;

  return {
    ...EMPTY_CLIENT_DIRECTORY_FILTERS,
    tiers: tiers.map((tier) => ({
      value: tier.slug,
      label: tier.label,
    })),
    owners,
    me_label: meOwnerLabel(currentOwner?.name),
  };
}

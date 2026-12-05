import {
  listActivePropertyContractsForProperty,
  listActiveSabreCodesForPropertyIds,
  listActiveSupplierCodesForProperty,
} from "@pureluxe/db";

/**
 * True when Rate Layer can price this property: active live supplier code
 * and/or an active contract. Guide-only rows (no code, no contract) are not shoppable.
 */
export async function propertyHasShoppableRates(
  propertyId: string,
): Promise<boolean> {
  const id = propertyId.trim();
  if (!id) return false;

  const [codes, contracts] = await Promise.all([
    listActiveSupplierCodesForProperty(id),
    listActivePropertyContractsForProperty(id),
  ]);
  const hasCode = codes.some((row) => row.supplier_property_code?.trim());
  return hasCode || contracts.length > 0;
}

/**
 * Filter property ids down to those with an active Sabre code or active contract.
 * One Sabre batch + per-id contract checks only for ids still missing a code.
 */
export async function filterShoppablePropertyIds(
  propertyIds: string[],
): Promise<Set<string>> {
  const ids = [...new Set(propertyIds.map((id) => id.trim()).filter(Boolean))];
  const shoppable = new Set<string>();
  if (ids.length === 0) return shoppable;

  const sabreByProperty = await listActiveSabreCodesForPropertyIds(ids);
  for (const [propertyId, code] of sabreByProperty) {
    if (code.trim()) shoppable.add(propertyId);
  }

  const missing = ids.filter((id) => !shoppable.has(id));
  if (missing.length === 0) return shoppable;

  const contractFlags = await Promise.all(
    missing.map(async (id) => {
      const contracts = await listActivePropertyContractsForProperty(id);
      return { id, ok: contracts.length > 0 };
    }),
  );
  for (const row of contractFlags) {
    if (row.ok) shoppable.add(row.id);
  }
  return shoppable;
}

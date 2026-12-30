import {
  findSupplierCode,
  updateContractedRate,
  updateProperty,
  updatePropertyContract,
  upsertSupplierCode,
  type PropertyContract,
  type PropertyContractedRate,
  type PropertySupplierCode,
} from "@pureluxe/db";
import {
  AppError,
  ratesAdminMessages,
  type UpdateContractBody,
  type UpdateContractedRateBody,
  type UpdatePropertyBody,
  type UpsertSupplierCodeBody,
} from "@pureluxe/shared";

import {
  getPropertyCommercial,
  type PropertyCommercial,
} from "./get-property-commercial";

/** Patch desk controls on a property (active, preferred, notes). */
export async function updatePropertyAdmin(
  propertyId: string,
  patch: UpdatePropertyBody,
): Promise<PropertyCommercial> {
  await getPropertyCommercial(propertyId);
  await updateProperty({
    id: propertyId,
    active: patch.active,
    preferred_partner: patch.preferred_partner,
    live_rates_enabled: patch.live_rates_enabled,
    booking_notes: patch.booking_notes,
  });
  return getPropertyCommercial(propertyId);
}

/** Soft-deactivate / reactivate a contract. */
export async function updateContractAdmin(
  contractId: string,
  patch: UpdateContractBody,
): Promise<PropertyContract> {
  const row = await updatePropertyContract({
    id: contractId,
    active: patch.active,
  });
  if (!row) {
    throw new AppError({
      userMessage: ratesAdminMessages.error.contractNotFound,
      code: "rates_admin.contract_not_found",
      status: 404,
    });
  }
  return row;
}

/** Soft-deactivate a contracted rate or fix its cost. */
export async function updateContractedRateAdmin(
  rateId: string,
  patch: UpdateContractedRateBody,
): Promise<PropertyContractedRate> {
  const row = await updateContractedRate({
    id: rateId,
    active: patch.active,
    cost_amount: patch.cost_amount,
  });
  if (!row) {
    throw new AppError({
      userMessage: ratesAdminMessages.error.contractedRateNotFound,
      code: "rates_admin.contracted_rate_not_found",
      status: 404,
    });
  }
  return row;
}

/** Add or update a Sabre / Hotelbeds code (notes live in meta.notes). */
export async function upsertSupplierCodeAdmin(
  propertyId: string,
  body: UpsertSupplierCodeBody,
): Promise<PropertySupplierCode> {
  await getPropertyCommercial(propertyId);

  let meta: Record<string, unknown> | undefined;
  if (body.notes !== undefined) {
    const existing = await findSupplierCode(propertyId, body.supplier_key);
    meta = { ...(existing?.meta ?? {}) };
    if (body.notes) meta.notes = body.notes;
    else delete meta.notes;
  }

  return upsertSupplierCode({
    property_id: propertyId,
    supplier_key: body.supplier_key,
    supplier_property_code: body.supplier_property_code,
    meta,
    active: body.active,
  });
}
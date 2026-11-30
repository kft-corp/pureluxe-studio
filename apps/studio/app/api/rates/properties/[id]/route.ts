import {
  propertyIdSchema,
  ratesAdminMessages,
  updatePropertyBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { getPropertyCommercial, updatePropertyAdmin } from "@/lib/rates-admin";

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function parsePropertyId(context: RouteContext) {
  const { id } = await context.params;
  return propertyIdSchema.parse(id);
}

/** Property commercial bundle (contracts, rates, supplier codes). */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.read");
    const propertyId = await parsePropertyId(context);
    const data = await getPropertyCommercial(propertyId);
    return noStore(
      apiSuccess(data, { message: ratesAdminMessages.success.loaded }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

/** Patch desk controls (active, preferred_partner, booking_notes). */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const propertyId = await parsePropertyId(context);
    const patch = updatePropertyBodySchema.parse(await request.json());
    const data = await updatePropertyAdmin(propertyId, patch);
    return apiSuccess(data, {
      message: ratesAdminMessages.success.propertyUpdated,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

import {
  propertyIdSchema,
  ratesAdminMessages,
  upsertSupplierCodeBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { upsertSupplierCodeAdmin } from "@/lib/rates-admin";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Add, update, or disable a Sabre / Hotelbeds code. */
export async function PUT(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const propertyId = propertyIdSchema.parse((await context.params).id);
    const body = upsertSupplierCodeBodySchema.parse(await request.json());
    const data = await upsertSupplierCodeAdmin(propertyId, body);
    return apiSuccess(data, {
      message: ratesAdminMessages.success.supplierCodeSaved,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

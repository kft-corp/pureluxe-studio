import {
  contractedRateIdSchema,
  ratesAdminMessages,
  updateContractedRateBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { updateContractedRateAdmin } from "@/lib/rates-admin";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Soft-deactivate a contracted rate or correct its cost. */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const rateId = contractedRateIdSchema.parse((await context.params).id);
    const patch = updateContractedRateBodySchema.parse(await request.json());
    const data = await updateContractedRateAdmin(rateId, patch);
    return apiSuccess(data, {
      message: ratesAdminMessages.success.contractedRateUpdated,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

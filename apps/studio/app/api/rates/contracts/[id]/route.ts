import {
  contractIdSchema,
  ratesAdminMessages,
  updateContractBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { updateContractAdmin } from "@/lib/rates-admin";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Soft-deactivate or reactivate a contract. */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const contractId = contractIdSchema.parse((await context.params).id);
    const patch = updateContractBodySchema.parse(await request.json());
    const data = await updateContractAdmin(contractId, patch);
    return apiSuccess(data, {
      message: ratesAdminMessages.success.contractUpdated,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

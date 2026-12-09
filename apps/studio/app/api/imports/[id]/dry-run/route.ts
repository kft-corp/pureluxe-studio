import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiAnyPermission } from "@/lib/auth/require-api-permission";
import { dryRunImportBatch } from "@/lib/imports";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Dry-run for an uploaded batch — no inventory/client writes. */
export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await requireApiAnyPermission(
      "knowledge.write",
      "clients.write",
    );
    const { id } = await context.params;
    const batchId = importBatchIdSchema.parse(id);
    const data = await dryRunImportBatch(batchId, {
      memberId: session.memberId,
      permissions: session.permissions,
    });
    return noStore(
      apiSuccess(data, { message: importMessages.success.dryRunReady }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

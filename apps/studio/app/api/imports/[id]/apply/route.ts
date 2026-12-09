import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiAnyPermission } from "@/lib/auth/require-api-permission";
import { applyImportBatch } from "@/lib/imports";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Apply upserts from the stored workbook. */
export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await requireApiAnyPermission(
      "knowledge.write",
      "clients.write",
    );
    const { id } = await context.params;
    const batchId = importBatchIdSchema.parse(id);
    const data = await applyImportBatch(batchId, {
      memberId: session.memberId,
      permissions: session.permissions,
    });
    return noStore(
      apiSuccess(data, { message: importMessages.success.applyComplete }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiAnyPermission } from "@/lib/auth/require-api-permission";
import { getImportBatchRecord } from "@/lib/imports";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Import batch detail (counts, error sample, meta). */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireApiAnyPermission("knowledge.write", "clients.write");
    const { id } = await context.params;
    const batchId = importBatchIdSchema.parse(id);
    const data = await getImportBatchRecord(batchId);
    return noStore(
      apiSuccess(data, { message: importMessages.success.batchLoaded }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

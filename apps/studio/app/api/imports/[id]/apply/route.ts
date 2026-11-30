import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute, noStore } from "@/lib/api/route-handler";
import { applyImportBatch } from "@/lib/imports";

/** Apply Hotels upserts from the stored workbook (idempotent on external_key). */
export const POST = apiRoute<{ id: string }>(
  "knowledge.write",
  async ({ params, session }) => {
    const batchId = importBatchIdSchema.parse(params.id);
    const data = await applyImportBatch(batchId, {
      memberId: session.memberId,
    });
    return noStore(
      apiSuccess(data, { message: importMessages.success.applyComplete }),
    );
  },
);

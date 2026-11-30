import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute, noStore } from "@/lib/api/route-handler";
import { dryRunImportBatch } from "@/lib/imports";

/** Hotels dry-run for an uploaded batch — no inventory writes. */
export const POST = apiRoute<{ id: string }>(
  "knowledge.write",
  async ({ params, session }) => {
    const batchId = importBatchIdSchema.parse(params.id);
    const data = await dryRunImportBatch(batchId, {
      memberId: session.memberId,
    });
    return noStore(
      apiSuccess(data, { message: importMessages.success.dryRunReady }),
    );
  },
);

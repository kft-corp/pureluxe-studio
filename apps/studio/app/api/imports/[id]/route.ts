import { importBatchIdSchema, importMessages } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute, noStore } from "@/lib/api/route-handler";
import { getImportBatchRecord } from "@/lib/imports";

/** Import batch detail (counts, error sample, meta). */
export const GET = apiRoute<{ id: string }>(
  "knowledge.write",
  async ({ params }) => {
    const batchId = importBatchIdSchema.parse(params.id);
    const data = await getImportBatchRecord(batchId);
    return noStore(
      apiSuccess(data, { message: importMessages.success.batchLoaded }),
    );
  },
);

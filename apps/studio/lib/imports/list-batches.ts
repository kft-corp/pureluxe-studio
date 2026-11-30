import { listImportBatches, type ImportBatch } from "@pureluxe/db";
import type { ListImportBatchesQuery } from "@pureluxe/shared";

import { requireImportBatch } from "./require-batch";

export async function listImportBatchRecords(
  query: ListImportBatchesQuery,
): Promise<{ batches: ImportBatch[] }> {
  const batches = await listImportBatches({ limit: query.limit });
  return { batches };
}

export async function getImportBatchRecord(
  batchId: string,
): Promise<{ batch: ImportBatch }> {
  const batch = await requireImportBatch(batchId);
  return { batch };
}

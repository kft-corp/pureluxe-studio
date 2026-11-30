import { findImportBatchById, type ImportBatch } from "@pureluxe/db";
import { AppError, importMessages } from "@pureluxe/shared";

/** Load import batch or 404. */
export async function requireImportBatch(batchId: string): Promise<ImportBatch> {
  const batch = await findImportBatchById(batchId);
  if (!batch) {
    throw new AppError({
      userMessage: importMessages.error.batchNotFound,
      code: "import.batch_not_found",
      status: 404,
    });
  }
  return batch;
}

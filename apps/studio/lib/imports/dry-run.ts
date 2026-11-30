import {
  downloadImportWorkbook,
  dryRunAtlasImport,
  dryRunRatesImport,
  type ImportBatch,
} from "@pureluxe/db";
import {
  AppError,
  importMessages,
  type ImportPlanSummary,
} from "@pureluxe/shared";

import { requireImportBatch } from "./require-batch";

export type DryRunImportResult = {
  batch: ImportBatch;
  plan: ImportPlanSummary;
};

/** Run Atlas or Rates dry-run; persist counts on the batch. */
export async function dryRunImportBatch(
  batchId: string,
  actor: { memberId: string },
): Promise<DryRunImportResult> {
  const batch = await requireImportBatch(batchId);

  let buffer: Uint8Array;
  try {
    buffer = await downloadImportWorkbook(batch.source_path);
  } catch (cause) {
    throw new AppError({
      userMessage: importMessages.error.workbookFileMissing,
      code: "import.workbook_file_missing",
      status: 404,
      cause,
    });
  }

  try {
    if (batch.workbook_kind === "rates") {
      const { plan, batch_id } = await dryRunRatesImport({
        buffer,
        source_path: batch.source_path,
        started_by_id: actor.memberId,
        batch_id: batch.id,
      });
      const updated = await requireImportBatch(batch_id);
      return { batch: updated, plan };
    }

    const { plan, batch_id } = await dryRunAtlasImport({
      buffer,
      source_path: batch.source_path,
      started_by_id: actor.memberId,
      batch_id: batch.id,
    });
    const updated = await requireImportBatch(batch_id);
    return { batch: updated, plan };
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    throw new AppError({
      userMessage: importMessages.error.dryRunFailed,
      code: "import.dry_run_failed",
      status: 400,
      cause,
    });
  }
}

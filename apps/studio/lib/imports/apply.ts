import {
  applyAtlasImport,
  applyRatesImport,
  downloadImportWorkbook,
  type ImportBatch,
} from "@pureluxe/db";
import {
  AppError,
  importMessages,
  type ImportPlanCounts,
  type ImportPlanSummary,
} from "@pureluxe/shared";

import { requireImportBatch } from "./require-batch";

export type ApplyImportResult = {
  batch: ImportBatch;
  plan: ImportPlanSummary;
  applied: ImportPlanCounts;
};

/**
 * Re-plan from stored workbook then apply.
 * Atlas: Hotels → Cities → Airports → place/content tabs → Rooms → Contacts → Media → Stay_Info → Consortia → Partner_Perks → Amenities → Nearby_POIs → Property_Reports → Feedback → Itineraries → Experiences.
 * Rates: Contracts → Rates → Extras → Rate_Perks → Supplier_Codes.
 */
export async function applyImportBatch(
  batchId: string,
  actor: { memberId: string },
): Promise<ApplyImportResult> {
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
      const result = await applyRatesImport({
        buffer,
        source_path: batch.source_path,
        started_by_id: actor.memberId,
        batch_id: batch.id,
      });
      const updated = await requireImportBatch(result.batch_id);
      return {
        batch: updated,
        plan: result.plan,
        applied: result.applied,
      };
    }

    const result = await applyAtlasImport({
      buffer,
      source_path: batch.source_path,
      started_by_id: actor.memberId,
      batch_id: batch.id,
    });

    const updated = await requireImportBatch(result.batch_id);
    return {
      batch: updated,
      plan: result.plan,
      applied: result.applied,
    };
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    throw new AppError({
      userMessage: importMessages.error.applyFailed,
      code: "import.apply_failed",
      status: 400,
      cause,
    });
  }
}

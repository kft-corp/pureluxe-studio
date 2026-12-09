import {
  applyAtlasImport,
  applyClientsImport,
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

import { assertImportWritePermission } from "./import-permissions";
import { requireImportBatch } from "./require-batch";

export type ApplyImportResult = {
  batch: ImportBatch;
  plan: ImportPlanSummary;
  applied: ImportPlanCounts;
};

/**
 * Re-plan from stored workbook then apply.
 * Atlas: Hotels → … Experiences.
 * Rates: Contracts → Rates → Extras → Rate_Perks → Supplier_Codes.
 * Clients: Families → Clients (+ membership, health, prefs, passport).
 */
export async function applyImportBatch(
  batchId: string,
  actor: { memberId: string; permissions?: string[] },
): Promise<ApplyImportResult> {
  const batch = await requireImportBatch(batchId);
  assertImportWritePermission(actor.permissions, batch.workbook_kind);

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

    if (batch.workbook_kind === "clients") {
      const result = await applyClientsImport({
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

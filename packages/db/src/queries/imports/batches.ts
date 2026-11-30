/**
 * import_batches audit — create / update / list / find.
 */
import {
  IMPORT_ERROR_LOG_CAP,
  type ImportPlanCounts,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { ImportBatch } from "../../schema";

export type CreateImportBatchInput = {
  /** Optional stable id (Studio upload pre-assigns path). */
  id?: string;
  source_path: string;
  workbook_kind?: string | null;
  tab_name?: string | null;
  dry_run?: boolean;
  started_by_id?: string | null;
  meta?: Record<string, unknown>;
};

export async function createImportBatch(
  input: CreateImportBatchInput,
): Promise<ImportBatch> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("import_batches")
      .insert({
        ...(input.id ? { id: input.id } : {}),
        source_path: input.source_path.trim(),
        workbook_kind: input.workbook_kind ?? null,
        tab_name: input.tab_name ?? null,
        dry_run: input.dry_run ?? true,
        started_by_id: input.started_by_id ?? null,
        meta: input.meta ?? {},
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ImportBatch;
}

export type FinishImportBatchInput = {
  id: string;
  dry_run: boolean;
  counts: ImportPlanCounts;
  issues?: ImportRowIssue[];
  meta?: Record<string, unknown>;
  workbook_kind?: string | null;
  tab_name?: string | null;
};

function capErrorLog(issues: ImportRowIssue[] | undefined): unknown[] {
  if (!issues || issues.length === 0) return [];
  return issues.slice(0, IMPORT_ERROR_LOG_CAP);
}

/** Persist counts + capped error sample and mark finished. */
export async function finishImportBatch(
  input: FinishImportBatchInput,
): Promise<ImportBatch | null> {
  const supabase = getServiceClient();

  const patch: Record<string, unknown> = {
    dry_run: input.dry_run,
    total_rows: input.counts.total,
    created_count: input.counts.create,
    updated_count: input.counts.update,
    skipped_count: input.counts.skip,
    failed_count: input.counts.fail,
    error_log: capErrorLog(input.issues),
    finished_at: new Date().toISOString(),
  };

  if (input.workbook_kind !== undefined) {
    patch.workbook_kind = input.workbook_kind;
  }
  if (input.tab_name !== undefined) {
    patch.tab_name = input.tab_name;
  }
  if (input.meta) {
    const { data: current } = await runSupabaseQuery(() =>
      supabase
        .from("import_batches")
        .select("meta")
        .eq("id", input.id)
        .maybeSingle(),
    );
    const prior =
      current &&
      typeof (current as { meta?: unknown }).meta === "object" &&
      (current as { meta: unknown }).meta != null &&
      !Array.isArray((current as { meta: unknown }).meta)
        ? ((current as { meta: Record<string, unknown> }).meta ?? {})
        : {};
    patch.meta = { ...prior, ...input.meta };
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("import_batches")
      .update(patch)
      .eq("id", input.id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ImportBatch | null;
}

export async function findImportBatchById(
  batchId: string,
): Promise<ImportBatch | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("import_batches")
      .select("*")
      .eq("id", batchId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ImportBatch | null;
}

export async function listImportBatches(input?: {
  limit?: number;
}): Promise<ImportBatch[]> {
  const limit = Math.min(Math.max(input?.limit ?? 50, 1), 200);
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("import_batches")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(limit),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ImportBatch[];
}

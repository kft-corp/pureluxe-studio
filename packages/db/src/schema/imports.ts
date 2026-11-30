/**
 * Import audit rows — matches public.import_batches (024).
 * Ops-only; dry-run and apply both write audit rows.
 */

export type ImportBatch = {
  id: string;
  source_path: string;
  workbook_kind: string | null;
  tab_name: string | null;
  dry_run: boolean;
  total_rows: number;
  created_count: number;
  updated_count: number;
  skipped_count: number;
  failed_count: number;
  error_log: unknown[];
  started_by_id: string | null;
  started_at: string;
  finished_at: string | null;
  meta: Record<string, unknown>;
};

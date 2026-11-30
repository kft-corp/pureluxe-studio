import type { ImportBatch } from "@pureluxe/db";
import { importMessages } from "@pureluxe/shared";

export function importBatchStatus(
  batch: ImportBatch,
): "pending" | "dry_run" | "applied" {
  if (!batch.dry_run && batch.finished_at) return "applied";
  if (batch.dry_run && batch.finished_at) return "dry_run";
  return "pending";
}

export function importBatchStatusLabel(batch: ImportBatch): string {
  const status = importBatchStatus(batch);
  if (status === "applied") return importMessages.ui.statusApplied;
  if (status === "dry_run") return importMessages.ui.statusDryRun;
  return importMessages.ui.statusPending;
}

export function importFileName(batch: ImportBatch): string {
  const metaName = batch.meta?.original_file_name;
  if (typeof metaName === "string" && metaName.trim()) return metaName.trim();
  const parts = batch.source_path.split("/");
  return parts[parts.length - 1] || batch.source_path;
}

export function formatImportWhen(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  // Pin locale so SSR and browser match (avoids hydration mismatch).
  return date.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

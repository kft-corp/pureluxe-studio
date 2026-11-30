import type { ImportBatch } from "@pureluxe/db";

import { cn } from "@/lib/utils/cn";

import {
  importBatchStatus,
  importBatchStatusLabel,
} from "./import-format";

type ImportStatusProps = {
  batch: ImportBatch;
  className?: string;
};

/** Quiet status — label + optional dot; color only for applied / pending. */
export function ImportStatus({ batch, className }: ImportStatusProps) {
  const status = importBatchStatus(batch);
  const label = importBatchStatusLabel(batch);

  const dot =
    status === "applied"
      ? "bg-success-dot"
      : status === "pending"
        ? "bg-warning-dot"
        : "bg-neutral-dot";

  const text =
    status === "applied"
      ? "text-success-ink"
      : status === "pending"
        ? "text-warning-ink"
        : "text-ink-muted";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium",
        text,
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", dot)} aria-hidden />
      {label}
    </span>
  );
}

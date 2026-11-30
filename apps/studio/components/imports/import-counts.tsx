import type { ImportPlanCounts } from "@pureluxe/shared";
import { importMessages } from "@pureluxe/shared";

import { cn } from "@/lib/utils/cn";

type CountSlice = Pick<
  ImportPlanCounts,
  "create" | "update" | "skip" | "fail"
>;

type ImportCountsProps = {
  counts: CountSlice;
  className?: string;
};

/** Quiet inline counts — not a metric dashboard. */
export function ImportCounts({ counts, className }: ImportCountsProps) {
  const parts: Array<{ label: string; value: number; danger?: boolean }> = [
    { label: importMessages.ui.countsCreate, value: counts.create },
    { label: importMessages.ui.countsUpdate, value: counts.update },
    { label: importMessages.ui.countsSkip, value: counts.skip },
    {
      label: importMessages.ui.countsFail,
      value: counts.fail,
      danger: counts.fail > 0,
    },
  ];

  return (
    <p
      className={cn(
        "flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-ink-muted",
        className,
      )}
    >
      {parts.map((part, index) => (
        <span key={part.label} className="inline-flex items-baseline gap-1">
          {index > 0 ? (
            <span className="text-ink-faint" aria-hidden>
              ·
            </span>
          ) : null}
          <span>{part.label}</span>
          <span
            className={cn(
              "font-medium tabular-nums",
              part.danger ? "text-danger-ink" : "text-ink",
            )}
          >
            {part.value}
          </span>
        </span>
      ))}
    </p>
  );
}

/** One clear summary strip — labels + short help. */
export function ImportCountsSummary({
  counts,
  mode = "preview",
}: {
  counts: CountSlice;
  mode?: "preview" | "applied";
}) {
  const parts: Array<{
    label: string;
    help: string;
    value: number;
    danger?: boolean;
  }> = [
    {
      label: importMessages.ui.countsCreate,
      help: importMessages.ui.countsCreateHelp,
      value: counts.create,
    },
    {
      label: importMessages.ui.countsUpdate,
      help:
        mode === "applied"
          ? importMessages.ui.countsUpdateHelpApplied
          : importMessages.ui.countsUpdateHelp,
      value: counts.update,
    },
    {
      label: importMessages.ui.countsSkip,
      help: importMessages.ui.countsSkipHelp,
      value: counts.skip,
    },
    {
      label: importMessages.ui.countsFail,
      help:
        mode === "applied"
          ? importMessages.ui.countsFailHelpApplied
          : importMessages.ui.countsFailHelp,
      value: counts.fail,
      danger: counts.fail > 0,
    },
  ];

  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {parts.map((part) => (
        <div key={part.label} className="min-w-0">
          <dt className="text-xs font-medium text-ink-muted">{part.label}</dt>
          <dd
            className={cn(
              "mt-0.5 text-2xl font-semibold tabular-nums tracking-tight",
              part.danger ? "text-danger-ink" : "text-ink",
            )}
          >
            {part.value}
          </dd>
          <p className="mt-0.5 text-xs text-ink-subtle">{part.help}</p>
        </div>
      ))}
    </dl>
  );
}

/** Compact create/update/fail for table cells. */
export function ImportCountsCompact({
  create,
  update,
  fail,
}: {
  create: number;
  update: number;
  fail: number;
}) {
  return (
    <span className="tabular-nums text-ink-muted">
      {importMessages.ui.countsCreate} {create}
      <span className="text-ink-faint"> · </span>
      {importMessages.ui.countsUpdate} {update}
      <span className="text-ink-faint"> · </span>
      <span className={fail > 0 ? "text-danger-ink" : undefined}>
        {importMessages.ui.countsFail} {fail}
      </span>
    </span>
  );
}

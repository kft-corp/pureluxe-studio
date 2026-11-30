"use client";

import type { ImportRowIssue } from "@pureluxe/shared";
import {
  importMessages,
  isImportSoftNoteCode,
  resolveImportIssueColumn,
} from "@pureluxe/shared";

import { cn } from "@/lib/utils/cn";

type ImportIssuesListProps = {
  issues: ImportRowIssue[];
  /** Cap rows shown (dry-run preview). Omit to show all. */
  maxItems?: number;
  /** Include level, column, and external key. */
  detailed?: boolean;
  /** Group by sheet; errors before warnings within each group. */
  grouped?: boolean;
  /** Resolve sheet id → display title. */
  tabTitle?: (sheet: string) => string;
  /** Tighter padding / height for inline tab panels. */
  compact?: boolean;
  /** Hide sheet name (use when scoped to one tab). */
  hideSheet?: boolean;
};

function sortIssues(a: ImportRowIssue, b: ImportRowIssue): number {
  if (a.level !== b.level) {
    return a.level === "error" ? -1 : 1;
  }
  if (a.sheet !== b.sheet) {
    return a.sheet.localeCompare(b.sheet);
  }
  return a.row - b.row;
}

function IssueRow({
  issue,
  detailed,
  hideSheet,
  compact,
}: {
  issue: ImportRowIssue;
  detailed: boolean;
  hideSheet?: boolean;
  compact?: boolean;
}) {
  const column = resolveImportIssueColumn(issue);
  const softNote =
    issue.level === "warn" && isImportSoftNoteCode(issue.code);

  return (
    <li
      className={cn(
        "flex flex-col gap-1 text-sm sm:flex-row sm:items-start sm:gap-3",
        compact ? "px-3 py-2.5" : "px-5 py-2.5 sm:px-6",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ink-subtle">
        {!hideSheet ? (
          <span className="text-xs text-ink-faint">{issue.sheet}</span>
        ) : null}
        <span className="tabular-nums">
          {importMessages.ui.issueRowPrefix} {issue.row}
        </span>
        {detailed ? (
          <span
            className={cn(
              "text-xs font-semibold",
              issue.level === "error"
                ? "text-danger-ink"
                : softNote
                  ? "text-ink-muted"
                  : "text-warning-ink",
            )}
          >
            {issue.level === "error"
              ? importMessages.ui.issueLevelError
              : softNote
                ? importMessages.ui.issueLevelNote
                : importMessages.ui.issueLevelWarn}
          </span>
        ) : null}
        {detailed && column ? (
          <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[11px] text-ink-muted">
            {column}
          </span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p
          className={cn(
            "text-pretty",
            issue.level === "error" ? "text-danger-ink" : "text-ink",
          )}
        >
          {issue.message}
        </p>
        {detailed && issue.external_key ? (
          <p className="font-mono text-xs text-ink-subtle">
            {importMessages.ui.issueKeyPrefix} {issue.external_key}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function ImportIssuesList({
  issues,
  maxItems,
  detailed = false,
  grouped = false,
  tabTitle,
  compact = false,
  hideSheet = false,
}: ImportIssuesListProps) {
  if (issues.length === 0) {
    return (
      <p
        className={cn(
          "text-sm text-ink-muted",
          compact ? "px-3 py-2" : "px-5 py-4 sm:px-6",
        )}
      >
        {importMessages.ui.noIssues}
      </p>
    );
  }

  const sorted = [...issues].sort(sortIssues);
  const truncated = maxItems != null && sorted.length > maxItems;
  const rows = maxItems != null ? sorted.slice(0, maxItems) : sorted;
  const listMax = compact ? "max-h-56" : detailed ? "max-h-72" : "max-h-80";

  if (!grouped) {
    return (
      <div>
        <ul
          className={cn(
            "divide-y divide-divider overflow-y-auto studio-scroll-thin",
            listMax,
          )}
        >
          {rows.map((issue, index) => (
            <IssueRow
              key={`${issue.sheet}-${issue.row}-${issue.code}-${index}`}
              issue={issue}
              detailed={detailed}
              hideSheet={hideSheet}
              compact={compact}
            />
          ))}
        </ul>
        {truncated ? (
          <p
            className={cn(
              "border-t border-border/60 text-xs text-ink-muted",
              compact ? "px-3 py-2" : "px-5 py-2.5 sm:px-6",
            )}
          >
            {importMessages.ui.dryRunIssuesTruncated}
          </p>
        ) : null}
      </div>
    );
  }

  const bySheet = new Map<string, ImportRowIssue[]>();
  for (const issue of rows) {
    const list = bySheet.get(issue.sheet) ?? [];
    list.push(issue);
    bySheet.set(issue.sheet, list);
  }

  return (
    <div className={cn("overflow-y-auto studio-scroll-thin", listMax)}>
      {[...bySheet.entries()].map(([sheet, sheetIssues]) => (
        <div key={sheet} className="border-b border-border/50 last:border-b-0">
          <p
            className={cn(
              "sticky top-0 z-10 bg-surface-subtle/95 text-xs font-semibold text-ink-muted backdrop-blur-sm",
              compact ? "px-3 py-1.5" : "px-5 py-1.5 sm:px-6",
            )}
          >
            {tabTitle ? tabTitle(sheet) : sheet}
            <span className="ml-1.5 font-normal tabular-nums text-ink-faint">
              {sheetIssues.length}
            </span>
          </p>
          <ul className="divide-y divide-divider">
            {sheetIssues.map((issue, index) => (
              <IssueRow
                key={`${issue.sheet}-${issue.row}-${issue.code}-${index}`}
                issue={issue}
                detailed={detailed}
                hideSheet
                compact={compact}
              />
            ))}
          </ul>
        </div>
      ))}
      {truncated ? (
        <p
          className={cn(
            "border-t border-border/60 text-xs text-ink-muted",
            compact ? "px-3 py-2" : "px-5 py-2.5 sm:px-6",
          )}
        >
          {importMessages.ui.dryRunIssuesTruncated}
        </p>
      ) : null}
    </div>
  );
}

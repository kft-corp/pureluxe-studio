"use client";

import { Fragment, useMemo, useState } from "react";

import type { ImportPlanCounts, ImportRowIssue } from "@pureluxe/shared";
import {
  importMessages,
  isImportReplaceWarnCode,
  isImportSoftNoteCode,
} from "@pureluxe/shared";

import { cn } from "@/lib/utils/cn";

import { ImportCountsSummary } from "./import-counts";
import { ImportIssuesList } from "./import-issues-list";
import { importTabTitle } from "./import-tab-title";

export type ImportResultTabRow = {
  tab_name: string;
  counts: Pick<ImportPlanCounts, "create" | "update" | "skip" | "fail">;
  skipped?: boolean;
};

export type ImportResultVerdictKind =
  | "ready"
  | "ready_warnings"
  | "blocked"
  | "empty"
  | "applied"
  | "applied_warnings"
  | "applied_fails"
  | "applied_empty";

type ImportResultBodyProps = {
  counts: Pick<ImportPlanCounts, "create" | "update" | "skip" | "fail">;
  tabs: ImportResultTabRow[];
  issues: ImportRowIssue[];
  softLimitExceeded?: boolean;
  /** preview = dry-run wording; applied = finished sync wording. */
  mode: "preview" | "applied";
  issuesMaxItems?: number;
};

export function resolveImportVerdict(
  mode: "preview" | "applied",
  counts: Pick<ImportPlanCounts, "create" | "update" | "fail">,
  issues: ImportRowIssue[],
): { kind: ImportResultVerdictKind; title: string; detail: string } {
  const hasWork = counts.create + counts.update > 0;
  // Soft notes (optional links, skipped author fields) must not amber the verdict.
  const warnCount = issues.filter(
    (i) => i.level === "warn" && !isImportSoftNoteCode(i.code),
  ).length;

  if (mode === "applied") {
    if (counts.fail > 0) {
      return {
        kind: "applied_fails",
        title: importMessages.ui.verdictAppliedWithFails,
        detail: importMessages.ui.verdictAppliedWithFailsDetail,
      };
    }
    if (!hasWork) {
      return {
        kind: "applied_empty",
        title: importMessages.ui.verdictAppliedEmpty,
        detail: importMessages.ui.verdictAppliedEmptyDetail,
      };
    }
    if (warnCount > 0) {
      return {
        kind: "applied_warnings",
        title: importMessages.ui.verdictAppliedWithWarnings,
        detail: importMessages.ui.verdictAppliedWithWarningsDetail,
      };
    }
    return {
      kind: "applied",
      title: importMessages.ui.verdictApplied,
      detail: importMessages.ui.verdictAppliedDetail,
    };
  }

  if (counts.fail > 0) {
    return {
      kind: "blocked",
      title: importMessages.ui.verdictBlocked,
      detail: importMessages.ui.verdictBlockedDetail,
    };
  }
  if (!hasWork) {
    return {
      kind: "empty",
      title: importMessages.ui.verdictEmpty,
      detail: importMessages.ui.verdictEmptyDetail,
    };
  }
  if (warnCount > 0) {
    return {
      kind: "ready_warnings",
      title: importMessages.ui.verdictReadyWithWarnings,
      detail: importMessages.ui.verdictReadyWithWarningsDetail,
    };
  }
  return {
    kind: "ready",
    title: importMessages.ui.verdictReady,
    detail: importMessages.ui.verdictReadyDetail,
  };
}

function verdictClass(kind: ImportResultVerdictKind): string {
  switch (kind) {
    case "blocked":
    case "applied_fails":
      return "border-danger-line bg-danger-soft text-danger-ink";
    case "empty":
    case "applied_empty":
      return "border-border/70 bg-surface-subtle text-ink-muted";
    case "ready_warnings":
    case "applied_warnings":
      return "border-warning-line bg-warning-soft text-warning-ink";
    case "ready":
    case "applied":
      return "border-success-line bg-success-soft text-success-ink";
  }
}

function issuesForTab(
  issues: ImportRowIssue[],
  tabName: string,
): ImportRowIssue[] {
  return issues.filter((issue) => issue.sheet === tabName);
}

type TabIssueTone = "errors" | "warnings" | "notes" | "mixed" | null;

function tabIssueTone(
  tab: ImportResultTabRow,
  tabIssues: ImportRowIssue[],
): TabIssueTone {
  const hasErrors =
    tab.counts.fail > 0 || tabIssues.some((i) => i.level === "error");
  const realWarnings = tabIssues.some(
    (i) => i.level === "warn" && !isImportSoftNoteCode(i.code),
  );
  const softNotes = tabIssues.some(
    (i) => i.level === "warn" && isImportSoftNoteCode(i.code),
  );
  if (hasErrors && (realWarnings || softNotes)) return "mixed";
  if (hasErrors) return "errors";
  if (realWarnings) return "warnings";
  if (softNotes) return "notes";
  return null;
}

function tabIssueToggleLabel(tone: TabIssueTone, open: boolean): string {
  if (tone === "errors") {
    return open
      ? importMessages.ui.hideTabErrors
      : importMessages.ui.viewTabErrors;
  }
  if (tone === "warnings") {
    return open
      ? importMessages.ui.hideTabWarnings
      : importMessages.ui.viewTabWarnings;
  }
  if (tone === "notes") {
    return open
      ? importMessages.ui.hideTabNotes
      : importMessages.ui.viewTabNotes;
  }
  return open
    ? importMessages.ui.hideTabIssues
    : importMessages.ui.viewTabIssues;
}

/** Shared Preview / batch detail body: verdict, totals, by-tab table + inline issues. */
export function ImportResultBody({
  counts,
  tabs,
  issues,
  softLimitExceeded = false,
  mode,
  issuesMaxItems = 40,
}: ImportResultBodyProps) {
  const verdict = resolveImportVerdict(mode, counts, issues);
  const [openTab, setOpenTab] = useState<string | null>(null);

  const activeTabs = tabs.filter(
    (tab) =>
      !tab.skipped &&
      (tab.counts.create > 0 ||
        tab.counts.update > 0 ||
        tab.counts.skip > 0 ||
        tab.counts.fail > 0),
  );

  const tabNames = useMemo(
    () => new Set(activeTabs.map((t) => t.tab_name)),
    [activeTabs],
  );

  const otherIssues = useMemo(
    () => issues.filter((issue) => !tabNames.has(issue.sheet)),
    [issues, tabNames],
  );

  const replaceWarnings = useMemo(() => {
    const seen = new Set<string>();
    const rows: ImportRowIssue[] = [];
    for (const issue of issues) {
      if (!isImportReplaceWarnCode(issue.code)) continue;
      const key = `${issue.code}|${issue.external_key ?? ""}|${issue.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(issue);
    }
    return rows;
  }, [issues]);

  const colCount = 6;

  return (
    <>
      <div className="space-y-5 border-b border-border/60 px-5 py-4 sm:px-6">
        <div
          className={cn(
            "rounded-xl border px-4 py-3",
            verdictClass(verdict.kind),
          )}
          role="status"
        >
          <p className="text-sm font-semibold">{verdict.title}</p>
          <p className="mt-0.5 text-sm opacity-90">{verdict.detail}</p>
          {issues.length > 0 ? (
            <p className="mt-1.5 text-xs opacity-80">
              {mode === "applied"
                ? importMessages.ui.appliedIssuesHint
                : importMessages.ui.dryRunIssuesHint}
            </p>
          ) : null}
        </div>

        {replaceWarnings.length > 0 ? (
          <div
            className="rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-warning-ink"
            role="status"
          >
            <p className="text-sm font-semibold">
              {importMessages.ui.replaceWarningTitle}
            </p>
            <p className="mt-0.5 text-sm opacity-90">
              {importMessages.ui.replaceWarningIntro}
            </p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
              {replaceWarnings.map((issue) => (
                <li key={`${issue.code}-${issue.sheet}-${issue.row}-${issue.external_key ?? ""}`}>
                  <span className="font-medium">
                    {importTabTitle(issue.sheet)}
                  </span>
                  {issue.external_key ? (
                    <span className="opacity-90">
                      {" "}
                      · {importMessages.ui.issueKeyPrefix} {issue.external_key}
                    </span>
                  ) : null}
                  <span className="block opacity-90">{issue.message}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {softLimitExceeded ? (
          <p className="text-sm text-warning-ink">
            {importMessages.warn.softLimitExceeded}
          </p>
        ) : null}

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
            {mode === "applied"
              ? importMessages.ui.appliedSummaryTitle
              : importMessages.ui.dryRunSummaryTitle}
          </h3>
          <ImportCountsSummary counts={counts} mode={mode} />
        </div>

        {activeTabs.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              {importMessages.ui.dryRunByTabTitle}
            </h3>
            <div className="overflow-x-auto studio-scroll-thin rounded-xl border border-border/60">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="border-b border-border/60 bg-surface-subtle/80 text-xs text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">
                      {importMessages.ui.metaTab}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {importMessages.ui.countsCreate}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {importMessages.ui.countsUpdate}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {importMessages.ui.countsSkip}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {importMessages.ui.countsFail}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {importMessages.ui.colActions}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {activeTabs.map((tab) => {
                    const tabIssues = issuesForTab(issues, tab.tab_name);
                    const tone = tabIssueTone(tab, tabIssues);
                    const isOpen = openTab === tab.tab_name;
                    const canToggle = tone != null && tabIssues.length > 0;

                    return (
                      <Fragment key={tab.tab_name}>
                        <tr
                          className={cn(
                            isOpen && "bg-surface-subtle/50",
                            tab.counts.fail > 0 && "bg-danger-soft/30",
                          )}
                        >
                          <td className="px-3 py-2.5 font-medium text-ink">
                            {importTabTitle(tab.tab_name)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink">
                            {tab.counts.create}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink">
                            {tab.counts.update}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink-muted">
                            {tab.counts.skip}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right tabular-nums font-medium",
                              tab.counts.fail > 0
                                ? "text-danger-ink"
                                : "text-ink-muted",
                            )}
                          >
                            {tab.counts.fail}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {canToggle ? (
                              <button
                                type="button"
                                className={cn(
                                  "text-xs font-medium underline-offset-2 hover:underline",
                                  tone === "notes"
                                    ? "text-ink-muted"
                                    : tone === "warnings"
                                      ? "text-warning-ink"
                                      : "text-danger-ink",
                                )}
                                aria-expanded={isOpen}
                                onClick={() =>
                                  setOpenTab(isOpen ? null : tab.tab_name)
                                }
                              >
                                {tabIssueToggleLabel(tone, isOpen)}
                              </button>
                            ) : tab.counts.fail > 0 ? (
                              <span className="text-xs text-ink-faint">
                                {importMessages.ui.tabIssuesEmpty}
                              </span>
                            ) : (
                              <span className="text-ink-faint">—</span>
                            )}
                          </td>
                        </tr>
                        {isOpen ? (
                          <tr className="bg-surface-subtle/40">
                            <td colSpan={colCount} className="p-0">
                              <div className="border-t border-border/50">
                                {tabIssues.length > 0 ? (
                                  <ImportIssuesList
                                    issues={tabIssues}
                                    maxItems={issuesMaxItems}
                                    detailed
                                    compact
                                    hideSheet
                                  />
                                ) : (
                                  <p className="px-3 py-2 text-sm text-ink-muted">
                                    {importMessages.ui.tabIssuesEmpty}
                                  </p>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>

      {otherIssues.length > 0 ? (
        <>
          <div className="border-b border-border/60 px-5 py-3 sm:px-6">
            <h3 className="text-sm font-semibold text-ink">
              {importMessages.ui.otherIssuesTitle}
            </h3>
          </div>
          <ImportIssuesList
            issues={otherIssues}
            maxItems={issuesMaxItems}
            detailed
            grouped
            tabTitle={importTabTitle}
          />
        </>
      ) : null}

      {issues.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-muted sm:px-6">
          {importMessages.ui.noIssues}
        </p>
      ) : null}
    </>
  );
}

/** Read per-tab counts from import_batches.meta.tabs when present. */
export function tabsFromBatchMeta(
  meta: Record<string, unknown> | null | undefined,
): ImportResultTabRow[] {
  if (!meta || !Array.isArray(meta.tabs)) return [];
  const rows: ImportResultTabRow[] = [];
  for (const raw of meta.tabs) {
    if (!raw || typeof raw !== "object") continue;
    const tab = raw as Record<string, unknown>;
    if (typeof tab.tab_name !== "string" || !tab.tab_name) continue;
    const countsRaw =
      tab.counts && typeof tab.counts === "object"
        ? (tab.counts as Record<string, unknown>)
        : {};
    const num = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) ? v : 0;
    rows.push({
      tab_name: tab.tab_name,
      skipped: tab.skipped === true,
      counts: {
        create: num(countsRaw.create),
        update: num(countsRaw.update),
        skip: num(countsRaw.skip),
        fail: num(countsRaw.fail),
      },
    });
  }
  return rows;
}

export function softLimitFromBatchMeta(
  meta: Record<string, unknown> | null | undefined,
): boolean {
  return Boolean(meta && meta.soft_limit_exceeded === true);
}

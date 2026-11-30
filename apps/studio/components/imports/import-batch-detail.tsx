"use client";

import Link from "next/link";
import { LuArrowLeft } from "react-icons/lu";

import type { ImportBatch } from "@pureluxe/db";
import { importMessages, type ImportRowIssue } from "@pureluxe/shared";

import {
  ContentSection,
  PageStack,
  studioButtonClass,
} from "@/components/ui";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { downloadImportIssuesCsv } from "./download-issues-csv";
import {
  formatImportWhen,
  importBatchStatus,
  importFileName,
} from "./import-format";
import {
  ImportResultBody,
  softLimitFromBatchMeta,
  tabsFromBatchMeta,
} from "./import-result-body";
import { ImportStatus } from "./import-status";

type ImportBatchDetailProps = {
  batch: ImportBatch;
};

function asIssues(errorLog: unknown[]): ImportRowIssue[] {
  return errorLog.filter((row): row is ImportRowIssue => {
    if (!row || typeof row !== "object") return false;
    const issue = row as Partial<ImportRowIssue>;
    return (
      typeof issue.sheet === "string" &&
      typeof issue.row === "number" &&
      typeof issue.code === "string" &&
      typeof issue.message === "string" &&
      (issue.level === "error" || issue.level === "warn")
    );
  });
}

export function ImportBatchDetail({ batch }: ImportBatchDetailProps) {
  const issues = asIssues(batch.error_log ?? []);
  const counts = {
    create: batch.created_count,
    update: batch.updated_count,
    skip: batch.skipped_count,
    fail: batch.failed_count,
  };
  const status = importBatchStatus(batch);
  const mode = status === "applied" ? "applied" : "preview";
  const tabs = tabsFromBatchMeta(batch.meta);
  const softLimitExceeded = softLimitFromBatchMeta(batch.meta);

  const metaLine = [
    batch.tab_name,
    formatImportWhen(batch.started_at),
    batch.finished_at
      ? `${importMessages.ui.metaFinished} ${formatImportWhen(batch.finished_at)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageStack>
      <div>
        <Link
          href={pageRoutes.imports}
          className={cn(
            studioButtonClass("ghost", "sm"),
            "inline-flex items-center gap-1.5",
          )}
        >
          <LuArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {importMessages.ui.backToImports}
        </Link>
      </div>

      <ContentSection
        title={importFileName(batch)}
        description={metaLine || undefined}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadImportIssuesCsv(
                  issues,
                  `${importFileName(batch)}-issues.csv`,
                )
              }
              disabled={issues.length === 0}
              title={
                issues.length === 0
                  ? importMessages.ui.noIssuesToDownload
                  : undefined
              }
              className={studioButtonClass("secondary", "md")}
            >
              {importMessages.ui.downloadIssuesCsv}
            </button>
            <ImportStatus batch={batch} />
          </div>
        }
      >
        <ImportResultBody
          mode={mode}
          counts={counts}
          tabs={tabs}
          issues={issues}
          softLimitExceeded={softLimitExceeded}
        />
      </ContentSection>
    </PageStack>
  );
}

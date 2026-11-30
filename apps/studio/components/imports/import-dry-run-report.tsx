"use client";

import type { ImportPlanSummary } from "@pureluxe/shared";
import { importMessages } from "@pureluxe/shared";

import { ContentSection, studioButtonClass } from "@/components/ui";

import { downloadImportIssuesCsv } from "./download-issues-csv";
import { ImportResultBody } from "./import-result-body";

type ImportDryRunReportProps = {
  plan: ImportPlanSummary;
  canApply: boolean;
  applying: boolean;
  onApply: () => void;
};

export function ImportDryRunReport({
  plan,
  canApply,
  applying,
  onApply,
}: ImportDryRunReportProps) {
  const canRunApply =
    canApply &&
    plan.counts.create + plan.counts.update > 0 &&
    plan.counts.fail === 0;

  return (
    <ContentSection
      title={importMessages.ui.dryRunTitle}
      description={
        canRunApply
          ? importMessages.ui.applyHelp
          : plan.counts.fail > 0
            ? importMessages.ui.applyBlockedHelp
            : undefined
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadImportIssuesCsv(plan.issues)}
            disabled={plan.issues.length === 0}
            title={
              plan.issues.length === 0
                ? importMessages.ui.noIssuesToDownload
                : undefined
            }
            className={studioButtonClass("secondary", "md")}
          >
            {importMessages.ui.downloadIssuesCsv}
          </button>
          {canApply ? (
            <button
              type="button"
              onClick={onApply}
              disabled={applying || !canRunApply}
              className={studioButtonClass("accent", "md")}
            >
              {applying
                ? importMessages.ui.applying
                : importMessages.ui.applyImport}
            </button>
          ) : null}
        </div>
      }
    >
      <ImportResultBody
        mode="preview"
        counts={plan.counts}
        tabs={plan.tabs}
        issues={plan.issues}
        softLimitExceeded={plan.soft_limit_exceeded}
      />
    </ContentSection>
  );
}

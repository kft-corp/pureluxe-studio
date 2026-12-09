"use client";

import type { ImportBatch } from "@pureluxe/db";
import {
  importMessages,
  type ImportWorkbookKind,
} from "@pureluxe/shared";

import { PageStack } from "@/components/ui";

import { ImportBatchHistory } from "./import-batch-history";
import { ImportDryRunReport } from "./import-dry-run-report";
import { ImportUploadPanel } from "./import-upload-panel";
import { useImportsPage } from "./use-imports-page";

type ImportsPageContentProps = {
  initialBatches: ImportBatch[];
  canWrite: boolean;
  templateKinds?: ImportWorkbookKind[];
  afterApplyHref?: string | ((batchId: string) => string);
};

export function ImportsPageContent({
  initialBatches,
  canWrite,
  templateKinds,
  afterApplyHref,
}: ImportsPageContentProps) {
  const state = useImportsPage({ initialBatches, canWrite, afterApplyHref });

  const phaseLabel =
    state.phase === "upload"
      ? importMessages.ui.uploading
      : state.phase === "dry_run"
        ? importMessages.ui.dryRunning
        : state.phase === "apply"
          ? importMessages.ui.applying
          : null;

  const phaseHint =
    state.phase === "upload"
      ? importMessages.ui.uploadingHint
      : state.phase === "dry_run"
        ? importMessages.ui.dryRunningHint
        : state.phase === "apply"
          ? importMessages.ui.applyingHint
          : null;

  return (
    <PageStack>
      <ImportUploadPanel
        file={state.file}
        canWrite={state.canWrite}
        busy={state.pending}
        phaseLabel={phaseLabel}
        onFileChange={state.onFileChange}
        onUploadAndDryRun={state.uploadThenDryRun}
        templateKinds={templateKinds}
      />
      {phaseHint ? (
        <p
          className="rounded-md border border-border/70 bg-surface-subtle px-3 py-2 text-sm text-ink-muted"
          role="status"
          aria-live="polite"
        >
          {phaseHint}
        </p>
      ) : null}
      {state.plan ? (
        <ImportDryRunReport
          plan={state.plan}
          canApply={state.canWrite && Boolean(state.activeBatchId)}
          applying={state.pending && state.phase === "apply"}
          onApply={state.runApply}
        />
      ) : null}
      <ImportBatchHistory batches={state.batches} dimmed={state.pending} />
    </PageStack>
  );
}

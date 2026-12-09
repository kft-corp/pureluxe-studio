"use client";

import { Fragment, useId, useRef } from "react";

import {
  importMessages,
  type ImportWorkbookKind,
} from "@pureluxe/shared";

import { PageToolbar, studioButtonClass } from "@/components/ui";
import { apiRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

type ImportUploadPanelProps = {
  file: File | null;
  canWrite: boolean;
  busy: boolean;
  phaseLabel: string | null;
  onFileChange: (file: File | null) => void;
  onUploadAndDryRun: () => void;
  /** Which template download links to show (default: Atlas + Rates). */
  templateKinds?: ImportWorkbookKind[];
};

const templateLinkClass =
  "text-sm font-medium text-ink-muted underline-offset-2 transition hover:text-ink hover:underline";

const TEMPLATE_LABEL: Record<ImportWorkbookKind, string> = {
  atlas_kb: importMessages.ui.downloadAtlas,
  rates: importMessages.ui.downloadRates,
  clients: importMessages.ui.downloadClients,
};

export function ImportUploadPanel({
  file,
  canWrite,
  busy,
  phaseLabel,
  onFileChange,
  onUploadAndDryRun,
  templateKinds = ["atlas_kb", "rates"],
}: ImportUploadPanelProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <PageToolbar className="gap-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-2">
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              disabled={!canWrite || busy}
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                onFileChange(next);
              }}
            />
            <button
              type="button"
              disabled={!canWrite || busy}
              onClick={() => inputRef.current?.click()}
              className={studioButtonClass("secondary", "md", "w-full sm:w-auto")}
            >
              {importMessages.ui.chooseFile}
            </button>
            <p
              className={cn(
                "min-w-0 truncate text-sm",
                file ? "text-ink" : "text-ink-subtle",
              )}
              title={file?.name}
            >
              {file?.name ?? importMessages.ui.noFileSelected}
            </p>
          </div>

          <button
            type="button"
            disabled={!canWrite || !file || busy}
            onClick={onUploadAndDryRun}
            className={studioButtonClass("primary", "md", "w-full sm:w-auto sm:shrink-0")}
          >
            {busy && phaseLabel
              ? phaseLabel
              : importMessages.ui.runDryRun}
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-ink-muted">
            {importMessages.ui.templatesHelp}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {templateKinds.map((kind, index) => (
              <Fragment key={kind}>
                {index > 0 ? (
                  <span className="text-ink-faint" aria-hidden>
                    ·
                  </span>
                ) : null}
                <a
                  href={apiRoutes.imports.template(kind)}
                  className={templateLinkClass}
                >
                  {TEMPLATE_LABEL[kind]}
                </a>
              </Fragment>
            ))}
          </div>
        </div>
      </div>
    </PageToolbar>
  );
}

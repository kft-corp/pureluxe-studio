"use client";

import { useId, useRef } from "react";

import { importMessages } from "@pureluxe/shared";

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
};

const templateLinkClass =
  "text-sm font-medium text-ink-muted underline-offset-2 transition hover:text-ink hover:underline";

export function ImportUploadPanel({
  file,
  canWrite,
  busy,
  phaseLabel,
  onFileChange,
  onUploadAndDryRun,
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
            <a
              href={apiRoutes.imports.template("atlas_kb")}
              className={templateLinkClass}
            >
              {importMessages.ui.downloadAtlas}
            </a>
            <span className="text-ink-faint" aria-hidden>
              ·
            </span>
            <a
              href={apiRoutes.imports.template("rates")}
              className={templateLinkClass}
            >
              {importMessages.ui.downloadRates}
            </a>
          </div>
        </div>
      </div>
    </PageToolbar>
  );
}

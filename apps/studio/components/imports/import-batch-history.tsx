"use client";

import Link from "next/link";
import { LuFileSpreadsheet } from "react-icons/lu";

import type { ImportBatch } from "@pureluxe/db";
import { importMessages } from "@pureluxe/shared";

import {
  ContentSection,
  EmptyState,
  studioButtonClass,
} from "@/components/ui";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { ImportCountsCompact } from "./import-counts";
import {
  formatImportWhen,
  importFileName,
} from "./import-format";
import { ImportStatus } from "./import-status";

type ImportBatchHistoryProps = {
  batches: ImportBatch[];
  dimmed?: boolean;
};

export function ImportBatchHistory({
  batches,
  dimmed = false,
}: ImportBatchHistoryProps) {
  return (
    <ContentSection
      title={importMessages.ui.historyTitle}
      count={batches.length || undefined}
    >
      <div
        className={cn(
          "transition-opacity",
          dimmed && "pointer-events-none opacity-60",
        )}
      >
        {batches.length === 0 ? (
          <div className="py-6">
            <EmptyState
              icon={LuFileSpreadsheet}
              message={importMessages.ui.historyEmpty}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border/60 text-xs font-medium text-ink-subtle">
                  <th className="px-5 py-2.5 font-medium sm:px-6">
                    {importMessages.ui.colFile}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {importMessages.ui.colStatus}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {importMessages.ui.colCounts}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {importMessages.ui.colWhen}
                  </th>
                  <th className="px-5 py-2.5 font-medium sm:px-6">
                    <span className="sr-only">{importMessages.ui.openBatch}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {batches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-surface-hover">
                    <td className="px-5 py-3 sm:px-6">
                      <p className="font-medium text-ink">
                        {importFileName(batch)}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {batch.tab_name ?? "—"}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <ImportStatus batch={batch} />
                    </td>
                    <td className="px-3 py-3">
                      <ImportCountsCompact
                        create={batch.created_count}
                        update={batch.updated_count}
                        fail={batch.failed_count}
                      />
                    </td>
                    <td className="px-3 py-3 text-ink-muted">
                      {formatImportWhen(batch.started_at)}
                    </td>
                    <td className="px-5 py-3 text-right sm:px-6">
                      <Link
                        href={pageRoutes.importBatch(batch.id)}
                        className={studioButtonClass("secondary", "sm")}
                      >
                        {importMessages.ui.openBatch}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ContentSection>
  );
}

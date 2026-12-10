"use client";

import Link from "next/link";
import { LuListFilter, LuUpload, LuUserPlus } from "react-icons/lu";

import {
  ContentSection,
  PageStack,
  PageToolbar,
  studioButtonClass,
} from "@/components/ui";
import { CLIENTS_IMPORT_ENABLED } from "@/config/features";
import { listSectionCopy } from "@/config/page-copy";
import type { ClientDirectoryData } from "@/lib/api/clients";
import type { ClientDirectoryFilters } from "@/lib/clients/client-filters";
import { pageRoutes } from "@/lib/routes";

import { ClientFiltersDialog } from "./client-filters-panel";
import { ClientQuickChips } from "./client-quick-chips";
import { ClientSearch } from "./client-search";
import { ClientsPagination } from "./clients-pagination";
import { ClientsTable } from "./clients-table";
import { useClientsDirectory } from "./use-clients-directory";

type ClientsPageContentProps = {
  initialDirectory: ClientDirectoryData;
  canWrite: boolean;
  filterOptions: ClientDirectoryFilters;
};

/** Calm directory — search, quick chips, Filters panel, open a profile. */
export function ClientsPageContent({
  initialDirectory,
  canWrite,
  filterOptions,
}: ClientsPageContentProps) {
  const directory = useClientsDirectory({ initialDirectory });

  const sectionDescription = directory.hasActiveFilters
    ? "Showing travellers who match your search or filters."
    : listSectionCopy.clients.description;

  return (
    <>
      <PageStack>
        <PageToolbar className="gap-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 sm:max-w-xl sm:flex-1">
              <ClientSearch
                value={directory.search}
                onChange={directory.setSearch}
                className="w-full"
              />
            </div>
            {canWrite ? (
              <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:self-end">
                {CLIENTS_IMPORT_ENABLED ? (
                  <Link
                    href={pageRoutes.clientsImport}
                    className={studioButtonClass(
                      "secondary",
                      "md",
                      "w-full sm:w-auto",
                    )}
                  >
                    <LuUpload className="h-3.5 w-3.5" aria-hidden />
                    Import
                  </Link>
                ) : null}
                <Link
                  href={pageRoutes.clientNew}
                  className={studioButtonClass(
                    "primary",
                    "md",
                    "w-full sm:w-auto",
                  )}
                >
                  <LuUserPlus className="h-3.5 w-3.5" aria-hidden />
                  New client
                </Link>
              </div>
            ) : null}
          </div>

      <div className="flex flex-col gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1">
              <ClientQuickChips
                value={directory.quickFilters}
                onChange={directory.setQuickFilters}
              />
            </div>

            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
              {directory.hasActiveFilters ? (
                <button
                  type="button"
                  onClick={directory.clearAllFilters}
                  className={studioButtonClass(
                    "secondary",
                    "sm",
                    "w-full sm:w-auto",
                  )}
                >
                  Clear search & filters
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => directory.setFiltersDialogOpen(true)}
                className={studioButtonClass(
                  directory.advancedCount > 0 ? "primary" : "secondary",
                  "md",
                  "w-full sm:w-auto",
                )}
              >
                <LuListFilter className="h-3.5 w-3.5" aria-hidden />
                More filters
                {directory.advancedCount > 0 ? (
                  <span className="rounded bg-on-dark/20 px-1 py-0.5 text-[10px] tabular-nums">
                    {directory.advancedCount}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
        </PageToolbar>

        <p className="text-[13px] leading-relaxed text-ink-muted">
          Planning a stay?{" "}
          <Link
            href={pageRoutes.tripBuilder}
            className="font-semibold text-ink underline-offset-2 hover:underline"
          >
            Open Trip Builder
          </Link>{" "}
          with a guest in mind.
        </p>

        <ContentSection
          title={listSectionCopy.clients.title}
          description={sectionDescription}
          count={directory.total}
          countLabel={directory.total === 1 ? "guest" : "guests"}
        >
          <ClientsTable
            clients={directory.clients}
            loading={directory.loading}
            hasActiveFilters={directory.hasActiveFilters}
            searchQuery={directory.search}
          />
          {directory.total > 0 || !directory.loading ? (
            <ClientsPagination
              page={directory.page}
              pageSize={directory.pageSize}
              total={directory.total}
              onPageChange={directory.setPage}
            />
          ) : null}
        </ContentSection>
      </PageStack>

      <ClientFiltersDialog
        open={directory.filtersDialogOpen}
        value={directory.advancedFilters}
        options={filterOptions}
        onClose={() => directory.setFiltersDialogOpen(false)}
        onApply={directory.setAdvancedFilters}
      />
    </>
  );
}

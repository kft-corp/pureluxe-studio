"use client";

import { LuListFilter } from "react-icons/lu";
import { ratesAdminMessages } from "@pureluxe/shared";

import {
  ContentSection,
  PageStack,
  PageToolbar,
  studioButtonClass,
} from "@/components/ui";
import { listSectionCopy } from "@/config/page-copy";
import type { RatesDirectoryData } from "@/lib/api";

import { RatesFiltersDialog } from "./rates-filters-panel";
import { RatesPagination } from "./rates-pagination";
import { RatesQuickChips } from "./rates-quick-chips";
import { RatesSearch } from "./rates-search";
import { RatesTable } from "./rates-table";
import { useRatesPage } from "./use-rates-page";

type RatesPageContentProps = {
  initialDirectory: RatesDirectoryData;
};

/** Calm directory — search, quick chips, Filters panel, open a property. */
export function RatesPageContent({ initialDirectory }: RatesPageContentProps) {
  const directory = useRatesPage({ initialDirectory });

  const sectionDescription = directory.hasActiveFilters
    ? ratesAdminMessages.ui.sectionFiltered
    : listSectionCopy.rates.description;

  return (
    <>
      <PageStack>
        <PageToolbar className="gap-5">
          <div className="min-w-0 sm:max-w-xl">
            <RatesSearch
              value={directory.search}
              onChange={directory.setSearch}
              className="w-full"
            />
          </div>

          <div className="flex flex-col gap-3 border-t border-border/50 pt-4 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
            <div className="min-w-0 flex-1">
              <RatesQuickChips
                value={directory.quickFilters}
                onChange={directory.setQuickFilters}
              />
            </div>

            <div className="flex w-full shrink-0 flex-row flex-wrap items-center gap-2 sm:w-auto lg:justify-end">
              {directory.hasActiveFilters ? (
                <button
                  type="button"
                  onClick={directory.clearAllFilters}
                  className={studioButtonClass(
                    "dangerSoft",
                    "sm",
                    "min-w-0 flex-1 sm:flex-none",
                  )}
                >
                  {ratesAdminMessages.ui.clearFilters}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => directory.setFiltersDialogOpen(true)}
                className={studioButtonClass(
                  directory.advancedCount > 0 ? "primary" : "secondary",
                  "md",
                  "min-w-0 flex-1 sm:flex-none",
                )}
              >
                <LuListFilter className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">
                  {ratesAdminMessages.ui.moreFilters}
                </span>
                {directory.advancedCount > 0 ? (
                  <span className="rounded bg-on-dark/20 px-1 py-0.5 text-[10px] tabular-nums">
                    {directory.advancedCount}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
        </PageToolbar>

        <ContentSection
          title={listSectionCopy.rates.title}
          description={sectionDescription}
          count={directory.total}
          countLabel={
            directory.total === 1
              ? ratesAdminMessages.ui.countLabelOne
              : ratesAdminMessages.ui.countLabelMany
          }
        >
          <RatesTable
            properties={directory.properties}
            loading={directory.loading}
            hasActiveFilters={directory.hasActiveFilters}
            searchQuery={directory.search}
          />
          {directory.total > 0 || !directory.loading ? (
            <RatesPagination
              page={directory.page}
              pageSize={directory.pageSize}
              total={directory.total}
              onPageChange={directory.setPage}
            />
          ) : null}
        </ContentSection>
      </PageStack>

      <RatesFiltersDialog
        open={directory.filtersDialogOpen}
        value={directory.advancedFilters}
        onClose={() => directory.setFiltersDialogOpen(false)}
        onApply={directory.setAdvancedFilters}
      />
    </>
  );
}

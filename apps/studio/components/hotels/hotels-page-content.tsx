"use client";

import { LuListFilter } from "react-icons/lu";
import { hotelMessages } from "@pureluxe/shared";

import {
  ContentSection,
  PageStack,
  PageToolbar,
  studioButtonClass,
} from "@/components/ui";
import { listSectionCopy } from "@/config/page-copy";
import type { HotelDirectoryData } from "@/lib/api";

import { HotelFiltersDialog } from "./hotel-filters-panel";
import { HotelQuickChips } from "./hotel-quick-chips";
import { HotelSearch } from "./hotel-search";
import { HotelsPagination } from "./hotels-pagination";
import { HotelsTable } from "./hotels-table";
import { useHotelsPage } from "./use-hotels-page";

type HotelsPageContentProps = {
  initialDirectory: HotelDirectoryData;
};

/** Calm directory — search, quick chips, Filters panel, open a hotel. */
export function HotelsPageContent({
  initialDirectory,
}: HotelsPageContentProps) {
  const directory = useHotelsPage({ initialDirectory });

  const sectionDescription = directory.hasActiveFilters
    ? hotelMessages.ui.sectionFiltered
    : listSectionCopy.hotels.description;

  return (
    <>
      <PageStack>
        <PageToolbar className="gap-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 sm:max-w-xl sm:flex-1">
              <HotelSearch
                value={directory.search}
                onChange={directory.setSearch}
                className="w-full"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-border/50 pt-4 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
            <div className="min-w-0 flex-1">
              <HotelQuickChips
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
                  {hotelMessages.ui.clearFilters}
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
                <span className="truncate">{hotelMessages.ui.moreFilters}</span>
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
          title={listSectionCopy.hotels.title}
          description={sectionDescription}
          count={directory.total}
          countLabel={
            directory.total === 1
              ? hotelMessages.ui.countLabelOne
              : hotelMessages.ui.countLabelMany
          }
        >
          <HotelsTable
            hotels={directory.hotels}
            loading={directory.loading}
            hasActiveFilters={directory.hasActiveFilters}
            searchQuery={directory.search}
          />
          {directory.total > 0 || !directory.loading ? (
            <HotelsPagination
              page={directory.page}
              pageSize={directory.pageSize}
              total={directory.total}
              onPageChange={directory.setPage}
            />
          ) : null}
        </ContentSection>
      </PageStack>

      <HotelFiltersDialog
        open={directory.filtersDialogOpen}
        value={directory.advancedFilters}
        onClose={() => directory.setFiltersDialogOpen(false)}
        onApply={directory.setAdvancedFilters}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  listHotels,
  type HotelDirectoryData,
  type HotelDirectoryRow,
} from "@/lib/api";
import {
  HOTEL_DIRECTORY_PAGE_SIZE,
  hotelDirectoryUrlStateToListQuery,
  parseHotelDirectoryUrlState,
  serializeHotelDirectoryUrlState,
  type HotelDirectoryUrlState,
} from "@/lib/hotels/hotel-directory-query";
import {
  applyQuickFiltersToAdvanced,
  countHotelAdvancedFilters,
  EMPTY_HOTEL_ADVANCED_FILTERS,
  HOTEL_ACTIVE_CHIP_SET,
  isDefaultHotelFilters,
  syncQuickFiltersWithAdvanced,
  type HotelAdvancedFilters,
  type HotelQuickFilter,
} from "@/lib/hotels/hotel-filters";
import { useDirectoryQuerySync } from "@/lib/directory";
import { showApiError } from "@/lib/feedback/toast";

type UseHotelsPageOptions = {
  initialDirectory: HotelDirectoryData;
};

/** Directory list state — search, chips, filters dialog, pagination. */
export function useHotelsPage({ initialDirectory }: UseHotelsPageOptions) {
  const searchParams = useSearchParams();
  const initialUrlState = useMemo(
    () => parseHotelDirectoryUrlState(searchParams),
    // Intentionally once — URL sync owns later updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [hotels, setHotels] = useState<HotelDirectoryRow[]>(
    initialDirectory.hotels,
  );
  const [total, setTotal] = useState(initialDirectory.total);
  const [search, setSearch] = useState(initialUrlState.search);
  const [debouncedSearch, setDebouncedSearch] = useState(
    initialUrlState.search.trim(),
  );
  const [quickFilters, setQuickFiltersState] = useState<HotelQuickFilter[]>(
    initialUrlState.quickFilters,
  );
  const [advancedFilters, setAdvancedFiltersState] =
    useState<HotelAdvancedFilters>(initialUrlState.advancedFilters);
  const [page, setPage] = useState(initialUrlState.page);
  const [loading, setLoading] = useState(false);
  const [filtersDialogOpen, setFiltersDialogOpen] = useState(false);
  const skipFirstFetch = useRef(true);
  const requestIdRef = useRef(0);

  const urlState: HotelDirectoryUrlState = {
    search: debouncedSearch,
    quickFilters,
    advancedFilters,
    page,
  };

  const applyUrlState = useCallback((next: HotelDirectoryUrlState) => {
    setSearch(next.search);
    setDebouncedSearch(next.search.trim());
    setQuickFiltersState(next.quickFilters);
    setAdvancedFiltersState(next.advancedFilters);
    setPage(next.page);
  }, []);

  useDirectoryQuerySync({
    state: urlState,
    serialize: serializeHotelDirectoryUrlState,
    parse: parseHotelDirectoryUrlState,
    onExternalUrl: applyUrlState,
  });

  const debouncedSearchRef = useRef(debouncedSearch);
  debouncedSearchRef.current = debouncedSearch;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim();
      if (next === debouncedSearchRef.current) return;
      setDebouncedSearch(next);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }

    const requestId = ++requestIdRef.current;
    setLoading(true);

    const query = hotelDirectoryUrlStateToListQuery({
      search: debouncedSearch,
      quickFilters,
      advancedFilters,
      page,
    });

    void listHotels(query)
      .then((data) => {
        if (requestId !== requestIdRef.current) return;
        setHotels(data.hotels);
        setTotal(data.total);
      })
      .catch((error) => {
        if (requestId !== requestIdRef.current) return;
        showApiError(error);
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
      });
  }, [debouncedSearch, quickFilters, advancedFilters, page]);

  const advancedCount = countHotelAdvancedFilters(advancedFilters);
  const hasActiveFilters = !isDefaultHotelFilters(
    debouncedSearch,
    quickFilters,
    advancedFilters,
  );

  function setQuickFilters(value: HotelQuickFilter[]) {
    setPage(1);
    // Active / Inactive stay mutually exclusive.
    let next = value;
    const last = value[value.length - 1];
    if (last && HOTEL_ACTIVE_CHIP_SET.has(last)) {
      next = [
        ...value.filter((id) => !HOTEL_ACTIVE_CHIP_SET.has(id)),
        last,
      ];
    }
    setQuickFiltersState(next);
    setAdvancedFiltersState((current) =>
      applyQuickFiltersToAdvanced(next, current),
    );
  }

  function clearAllFilters() {
    setPage(1);
    setSearch("");
    setDebouncedSearch("");
    setQuickFiltersState(["active"]);
    setAdvancedFiltersState(EMPTY_HOTEL_ADVANCED_FILTERS);
  }

  function applyAdvancedFilters(value: HotelAdvancedFilters) {
    setPage(1);
    setAdvancedFiltersState(value);
    setQuickFiltersState(syncQuickFiltersWithAdvanced(value));
  }

  return {
    hotels,
    total,
    page,
    pageSize: HOTEL_DIRECTORY_PAGE_SIZE,
    search,
    setSearch,
    quickFilters,
    setQuickFilters,
    advancedFilters,
    setAdvancedFilters: applyAdvancedFilters,
    loading,
    hasActiveFilters,
    advancedCount,
    filtersDialogOpen,
    setFiltersDialogOpen,
    clearAllFilters,
    setPage,
  };
}

export type { HotelDirectoryRow };

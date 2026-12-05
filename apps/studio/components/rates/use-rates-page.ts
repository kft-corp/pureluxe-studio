"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  listRatesProperties,
  type PropertyDirectoryRow,
  type RatesDirectoryData,
} from "@/lib/api";
import { useDirectoryQuerySync } from "@/lib/directory";
import { showApiError } from "@/lib/feedback/toast";
import {
  parseRatesDirectoryUrlState,
  RATES_DIRECTORY_PAGE_SIZE,
  ratesDirectoryUrlStateToListQuery,
  serializeRatesDirectoryUrlState,
  type RatesDirectoryUrlState,
} from "@/lib/rates-admin/rates-directory-query";
import {
  applyQuickFiltersToAdvanced,
  countRatesAdvancedFilters,
  EMPTY_RATES_ADVANCED_FILTERS,
  isDefaultRatesFilters,
  RATES_ACTIVE_CHIP_SET,
  syncQuickFiltersWithAdvanced,
  type RatesAdvancedFilters,
  type RatesQuickFilter,
} from "@/lib/rates-admin/rates-filters";

type UseRatesPageOptions = {
  initialDirectory: RatesDirectoryData;
};

/** Directory list state — search, chips, pagination. */
export function useRatesPage({ initialDirectory }: UseRatesPageOptions) {
  const searchParams = useSearchParams();
  const initialUrlState = useMemo(
    () => parseRatesDirectoryUrlState(searchParams),
    // Intentionally once — URL sync owns later updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [properties, setProperties] = useState<PropertyDirectoryRow[]>(
    initialDirectory.properties,
  );
  const [total, setTotal] = useState(initialDirectory.total);
  const [search, setSearch] = useState(initialUrlState.search);
  const [debouncedSearch, setDebouncedSearch] = useState(
    initialUrlState.search.trim(),
  );
  const [quickFilters, setQuickFiltersState] = useState<RatesQuickFilter[]>(
    initialUrlState.quickFilters,
  );
  const [advancedFilters, setAdvancedFiltersState] =
    useState<RatesAdvancedFilters>(initialUrlState.advancedFilters);
  const [page, setPage] = useState(initialUrlState.page);
  const [loading, setLoading] = useState(false);
  const [filtersDialogOpen, setFiltersDialogOpen] = useState(false);
  const skipFirstFetch = useRef(true);
  const requestIdRef = useRef(0);

  const urlState: RatesDirectoryUrlState = {
    search: debouncedSearch,
    quickFilters,
    advancedFilters,
    page,
  };

  const applyUrlState = useCallback((next: RatesDirectoryUrlState) => {
    setSearch(next.search);
    setDebouncedSearch(next.search.trim());
    setQuickFiltersState(next.quickFilters);
    setAdvancedFiltersState(next.advancedFilters);
    setPage(next.page);
  }, []);

  useDirectoryQuerySync({
    state: urlState,
    serialize: serializeRatesDirectoryUrlState,
    parse: parseRatesDirectoryUrlState,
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

    const query = ratesDirectoryUrlStateToListQuery({
      search: debouncedSearch,
      quickFilters,
      advancedFilters,
      page,
    });

    void listRatesProperties(query)
      .then((data) => {
        if (requestId !== requestIdRef.current) return;
        setProperties(data.properties);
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

  const advancedCount = countRatesAdvancedFilters(advancedFilters);
  const hasActiveFilters = !isDefaultRatesFilters(
    debouncedSearch,
    quickFilters,
    advancedFilters,
  );

  function setQuickFilters(value: RatesQuickFilter[]) {
    setPage(1);
    // Active / Inactive stay mutually exclusive.
    let next = value;
    const last = value[value.length - 1];
    if (last && RATES_ACTIVE_CHIP_SET.has(last)) {
      next = [...value.filter((id) => !RATES_ACTIVE_CHIP_SET.has(id)), last];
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
    setAdvancedFiltersState(EMPTY_RATES_ADVANCED_FILTERS);
  }

  function applyAdvancedFilters(value: RatesAdvancedFilters) {
    setPage(1);
    setAdvancedFiltersState(value);
    setQuickFiltersState(syncQuickFiltersWithAdvanced(value));
  }

  return {
    properties,
    total,
    page,
    pageSize: RATES_DIRECTORY_PAGE_SIZE,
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

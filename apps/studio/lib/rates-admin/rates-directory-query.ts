import {
  RATES_DIRECTORY_PAGE_SIZE,
  type ListRatesPropertiesQuery,
} from "@pureluxe/shared";

import {
  readEnumParam,
  readPageParam,
  readStringParam,
  setPageParam,
  setStringParam,
} from "@/lib/directory";

import {
  EMPTY_RATES_ADVANCED_FILTERS,
  syncQuickFiltersWithAdvanced,
  type RatesAdvancedFilters,
  type RatesQuickFilter,
} from "./rates-filters";

export type RatesDirectoryUrlState = {
  search: string;
  quickFilters: RatesQuickFilter[];
  advancedFilters: RatesAdvancedFilters;
  page: number;
};

export const DEFAULT_RATES_DIRECTORY_URL_STATE: RatesDirectoryUrlState = {
  search: "",
  quickFilters: ["active"],
  advancedFilters: EMPTY_RATES_ADVANCED_FILTERS,
  page: 1,
};

const ACTIVE_VALUES = ["any", "true", "false"] as const;
const YES_NO_VALUES = ["any", "yes", "no"] as const;

export function parseRatesDirectoryUrlState(
  params: URLSearchParams,
): RatesDirectoryUrlState {
  const advancedFilters: RatesAdvancedFilters = {
    active: readEnumParam(params, "active", ACTIVE_VALUES, "true"),
    preferred: readEnumParam(params, "preferred", YES_NO_VALUES, "any"),
    has_contracts: readEnumParam(params, "has_contracts", YES_NO_VALUES, "any"),
    has_supplier_code: readEnumParam(
      params,
      "has_supplier_code",
      YES_NO_VALUES,
      "any",
    ),
  };

  return {
    search: readStringParam(params, "q"),
    quickFilters: syncQuickFiltersWithAdvanced(advancedFilters),
    advancedFilters,
    page: readPageParam(params),
  };
}

export function serializeRatesDirectoryUrlState(
  state: RatesDirectoryUrlState,
): string {
  const params = new URLSearchParams();
  const { advancedFilters } = state;
  setStringParam(params, "q", state.search);
  setStringParam(params, "active", advancedFilters.active, "true");
  setStringParam(params, "preferred", advancedFilters.preferred, "any");
  setStringParam(params, "has_contracts", advancedFilters.has_contracts, "any");
  setStringParam(
    params,
    "has_supplier_code",
    advancedFilters.has_supplier_code,
    "any",
  );
  setPageParam(params, state.page);
  return params.toString();
}

export function ratesDirectoryUrlStateToListQuery(
  state: RatesDirectoryUrlState,
): ListRatesPropertiesQuery {
  return {
    q: state.search,
    active: state.advancedFilters.active,
    preferred: state.advancedFilters.preferred,
    has_contracts: state.advancedFilters.has_contracts,
    has_supplier_code: state.advancedFilters.has_supplier_code,
    limit: RATES_DIRECTORY_PAGE_SIZE,
    offset: (state.page - 1) * RATES_DIRECTORY_PAGE_SIZE,
  };
}

export { RATES_DIRECTORY_PAGE_SIZE };

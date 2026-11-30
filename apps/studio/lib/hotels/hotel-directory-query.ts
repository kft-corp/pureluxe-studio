import {
  HOTEL_DIRECTORY_PAGE_SIZE,
  type ListHotelsQuery,
} from "@pureluxe/shared";

import {
  readEnumParam,
  readPageParam,
  readStringParam,
  setPageParam,
  setStringParam,
} from "@/lib/directory";

import {
  EMPTY_HOTEL_ADVANCED_FILTERS,
  syncQuickFiltersWithAdvanced,
  type HotelAdvancedFilters,
  type HotelQuickFilter,
} from "./hotel-filters";

export type HotelDirectoryUrlState = {
  search: string;
  quickFilters: HotelQuickFilter[];
  advancedFilters: HotelAdvancedFilters;
  page: number;
};

export const DEFAULT_HOTEL_DIRECTORY_URL_STATE: HotelDirectoryUrlState = {
  search: "",
  quickFilters: ["active"],
  advancedFilters: EMPTY_HOTEL_ADVANCED_FILTERS,
  page: 1,
};

const ACTIVE_VALUES = ["any", "true", "false"] as const;
const LINKED_VALUES = ["any", "yes", "no"] as const;
const CONTRACT_VALUES = [
  "any",
  "contracted",
  "not_yet_contracted",
  "unknown",
] as const;
const READY_VALUES = ["any", "true", "false"] as const;

export function parseHotelDirectoryUrlState(
  params: URLSearchParams,
): HotelDirectoryUrlState {
  const advancedFilters: HotelAdvancedFilters = {
    active: readEnumParam(params, "active", ACTIVE_VALUES, "true"),
    linked: readEnumParam(params, "linked", LINKED_VALUES, "any"),
    contract_status: readEnumParam(
      params,
      "contract_status",
      CONTRACT_VALUES,
      "any",
    ),
    client_ready: readEnumParam(params, "client_ready", READY_VALUES, "any"),
  };

  return {
    search: readStringParam(params, "q"),
    quickFilters: syncQuickFiltersWithAdvanced(advancedFilters),
    advancedFilters,
    page: readPageParam(params),
  };
}

export function serializeHotelDirectoryUrlState(
  state: HotelDirectoryUrlState,
): string {
  const params = new URLSearchParams();
  setStringParam(params, "q", state.search);
  setStringParam(params, "active", state.advancedFilters.active, "true");
  setStringParam(params, "linked", state.advancedFilters.linked, "any");
  setStringParam(
    params,
    "contract_status",
    state.advancedFilters.contract_status,
    "any",
  );
  setStringParam(
    params,
    "client_ready",
    state.advancedFilters.client_ready,
    "any",
  );
  setPageParam(params, state.page);
  return params.toString();
}

export function hotelDirectoryUrlStateToListQuery(
  state: HotelDirectoryUrlState,
): ListHotelsQuery {
  return {
    q: state.search,
    active: state.advancedFilters.active,
    linked: state.advancedFilters.linked,
    contract_status: state.advancedFilters.contract_status,
    client_ready: state.advancedFilters.client_ready,
    limit: HOTEL_DIRECTORY_PAGE_SIZE,
    offset: (state.page - 1) * HOTEL_DIRECTORY_PAGE_SIZE,
  };
}

export { HOTEL_DIRECTORY_PAGE_SIZE };

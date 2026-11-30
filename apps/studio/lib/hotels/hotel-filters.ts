import { hotelMessages, type ListHotelsQuery } from "@pureluxe/shared";

export type HotelQuickFilter =
  | "active"
  | "inactive"
  | "linked"
  | "client_ready"
  | "contracted";

export type HotelAdvancedFilters = {
  active: ListHotelsQuery["active"];
  linked: ListHotelsQuery["linked"];
  contract_status: ListHotelsQuery["contract_status"];
  client_ready: ListHotelsQuery["client_ready"];
};

export const EMPTY_HOTEL_ADVANCED_FILTERS: HotelAdvancedFilters = {
  active: "true",
  linked: "any",
  contract_status: "any",
  client_ready: "any",
};

/** Active / Inactive are mutually exclusive. */
export const HOTEL_ACTIVE_CHIP_SET = new Set<string>(["active", "inactive"]);

export const HOTEL_QUICK_CHIP_OPTIONS: Array<{
  id: HotelQuickFilter;
  label: string;
}> = [
  { id: "active", label: hotelMessages.ui.chipActive },
  { id: "inactive", label: hotelMessages.ui.chipInactive },
  { id: "linked", label: hotelMessages.ui.chipLinked },
  { id: "client_ready", label: hotelMessages.ui.chipClientReady },
  { id: "contracted", label: hotelMessages.ui.chipContracted },
];

export function applyQuickFiltersToAdvanced(
  chips: HotelQuickFilter[],
  current: HotelAdvancedFilters,
): HotelAdvancedFilters {
  const hasActive = chips.includes("active");
  const hasInactive = chips.includes("inactive");
  const hasLinked = chips.includes("linked");
  const hasReady = chips.includes("client_ready");
  const hasContracted = chips.includes("contracted");

  return {
    active: hasInactive ? "false" : hasActive ? "true" : "any",
    linked: hasLinked ? "yes" : current.linked === "yes" ? "any" : current.linked,
    client_ready: hasReady
      ? "true"
      : current.client_ready === "true"
        ? "any"
        : current.client_ready,
    contract_status: hasContracted
      ? "contracted"
      : current.contract_status === "contracted"
        ? "any"
        : current.contract_status,
  };
}

/** Keep chips aligned after More filters apply. */
export function syncQuickFiltersWithAdvanced(
  value: HotelAdvancedFilters,
): HotelQuickFilter[] {
  const next: HotelQuickFilter[] = [];

  if (value.active === "true") next.push("active");
  if (value.active === "false") next.push("inactive");
  if (value.linked === "yes") next.push("linked");
  if (value.client_ready === "true") next.push("client_ready");
  if (value.contract_status === "contracted") next.push("contracted");

  return next;
}

export function countHotelAdvancedFilters(
  filters: HotelAdvancedFilters,
): number {
  let count = 0;
  // Active is mirrored on quick chips — count only non-default dialog extras.
  if (filters.linked === "no") count += 1;
  if (filters.contract_status === "not_yet_contracted") count += 1;
  if (filters.contract_status === "unknown") count += 1;
  if (filters.client_ready === "false") count += 1;
  // linked=yes / client_ready=true / contracted / active mirrored on chips.
  return count;
}

export function isDefaultHotelFilters(
  search: string,
  chips: HotelQuickFilter[],
  advanced: HotelAdvancedFilters,
): boolean {
  if (search.trim().length > 0) return false;
  if (chips.length !== 1 || chips[0] !== "active") return false;
  return (
    advanced.active === "true" &&
    advanced.linked === "any" &&
    advanced.contract_status === "any" &&
    advanced.client_ready === "any"
  );
}

import { ratesAdminMessages, type ListRatesPropertiesQuery } from "@pureluxe/shared";

export type RatesQuickFilter =
  | "active"
  | "inactive"
  | "preferred"
  | "has_contracts"
  | "has_code";

export type RatesAdvancedFilters = {
  active: ListRatesPropertiesQuery["active"];
  preferred: ListRatesPropertiesQuery["preferred"];
  has_contracts: ListRatesPropertiesQuery["has_contracts"];
  has_supplier_code: ListRatesPropertiesQuery["has_supplier_code"];
};

export const EMPTY_RATES_ADVANCED_FILTERS: RatesAdvancedFilters = {
  active: "true",
  preferred: "any",
  has_contracts: "any",
  has_supplier_code: "any",
};

/** Active / Inactive are mutually exclusive. */
export const RATES_ACTIVE_CHIP_SET = new Set<string>(["active", "inactive"]);

export const RATES_QUICK_CHIP_OPTIONS: Array<{
  id: RatesQuickFilter;
  label: string;
}> = [
  { id: "active", label: ratesAdminMessages.ui.chipActive },
  { id: "inactive", label: ratesAdminMessages.ui.chipInactive },
  { id: "preferred", label: ratesAdminMessages.ui.chipPreferred },
  { id: "has_contracts", label: ratesAdminMessages.ui.chipHasContracts },
  { id: "has_code", label: ratesAdminMessages.ui.chipHasCode },
];

export function applyQuickFiltersToAdvanced(
  chips: RatesQuickFilter[],
  current: RatesAdvancedFilters,
): RatesAdvancedFilters {
  const hasInactive = chips.includes("inactive");
  const hasActive = chips.includes("active");

  return {
    active: hasInactive ? "false" : hasActive ? "true" : "any",
    preferred: chips.includes("preferred")
      ? "yes"
      : current.preferred === "yes"
        ? "any"
        : current.preferred,
    has_contracts: chips.includes("has_contracts")
      ? "yes"
      : current.has_contracts === "yes"
        ? "any"
        : current.has_contracts,
    has_supplier_code: chips.includes("has_code")
      ? "yes"
      : current.has_supplier_code === "yes"
        ? "any"
        : current.has_supplier_code,
  };
}

/** Keep chips aligned after More filters apply. */
export function syncQuickFiltersWithAdvanced(
  value: RatesAdvancedFilters,
): RatesQuickFilter[] {
  const next: RatesQuickFilter[] = [];

  if (value.active === "true") next.push("active");
  if (value.active === "false") next.push("inactive");
  if (value.preferred === "yes") next.push("preferred");
  if (value.has_contracts === "yes") next.push("has_contracts");
  if (value.has_supplier_code === "yes") next.push("has_code");

  return next;
}

/** Count dialog-only extras (the "yes" values are mirrored on chips). */
export function countRatesAdvancedFilters(
  filters: RatesAdvancedFilters,
): number {
  let count = 0;
  if (filters.preferred === "no") count += 1;
  if (filters.has_contracts === "no") count += 1;
  if (filters.has_supplier_code === "no") count += 1;
  return count;
}

export function isDefaultRatesFilters(
  search: string,
  chips: RatesQuickFilter[],
  advanced: RatesAdvancedFilters,
): boolean {
  if (search.trim().length > 0) return false;
  if (chips.length !== 1 || chips[0] !== "active") return false;
  return (
    advanced.active === "true" &&
    advanced.preferred === "any" &&
    advanced.has_contracts === "any" &&
    advanced.has_supplier_code === "any"
  );
}

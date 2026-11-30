import { ratesAdminMessages } from "@pureluxe/shared";

import { cn } from "@/lib/utils/cn";

import { ratesContractsLabel } from "./rates-format";

const PILL =
  "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset";
const ON = "bg-success-soft text-success-ink ring-success-line";
const OFF = "bg-neutral-soft text-neutral-ink ring-neutral-line";

export function RatesActivePill({ active }: { active: boolean }) {
  return (
    <span className={cn(PILL, active ? ON : OFF)}>
      {active
        ? ratesAdminMessages.ui.filterActive
        : ratesAdminMessages.ui.filterInactive}
    </span>
  );
}

export function RatesPreferredPill({ preferred }: { preferred: boolean }) {
  return (
    <span className={cn(PILL, preferred ? ON : OFF)}>
      {preferred
        ? ratesAdminMessages.ui.preferredYes
        : ratesAdminMessages.ui.preferredNo}
    </span>
  );
}

export function RatesContractsPill({ count }: { count: number | undefined }) {
  return (
    <span className={cn(PILL, count ? ON : OFF)}>
      {ratesContractsLabel(count)}
    </span>
  );
}

export function RatesCodesPill({ hasCode }: { hasCode: boolean }) {
  return (
    <span className={cn(PILL, hasCode ? ON : OFF)}>
      {hasCode ? ratesAdminMessages.ui.codesYes : ratesAdminMessages.ui.codesNo}
    </span>
  );
}

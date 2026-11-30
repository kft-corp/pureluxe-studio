import Link from "next/link";

import { hotelMessages } from "@pureluxe/shared";

import { cn } from "@/lib/utils/cn";
import type { HotelDirectoryRow } from "@/lib/api";

import {
  hotelContractLabel,
  hotelPricingShortLabel,
  hotelReadyLabel,
} from "./hotel-format";

function contractTone(
  status: HotelDirectoryRow["contract_status"],
): string {
  if (status === "contracted") {
    return "bg-success-soft text-success-ink ring-success-line";
  }
  if (status === "not_yet_contracted") {
    return "bg-warning-soft text-warning-ink ring-warning-line";
  }
  return "bg-neutral-soft text-neutral-ink ring-neutral-line";
}

export function HotelContractPill({
  status,
}: {
  status: HotelDirectoryRow["contract_status"];
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
        contractTone(status),
      )}
    >
      {hotelContractLabel(status)}
    </span>
  );
}

export function HotelPricingPill({
  linked,
  href,
}: {
  linked: boolean;
  /** Rates detail URL; makes the Linked pill a link. */
  href?: string | null;
}) {
  const className = cn(
    "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
    linked
      ? "bg-success-soft text-success-ink ring-success-line"
      : "bg-neutral-soft text-neutral-ink ring-neutral-line",
  );

  if (linked && href) {
    return (
      <Link
        href={href}
        onClick={(event) => event.stopPropagation()}
        className={cn(className, "transition hover:brightness-95")}
        title={hotelMessages.ui.ratesLinkedBadge}
      >
        {hotelPricingShortLabel(linked)}
      </Link>
    );
  }

  return <span className={className}>{hotelPricingShortLabel(linked)}</span>;
}

export function HotelReadyPill({ ready }: { ready: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
        ready
          ? "bg-success-soft text-success-ink ring-success-line"
          : "bg-neutral-soft text-neutral-ink ring-neutral-line",
      )}
    >
      {hotelReadyLabel(ready)}
    </span>
  );
}

export function HotelActivePill({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
        active
          ? "bg-success-soft text-success-ink ring-success-line"
          : "bg-neutral-soft text-neutral-ink ring-neutral-line",
      )}
    >
      {active
        ? hotelMessages.ui.filterActive
        : hotelMessages.ui.filterInactive}
    </span>
  );
}

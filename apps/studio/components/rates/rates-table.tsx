"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LuChevronRight, LuHandCoins } from "react-icons/lu";
import { ratesAdminMessages } from "@pureluxe/shared";

import { SkeletonRegion, TableSkeleton } from "@/components/feedback";
import { EmptyState } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";
import type { PropertyDirectoryRow } from "@/lib/api";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { ratesPlaceLabel, ratesSecondaryLabel } from "./rates-format";
import {
  RatesCodesPill,
  RatesContractsPill,
  RatesPreferredPill,
} from "./rates-status-pill";

const COLUMNS = [
  ratesAdminMessages.ui.colProperty,
  ratesAdminMessages.ui.colPlace,
  ratesAdminMessages.ui.colContracts,
  ratesAdminMessages.ui.colCodes,
  ratesAdminMessages.ui.colPreferred,
  "",
];
const MIN_WIDTH = "min-w-[44rem]";

export function RatesTableSkeleton() {
  return <TableSkeleton columns={COLUMNS} minWidthClassName={MIN_WIDTH} />;
}

type RatesTableProps = {
  properties: PropertyDirectoryRow[];
  loading: boolean;
  hasActiveFilters?: boolean;
  searchQuery?: string;
};

function emptyMessage(hasActiveFilters: boolean, searchQuery: string): string {
  const q = searchQuery.trim();
  if (q) return ratesAdminMessages.ui.emptySearch.replace("{q}", q);
  if (hasActiveFilters) return ratesAdminMessages.ui.emptyFiltered;
  return ratesAdminMessages.ui.empty;
}

function RatesDirectoryTableRow({
  property,
}: {
  property: PropertyDirectoryRow;
}) {
  const router = useRouter();

  return (
    <TableRow
      onClick={() => router.push(pageRoutes.rate(property.id))}
      className={cn(!property.active && "opacity-60")}
    >
      <TableCell>
        <div className="min-w-0 max-w-[20rem]">
          <p
            className="truncate text-[15px] font-semibold text-ink"
            title={property.name}
          >
            {property.name}
          </p>
          <p
            className="mt-0.5 truncate text-[14px] text-ink-muted"
            title={ratesSecondaryLabel(property)}
          >
            {ratesSecondaryLabel(property)}
          </p>
        </div>
      </TableCell>
      <TableCell className="text-[15px] text-ink-muted">
        {ratesPlaceLabel(property)}
      </TableCell>
      <TableCell>
        <RatesContractsPill count={property.contract_count} />
      </TableCell>
      <TableCell>
        <RatesCodesPill hasCode={Boolean(property.has_supplier_code)} />
      </TableCell>
      <TableCell>
        <RatesPreferredPill preferred={property.preferred_partner} />
      </TableCell>
      <TableCell className="whitespace-nowrap text-right">
        <Link
          href={pageRoutes.rate(property.id)}
          onClick={(event) => event.stopPropagation()}
          className="inline-flex text-ink-muted"
          aria-label={`${ratesAdminMessages.ui.openProperty} ${property.name}`}
        >
          <LuChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </TableCell>
    </TableRow>
  );
}

export function RatesTable({
  properties,
  loading,
  hasActiveFilters = false,
  searchQuery = "",
}: RatesTableProps) {
  if (loading && properties.length === 0) {
    return (
      <SkeletonRegion label={ratesAdminMessages.ui.loadingLabel}>
        <RatesTableSkeleton />
      </SkeletonRegion>
    );
  }

  if (!loading && properties.length === 0) {
    return (
      <EmptyState
        icon={LuHandCoins}
        message={emptyMessage(hasActiveFilters, searchQuery)}
      />
    );
  }

  const mobileCards = properties.map((property) => (
    <MobileCard key={property.id} className="relative">
      <Link
        href={pageRoutes.rate(property.id)}
        className="absolute inset-0 z-0 rounded-none"
        aria-label={`${ratesAdminMessages.ui.openProperty} ${property.name}`}
      />
      <div
        className={cn(
          "pointer-events-none relative z-10 flex items-start justify-between gap-3",
          !property.active && "opacity-60",
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-ink">
            {property.name}
          </p>
          <p className="mt-0.5 truncate text-[14px] text-ink-muted">
            {ratesSecondaryLabel(property)}
          </p>
          <p className="mt-1 truncate text-[13px] text-ink-muted">
            {ratesPlaceLabel(property)}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <RatesContractsPill count={property.contract_count} />
            <RatesCodesPill hasCode={Boolean(property.has_supplier_code)} />
            <RatesPreferredPill preferred={property.preferred_partner} />
          </div>
        </div>
        <span
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted"
          aria-hidden
        >
          <LuChevronRight className="h-4 w-4" />
        </span>
      </div>
    </MobileCard>
  ));

  return (
    <div
      className={cn(
        "transition-opacity",
        loading && properties.length > 0 && "pointer-events-none opacity-60",
      )}
      aria-busy={loading}
    >
      <ResponsiveTable
        minWidthClassName={MIN_WIDTH}
        columns={COLUMNS}
        mobile={mobileCards}
      >
        {properties.map((property) => (
          <RatesDirectoryTableRow key={property.id} property={property} />
        ))}
      </ResponsiveTable>
    </div>
  );
}

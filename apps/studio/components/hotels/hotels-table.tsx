"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LuBuilding2, LuChevronRight } from "react-icons/lu";
import { hotelMessages } from "@pureluxe/shared";

import { SkeletonRegion, TableSkeleton } from "@/components/feedback";
import { EmptyState } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";
import type { HotelDirectoryRow } from "@/lib/api";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import {
  hotelPlaceLabel,
  hotelSecondaryLabel,
} from "./hotel-format";
import {
  HotelContractPill,
  HotelPricingPill,
  HotelReadyPill,
} from "./hotel-status-pill";

const COLUMNS = [
  hotelMessages.ui.colName,
  hotelMessages.ui.colPlace,
  hotelMessages.ui.colContract,
  hotelMessages.ui.colPricing,
  hotelMessages.ui.colReady,
  "",
];
const MIN_WIDTH = "min-w-[44rem]";

export function HotelsTableSkeleton() {
  return <TableSkeleton columns={COLUMNS} minWidthClassName={MIN_WIDTH} />;
}

type HotelsTableProps = {
  hotels: HotelDirectoryRow[];
  loading: boolean;
  hasActiveFilters?: boolean;
  searchQuery?: string;
};

function emptyMessage(hasActiveFilters: boolean, searchQuery: string): string {
  const q = searchQuery.trim();
  if (q) {
    return hotelMessages.ui.emptySearch.replace("{q}", q);
  }
  if (hasActiveFilters) {
    return hotelMessages.ui.emptyFiltered;
  }
  return hotelMessages.ui.empty;
}

function HotelDirectoryTableRow({ hotel }: { hotel: HotelDirectoryRow }) {
  const router = useRouter();
  const linked = Boolean(hotel.property_id);

  return (
    <TableRow
      onClick={() => {
        router.push(pageRoutes.hotel(hotel.id));
      }}
      className={cn(!hotel.active && "opacity-60")}
    >
      <TableCell>
        <div className="min-w-0 max-w-[20rem]">
          <p
            className="truncate text-[15px] font-semibold text-ink"
            title={hotel.name}
          >
            {hotel.name}
          </p>
          <p
            className="mt-0.5 truncate text-[14px] text-ink-muted"
            title={hotelSecondaryLabel(hotel)}
          >
            {hotelSecondaryLabel(hotel)}
          </p>
        </div>
      </TableCell>
      <TableCell className="text-[15px] text-ink-muted">
        {hotelPlaceLabel(hotel)}
      </TableCell>
      <TableCell>
        <HotelContractPill status={hotel.contract_status} />
      </TableCell>
      <TableCell>
        <HotelPricingPill
          linked={linked}
          href={hotel.property_id ? pageRoutes.rate(hotel.property_id) : null}
        />
      </TableCell>
      <TableCell>
        <HotelReadyPill ready={hotel.client_ready} />
      </TableCell>
      <TableCell className="whitespace-nowrap text-right">
        <Link
          href={pageRoutes.hotel(hotel.id)}
          onClick={(event) => event.stopPropagation()}
          className="inline-flex text-ink-muted"
          aria-label={`${hotelMessages.ui.openHotel} ${hotel.name}`}
        >
          <LuChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </TableCell>
    </TableRow>
  );
}

export function HotelsTable({
  hotels,
  loading,
  hasActiveFilters = false,
  searchQuery = "",
}: HotelsTableProps) {
  if (loading && hotels.length === 0) {
    return (
      <SkeletonRegion label={hotelMessages.ui.loadingLabel}>
        <HotelsTableSkeleton />
      </SkeletonRegion>
    );
  }

  if (!loading && hotels.length === 0) {
    return (
      <EmptyState
        icon={LuBuilding2}
        message={emptyMessage(hasActiveFilters, searchQuery)}
      />
    );
  }

  const mobileCards = hotels.map((hotel) => {
    const linked = Boolean(hotel.property_id);
    return (
      <MobileCard key={hotel.id} className="relative">
        <Link
          href={pageRoutes.hotel(hotel.id)}
          className="absolute inset-0 z-0 rounded-none"
          aria-label={`${hotelMessages.ui.openHotel} ${hotel.name}`}
        />
        <div
          className={cn(
            "pointer-events-none relative z-10 flex items-start justify-between gap-3",
            !hotel.active && "opacity-60",
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-ink">
              {hotel.name}
            </p>
            <p className="mt-0.5 truncate text-[14px] text-ink-muted">
              {hotelSecondaryLabel(hotel)}
            </p>
            <p className="mt-1 truncate text-[13px] text-ink-muted">
              {hotelPlaceLabel(hotel)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <HotelContractPill status={hotel.contract_status} />
              <HotelPricingPill linked={linked} />
              <HotelReadyPill ready={hotel.client_ready} />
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
    );
  });

  return (
    <div
      className={cn(
        "transition-opacity",
        loading && hotels.length > 0 && "pointer-events-none opacity-60",
      )}
      aria-busy={loading}
    >
      <ResponsiveTable
        minWidthClassName={MIN_WIDTH}
        columns={COLUMNS}
        mobile={mobileCards}
      >
        {hotels.map((hotel) => (
          <HotelDirectoryTableRow key={hotel.id} hotel={hotel} />
        ))}
      </ResponsiveTable>
    </div>
  );
}

"use client";

import { hotelMessages } from "@pureluxe/shared";

import {
  HOTEL_ACTIVE_CHIP_SET,
  HOTEL_QUICK_CHIP_OPTIONS,
  type HotelQuickFilter,
} from "@/lib/hotels/hotel-filters";
import { studioChipClass } from "@/components/ui";
import { cn } from "@/lib/utils/cn";

type HotelQuickChipsProps = {
  value: HotelQuickFilter[];
  onChange: (value: HotelQuickFilter[]) => void;
};

export function HotelQuickChips({ value, onChange }: HotelQuickChipsProps) {
  const selected = new Set(value);

  function toggle(filterId: HotelQuickFilter) {
    if (selected.has(filterId)) {
      onChange(value.filter((id) => id !== filterId));
      return;
    }

    if (HOTEL_ACTIVE_CHIP_SET.has(filterId)) {
      onChange([
        ...value.filter((id) => !HOTEL_ACTIVE_CHIP_SET.has(id)),
        filterId,
      ]);
      return;
    }

    onChange([...value, filterId]);
  }

  return (
    <div
      role="group"
      aria-label={hotelMessages.ui.quickFiltersAria}
      className={cn(
        "-mx-1 flex max-w-full gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-0.5",
        "scroll-smooth scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
      )}
    >
      {HOTEL_QUICK_CHIP_OPTIONS.map((filter) => {
        const isActive = selected.has(filter.id);

        return (
          <button
            key={filter.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => toggle(filter.id)}
            className={cn(studioChipClass(isActive), "shrink-0")}
          >
            {filter.label}
          </button>
        );
      })}
    </div>
  );
}

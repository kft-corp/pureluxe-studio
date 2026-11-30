"use client";

import { hotelMessages } from "@pureluxe/shared";

import { StudioSearchField } from "@/components/ui/studio-search-field";

type HotelSearchProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

export function HotelSearch({ value, onChange, className }: HotelSearchProps) {
  return (
    <StudioSearchField
      value={value}
      onChange={onChange}
      placeholder={hotelMessages.ui.searchPlaceholder}
      aria-label={hotelMessages.ui.searchAria}
      className={className}
    />
  );
}

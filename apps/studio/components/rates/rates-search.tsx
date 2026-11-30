"use client";

import { ratesAdminMessages } from "@pureluxe/shared";

import { StudioSearchField } from "@/components/ui/studio-search-field";

type RatesSearchProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

export function RatesSearch({ value, onChange, className }: RatesSearchProps) {
  return (
    <StudioSearchField
      value={value}
      onChange={onChange}
      placeholder={ratesAdminMessages.ui.searchPlaceholder}
      aria-label={ratesAdminMessages.ui.searchAria}
      className={className}
    />
  );
}

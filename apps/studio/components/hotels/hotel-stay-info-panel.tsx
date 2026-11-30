"use client";

import { LuClipboardList } from "react-icons/lu";

import type { KbHotelStayInfo } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import {
  ContentSection,
  DETAIL_EMPTY_VALUE,
  DetailField,
  EmptyState,
} from "@/components/ui";

type HotelStayInfoPanelProps = {
  stayInfo: KbHotelStayInfo | null;
};

function petsLabel(value: boolean | null): string {
  if (value == null) return DETAIL_EMPTY_VALUE;
  return value ? hotelMessages.ui.yes : hotelMessages.ui.no;
}

export function HotelStayInfoPanel({ stayInfo }: HotelStayInfoPanelProps) {
  if (!stayInfo) {
    return (
      <ContentSection title={hotelMessages.ui.tabStayInfo}>
        <div className="py-6">
          <EmptyState
            icon={LuClipboardList}
            message={hotelMessages.ui.stayInfoEmpty}
          />
        </div>
      </ContentSection>
    );
  }

  return (
    <ContentSection title={hotelMessages.ui.tabStayInfo}>
      <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 sm:px-6">
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colCheckIn}
          value={stayInfo.check_in_time ?? DETAIL_EMPTY_VALUE}
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colCheckOut}
          value={stayInfo.check_out_time ?? DETAIL_EMPTY_VALUE}
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colMinAge}
          value={
            stayInfo.min_age != null
              ? String(stayInfo.min_age)
              : DETAIL_EMPTY_VALUE
          }
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colPets}
          value={petsLabel(stayInfo.pets_allowed)}
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colSmoking}
          value={stayInfo.smoking_policy ?? DETAIL_EMPTY_VALUE}
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colIdRequirements}
          value={stayInfo.id_requirements ?? DETAIL_EMPTY_VALUE}
        />
        <DetailField
          icon={LuClipboardList}
          label={hotelMessages.ui.colCouplePolicy}
          value={stayInfo.couple_policy ?? DETAIL_EMPTY_VALUE}
        />
      </div>
    </ContentSection>
  );
}

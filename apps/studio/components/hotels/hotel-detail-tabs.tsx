"use client";

import { hotelMessages } from "@pureluxe/shared";

import { PillTabs, type PillTabItem } from "@/components/ui/pill-tabs";

export type HotelDetailTab =
  | "overview"
  | "rooms"
  | "contacts"
  | "media"
  | "stay";

type HotelDetailTabsProps = {
  activeTab: HotelDetailTab;
  onTabChange: (tab: HotelDetailTab) => void;
  roomCount: number;
  contactCount: number;
  mediaCount: number;
};

function tabLabel(label: string, count: number): string {
  if (count <= 0) return label;
  return `${label} (${count})`;
}

export function HotelDetailTabs({
  activeTab,
  onTabChange,
  roomCount,
  contactCount,
  mediaCount,
}: HotelDetailTabsProps) {
  const items: readonly PillTabItem<HotelDetailTab>[] = [
    { id: "overview", label: hotelMessages.ui.tabOverview },
    {
      id: "rooms",
      label: tabLabel(hotelMessages.ui.tabRooms, roomCount),
    },
    {
      id: "contacts",
      label: tabLabel(hotelMessages.ui.tabContacts, contactCount),
    },
    {
      id: "media",
      label: tabLabel(hotelMessages.ui.tabMedia, mediaCount),
    },
    { id: "stay", label: hotelMessages.ui.tabStayInfo },
  ];

  return (
    <PillTabs
      items={items}
      value={activeTab}
      onChange={onTabChange}
      ariaLabel={hotelMessages.ui.tabsAria}
    />
  );
}

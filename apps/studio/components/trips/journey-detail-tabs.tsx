"use client";

import { PillTabs, type PillTabItem } from "@/components/ui/pill-tabs";
import { tripDetailCopy } from "@/config/page-copy";

export type JourneyDetailTab =
  | "path"
  | "quote"
  | "itinerary"
  | "travellers"
  | "price"
  | "payment";

export const JOURNEY_DETAIL_TABS = [
  "path",
  "quote",
  "itinerary",
  "travellers",
  "price",
  "payment",
] as const satisfies readonly JourneyDetailTab[];

export function parseJourneyDetailTab(
  raw: string | null,
  hash = "",
): JourneyDetailTab {
  if (raw && (JOURNEY_DETAIL_TABS as readonly string[]).includes(raw)) {
    return raw as JourneyDetailTab;
  }
  if (hash === "#saved-quote" || hash === "saved-quote") return "quote";
  if (hash === "#client-payment" || hash === "client-payment") return "payment";
  return "path";
}

type JourneyDetailTabsProps = {
  activeTab: JourneyDetailTab;
  onTabChange: (tab: JourneyDetailTab) => void;
  travellerCount: number;
};

function tabLabel(label: string, count: number): string {
  if (count <= 0) return label;
  return `${label} (${count})`;
}

export function JourneyDetailTabs({
  activeTab,
  onTabChange,
  travellerCount,
}: JourneyDetailTabsProps) {
  const items: readonly PillTabItem<JourneyDetailTab>[] = [
    { id: "path", label: tripDetailCopy.tabs.path },
    { id: "quote", label: tripDetailCopy.tabs.quote },
    { id: "itinerary", label: tripDetailCopy.tabs.itinerary },
    {
      id: "travellers",
      label: tabLabel(tripDetailCopy.tabs.travellers, travellerCount),
    },
    { id: "price", label: tripDetailCopy.tabs.price },
    { id: "payment", label: tripDetailCopy.tabs.payment },
  ];

  return (
    <PillTabs
      items={items}
      value={activeTab}
      onChange={onTabChange}
      ariaLabel={tripDetailCopy.tabsAria}
      idPrefix="journey-tab"
    />
  );
}

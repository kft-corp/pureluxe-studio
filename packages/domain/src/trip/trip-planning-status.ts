import { isRateShopOpenForDraft } from "@pureluxe/shared";

import { listLatestStayRateSearches } from "../rate-helpers/rate-search-store";
import type { TripDetail } from "./trip-detail";

export type TripShopStatus = "open" | "stale" | "none";

export type TripStayShopStatus = {
  leg_id: string | null;
  city: string | null;
  check_in: string | null;
  check_out: string | null;
  status: TripShopStatus;
  searched_at: string | null;
};

export type TripPlanningStatus = {
  shops: TripStayShopStatus[];
  quote: {
    title: string | null;
    notes: string | null;
    sell_total: number | null;
    sell_currency: string | null;
    document_status: string | null;
    has_file: boolean;
  };
  pdf: {
    status: string | null;
    has_file: boolean;
    stale: boolean;
  };
};

function shopForStay(
  shops: Awaited<ReturnType<typeof listLatestStayRateSearches>>,
  stay: TripDetail["stays"][number],
) {
  return (
    shops.find((shop) => shop.event.leg_id && shop.event.leg_id === stay.leg_id) ??
    shops.find(
      (shop) =>
        shop.event.check_in === stay.check_in && shop.event.check_out === stay.check_out,
    ) ??
    null
  );
}

function shopStatus(
  searchedAt: string | null,
): TripShopStatus {
  if (!searchedAt) return "stale";
  return isRateShopOpenForDraft(searchedAt) ? "open" : "stale";
}

/** Live shop / quote / PDF status from saved trip rows. */
export async function getTripPlanningStatus(
  detail: TripDetail,
): Promise<TripPlanningStatus> {
  const shops = await listLatestStayRateSearches(detail.trip.id);
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const stayShops: TripStayShopStatus[] =
    stays.length > 0
      ? stays.map((stay) => {
          const shop = shopForStay(shops, stay);
          const searchedAt = shop?.event.created_at ?? null;
          return {
            leg_id: stay.leg_id ?? null,
            city: stay.city,
            check_in: stay.check_in,
            check_out: stay.check_out,
            status: !shop ? "none" : shopStatus(searchedAt),
            searched_at: searchedAt,
          };
        })
      : shops.map((shop) => {
          const searchedAt = shop.event.created_at ?? null;
          return {
            leg_id: shop.event.leg_id ?? null,
            city: shop.event.destination_text ?? null,
            check_in: shop.event.check_in ?? null,
            check_out: shop.event.check_out ?? null,
            status: shopStatus(searchedAt),
            searched_at: searchedAt,
          };
        });

  const document = detail.options_quote.document;
  const pdfStatus = document?.status ?? null;
  const hasFile = document?.has_file ?? false;
  const shopStale = stayShops.some((shop) => shop.status === "stale");
  return {
    shops: stayShops,
    quote: {
      title: detail.options_quote.title,
      notes: detail.options_quote.notes,
      sell_total: detail.quote.sell_total,
      sell_currency: detail.quote.sell_currency,
      document_status: pdfStatus,
      has_file: hasFile,
    },
    pdf: {
      status: pdfStatus,
      has_file: hasFile,
      stale:
        pdfStatus === "stale" ||
        pdfStatus === "out_of_date" ||
        (hasFile && shopStale),
    },
  };
}

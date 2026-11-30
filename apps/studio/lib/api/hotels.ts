import type {
  HotelDirectoryRow,
  KbEntityContact,
  KbEntityMedia,
  KbHotelRoomCategory,
  KbHotelStayInfo,
  ListHotelsDirectoryResult,
} from "@pureluxe/db";
import type {
  LinkHotelPropertyBody,
  ListHotelsQuery,
  UpdateHotelBody,
} from "@pureluxe/shared";

import { apiRoutes } from "@/lib/routes";

import { fetchApi } from "./client";

export type HotelDirectoryData = ListHotelsDirectoryResult;
export type { HotelDirectoryRow };

export type HotelProfileData = {
  hotel: HotelDirectoryRow;
  rooms: KbHotelRoomCategory[];
  contacts: KbEntityContact[];
  media: KbEntityMedia[];
  stay_info: KbHotelStayInfo | null;
};

function hotelsListUrl(query: Partial<ListHotelsQuery>) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.active) params.set("active", query.active);
  if (query.linked) params.set("linked", query.linked);
  if (query.contract_status) params.set("contract_status", query.contract_status);
  if (query.client_ready) params.set("client_ready", query.client_ready);
  if (query.limit != null) params.set("limit", String(query.limit));
  if (query.offset != null) params.set("offset", String(query.offset));
  const search = params.toString();
  return search
    ? `${apiRoutes.hotels.root}?${search}`
    : apiRoutes.hotels.root;
}

export async function listHotels(query: Partial<ListHotelsQuery> = {}) {
  const body = await fetchApi<HotelDirectoryData>(hotelsListUrl(query), {
    method: "GET",
    cache: "no-store",
  });
  return body.data;
}

export async function getHotel(hotelId: string) {
  const body = await fetchApi<HotelProfileData>(
    apiRoutes.hotels.byId(hotelId),
    { method: "GET", cache: "no-store" },
  );
  return body.data;
}

export async function patchHotel(hotelId: string, patch: UpdateHotelBody) {
  const body = await fetchApi<HotelProfileData>(
    apiRoutes.hotels.byId(hotelId),
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    },
  );
  return body.data;
}

export async function linkHotelProperty(
  hotelId: string,
  input: LinkHotelPropertyBody,
) {
  return fetchApi<HotelProfileData>(apiRoutes.hotels.property(hotelId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

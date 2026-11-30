import { updateKbEntity } from "@pureluxe/db";
import type { UpdateHotelBody } from "@pureluxe/shared";

import { getHotelProfile, type HotelProfile } from "./get-hotel";
import { requireHotel } from "./require-hotel";

/** Patch soft gates on an Atlas hotel. */
export async function updateHotel(
  hotelId: string,
  patch: UpdateHotelBody,
): Promise<HotelProfile> {
  await requireHotel(hotelId);
  await updateKbEntity({
    id: hotelId,
    active: patch.active,
    client_ready: patch.client_ready,
    contract_status: patch.contract_status,
  });
  return getHotelProfile(hotelId);
}

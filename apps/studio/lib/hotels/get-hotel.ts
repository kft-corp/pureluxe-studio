import {
  findKbHotelStayInfo,
  listKbEntityContacts,
  listKbEntityMedia,
  listKbHotelRoomCategories,
  type HotelDirectoryRow,
  type KbEntityContact,
  type KbEntityMedia,
  type KbHotelRoomCategory,
  type KbHotelStayInfo,
} from "@pureluxe/db";

import { requireHotel } from "./require-hotel";

export type HotelProfile = {
  hotel: HotelDirectoryRow;
  rooms: KbHotelRoomCategory[];
  contacts: KbEntityContact[];
  media: KbEntityMedia[];
  stay_info: KbHotelStayInfo | null;
};

export async function getHotelProfile(hotelId: string): Promise<HotelProfile> {
  const hotel = await requireHotel(hotelId);
  const [rooms, contacts, media, stay_info] = await Promise.all([
    listKbHotelRoomCategories(hotel.id),
    listKbEntityContacts(hotel.id),
    listKbEntityMedia(hotel.id),
    findKbHotelStayInfo(hotel.id),
  ]);
  return { hotel, rooms, contacts, media, stay_info };
}

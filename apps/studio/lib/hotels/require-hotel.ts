import {
  findHotelDirectoryById,
  type HotelDirectoryRow,
} from "@pureluxe/db";
import { AppError, hotelMessages } from "@pureluxe/shared";

/** Load hotel directory row or 404. */
export async function requireHotel(
  hotelId: string,
): Promise<HotelDirectoryRow> {
  const hotel = await findHotelDirectoryById(hotelId);
  if (!hotel) {
    throw new AppError({
      userMessage: hotelMessages.error.notFound,
      code: "hotel.not_found",
      status: 404,
    });
  }
  return hotel;
}

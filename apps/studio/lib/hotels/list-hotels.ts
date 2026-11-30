import {
  listHotelsDirectory,
  type ListHotelsDirectoryResult,
} from "@pureluxe/db";
import {
  HOTEL_DIRECTORY_PAGE_SIZE,
  type ListHotelsQuery,
} from "@pureluxe/shared";

export { HOTEL_DIRECTORY_PAGE_SIZE };

export async function listHotelDirectory(
  query: ListHotelsQuery,
): Promise<ListHotelsDirectoryResult> {
  return listHotelsDirectory(query);
}

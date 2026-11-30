import {
  listPropertiesDirectory,
  type ListPropertiesDirectoryResult,
} from "@pureluxe/db";
import {
  RATES_DIRECTORY_PAGE_SIZE,
  type ListRatesPropertiesQuery,
} from "@pureluxe/shared";

export { RATES_DIRECTORY_PAGE_SIZE };

export async function listRatesPropertyDirectory(
  query: ListRatesPropertiesQuery,
): Promise<ListPropertiesDirectoryResult> {
  return listPropertiesDirectory(query);
}

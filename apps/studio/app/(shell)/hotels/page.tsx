import { Suspense } from "react";

import { HotelsPageContent } from "@/components/hotels";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import type { HotelDirectoryData } from "@/lib/api";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import {
  HOTEL_DIRECTORY_PAGE_SIZE,
  hotelDirectoryUrlStateToListQuery,
  listHotelDirectory,
  parseHotelDirectoryUrlState,
} from "@/lib/hotels";

const EMPTY_DIRECTORY: HotelDirectoryData = {
  hotels: [],
  total: 0,
  limit: HOTEL_DIRECTORY_PAGE_SIZE,
  offset: 0,
};

type HotelsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function HotelsPage({ searchParams }: HotelsPageProps) {
  await requireActiveStudioSession();
  const params = await searchParams;
  const url = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") url.set(key, value);
  }
  const query = hotelDirectoryUrlStateToListQuery(
    parseHotelDirectoryUrlState(url),
  );

  let initialDirectory = EMPTY_DIRECTORY;
  try {
    initialDirectory = await listHotelDirectory(query);
  } catch {
    initialDirectory = EMPTY_DIRECTORY;
  }

  return (
    <ShellModulePage module="knowledge" {...pageCopy.hotels}>
      <Suspense fallback={null}>
        <HotelsPageContent initialDirectory={initialDirectory} />
      </Suspense>
    </ShellModulePage>
  );
}

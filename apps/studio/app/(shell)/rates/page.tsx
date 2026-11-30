import { Suspense } from "react";

import { RatesPageContent } from "@/components/rates";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import type { RatesDirectoryData } from "@/lib/api";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import {
  RATES_DIRECTORY_PAGE_SIZE,
  listRatesPropertyDirectory,
  parseRatesDirectoryUrlState,
  ratesDirectoryUrlStateToListQuery,
} from "@/lib/rates-admin";

const EMPTY_DIRECTORY: RatesDirectoryData = {
  properties: [],
  total: 0,
  limit: RATES_DIRECTORY_PAGE_SIZE,
  offset: 0,
};

type RatesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function RatesPage({ searchParams }: RatesPageProps) {
  await requireActiveStudioSession();
  const params = await searchParams;
  const url = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") url.set(key, value);
  }
  const query = ratesDirectoryUrlStateToListQuery(
    parseRatesDirectoryUrlState(url),
  );

  let initialDirectory = EMPTY_DIRECTORY;
  try {
    initialDirectory = await listRatesPropertyDirectory(query);
  } catch {
    initialDirectory = EMPTY_DIRECTORY;
  }

  return (
    <ShellModulePage module="knowledge" {...pageCopy.rates}>
      <Suspense fallback={null}>
        <RatesPageContent initialDirectory={initialDirectory} />
      </Suspense>
    </ShellModulePage>
  );
}

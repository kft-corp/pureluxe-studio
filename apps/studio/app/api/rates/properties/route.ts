import {
  listRatesPropertiesQuerySchema,
  ratesAdminMessages,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { listRatesPropertyDirectory } from "@/lib/rates-admin";

function queryFromUrl(url: URL) {
  return listRatesPropertiesQuerySchema.parse({
    q: url.searchParams.get("q") ?? undefined,
    active: url.searchParams.get("active") ?? undefined,
    preferred: url.searchParams.get("preferred") ?? undefined,
    has_contracts: url.searchParams.get("has_contracts") ?? undefined,
    has_supplier_code: url.searchParams.get("has_supplier_code") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
  });
}

/** Rates properties directory — search, filters, paginate. */
export async function GET(request: Request) {
  try {
    await requireApiPermission("knowledge.read");
    const query = queryFromUrl(new URL(request.url));
    const data = await listRatesPropertyDirectory(query);
    return noStore(
      apiSuccess(data, { message: ratesAdminMessages.success.listed }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

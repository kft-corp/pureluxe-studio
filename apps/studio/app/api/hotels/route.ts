import { hotelMessages, listHotelsQuerySchema } from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { listHotelDirectory } from "@/lib/hotels";

function queryFromUrl(url: URL) {
  return listHotelsQuerySchema.parse({
    q: url.searchParams.get("q") ?? undefined,
    active: url.searchParams.get("active") ?? undefined,
    linked: url.searchParams.get("linked") ?? undefined,
    contract_status: url.searchParams.get("contract_status") ?? undefined,
    client_ready: url.searchParams.get("client_ready") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
  });
}

/** Hotels directory — search, status filters, paginate. */
export async function GET(request: Request) {
  try {
    await requireApiPermission("knowledge.read");
    const query = queryFromUrl(new URL(request.url));
    const data = await listHotelDirectory(query);
    return noStore(
      apiSuccess(data, { message: hotelMessages.success.listed }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

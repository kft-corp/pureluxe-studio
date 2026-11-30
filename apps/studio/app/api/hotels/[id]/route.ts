import {
  hotelIdSchema,
  hotelMessages,
  updateHotelBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { getHotelProfile, updateHotel } from "@/lib/hotels";

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function parseHotelId(context: RouteContext) {
  const { id } = await context.params;
  return hotelIdSchema.parse(id);
}

/** Hotel profile for Studio. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.read");
    const hotelId = await parseHotelId(context);
    const data = await getHotelProfile(hotelId);
    return noStore(
      apiSuccess(data, { message: hotelMessages.success.loaded }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

/** Patch soft gates (active, client_ready, contract_status). */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const hotelId = await parseHotelId(context);
    const patch = updateHotelBodySchema.parse(await request.json());
    const data = await updateHotel(hotelId, patch);
    return apiSuccess(data, {
      message: hotelMessages.success.updated,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

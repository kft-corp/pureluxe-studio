import {
  hotelIdSchema,
  hotelMessages,
  linkHotelPropertyBodySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth/require-api-permission";
import { linkHotelProperty } from "@/lib/hotels";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Create or link the Rates property for a hotel. */
export async function POST(request: Request, context: RouteContext) {
  try {
    await requireApiPermission("knowledge.write");
    const { id } = await context.params;
    const hotelId = hotelIdSchema.parse(id);
    const body = linkHotelPropertyBodySchema.parse(await request.json());
    const { profile, created } = await linkHotelProperty(hotelId, body);
    return apiSuccess(profile, {
      message: created
        ? hotelMessages.success.linkCreated
        : hotelMessages.success.linkAttached,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}

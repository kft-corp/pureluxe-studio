import { randomUUID } from "node:crypto";

import { recordQuoteBooking } from "@pureluxe/domain";
import { recordQuoteBookingSchema, tripIdSchema } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute } from "@/lib/api/route-handler";

/** Record a room booked outside Studio, from the trip's saved quote. */
export const POST = apiRoute<{ id: string }>(
  "bookings.write",
  async ({ request, params, session }) => {
    const tripId = tripIdSchema.parse(params.id);
    const body = recordQuoteBookingSchema.parse(await request.json());
    const result = await recordQuoteBooking(
      {
        tripId,
        actor: { memberId: session.memberId },
        tool: "booking_record",
        args: body,
        idempotencyKey: randomUUID(),
      },
      body,
    );
    return apiSuccess({ ok: true }, { message: result.summary });
  },
);

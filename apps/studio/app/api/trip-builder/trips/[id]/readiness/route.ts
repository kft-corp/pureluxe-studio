import { hasTripQuote } from "@pureluxe/db";
import { tripIdSchema } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute, noStore } from "@/lib/api/route-handler";
import { getTripReadiness } from "@pureluxe/domain";

/** Things to sort out before booking (passport, visa, child ages, hotel notes). */
export const GET = apiRoute<{ id: string }>(
  "trip_builder.read",
  async ({ params, session }) => {
    const tripId = tripIdSchema.parse(params.id);
    const readiness = await getTripReadiness(tripId, { memberId: session.memberId });
    // The next step differs when the quote was saved from Claude.
    return noStore(apiSuccess({ readiness, quote_saved: await hasTripQuote(tripId) }));
  },
);

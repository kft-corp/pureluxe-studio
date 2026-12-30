import { randomUUID } from "node:crypto";

import { restoreQuote } from "@pureluxe/domain";
import { restoreQuoteSchema, tripIdSchema } from "@pureluxe/shared";

import { apiSuccess } from "@/lib/api";
import { apiRoute } from "@/lib/api/route-handler";

/** Go back to an earlier version of the trip's saved quote. */
export const POST = apiRoute<{ id: string }>(
  "trip_builder.write",
  async ({ request, params, session }) => {
    const tripId = tripIdSchema.parse(params.id);
    const body = restoreQuoteSchema.parse(await request.json());
    const result = await restoreQuote(
      {
        tripId,
        actor: { memberId: session.memberId },
        tool: "quote_restore",
        args: body,
        idempotencyKey: randomUUID(),
      },
      body,
    );
    return apiSuccess({ ok: true }, { message: result.summary });
  },
);

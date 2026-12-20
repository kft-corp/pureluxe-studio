import { findTripById, findTripLegById } from "@pureluxe/db";
import { AppError, tripMessages } from "@pureluxe/shared";

import { requireEditableTrip } from "../access/require-assigned-trip";
import { markQuoteStale, removeStayRecord } from "./stay-side-effects";
import { closeTripRateSearches } from "../rate-helpers/rate-search-store";
import { refreshTripAutoTitle } from "../trip/refresh-trip-title";
import { buildTripDetail, type TripDetail } from "../trip/trip-detail";

/** Remove one stay, cancel its pending booking, and clear its rate. */
export async function removeTripLeg(
  tripId: string,
  legId: string,
  actor: { memberId: string },
): Promise<TripDetail> {
  const trip = await requireEditableTrip(tripId, actor.memberId);

  if (trip.pricing_locked_at) {
    throw new AppError({
      userMessage: tripMessages.error.pricingLocked,
      code: "trips.pricing_locked",
      status: 409,
    });
  }

  const existing = await findTripLegById(legId);
  if (!existing || existing.trip_id !== trip.id) {
    throw new AppError({
      userMessage: tripMessages.error.notFound,
      code: "trips.leg_not_found",
      status: 404,
    });
  }

  await removeStayRecord(trip.id, existing.id, actor);
  await markQuoteStale(trip.id);
  await refreshTripAutoTitle(trip.id);
  await closeTripRateSearches(trip.id);
  const fresh = (await findTripById(trip.id)) ?? trip;
  return buildTripDetail(fresh);
}

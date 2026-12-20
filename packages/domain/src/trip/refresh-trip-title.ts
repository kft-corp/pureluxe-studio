import {
  findClientById,
  findTripById,
  listTripLegs,
  updateTrip as dbUpdateTrip,
} from "@pureluxe/db";

import { nextTripTitle } from "./trip-title";

/**
 * Persist the auto title from the lead client and every stay city.
 * Leaves a manual title alone.
 */
export async function refreshTripAutoTitle(tripId: string): Promise<void> {
  const trip = await findTripById(tripId);
  if (!trip) return;

  const [client, legs] = await Promise.all([
    trip.primary_client_id ? findClientById(trip.primary_client_id) : Promise.resolve(null),
    listTripLegs(tripId),
  ]);
  const cities = legs
    .map((leg) => leg.destination?.trim() || "")
    .filter(Boolean);
  const next = nextTripTitle(trip.title, {
    clientName: client?.display_name ?? null,
    cities,
    city: cities[0] ?? null,
  });
  if (!next) return;
  await dbUpdateTrip(tripId, { title: next });
}

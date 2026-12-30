import {
  findStayShellLineItem,
  listTripLegs,
  upsertStayShellLineItem,
} from "@pureluxe/db";

import { loadTripStays } from "../trip/trip-detail";
import { pickStay } from "./pick-stay";

/**
 * Save rooms + party on the searched stay so the summary sidebar and later
 * rates/rechecks reuse the confirmed room count.
 * When the search does not point to one stay, no stay is changed.
 */
export async function persistStayPartyFromRatesSearch(input: {
  tripId: string;
  destination: string;
  checkIn?: string | null;
  checkOut?: string | null;
  rooms: number;
  adults: number;
  children: number;
  memberId: string;
}): Promise<void> {
  const rooms = Math.max(1, Math.floor(input.rooms));
  const adults = Math.max(1, Math.floor(input.adults));
  const children = Math.max(0, Math.floor(input.children));
  if (!Number.isFinite(rooms) || rooms < 1) return;

  const [stays, legs] = await Promise.all([
    loadTripStays(input.tripId),
    listTripLegs(input.tripId),
  ]);
  if (stays.length === 0 || legs.length === 0) return;

  const matched = pickStay(stays, {
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  if (!matched) return;

  const leg = legs.find((row) => row.id === matched.leg_id);
  if (!leg) return;

  const shell = await findStayShellLineItem(input.tripId, matched.leg_id);
  const propertyName =
    matched.property_name?.trim() ||
    shell?.property_name?.trim() ||
    matched.city.trim() ||
    input.destination.trim() ||
    "Stay";

  await upsertStayShellLineItem({
    trip_id: input.tripId,
    leg_id: matched.leg_id,
    property_id: matched.property_id ?? shell?.property_id ?? null,
    property_name: propertyName,
    created_by_id: input.memberId,
    adults,
    children,
    rooms,
  });
}

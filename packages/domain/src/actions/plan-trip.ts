import { findClientFamily, type TripAssumptions, type TripPartyRole } from "@pureluxe/db";
import { AppError, tripMessages } from "@pureluxe/shared";

import { requireActiveClient } from "../clients/require-active-client";

import { resolveTripDates } from "../trip/resolve-dates";
import { staysOverlap, stayInsideWindow } from "../trip/trip-window";

import { cleanPlaceName } from "./place-names";
import type { TripShapeStay } from "./trip-shape";

/** Pure planning shared by the trip chat's changes and trip creation from the home chat. */

export function refuse(userMessage: string, code: string): AppError {
  return new AppError({ userMessage, code, status: 409 });
}

export function sameCity(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function cityKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** True when a stay label still names the same city, e.g. Tokyo → Tokyo (return). */
export function sameCityStay(left: string, right: string): boolean {
  const a = cityKey(left);
  const b = cityKey(right);
  if (!a || !b) return a === b;
  return a === b || a.includes(b) || b.includes(a);
}

/** "10 Dec – 15 Dec 2026". */
export function rangeLabel(start: string, end: string): string {
  const format = (iso: string, withYear: boolean) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  return `${format(start, false)} – ${format(end, true)}`;
}

export function withAssumption(
  assumptions: TripAssumptions,
  key: keyof TripAssumptions,
  assumed: boolean,
): TripAssumptions {
  const next = { ...assumptions };
  if (assumed) next[key] = true;
  else delete next[key];
  return next;
}

export type PlannedParty = {
  lead: { client_id: string; display_name: string };
  companions: Array<{ client_id: string; display_name: string; party_role: TripPartyRole }>;
};

/**
 * Lead and travellers for a client. "household_primary" (the advisor named a family)
 * makes the household's primary member the lead; the household travels unless told otherwise.
 */
export async function planParty(input: {
  clientId: string;
  withHousehold: boolean;
  lead: "named" | "household_primary";
}): Promise<PlannedParty> {
  const named = await requireActiveClient(input.clientId);
  const household = input.withHousehold || input.lead === "household_primary"
    ? await findClientFamily(named.id)
    : null;
  const primary = input.lead === "household_primary"
    ? household?.members.find((member) => member.is_primary)
    : undefined;
  const lead = primary
    ? { client_id: primary.client_id, display_name: primary.display_name }
    : { client_id: named.id, display_name: named.display_name };

  const companions = input.withHousehold
    ? (household?.members ?? [])
        .filter((member) => member.client_id !== lead.client_id)
        .map((member) => ({
          client_id: member.client_id,
          display_name: member.display_name,
          party_role: (member.role === "child" ? "child" : "adult") as TripPartyRole,
        }))
    : [];
  return { lead, companions };
}

/** "Ravi Mehta with Anika, Aarav and Kiara (2 adults, 2 children)". */
export function partyLabel(party: PlannedParty): string {
  const children = party.companions.filter(
    (person) => person.party_role === "child" || person.party_role === "infant",
  ).length;
  const adults = 1 + party.companions.length - children;
  const counts = [
    adults === 1 ? "1 adult" : `${adults} adults`,
    children === 0 ? null : children === 1 ? "1 child" : `${children} children`,
  ]
    .filter(Boolean)
    .join(", ");
  const names = party.companions.map((person) => person.display_name.split(" ")[0]);
  const together = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `${party.lead.display_name}${together ? ` with ${together}` : ""} (${counts})`;
}

export type StayInput = {
  city: string;
  checkIn?: string;
  checkOut?: string;
  hotel?: string | null;
  rooms?: number;
  /** Existing stay id. Preferred when two stays share a city or a stay is renamed. */
  legId?: string;
};

function takeStay(
  free: TripShapeStay[],
  match: (row: TripShapeStay) => boolean,
): TripShapeStay | null {
  const index = free.findIndex(match);
  return index >= 0 ? free.splice(index, 1)[0]! : null;
}

/**
 * Match requested stays to existing ones so quoted rooms stay on the same stay.
 * Order: caller leg_id, unique dates, unique city, then unique same-city label.
 * Two stays that still match are refused rather than guessed.
 */
function matchStays(
  current: TripShapeStay[],
  requested: Array<StayInput & { checkIn?: string; checkOut?: string }>,
): Array<TripShapeStay | null> {
  if (current.length === 0) return requested.map(() => null);
  const free = [...current];
  const matched: Array<TripShapeStay | null> = requested.map(() => null);

  requested.forEach((stay, index) => {
    const wantedId = stay.legId?.trim() || "";
    if (!wantedId) return;
    const existing = takeStay(free, (row) => row.leg_id === wantedId);
    if (!existing) {
      throw refuse(tripMessages.error.stayUnknown, "trips.stay_unknown");
    }
    matched[index] = existing;
  });

  requested.forEach((stay, index) => {
    if (matched[index]) return;
    const checkIn = stay.checkIn?.trim() || "";
    const checkOut = stay.checkOut?.trim() || "";
    if (!checkIn || !checkOut) return;
    const byDates = free.filter((row) => row.check_in === checkIn && row.check_out === checkOut);
    if (byDates.length === 1) {
      matched[index] = takeStay(free, (row) => row.leg_id === byDates[0]!.leg_id);
      return;
    }
    if (byDates.length > 1) {
      const byCity = byDates.filter((row) => sameCityStay(row.city, stay.city));
      if (byCity.length === 1) {
        matched[index] = takeStay(free, (row) => row.leg_id === byCity[0]!.leg_id);
        return;
      }
      throw refuse(tripMessages.error.stayAmbiguous(stay.city), "trips.stay_ambiguous");
    }
  });

  requested.forEach((stay, index) => {
    if (matched[index]) return;
    const exact = free.filter((row) => sameCity(row.city, stay.city));
    if (exact.length === 1) {
      matched[index] = takeStay(free, (row) => row.leg_id === exact[0]!.leg_id);
      return;
    }
    if (exact.length > 1) {
      throw refuse(tripMessages.error.stayAmbiguous(stay.city), "trips.stay_ambiguous");
    }
    const labelled = free.filter((row) => sameCityStay(row.city, stay.city));
    if (labelled.length === 1) {
      matched[index] = takeStay(free, (row) => row.leg_id === labelled[0]!.leg_id);
      return;
    }
    if (labelled.length > 1) {
      throw refuse(tripMessages.error.stayAmbiguous(stay.city), "trips.stay_ambiguous");
    }
  });

  return matched;
}

/**
 * Every requested stay inside the trip window, in order. One stay without dates covers
 * the whole trip; dates without a year follow the trip start. Names are cleaned, and
 * stays may not leave the trip or overlap each other.
 */
export function planStays(input: {
  current: TripShapeStay[];
  requested: StayInput[];
  start: string;
  end: string;
}): { stays: TripShapeStay[]; roomsAssumed: boolean } {
  const { start, end } = input;
  const requested = input.requested.map((stay) => ({
    ...stay,
    city: cleanPlaceName(stay.city, "city"),
    hotel: stay.hotel ? cleanPlaceName(stay.hotel, "hotel") : stay.hotel,
  }));
  // Rooms stay null when unset — never invent. Confirmed before rates_search.
  const roomsAssumed = false;

  const dated = requested.map((stay) => {
    const single = requested.length === 1 && !stay.checkIn && !stay.checkOut;
    if (!single && (!stay.checkIn || !stay.checkOut)) {
      throw refuse(`Give check-in and check-out for ${stay.city}.`, "trips.stay_dates_required");
    }
    const stayDates = single
      ? { start, end }
      : resolveTripDates({ start: stay.checkIn!, end: stay.checkOut!, today: start });
    return { ...stay, checkIn: stayDates.start, checkOut: stayDates.end };
  });
  const matched = matchStays(input.current, dated);

  const stays: TripShapeStay[] = dated.map((stay, index) => {
    const existing = matched[index];
    const hotel = stay.hotel === undefined ? existing?.hotel ?? null : stay.hotel;
    return {
      leg_id: existing?.leg_id ?? null,
      city: stay.city,
      check_in: stay.checkIn!,
      check_out: stay.checkOut!,
      hotel,
      rooms: stay.rooms ?? existing?.rooms ?? null,
    };
  });

  for (const [index, stay] of stays.entries()) {
    if (!stayInsideWindow({ start, end }, stay.check_in, stay.check_out)) {
      throw refuse(`${stay.city} (${stay.check_in} to ${stay.check_out}) sits outside the trip, ${start} to ${end}.`, "trips.leg_outside");
    }
    const clash = stays.find(
      (other, otherIndex) =>
        otherIndex !== index && staysOverlap(stay.check_in, stay.check_out, other.check_in, other.check_out),
    );
    if (clash) throw refuse(`${stay.city} and ${clash.city} overlap. Adjust the nights.`, "trips.stay_overlap");
  }
  return { stays, roomsAssumed };
}

/** "Maldives 15 Dec – 20 Dec 2026 · Six Senses Kanuhura; …". */
export function staysLabel(stays: TripShapeStay[]): string {
  return stays
    .map((stay) => `${stay.city} ${rangeLabel(stay.check_in, stay.check_out)}${stay.hotel ? ` · ${stay.hotel}` : ""}`)
    .join("; ");
}

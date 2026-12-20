import { listClientDocuments } from "@pureluxe/db";

import type { TripDetail } from "../trip/trip-detail";

import {
  bestPassportDob,
  isMinorPartyRole,
  resolveChildAge,
} from "./resolve-child-age";

/** Derived child age for trip facts (never raw DOB). */
export type ChildAgeFact = {
  age_on_arrival?: number;
  dob_missing?: boolean;
};

function arrivalDate(detail: TripDetail): string | null {
  if (detail.trip.starts_on) return detail.trip.starts_on;
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const checkIns = stays
    .map((stay) => stay.check_in)
    .filter((day): day is string => Boolean(day))
    .sort();
  return checkIns[0] ?? null;
}

/**
 * Traveller ages on arrival for agent trip facts.
 * Order: trip stated_age → client DOB → passport DOB for minors.
 */
export async function loadChildAgeFacts(
  detail: TripDetail,
): Promise<Record<string, ChildAgeFact>> {
  const people = detail.travellers;
  if (people.length === 0) return {};

  const onDate = arrivalDate(detail);
  const docsByPerson = await Promise.all(
    people.map((person) =>
      isMinorPartyRole(person.party_role)
        ? listClientDocuments(person.client_id)
        : Promise.resolve([]),
    ),
  );

  const out: Record<string, ChildAgeFact> = {};
  people.forEach((person, index) => {
    const minor = isMinorPartyRole(person.party_role);
    const age = resolveChildAge({
      statedAge: person.stated_age,
      clientDob: person.date_of_birth,
      passportDob: minor ? bestPassportDob(docsByPerson[index] ?? []) : null,
      onDate,
    });
    if (age === "missing") {
      if (minor) out[person.client_id] = { dob_missing: true };
      return;
    }
    // DOB on file but no trip dates yet — omit age until arrival date is known.
    if (age == null) return;
    out[person.client_id] = { age_on_arrival: age };
  });
  return out;
}

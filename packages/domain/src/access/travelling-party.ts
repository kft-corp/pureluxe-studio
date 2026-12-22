import { AppError, mcpMessages } from "@pureluxe/shared";

import type { PlanningParty } from "./client-fit";
import { partyFromClientBrief, resolvePlanningParty } from "./client-fit";
import type { TeamClientBrief } from "./team-desk";

export type TripTravellerRef = {
  client_id: string;
  display_name?: string | null;
  party_role?: "adult" | "child" | "infant";
};

export type TravellingPartySource = "none" | "trip" | "named" | "household" | "lead";

export type TravellingPartyContext = {
  /** Pack filtered to the people travelling on this ask. */
  brief: TeamClientBrief | null;
  party: PlanningParty;
  source: TravellingPartySource;
  unnamedSubset: boolean;
  note: string | null;
};

function householdIds(brief: TeamClientBrief): Set<string> {
  return new Set([brief.id, ...brief.travellers.map((row) => row.client_id)]);
}

function householdPartySize(brief: TeamClientBrief): number {
  return 1 + brief.travellers.length;
}

function statedPartySize(stated?: PlanningParty | null): number | null {
  if (typeof stated?.adults !== "number") return null;
  return stated.adults + (stated.children ?? 0);
}

function namesForIds(brief: TeamClientBrief, ids: Set<string>): string[] {
  const names: string[] = [];
  if (ids.has(brief.id)) names.push(brief.display_name);
  for (const row of brief.travellers) {
    if (ids.has(row.client_id)) names.push(row.name);
  }
  return names;
}

/** Keep lead facts and only the household travellers in `ids`. */
export function filterBriefToTravellers(
  brief: TeamClientBrief,
  ids: Iterable<string>,
): TeamClientBrief {
  const wanted = new Set(ids);
  wanted.add(brief.id);
  return {
    ...brief,
    travellers: brief.travellers.filter((row) => wanted.has(row.client_id)),
  };
}

/** Mark household members who are on the open trip. */
export function markClientBriefOnTrip(
  brief: TeamClientBrief,
  tripTravellerIds: string[],
): TeamClientBrief {
  const onTrip = new Set(tripTravellerIds.filter(Boolean));
  return {
    ...brief,
    on_trip: onTrip.has(brief.id),
    travellers: brief.travellers.map((row) => ({
      ...row,
      on_trip: onTrip.has(row.client_id),
    })),
  };
}

function namedIdsOrThrow(brief: TeamClientBrief, travellerIds: string[]): string[] {
  const allowed = householdIds(brief);
  const named = [...new Set(travellerIds.map((id) => id.trim()).filter(Boolean))];
  for (const id of named) {
    if (!allowed.has(id)) {
      throw new AppError({
        userMessage: mcpMessages.error.travellerNotInHousehold,
        code: "mcp.traveller_not_in_household",
        status: 400,
      });
    }
  }
  if (!named.includes(brief.id)) named.unshift(brief.id);
  return named;
}

/**
 * Who is travelling on this hotel / place / rates ask.
 * Trip travellers win, then named traveller_ids, then household when the
 * stated party matches, then lead-only when the stated party is a smaller unnamed subset.
 */
export function resolveTravellingPartyContext(input: {
  brief: TeamClientBrief | null;
  tripTravellers?: TripTravellerRef[] | null;
  stated?: PlanningParty | null;
  travellerIds?: string[] | null;
  tripParty?: PlanningParty | null;
}): TravellingPartyContext {
  const brief = input.brief;
  if (!brief) {
    return {
      brief: null,
      party: resolvePlanningParty({
        stated: input.stated,
        tripParty: input.tripParty,
      }),
      source: "none",
      unnamedSubset: false,
      note: mcpMessages.note.noClient,
    };
  }

  const tripTravellers = (input.tripTravellers ?? []).filter((row) => row.client_id);
  if (tripTravellers.length > 0) {
    const ids = tripTravellers.map((row) => row.client_id);
    const filtered = filterBriefToTravellers(brief, ids);
    const party = resolvePlanningParty({
      stated: input.stated,
      tripParty: input.tripParty ?? partyFromClientBrief(filtered),
      brief: filtered,
    });
    const names = tripTravellers
      .map((row) => row.display_name?.trim())
      .filter((name): name is string => Boolean(name));
    return {
      brief: filtered,
      party,
      source: "trip",
      unnamedSubset: false,
      note:
        names.length > 0
          ? mcpMessages.note.planningForTravellers(names.join(", "))
          : mcpMessages.note.planningForHousehold(brief.display_name),
    };
  }

  const named = (input.travellerIds ?? []).map((id) => id.trim()).filter(Boolean);
  if (named.length > 0) {
    const ids = namedIdsOrThrow(brief, named);
    const filtered = filterBriefToTravellers(brief, ids);
    return {
      brief: filtered,
      party: resolvePlanningParty({
        stated: input.stated,
        tripParty: input.tripParty,
        brief: filtered,
      }),
      source: "named",
      unnamedSubset: false,
      note: mcpMessages.note.planningForTravellers(namesForIds(brief, new Set(ids)).join(", ")),
    };
  }

  const householdSize = householdPartySize(brief);
  const statedSize = statedPartySize(input.stated);
  if (statedSize != null && statedSize !== householdSize) {
    const filtered = filterBriefToTravellers(brief, [brief.id]);
    return {
      brief: filtered,
      party: resolvePlanningParty({
        stated: input.stated,
        tripParty: input.tripParty,
        brief: filtered,
      }),
      source: "lead",
      unnamedSubset: true,
      note: mcpMessages.note.travellingPartyUnconfirmed(
        brief.display_name,
        householdSize,
        statedSize,
      ),
    };
  }

  return {
    brief,
    party: resolvePlanningParty({
      stated: input.stated,
      tripParty: input.tripParty,
      brief,
    }),
    source: "household",
    unnamedSubset: false,
    note:
      householdSize > 1
        ? mcpMessages.note.planningForHousehold(brief.display_name)
        : mcpMessages.note.curatedFor(brief.display_name),
  };
}

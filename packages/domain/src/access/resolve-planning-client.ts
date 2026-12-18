import { AppError, mcpMessages } from "@pureluxe/shared";

import { getTeamClientBrief, type TeamClientBrief } from "./team-desk";

export type ResolvePlanningClientInput = {
  /** Lead client on an open trip, when present. */
  tripLeadClientId?: string | null;
  /** Research client_id from the tool call, when present. */
  researchClientId?: string | null;
  onDate?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
};

/**
 * Resolve which client planning pack to load for hotel / place / rates tools.
 * Trip lead wins when both ids are present and match; mismatch is rejected.
 * Research mode uses client_id only (no trip). Neither → null (general results).
 */
export async function resolvePlanningClientBrief(
  input: ResolvePlanningClientInput,
): Promise<TeamClientBrief | null> {
  const tripLead = input.tripLeadClientId?.trim() || null;
  const research = input.researchClientId?.trim() || null;

  if (tripLead && research && tripLead !== research) {
    throw new AppError({
      userMessage: mcpMessages.error.clientTripMismatch,
      code: "mcp.client_trip_mismatch",
      status: 400,
    });
  }

  const clientId = tripLead || research;
  if (!clientId) return null;

  return getTeamClientBrief(clientId, {
    onDate: input.onDate,
    checkIn: input.checkIn ?? input.onDate,
    checkOut: input.checkOut,
  });
}

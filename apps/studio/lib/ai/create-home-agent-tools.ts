import type { HomeAgentHandlers } from "@pureluxe/ai";
import { AppError } from "@pureluxe/shared";

import {
  createTripFromChat,
  getTeamClientBrief,
  requireAssignedTrip,
} from "@pureluxe/domain";

import { createDeskTools, type DeskActor } from "./create-desk-tools";
import {
  findHotelsWithClientFit,
  getHotelWithClientFit,
  getPlaceNotesWithClientFit,
} from "./research-with-client";

type Options = DeskActor & {
  /** The advisor's send key: one message creates at most one trip, even when retried. */
  clientRequestId: string;
};

/** Handlers for the home chat (no trip open): lookups, creating a trip, opening one. */
export function createHomeAgentTools(options: Options): HomeAgentHandlers {
  const actor = { memberId: options.memberId };
  const desk = createDeskTools(options);

  return {
    ...desk,

    async getClient({ clientId, onDate, checkIn, checkOut }) {
      if (!clientId) {
        throw new AppError({
          userMessage: "No trip is open, so pass client_id from client_search.",
          code: "ai.client_id_required",
          status: 400,
        });
      }
      return getTeamClientBrief(clientId, {
        onDate: checkIn ?? onDate,
        checkIn: checkIn ?? onDate,
        checkOut,
      });
    },

    /** Research parity with MCP: client_id curates hotels without creating a trip. */
    findHotels: (input) =>
      findHotelsWithClientFit({
        ...input,
        clientId: input.clientId,
        travellerIds: input.travellerIds,
        includeExperiences: input.includeExperiences ?? false,
      }),

    getPlaceNotes: (input) =>
      getPlaceNotesWithClientFit({
        ...input,
        clientId: input.clientId,
        travellerIds: input.travellerIds,
      }),

    getHotel: (input) =>
      getHotelWithClientFit({
        name: input.name,
        propertyId: input.propertyId,
        entityId: input.entityId,
        destination: input.destination,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        clientId: input.clientId,
        travellerIds: input.travellerIds,
      }),

    createTrip: (input) =>
      createTripFromChat({ actor, idempotencyKey: `trip_create:${options.clientRequestId}` }, input),

    async openTrip({ tripId }) {
      const trip = await requireAssignedTrip(tripId, actor.memberId);
      return { ok: true, trip_id: trip.id, title: trip.title };
    },
  };
}

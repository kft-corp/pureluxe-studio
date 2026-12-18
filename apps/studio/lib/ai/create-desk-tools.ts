import type { DeskAgentHandlers } from "@pureluxe/ai";
import { searchActivePropertiesByName, searchPropertiesRanked } from "@pureluxe/db";
import {
  AppError,
  hasPermission,
  journeyToday,
  listBookingsQuerySchema,
  listClientsQuerySchema,
  listJourneysQuerySchema,
} from "@pureluxe/shared";
import {
  answerAtlasStay,
  findHotels,
  loadHotelStayFacts,
  searchTeamClients,
  type AtlasHotelChoice,
} from "@pureluxe/domain";

import { getBookingDetail, listBookingDirectory } from "@/lib/bookings";
import { listClientDirectory } from "@/lib/clients";
import { listJourneyDirectory } from "@/lib/trips";

import { toClientListRow } from "./to-client-list-row";
import {
  toBookingBrief,
  toBookingHistoryRow,
  toTripHistoryRow,
} from "./to-history-rows";

export type DeskActor = {
  memberId: string;
  permissions: readonly string[];
};

const DEFAULT_LIMIT = 10;
const CLIENT_MATCHES = 8;
const HOTEL_MATCHES = 3;

const CONTRACTED: Record<AtlasHotelChoice["contractStatus"], boolean | null> = {
  contracted: true,
  not_yet_contracted: false,
  unknown: null,
};

function requireAccess(actor: DeskActor, permission: string, area: string) {
  if (hasPermission(actor.permissions, permission)) return;
  throw new AppError({
    userMessage: `This advisor does not have access to ${area}.`,
    code: "auth.forbidden",
    status: 403,
  });
}

/**
 * Lookups shared by the home chat and the trip chat. Only loading a client differs
 * (the trip chat falls back to the trip's lead), so each chat adds getClient itself.
 * A client's history covers the whole team; otherwise the advisor's own work.
 */
export function createDeskTools(actor: DeskActor): Omit<DeskAgentHandlers, "getClient"> {
  return {
    async searchClients(input) {
      return searchTeamClients({
        query: input.query,
        limit: input.limit ?? CLIENT_MATCHES,
        tier: input.tier,
        householdId: input.householdId,
        householdName: input.householdName,
        owner: input.owner,
        actorMemberId: actor.memberId,
        city: input.city,
        company: input.company,
        nationality: input.nationality,
      });
    },

    async listClients({ tier, reviewStatus, addedFrom, addedTo, owner, missingContact, inHousehold, sort, limit }) {
      requireAccess(actor, "clients.read", "Clients");
      const result = await listClientDirectory({
        ...listClientsQuerySchema.parse({
          tier: tier ?? "any",
          review_status: reviewStatus ?? "any",
          created_from: addedFrom ?? "",
          created_to: addedTo ?? "",
          owner: owner === "mine" ? "me" : (owner ?? "any"),
          missing_contact: missingContact ?? false,
          has_family: inHousehold ?? false,
          sort: sort === "name" ? "name_asc" : "created_desc",
          limit: limit ?? DEFAULT_LIMIT,
        }),
        actorMemberId: actor.memberId,
      });
      return { clients: result.clients.map(toClientListRow), total: result.total };
    },

    async getPlaceNotes({
      query,
      cityHint,
      destination,
      applyIn,
      earlier,
      travelFrom,
      travelTo,
      adults,
      children,
    }) {
      const atlas = await answerAtlasStay({
        question: query,
        cityHint: cityHint ?? null,
        destination: destination ?? null,
        applyIn: applyIn ?? null,
        earlier: earlier ?? null,
        travelFrom: travelFrom ?? null,
        travelTo: travelTo ?? null,
        adults: adults ?? null,
        children: children ?? null,
      });
      const placeTitle =
        atlas.place.city?.trim() ||
        atlas.place.country?.trim() ||
        null;
      return {
        matched: atlas.matched,
        title: placeTitle,
        notes: atlas.matched ? atlas.answer : null,
        hotels: atlas.hotels.map((hotel) => ({
          name: hotel.name,
          city: hotel.city,
          contracted: CONTRACTED[hotel.contractStatus],
        })),
      };
    },

    async searchTrips({ clientId, query, stage, mine, limit }) {
      requireAccess(actor, "trips.read", "Trips");
      const result = await listJourneyDirectory({
        ...listJourneysQuerySchema.parse({
          q: query ?? "",
          scope: (mine ?? !clientId) ? "mine" : "all",
          stage: stage ?? "any",
          limit: limit ?? DEFAULT_LIMIT,
        }),
        actorMemberId: actor.memberId,
        clientId: clientId ?? null,
      });
      return { trips: result.journeys.map(toTripHistoryRow), total: result.total };
    },

    async searchBookings({ clientId, query, work, status, mine, limit }) {
      requireAccess(actor, "bookings.read", "Bookings");
      const result = await listBookingDirectory({
        ...listBookingsQuerySchema.parse({
          q: query ?? "",
          scope: (mine ?? !clientId) ? "mine" : "all",
          work: work ?? "any",
          status: status ?? "any",
          limit: limit ?? DEFAULT_LIMIT,
        }),
        actorMemberId: actor.memberId,
        clientId: clientId ?? null,
      });
      return { bookings: result.bookings.map(toBookingHistoryRow), total: result.total };
    },

    async getBooking({ bookingId }) {
      requireAccess(actor, "bookings.read", "Bookings");
      return toBookingBrief(await getBookingDetail(bookingId), journeyToday());
    },

    /** Prefer home/trip overrides with client fit; this path stays general. */
    async getHotel({ name, checkIn, checkOut }) {
      type HotelRow = { id: string; name: string; city: string | null; country: string | null };
      let properties: HotelRow[] = [];
      try {
        const ranked = await searchPropertiesRanked({ query: name, limit: HOTEL_MATCHES });
        properties = ranked.map((hit) => ({
          id: hit.id,
          name: hit.name,
          city: hit.city,
          country: hit.country,
        }));
      } catch {
        properties = await searchActivePropertiesByName(name, HOTEL_MATCHES);
      }
      const hotels = await Promise.all(
        properties.map(async (property) => {
          const facts = await loadHotelStayFacts({
            propertyId: property.id,
            checkIn: checkIn ?? null,
            checkOut: checkOut ?? null,
            contractId: null,
          });
          return {
            name: property.name,
            city: property.city ?? null,
            country: property.country ?? null,
            contracted: (facts?.contractCount ?? 0) > 0,
            facts: facts?.chatBrief ?? null,
          };
        }),
      );
      return { hotels };
    },

    findHotels: (input) => findHotels(input),
  };
}

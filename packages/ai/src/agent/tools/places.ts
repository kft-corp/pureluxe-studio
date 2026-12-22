import { mcpMessages, placeMessages, placeNoteScopeSchema, placeNoteTopicSchema } from "@pureluxe/shared";
import { z } from "zod";

import { defineDeskTool } from "./define-tool";
import { TEAM_AUDIENCE } from "./tool-policy";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

function stayDatesMiss(checkIn?: string, checkOut?: string): boolean {
  if (!checkOut) return false;
  return !(checkIn && checkIn < checkOut);
}

function coercedInt(min: number, max: number) {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }, z.number().int().min(min).max(max).optional());
}

const coercedBoolean = z.preprocess((value) => {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return value;
}, z.boolean().optional());

export const placeGetNotesTool = defineDeskTool({
  name: "place_get_notes",
  description: [
    "Load structured Atlas notes for a country, city, or named hotel: when to go, where to stay, visa, itinerary shapes, length, money, etiquette, getting there, restaurants, and activities.",
    "Pass destination and topic. Do not pass a free-text query. Hotel shopping stays on hotel_find. Hotel rules stay on hotel_get. Room prices stay on rates_search.",
    "topic when_and_where is the city or country stay brief. where to stay means neighbourhoods or cities, not a hotel list. Suggesting hotels is hotel_find.",
    "CITY SCOPE: if they named a city, set destination to that city. Do not expand to a country city list unless they asked for the country, first-trip, or more places.",
    "Pass check_in and check_out when known. Dates narrow the when-section to the stay window. A when ask returns stored season rows with climate when no stay dates are passed. Pass sticky primary client_id when a client is selected. If research is for some of the household, pass those travellers[].client_id values as traveller_ids. Never pass names. When a trip is open, fit follows trip travellers. When no client is selected and they named party, style, diet, mobility, or stay needs, pass those in ask so neighbourhoods, cities, and experiences can rank from that ask. Pass adults and children as numbers when the party is known. Pass full true only when they ask for full notes, more places, or all visa documents.",
    "topic hotel needs hotel_name. topic visa uses the selected client's nationality when client_id is set.",
    "Returns structured when, where, visa, itineraries, logistics, hotel, experiences, stay, shortlist_basis, and a short notes brief. hotels is always empty. experiences is filled only for restaurants, activities, experiences, or overview. City lists come from stored country cities and itinerary templates, not a fixed route.",
  ].join(" "),
  schema: z
    .object({
      destination: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .optional()
        .describe(
          "Travel destination city or country. Use the city when they named one. Never the visa apply-from country.",
        ),
      topic: placeNoteTopicSchema.describe(
        "What they asked: when, where, when_and_where, overview, visa, itinerary, restaurants, activities, experiences, neighbourhood, length, money, etiquette, getting, or hotel.",
      ),
      hotel_name: z
        .string()
        .trim()
        .max(160)
        .optional()
        .describe("Hotel name when topic is hotel. Omit on a place brief."),
      apply_in: z
        .string()
        .trim()
        .max(120)
        .optional()
        .describe("Where they apply for the visa when asked. Not the travel destination."),
      city_hint: z
        .string()
        .trim()
        .max(120)
        .optional()
        .describe("Trip city or country when destination is omitted."),
      scope: placeNoteScopeSchema
        .optional()
        .describe("city keeps a named city brief. country uses stored country cities and itinerary shapes."),
      check_in: isoDate.optional().describe("Stay check-in, YYYY-MM-DD, when known before a trip exists."),
      check_out: isoDate.optional().describe("Stay check-out, YYYY-MM-DD. Needs check_in."),
      adults: coercedInt(1, 12).describe(
        "Adults on this stay when known and no client pack is selected.",
      ),
      children: coercedInt(0, 8).describe(
        "Children on this stay when known and no client pack is selected.",
      ),
      full: coercedBoolean.describe(
        "True only when they asked for full notes, more places, or all visa documents.",
      ),
      traveller_ids: z
        .array(z.string().uuid())
        .max(12)
        .optional()
        .describe(
          "Household client ids from client_get travellers[].client_id when research is for some of the family. Never pass names. The lead is included automatically. Omit when the whole household is travelling or a trip is open.",
        ),
      client_id: z
        .string()
        .uuid()
        .optional()
        .describe(
          "Sticky client from client_get when no trip is open. Keep until they switch or clear the client. Ranks neighbourhoods, cities, and experiences for that client.",
        ),
      ask: z
        .string()
        .trim()
        .min(2)
        .max(200)
        .optional()
        .describe(
          "Stay needs from this ask when no client is selected, or extra needs on top of the client pack. Examples: family with children, honeymoon, quiet, vegetarian, wheelchair access. Omit when the ask is only a destination.",
        ),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Gathering destination information…",
  run: async (input, handlers) => {
    if (!input.destination && !input.city_hint && !input.hotel_name) {
      return {
        error: placeMessages.note.destinationRequired,
        code: "mcp.place_destination_required",
      };
    }
    if (input.topic === "hotel" && !input.hotel_name) {
      return {
        error: placeMessages.note.hotelNameRequired,
        code: "mcp.hotel_name_required",
      };
    }
    if (stayDatesMiss(input.check_in, input.check_out)) {
      return { error: mcpMessages.error.datesInvalid, code: "mcp.dates_invalid" };
    }
    return handlers.getPlaceNotes({
      topic: input.topic,
      destination: input.destination,
      hotelName: input.hotel_name,
      applyIn: input.apply_in,
      cityHint: input.city_hint,
      scope: input.scope,
      travelFrom: input.check_in,
      travelTo: input.check_out,
      adults: input.adults,
      children: input.children,
      full: input.full,
      clientId: input.client_id,
      travellerIds: input.traveller_ids,
      ask: input.ask,
    });
  },
});

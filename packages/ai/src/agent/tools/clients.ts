import { z } from "zod";

import type { AgentChoice, ClientSearchHit } from "../../tools";
import type { TripFacts } from "../../types";

import { defineDeskTool } from "./define-tool";
import { TEAM_AUDIENCE } from "./tool-policy";

/** Buttons under a reply never exceed this. */
const MAX_CHOICES = 6;

function searchHits(result: unknown): ClientSearchHit[] {
  const clients = (result as { clients?: unknown } | null)?.clients;
  return Array.isArray(clients) ? (clients as ClientSearchHit[]) : [];
}

/** Every match belongs to the same household ("the Mehta family"). */
function oneHousehold(hits: ClientSearchHit[]): boolean {
  return new Set(hits.map((hit) => hit.household_id ?? hit.id)).size === 1;
}

/**
 * One button per person when several different people match: "Create trip · name" in
 * the home chat, or the lead in a trip chat that has none yet.
 */
function clientChoices(result: unknown, trip: TripFacts | null): AgentChoice[] {
  const hits = searchHits(result).slice(0, MAX_CHOICES);
  if (hits.length < 2 || oneHousehold(hits) || trip?.client) return [];
  if (trip) {
    return hits.map((hit) => ({
      label: hit.display_name,
      action: "trip_set_client",
      args: { client_id: hit.id },
    }));
  }
  return hits.map((hit) => ({
    label: `Create trip · ${hit.display_name}`,
    action: "client_get",
    args: { client_id: hit.id },
  }));
}

export const clientSearchTool = defineDeskTool({
  name: "client_search",
  description: [
    "Find Studio clients from any crumb the advisor remembers.",
    "query matches name (display, first, last, legal), email, phone, WhatsApp, company, city of residence, address city, or desk client code (agency_client_code).",
    "Optional filters: tier, owner mine, city, company, nationality (ISO country), household_id, or household_name (family name).",
    "Pass query alone, or city / company / household_name without a name when that is all they gave.",
    "Do not use for the lead client already on the trip (use client_get with no id).",
    "Returns up to 10 candidates: name, email, phone, tier, review status, household_id, company, city_of_residence, agency_client_code. Exact name, phone, email, or client code come first. Also total, shown, and truncated. Do not pass a limit.",
    "Present by match count: 0 = no Studio match, ask for another crumb, never invent, never client_get (offer one looser retry if filters may be too tight); 1 = client_get that person; 2 or 2+ and truncated false = markdown table(s) Name | Contact | Tier (+ Client code when present), group 2+ by household_id as Household 1 / 2 without inventing a family name, ask which one before client_get. If truncated is true, show the short table, say the real total, and ask for first name, phone, email, or client code. Do not treat the shown list as every match.",
    "When several different people match, a button for each appears under your reply.",
  ].join(" "),
  schema: z
    .object({
      query: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "Name, email, phone, WhatsApp, company, city, or desk client code fragment.",
        ),
      tier: z
        .enum(["regular", "vip", "vvip"])
        .optional()
        .describe("Optional tier filter when many people share a name."),
      owner: z
        .enum(["mine"])
        .optional()
        .describe("mine = only clients owned by this advisor."),
      city: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe("Residence or address city fragment."),
      company: z
        .string()
        .trim()
        .min(1)
        .max(160)
        .optional()
        .describe("Company name fragment."),
      nationality: z
        .string()
        .trim()
        .length(2)
        .transform((value) => value.toUpperCase())
        .optional()
        .describe("ISO 3166-1 alpha-2 nationality, e.g. IN."),
      household_id: z
        .string()
        .uuid()
        .optional()
        .describe("Optional household id from a prior match — only that family."),
      household_name: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe("Household / family name fragment, e.g. Mehta."),
    })
    .strict()
    .refine(
      (value) =>
        Boolean(value.query) ||
        Boolean(value.household_name) ||
        Boolean(value.city) ||
        Boolean(value.company),
      {
        message:
          "Pass query, household_name, city, or company — at least one is required.",
        path: ["query"],
      },
    ),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Finding the client…",
  run: (input, handlers) =>
    handlers.searchClients({
      query: input.query,
      tier: input.tier,
      householdId: input.household_id,
      householdName: input.household_name,
      owner: input.owner,
      city: input.city,
      company: input.company,
      nationality: input.nationality,
    }),
  choices: clientChoices,
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export const clientListTool = defineDeskTool({
  name: "client_list",
  description: [
    "Count and list clients across the whole client base, with optional filters: tier, review status, date added, the advisor's own or unassigned, missing contact details, in a household.",
    "Use for how many clients there are, the newest or recently added clients, VIP or VVIP clients, clients pending review, clients with no owner, the advisor's own clients, or clients with no email and no phone.",
    "Do not use to find one person by name (use client_search) or for one client's profile (use client_get).",
    "Returns total, the number of clients matching the filters (the answer to \"how many\"), and up to limit of them: name, tier, review status, date added and household.",
    "total 0 is a real answer — say none match those filters; offer loosening filters. Do not treat zero as a tool failure.",
  ].join(" "),
  schema: z
    .object({
      tier: z.enum(["regular", "vip", "vvip"]).optional().describe("Only this tier. Omit for every tier."),
      review_status: z.enum(["pending", "approved"]).optional().describe("pending = new clients waiting for review."),
      added_from: isoDate.optional().describe("Added on or after this day, YYYY-MM-DD. Work it out from today."),
      added_to: isoDate.optional().describe("Added on or before this day, YYYY-MM-DD."),
      owner: z.enum(["mine", "unassigned"]).optional().describe("mine = the advisor's own clients; unassigned = no owner."),
      missing_contact: z.boolean().optional().describe("true = clients with no email and no phone."),
      in_household: z.boolean().optional().describe("true = only clients in a household."),
      sort: z.enum(["newest", "name"]).optional().describe("newest = most recently added first (default); name = A to Z."),
      limit: z.number().int().min(1).max(20).optional().describe("Clients to list, 1–20. Default 10. total is counted either way."),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Reviewing the client list…",
  run: async (input, handlers) => {
    if (input.added_from && input.added_to && input.added_from > input.added_to) {
      return { error: "added_from must be on or before added_to." };
    }
    return handlers.listClients({
      tier: input.tier,
      reviewStatus: input.review_status,
      addedFrom: input.added_from,
      addedTo: input.added_to,
      owner: input.owner,
      missingContact: input.missing_contact,
      inHousehold: input.in_household,
      sort: input.sort,
      limit: input.limit,
    });
  },
});

export const clientGetTool = defineDeskTool({
  name: "client_get",
  description: [
    "Load the full team planning pack for one client: contact, DOB, age_on_arrival, birthday flags, important_dates (anniversaries and other labelled dates with during_stay), tier, language, nationality, residence, company, relationship owner, typed preferences (prefer / avoid / require), family, diet, mobility, medication, share_with_hotels, document type / status / expiry / country, guest notes, internal_notes (advisor-only for trip planning — never client quote / PDF), counts, and travellers[] for household members. Keep the lead client_id and each travellers[].client_id for later traveller_ids and trip_set_travellers. When a trip is open, on_trip marks who is travelling.",
    "Use for any profile question or count. In a trip chat, omit client_id for the trip's lead client; otherwise pass the id from client_search.",
    "Do not use to find a person by name (use client_search first). Call once when the client is named; later hotel / rates tools return a short fit slice only.",
    "Pass check_in / check_out when stay dates are known so ages, birthday_during_stay, and important_dates.during_stay are correct.",
    "After a confirmed load, keep this client_id sticky for the chat: pass it on hotel_find, hotel_get, place_get_notes, rates_search, and trip_create. Do not re-ask who it is for. Switch only when they name someone else. Clear client_id when they ask to drop the client or want a general brief.",
    "Re-call only if a fact is missing, the profile changed, stay dates are newly known, or after a client switch.",
    "Returns the planning pack. Counts are exact and zero is a real answer. Passport numbers, emergency contact details, and payment data are never included. Never put internal_notes on a client quote or PDF.",
    "If not_found / clients.not_found, say that id is not an active Studio client; run client_search again; do not reuse the old id.",
  ].join(" "),
  schema: z
    .object({
      client_id: z
        .string()
        .uuid()
        .optional()
        .describe("Client id from client_search. Omit for the trip's lead client."),
      on_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
        .optional()
        .describe(
          "Reference day for age_on_arrival when no trip dates yet (e.g. planned check-in).",
        ),
      check_in: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
        .optional()
        .describe(
          "Planned stay check-in for ages, birthday-during-stay, and important_dates.during_stay.",
        ),
      check_out: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
        .optional()
        .describe(
          "Planned stay check-out for birthday-during-stay and important_dates.during_stay.",
        ),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Reviewing the client profile…",
  run: (input, handlers) =>
    handlers.getClient({
      clientId: input.client_id,
      onDate: input.on_date ?? input.check_in,
      checkIn: input.check_in ?? input.on_date,
      checkOut: input.check_out,
    }),
});

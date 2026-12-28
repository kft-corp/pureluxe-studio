import { hotelMessages, mcpMessages } from "@pureluxe/shared";
import { z } from "zod";

import type { AgentChoice } from "../../tools";
import type { TripFacts } from "../../types";

import { defineDeskTool } from "./define-tool";
import { TEAM_AUDIENCE } from "./tool-policy";
import {
  datesFromTrip,
  partyFromTrip,
  stayMatchingDestination,
} from "./rate-search-gate";
import { uniqueLabels } from "./unique-labels";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

function stayDatesMiss(checkIn?: string, checkOut?: string): boolean {
  if (!checkOut) return false;
  return !(checkIn && checkIn < checkOut);
}

function hotelFindBudgetMiss(result: unknown): { error: string; code: string } | null {
  if (result === null || typeof result !== "object") return null;
  const row = result as { hotels?: unknown; note?: unknown };
  const hotels = Array.isArray(row.hotels) ? row.hotels : [];
  const note = typeof row.note === "string" ? row.note : "";
  if (hotels.length > 0 || !note) return null;
  if (note === hotelMessages.note.hotelFindNeedBudgetCurrency) {
    return { error: note, code: "mcp.budget_currency_required" };
  }
  if (note === hotelMessages.note.hotelFindNeedStayDates) {
    return { error: note, code: "mcp.budget_stay_dates_required" };
  }
  if (note === hotelMessages.note.hotelFindInvalidBudget) {
    return { error: note, code: "mcp.budget_invalid" };
  }
  return null;
}

function coercedPositive() {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }, z.number().positive().optional());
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

function coercedAges() {
  return z.preprocess((value) => {
    if (!Array.isArray(value)) return value;
    return value.map((age) => {
      if (typeof age === "string" && age.trim() !== "" && Number.isFinite(Number(age))) {
        return Number(age);
      }
      return age;
    });
  }, z.array(z.number().int().min(0).max(17)).max(20).optional());
}

const priceTier = z.enum(["Tier 1", "Tier 2", "Tier 3"]);
const MAX_HOTEL_CHOICES = 6;

type FoundHotelHit = {
  name?: string;
  destination?: string | null;
  contracted?: boolean;
  shoppable?: boolean;
  source?: string;
  sabre_hotel_code?: string | null;
};

function hotelFindPayload(result: unknown): {
  hotels: FoundHotelHit[];
  did_you_mean: string[];
  coverage_check: boolean;
} {
  if (!result || typeof result !== "object") {
    return { hotels: [], did_you_mean: [], coverage_check: false };
  }
  const row = result as {
    hotels?: unknown;
    did_you_mean?: unknown;
    coverage_check?: unknown;
  };
  const hotels = Array.isArray(row.hotels) ? (row.hotels as FoundHotelHit[]) : [];
  const didYouMean = Array.isArray(row.did_you_mean)
    ? row.did_you_mean.filter((name): name is string => typeof name === "string" && name.trim().length > 0)
    : [];
  return {
    hotels,
    did_you_mean: didYouMean,
    coverage_check: row.coverage_check === true,
  };
}

function tripDestination(trip: TripFacts | null, hotelDestination?: string | null): string | null {
  if (!trip) return hotelDestination?.trim() || null;
  const fromHotel = hotelDestination?.trim();
  if (fromHotel) return fromHotel;
  const fromStay = trip.stay?.city?.trim();
  if (fromStay) return fromStay;
  const fromList = trip.stays?.find((stay) => stay.city.trim())?.city.trim();
  return fromList || null;
}

function isShoppableFindHit(hotel: FoundHotelHit): boolean {
  if (hotel.shoppable === true) return true;
  if (hotel.contracted === true) return true;
  // Stage 6 — open-GDS rows with a Sabre code are shoppable by code.
  if (hotel.source === "open_gds" && hotel.sabre_hotel_code?.trim()) return true;
  return false;
}

/** Rates · hotel (or Did you mean) when trip has dates + party. Skip coverage / Preferred-only. */
function hotelFindChoices(result: unknown, trip: TripFacts | null): AgentChoice[] {
  const tripParty = partyFromTrip(trip);
  if (!tripParty) return [];
  const { hotels, did_you_mean: didYouMean, coverage_check } = hotelFindPayload(result);
  if (coverage_check) return [];
  // Rates chips: contracted PureLuxe + open_gds with sabre_hotel_code (Stage 6).
  const shoppable =
    didYouMean.length > 0
      ? []
      : hotels.filter(
          (hotel) => isShoppableFindHit(hotel) && Boolean(hotel.name?.trim()),
        );
  const names = uniqueLabels(
    didYouMean.length > 0
      ? didYouMean
      : shoppable
          .map((hotel) => hotel.name ?? "")
          .filter(Boolean),
  );
  if (names.length === 0) return [];

  const destination =
    tripDestination(trip, hotels[0]?.destination) ?? tripDestination(trip, null);
  if (!destination) return [];

  const tripDates = datesFromTrip(trip, destination);
  if (!tripDates) return [];

  // Prefer saved stay.rooms — never invent ceil(adults/2) on Rates chips.
  const matchedStay = stayMatchingDestination(trip, destination);
  const singleStay =
    trip?.stays?.length === 1
      ? trip.stays[0]
      : trip?.stay && !(trip.stays && trip.stays.length > 1)
        ? trip.stay
        : null;
  const stayRoomsRaw = matchedStay?.rooms ?? singleStay?.rooms ?? null;
  const rooms =
    stayRoomsRaw != null && Number.isInteger(stayRoomsRaw) && stayRoomsRaw >= 1
      ? stayRoomsRaw
      : null;
  if (rooms == null) return [];

  const codesFor = (hotelNames: string[]): Record<string, string> | undefined => {
    const codes: Record<string, string> = {};
    for (const name of hotelNames) {
      const hit = shoppable.find(
        (hotel) => hotel.name?.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      const code = hit?.sabre_hotel_code?.trim();
      if (code) codes[name] = code;
    }
    return Object.keys(codes).length > 0 ? codes : undefined;
  };

  const ratesArgs = (hotelNames: string[]) => {
    const sliced = hotelNames.slice(0, 5);
    const hotel_codes = codesFor(sliced);
    return {
      destination,
      hotels: sliced,
      check_in: tripDates.checkIn,
      check_out: tripDates.checkOut,
      rooms,
      adults: tripParty.adults,
      children: tripParty.children,
      ...(hotel_codes ? { hotel_codes } : {}),
    };
  };

  const buttons: AgentChoice[] = [];
  if (didYouMean.length === 0 && names.length > 1) {
    buttons.push({
      label: `Rates · all ${Math.min(names.length, 5)}`,
      action: "rates_search",
      args: ratesArgs(names),
    });
  }
  for (const name of names.slice(0, MAX_HOTEL_CHOICES)) {
    buttons.push({
      label: didYouMean.length > 0 ? `Did you mean · ${name}` : `Rates · ${name}`,
      action: "rates_search",
      args: ratesArgs([name]),
    });
  }
  return buttons.slice(0, MAX_HOTEL_CHOICES);
}

export const hotelGetTool = defineDeskTool({
  name: "hotel_get",
  description: [
    "Load the details held for a hotel by name, including a hotel that is not on this trip: address, times, stay rules, amenities, cancellation, payment, transfers, market limits, benefits, required charges, extras, offers, blackout dates, and a stored starting price when a price band is on file. Do not mention hotel minimum markup or commission floors to the advisor.",
    "Use for hotel rules, offers, charges or market/passport restrictions, or to compare hotels (one call per hotel, in the same turn). Pass the stay dates when known so only the contracts and offers for those dates come back. Pass destination when the city is known.",
    "When Market is set on the contract, surface it as a short heads-up in the reply.",
    "Do not use to list or suggest hotels (use hotel_find), for room rates (use rates_search / rates_get_snapshot) or for what a place is like (use place_get_notes). This tool does not return rooms.",
      "Pass sticky primary client_id when a client is selected so stay rules / markets / benefits can mention client fit (mobility, diet, require prefs, medication stay watch). If research is for some of the household, pass those travellers[].client_id values as traveller_ids. Never pass names. When a trip is open, fit follows trip travellers.",
    "A clear name returns one hotel. Several close names return did_you_mean and no stay facts. An empty list with no did_you_mean means no hotel with that name. Pass property_id from hotel_find when known so the exact hotel loads without a name search. entity_id is the Atlas hotel id when property_id is not known, including an Atlas hotel that is not linked for live pricing. If a name search has no city and the same name sits in more than one city, the tool asks for the city. If contracted is true, facts come from stored contract and Atlas notes only — do not mix live Sabre policies. If contracted is false and a Sabre code is stored, missing hotel content may be filled from Sabre. facts null does not mean times are missing; read check_in_time and check_out_time. If those times are empty, use the last rates_search hotel_facts times for that hotel. starting_price_note is a stored from-price, not a live quote. note says when stay rules are not on file, when the name is unclear, when the city is needed, when Atlas notes are on file without live pricing, or when the hotel is a live suggestion.",
  ].join(" "),
  schema: z
    .object({
      name: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .optional()
        .describe("Hotel name or part of it. Optional when property_id or entity_id is passed."),
      property_id: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Rate Layer hotel id from hotel_find. Loads that exact hotel."),
      entity_id: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Atlas hotel id. Used when property_id is not known."),
      destination: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .describe(
          "City or country when known, so Tokyo and Kyoto stays stay separate. A stay label such as Tokyo (arrival) is display only.",
        ),
      check_in: isoDate.optional().describe("Stay check-in, YYYY-MM-DD."),
      check_out: isoDate.optional().describe("Stay check-out, YYYY-MM-DD. Needs check_in."),
      client_id: z
        .string()
        .uuid()
        .optional()
        .describe(
          "Sticky client from client_get when no trip is open. Stay-rule fit for that client. Omit for general facts.",
        ),
      traveller_ids: z
        .array(z.string().uuid())
        .max(12)
        .optional()
        .describe(
          "Household client ids from client_get travellers[].client_id when research is for some of the family. Never pass names. The lead is included automatically. Omit when the whole household is travelling or a trip is open.",
        ),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Reviewing hotel details…",
  run: async (input, handlers) => {
    if (!input.name && !input.property_id && !input.entity_id) {
      return {
        error: hotelMessages.note.hotelGetNeedLookup,
        code: "mcp.hotel_lookup_required",
      };
    }
    if (stayDatesMiss(input.check_in, input.check_out)) {
      return { error: mcpMessages.error.datesInvalid, code: "mcp.dates_invalid" };
    }
    return handlers.getHotel({
      name: input.name,
      propertyId: input.property_id,
      entityId: input.entity_id,
      destination: input.destination,
      checkIn: input.check_in,
      checkOut: input.check_out,
      clientId: input.client_id,
      travellerIds: input.traveller_ids,
    });
  },
});

export const hotelFindTool = defineDeskTool({
  name: "hotel_find",
  description: [
    "Find hotels by name (fuzzy), destination, proposed tier (Tier 1 / Tier 2 / Tier 3), similar to another hotel, or a similar price band.",
    "Results: Rate Layer shoppable hotels first (shoppable true when a live code or contract can price now; contracted true only when a Rate Layer contract is on file); Atlas preferred/guide hotels fill when Rate Layer is thin or empty (source atlas); on explicit suggest when preferred is still thin, open_gds fill may add live names via Sabre Hotel Search (min Sabre rating 4; sabre_hotel_code set; content-only — no stay dates; real party, rooms, and dates are confirmed on rates_search). coverage_check skips open_gds.",
    "Use when the advisor names a hotel, asks for suggestions, wants others in the same tier, or says \"similar to X\". A saved stay is not required. Pass destination when known. London, UK searches London. If a trip is open with one stay city, destination may be omitted. If the trip has more than one stay city, pass the stay city. Pass adults, children, child_ages, and rooms when known. Pass sticky primary client_id when a client is selected. If research is for some of the household, pass those travellers[].client_id values as traveller_ids. Never pass names. When a trip is open, fit follows trip travellers. A named hotel missing from the database can still return as a live suggestion when the city is known. DEMO or CERT smoke hotels are not returned. When they name stay needs such as family friendly, spa, quiet, vegetarian, or wheelchair access, pass those needs in ask so ranking can match stored hotel notes. Omit ask when the ask is only a destination. When they give a budget, pass max_nightly or max_stay with budget_currency. Per night uses max_nightly. Per stay uses max_stay and needs check_in and check_out. Live from-prices shop in the hotel local currency, same as rates_search. Compare a budget only when the from-price currency matches. Do not convert. If the budget currency differs, still return hotels with from-prices. Pass check_in and check_out when known so live from-prices use those dates. Show starting_price_note when the tool returns it. From-price is optional. If dates or party are missing, from-prices use defaults and still shop Sabre. If no from-price comes back, still return the hotel shortlist.",
    "Coverage check (founder #16): after dates/stays are set, before asking hotel-in-mind / suggest — pass destination + coverage_check true (limit 1) for each stay city. Silent in the UI; preferred/contracted only (no live open-GDS fill). If hotels empty: follow the tool note — no preferred list yet; offer live suggestions OR a hotel name OR a paste quote (do not say no hotels exist at all; do not list names). If hotels returned but note says rates aren't shoppable / paste needed: ask for a paste quote early for that stay (multi-city incomplete quote) — do not wait until send; do not list names. If shoppable hotels returned: do NOT list hotel names; only ask in plain text whether they have a hotel in mind or want suggestions. List hotels only on explicit suggest/find (coverage_check false) — that path may add live options when preferred is thin; shoppable picks are ranked first.",
    "For \"similar\" / \"same tier\" / \"same price range\", pass similar_to or tier so results stay in that band — do not list cheaper out-of-tier hotels from general knowledge.",
    "Do not use for hotel rules or charges (hotel_get), place notes (place_get_notes), or room prices (rates tools).",
    "Returns hotels ranked behind the scenes with guide_rating and guide_score_factors (internal only — never show Rating, scores, or numbers in chat). Weighted by trip party, advisor ask, and client pref hints when Studio passes them. Also returns property_id when the hotel is in Rate Layer, starting_price, starting_currency, starting_price_note, and starting_price_source when a from-price is available, starting_price_basis for the stay and party used, tier, style tags, shoppable, contracted, sabre_status, source, badge (rates logic only — never stamp Contracted/Preferred in chat), area, partner, why, choose_if, and experiences. Contracted hotels use a stored contract from-price. Non-contracted hotels may use a live lowest nightly. starting_price_note is a from-price such as From 1100.20 USD per night. Show only that amount and currency. Do not print check_in or check_out from starting_price_basis. Do not list rooms from hotel_find. shoppable true means the hotel can be priced now. contracted true only when a Rate Layer contract is on file. When the name is unclear, did_you_mean lists close matches instead of guessing. Keep property_id for a later hotel_get. Do not show ids in chat. On a budget ask, from_price_unconfirmed names hotels left out because no matching-currency from-price was on file.",
    "Suggest / find hotels alone: call this tool only (no coverage_check) — do not call rates_search. Default limit 3. Reply shape (see trip/home prompt): talkable intro; each hotel as `1. **Name**` only (never Rating / guide_rating), then 1–2 spoken sentences weaving area/why/choose_if — not a nested Area/Why/Best-for form; why is how the hotel fits the client or named stay needs; choose_if is who the hotel generally suits from hotel data, and when it is null describe that hotel's general audience from general hotel knowledge; same shape for Rate Layer, Atlas, and open_gds rows (open_gds fills area/why from live hotel facts — weave those; never say you lack detail when they are set; never stamp Open/GDS in chat); optional Programme line from partner when useful. Experiences: on a plain suggest-hotels ask do NOT list ### Nearby for the stay; in **Pick** cite at most one grounded nearby cue from experiences when it helps choose the hotel. Add ### Nearby (max 2–3) only when the ask mentions food / restaurants / things to do / activities / kids experiences or prefs clearly need it. **Pick** also uses area plus up to 1–2 plain-language strengths — never a rating number. Banned in chat: Guide, Partner, Choose if, score/scores, Rating, matrix, tool, Rate Layer, Atlas, Open, GDS. Never dump factor keys or say \"family score\" / \"access score\" — translate to talkable English. Why A vs B / why one fits (only when asked): short 3–5 plain-strength compare from guide_score_factors only — never numbers. Never invent names or ratings. Never say tap Rates (founder #19). Empty after explicit suggest (nothing strong enough live): name a hotel or paste quote. Never say \"no hotels\" when this tool returned names. List preferred/contracted first; live open_gds after.",
    "Only when the same message also asks for prices, rates, cheapest, or \"suggest and get rates\" AND check-in, check-out, rooms, and adults are known: call rates_search next for the top 1–2 named picks (prefer Contracted / Open with sabre_hotel_code — pass hotel_codes when you have them, including contracted hotels). Preferred/guide-only with no code: still rates_search — Studio resolves live by destination + name when clear; if it returns preferred_no_rates, offer paste. If dates/party/rooms missing, ask once; do not invent rooms.",
  ].join(" "),
  schema: z
    .object({
      name: z.string().trim().min(2).max(120).optional().describe("Hotel name or part of it."),
      destination: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .describe(
          "Country, city or destination to search in. London, UK searches London. A one-city trip can fill this. Pass stays[].shop_city when the trip has more than one city. A stay label such as Tokyo (arrival) is display only.",
        ),
      tier: priceTier.optional().describe("Hotels-sheet tier to filter or suggest."),
      similar_to: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .optional()
        .describe("Find hotels like this one (same destination, tier and style)."),
      price_band_like: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .optional()
        .describe("Find hotels in a similar nightly price band to this one."),
      max_nightly: coercedPositive().describe("Upper nightly budget. Use when they asked per night."),
      min_nightly: coercedPositive().describe("Lower nightly budget. Use when they asked per night."),
      max_stay: coercedPositive().describe("Upper stay-total budget. Needs check_in and check_out."),
      min_stay: coercedPositive().describe("Lower stay-total budget. Needs check_in and check_out."),
      budget_currency: z
        .string()
        .trim()
        .length(3)
        .optional()
        .describe("Budget currency, for example JPY or USD. Required when a budget is passed."),
      limit: coercedInt(1, 10).describe("How many hotels to return (default 5 on the team connector)."),
      adults: coercedInt(1, 12).describe("Adults on this stay when known."),
      children: coercedInt(0, 8).describe("Children on this stay when known."),
      child_ages: coercedAges().describe(
        "Child ages when children are travelling. Do not invent ages.",
      ),
      rooms: coercedInt(1, 7).describe("Rooms on this stay when known. From-price uses this count."),
      coverage_check: coercedBoolean.describe(
        "True = silent preferred coverage only (founder #16; no live open-GDS). Do not list hotels; no Rates choices; no Finding hotels progress.",
      ),
      check_in: isoDate.optional().describe("Stay check-in, YYYY-MM-DD, when known before a trip exists."),
      check_out: isoDate.optional().describe("Stay check-out, YYYY-MM-DD. Needs check_in."),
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
          "Sticky client from client_get when no trip is open. Keep passing it until they switch or clear the client. Omit for a general shortlist. When trip_id is set, omit or match the trip lead.",
        ),
      ask: z
        .string()
        .trim()
        .min(2)
        .max(200)
        .optional()
        .describe(
          "Stay needs from this ask when no client is selected, or extra needs on top of the client pack. Examples: family friendly, spa, quiet, vegetarian, connecting rooms, wheelchair access. Omit when the ask is only a destination.",
        ),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: (input) => {
    if (input.coverage_check) return "";
    return input.similar_to || input.destination || input.tier
      ? "Finding hotels…"
      : "Looking up the hotel…";
  },
  choices: hotelFindChoices,
  run: async (input, handlers) => {
    if (stayDatesMiss(input.check_in, input.check_out)) {
      return { error: mcpMessages.error.datesInvalid, code: "mcp.dates_invalid" };
    }
    const coverage = input.coverage_check === true;
    const askBits = [
      input.ask,
      input.destination,
      input.name,
      input.similar_to,
      input.price_band_like,
    ]
      .filter(Boolean)
      .join(" ");
    const result = await handlers.findHotels({
      name: input.name,
      destination: input.destination,
      tier: input.tier,
      similarTo: input.similar_to,
      priceBandLike: input.price_band_like,
      maxNightly: input.max_nightly,
      minNightly: input.min_nightly,
      maxStay: input.max_stay,
      minStay: input.min_stay,
      budgetCurrency: input.budget_currency,
      limit: coverage ? 1 : input.limit,
      includeExperiences: !coverage,
      skipOpenGds: coverage,
      ask: askBits || undefined,
      adults: input.adults,
      children: input.children,
      childAges: input.child_ages,
      rooms: input.rooms,
      checkIn: input.check_in,
      checkOut: input.check_out,
      clientId: input.client_id,
      travellerIds: input.traveller_ids,
    });
    if (
      result &&
      typeof result === "object" &&
      !input.name &&
      !input.destination &&
      !input.tier &&
      !input.similar_to &&
      !input.price_band_like
    ) {
      const note =
        "note" in result && typeof result.note === "string" ? result.note : "";
      const hotels =
        "hotels" in result && Array.isArray(result.hotels) ? result.hotels : [];
      if (hotels.length === 0 && note === hotelMessages.note.hotelFindNeedLookup) {
        return {
          error: hotelMessages.note.hotelFindNeedLookup,
          code: "mcp.hotel_find_lookup_required",
        };
      }
    }
    const budgetMiss = hotelFindBudgetMiss(result);
    if (budgetMiss) return budgetMiss;
    if (coverage && result && typeof result === "object") {
      return { ...result, coverage_check: true };
    }
    return result;
  },
});

import { z } from "zod";

import type { RateCompareCard } from "../../tools";
import type { TripFacts } from "../../types";

import { defineAgentTool } from "./define-tool";
import { TEAM_AUDIENCE } from "./tool-policy";
import { resolveRateSearchDestination, resolveRateSearchInput } from "./rate-search-gate";
import { uniqueLabels } from "./unique-labels";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

function coercedInt(min: number, max: number) {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }, z.number().int().min(min).max(max).optional());
}

function coercedRequiredInt(min: number, max: number) {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }, z.number().int().min(min).max(max));
}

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

function asCompare(result: unknown): RateCompareCard | null {
  if (!result || typeof result !== "object") return null;
  const compare = (result as { compare?: unknown }).compare;
  if (!compare || typeof compare !== "object") return null;
  const hotels = (compare as RateCompareCard).hotels;
  return Array.isArray(hotels) ? (compare as RateCompareCard) : null;
}

/** Client already picked a room — do not show the shopping rate table. */
function clientChoseRoom(trip: TripFacts | null): boolean {
  if (!trip) return false;
  if (trip.rates.selected) return true;
  return trip.rates.candidates.some((rate) => rate.selected);
}

/** First pull or a real change — Studio streams the rate card. Same search again: skip. */
function shouldShowCompareCard(result: unknown): boolean {
  if (!result || typeof result !== "object") return true;
  return (result as { show_compare_card?: unknown }).show_compare_card !== false;
}

export const ratesGetSnapshotTool = defineAgentTool({
  name: "rates_get_snapshot",
  description: [
    "Read the last rate search on this trip: the rooms found with cost, inclusions, cancellation (including cancel-by date when present), payment/guarantee cards, commissionable flag, limited availability, nightly breakdown, rate type/product code, taxes/fees, room extras, hotel/room amenities, and property check-in/check-out times from that shop.",
    "Amenities: room amenities = in-room features — list under Amenities with names only (never say included/chargeable). Rate inclusions = Included: names only. Hotel amenities with ComplimentaryInd false = may be chargeable; other hotel amenities are on-property names only. Fees/tax are already in stay cost; room extras are priced add-ons. Property times come from GDS policies when present.",
    "CANCEL RULES: If notes say \"Free cancel until {date}\" or cancel by YYYY-MM-DD, answer with that date — never say you lack a cut-off. If notes say post-deadline fee was not returned by GDS, say free until that date and that the charge after cut-off must be confirmed with the hotel — do not invent a night charge.",
    "Use for follow-up questions about rooms, prices, what is included, cancellation dates, guarantee cards, commissionable vs not, amenities, check-in/check-out times, fees/charges, extras (crib/rollaway), nightly price split, offers or which room suits the client. Prefer this over hotel_get for facts from the live GDS rate just shown.",
    "When the client already chose a room (trip facts show selected / status booking) and the advisor wants today's live price: prefer rates_price_check (not this tool).",
    "Do not use for hotels never searched (use rates_search or hotel_get).",
    "Returns status found while the draft shop is still open (working session for follow-up and add-to-quote), including offers[] with rate_ref for quote_add_options. Returns status expired with a message when the last shop closed (aged out or stay/party changed): relay that soft prompt in plain advisor language (rates no longer current / stale — never mention hours or TTL) and offer to rates_search again — do not invent cancel/payment/price from memory. Quote send still needs a fresher shop (re-search before send if Studio says rates aren't fresh enough). Returns status none when there was no recent search: tell the advisor to search rates first. Cost is the advisor's net, never the sell. Call these the current rates when you speak to the advisor. Never suggest a hotel minimum markup.",
  ].join(" "),
  schema: z.object({}).strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Reviewing current rates…",
  run: (_input, handlers) => handlers.getRateSnapshot(),
});

export const ratesPriceCheckTool = defineAgentTool({
  name: "rates_price_check",
  description: [
    "Last-look price check for one chosen live GDS rate after rates_search, and later quote recheck.",
    "Live GDS (Public / Special): calls the live price check and compares cost on file vs today.",
    "Contracted: availability-only check. Cost stays cost_on_file. Do not take meal, cancel, tax, payment, benefits, or stay total from Sabre.",
    "Pasted quote: returns skipped — advise confirming with the supplier if the quote is old.",
    "Pass rate_ref from the shown rates_search row. Pass trip when a trip is open. If rate_ref is missing, pass hotel + room + rate_plan_name. Research: pass rate_ref from that shop. If rate_ref is gone, omit trip and pass destination, hotel, room, rate_plan_name, dates, rooms, and adults.",
    "Unknown or expired rate_ref: say that rate is not on the current shop. Search rates again, then price-check with the new rate_ref. Do not invent a price.",
    "Do NOT use rates_search for a pure today's-price ask on an already-chosen room — this tool is the source of truth.",
    "Reply in short prose from the note field. If status is changed, tell them to tap Use today's cost (or update cost). If requires_reshop / rate gone: tell them to search rates again for that hotel. Never invent prices. Never mention supplier brand names.",
  ].join(" "),
  schema: z
    .object({
      hotel: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .optional()
        .describe("Hotel name when the advisor named one."),
      room: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe("Room name when the advisor named one."),
      line_item_id: z
        .string()
        .uuid()
        .optional()
        .describe("Exact options-quote room id when known from trip facts."),
      rate_ref: z
        .string()
        .uuid()
        .optional()
        .describe("rate_ref from the shown rates_search row or a saved client option. Checks that one row. Does not rematch by hotel or room name."),
      rate_plan_name: z
        .string()
        .trim()
        .min(1)
        .max(160)
        .optional()
        .describe("Rate plan name from rates_search when checking a named plan."),
      destination: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .describe(
          "Stay city. Required for a research price check with no trip. A stay label such as Tokyo (arrival) is display only.",
        ),
      check_in: z.string().trim().optional().describe("YYYY-MM-DD. Required for a research price check."),
      check_out: z.string().trim().optional().describe("YYYY-MM-DD. Required for a research price check."),
      rooms: z.number().int().min(1).max(10).optional(),
      adults: z.number().int().min(1).max(20).optional(),
      children: z.number().int().min(0).max(20).optional(),
      child_ages: z.array(z.number().int().min(0).max(17)).optional(),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .optional(),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: (input) =>
    input.hotel ? `Checking today's price at ${input.hotel}…` : "Checking today's hotel price…",
  run: (input, handlers) =>
    handlers.priceCheckRate({
      hotel: input.hotel,
      room: input.room,
      lineItemId: input.line_item_id,
      rateRef: input.rate_ref,
      ratePlanName: input.rate_plan_name,
      destination: input.destination,
      checkIn: input.check_in,
      checkOut: input.check_out,
      rooms: input.rooms,
      adults: input.adults,
      children: input.children,
      childAges: input.child_ages,
      currency: input.currency ? input.currency.trim().toUpperCase() : undefined,
    }),
});

export const ratesSearchTool = defineAgentTool({
  name: "rates_search",
  description: [
    "Search rates for one or more hotels in a destination for given dates and party. A saved stay hotel is NOT required — never ask the advisor to save a stay or confirm before searching.",
    "HARD GATE: only call when check-in, check-out, rooms, and adult count are known from the trip facts or this message. Pass destination when known. If a trip is open with one stay city, destination may be omitted. If the trip has more than one stay city, pass the stay shop city. A stay label such as Tokyo (arrival) is display only. Prefer the stay that matches destination (multi-city: Maldives hotels → Maldives stay dates, not the full trip window); else pass check_in/check_out from that stay or the advisor message; party from travellers. If any of those are missing, do NOT call this tool and do NOT invent dates, party, or rooms — ask once in plain text. Child count may be 0. If children are travelling, ask each child's age once when missing, then pass child_ages. Do not invent ages. Do not shop a family as adults. Stay total is for the requested rooms. If the call returns reversed dates, a stay past the 365-day shop window, a stay of 365 nights or more, or 7 or more rooms, say that real date or limit reason. Do not call it sold out.",
    "ROOMS: required before every rates_search when stay.rooms is unset — ask once and suggest (e.g. family of four: \"1 or 2 for Tokyo? Families often need 2 for live rates\"). If a trip is open, then trip_set_stays with rooms and pass rooms here. If no trip is open, pass rooms on this call only — do not create a trip or call trip_set_stays just to shop. Never invent or default a room count. Prefer stay.rooms from trip facts when set. Rooms are optional at trip create.",
    "MULTI-ROOM SPLITS: when rooms > 1 and the party divides evenly, call this tool — Studio applies a matching split. When it does not (e.g. 3A+1C in 2 rooms), ask who sleeps in each room, then pass room_occupancies (matching or mixed both OK) — Studio prices mixed layouts as separate rooms and combines totals. Never invent a split. Each room ≥1 adult.",
    "Use when the advisor names hotels for prices, asks for rates / cheapest / compare costs, or says \"need rates\" / \"suggest and get rates\". Pass hotels in one call (max 5); they run in parallel. Never ask \"Search rates?\". Pass sticky primary client_id when a client is selected and no trip is open. If research is for some of the household, pass those travellers[].client_id values as traveller_ids. Never pass names. rooms, adults, children, and child_ages stay the shop occupancy. When a trip is open, fit follows trip travellers; omit traveller_ids.",
    "Do not use after hotel_find when the advisor only asked to suggest or find hotels — wait until they ask for rates in plain text.",
    "When suggest-and-rates in one message: rates_search the top 1–2 named picks (prefer contracted / open with sabre_hotel_code). Preferred/guide-only with no code: still call rates_search — Studio resolves a live hotel by destination + name when clear; if preferred_no_rates, offer paste + alts.",
    "Named hotel not in PureLuxe, or Preferred without a mapped code: still call rates_search with destination + hotel name — Studio resolves a live hotel code when the match is clear, then shops. If status is several_matches: ask which exact name (never guess). If not_in_pureluxe / unmapped / preferred_no_rates after search: paste or suggest a hotel you can price. Prefer passing property_ids and hotel_codes from hotel_find open rows when you already have them.",
    "When the client already chose a room and the advisor only wants today's price: use rates_price_check instead of this tool. Do not re-open a shopping rates table for a pure price recheck.",
    "When the advisor also wants the hotel on the trip itinerary, call trip_set_stays in the same turn, then this. Pricing alone does not need trip_set_stays.",
    "Do not use for place questions (place_get_notes) or to list hotels without prices (hotel_find).",
    "Returns one entry per hotel: ok | no_rates | not_in_pureluxe | several_matches | offline | timeout, with note, alternatives, and empty_reason when not ok. Cost is advisor-only. Never echo status codes, supplier brands, mapping, hotel codes, GDS, Rate Layer, or Atlas in the reply.",
    "When status is no_rates / timeout / not_in_pureluxe / several_matches: speak like a senior travel advisor — relay the hotel note in plain English. Honour empty_reason: preferred_no_rates → live resolve failed / rates not loaded — offer paste quote + shoppable alternatives from the note (never say sold out; never invent prices). contract_season → contracted rates do not cover these dates or this stay length; this is a season or data gap, not sold out. If contract_miss is present, read kind, stay_nights, min_nights when present, live_rates, and nearby_dates. Do not paste contract_miss JSON. kind dates: dates outside the contracted season. kind nights: stay_nights vs min_nights. If nearby_dates is present, offer those contracted windows only (trip stay dates stay unchanged until the advisor asks). live_rates shown: show those live rows. live_rates none: do not invent a live price. live_rates skipped: confirm availability with the hotel. If contract_miss is absent, brief the hotel note. several_matches → ask which exact name. no_inventory → if nearby_dates is present, offer those verified windows only (trip stay dates stay unchanged until the advisor asks); if empty, other hotels / paste — never invent nearby availability. restricted → different dates / other hotels / paste; timeout / auth / unavailable → try again shortly or paste (do not pretend sold out); occupancy → 2 rooms / larger room / paste; unmapped / bad_hotel → paste quote or another hotel you can price; negotiated_empty → special rates missing, public may still show. Always name the hotel. Never invent prices or seasons. Never change trip stay dates unless the advisor confirms. Never say Sabre, GDS, mapped, unmapped, hotel code, Preferred badge, or ops.",
    "Do not use when the advisor only changes markup or sell — that is quote_add_options / quote_set_client_price (no new search, no rate table). Never say you refreshed rates for a markup change.",
    "After this tool (shopping only): Studio shows the room-rate table under the reply — it already has room, offer/promo line, meal, cost, cancel (often \"Free until {date}\"), payment, and hotel notes. If show_compare_card is false (same dates/party and hotels already covered): do not say \"see the table below\" or that you refreshed rates; reply in 1–2 short lines. The table shows cost only — no sell or Set markup in the UI. When the table is shown (show_compare_card true): HARD RULE — chat is only 1–2 short talkable lines (which room/offer to prefer + ask markup % or sell to add now in this short window). End by inviting them to ask for any room or the full cancel / payment detail if they need more than the table. Do NOT restate hotel, dates, party, nights, prices, cost/night, stay cost, meal plans, cancellation, payment, deposit, inclusions, hotel stars/amenities, or \"Search: …\" — the table has them. Never open with process talk (\"I asked…\", \"the search ran…\"). Later cancel-date / payment-card / commission questions: call rates_get_snapshot — if a cancel-by date is in the notes or table, state it; never claim it is missing when \"until\" or cancel_deadline is present. If post-deadline fee was not returned by GDS, say so and advise confirming with the hotel. If returned nights/dates do not match the stay you meant (e.g. full trip vs one city stay): one \"> **Heads-up:** …\" then stop short — do not mark up or treat as the correct stay quote. Else Heads-up only for cancel/market risk or location mismatch. Package rates → package sheet + extra-night; sell after markup is package + extras for the stay. Nightly costs live in the table only. Never paste a markdown table of rooms or prices. Advisors add rooms via chat with quote_add_options — never tell them to tap Add or any rate-row control (founder #19). Prefer rates_get_snapshot for follow-ups that do not need a fresh search.",
    "When comparing hotels on fit (which hotel is better), use the fixed hotel-compare markdown table (Entry room, Pool upgrade, Water / overwater, Meal plans, Transfers & taxes, Free cancel until, Applied markup; optional Location / Family). That compare table is separate from the room-rate UI table. Pass child_ages when the advisor stated ages.",
  ].join(" "),
  schema: z
    .object({
      destination: z
        .preprocess(
          (value) =>
            typeof value === "string" && value.trim() === "" ? undefined : value,
          z.string().trim().min(2).max(80).optional(),
        )
        .describe(
          "City to shop. London, UK searches London. A one-city trip can fill this. Pass stays[].shop_city when the trip has more than one city. A stay label such as Tokyo (arrival) is display only.",
        ),
      hotels: z
        .array(z.string().trim().min(2).max(120))
        .min(1)
        .max(5)
        .describe("Hotel names to search, in the order the advisor named them."),
      check_in: isoDate
        .optional()
        .describe("YYYY-MM-DD from trip facts or the advisor message — never invent."),
      check_out: isoDate
        .optional()
        .describe("YYYY-MM-DD from trip facts or the advisor message — never invent."),
      rooms: coercedInt(1, 10).describe(
        "Rooms from advisor or stay.rooms. Required when unset — never invent or default. If a trip is open, after they answer pass this and trip_set_stays. If no trip is open, pass rooms on this call only.",
      ),
      adults: coercedInt(1, 20).describe(
        "Adult count from trip travellers or the advisor message — never invent.",
      ),
      children: coercedInt(0, 20).describe("Child/infant count; 0 when none."),
      child_ages: coercedAges().describe(
        "Stated child ages when known; preferred over passport DOBs.",
      ),
      room_occupancies: z
        .array(
          z
            .object({
              adults: coercedRequiredInt(1, 20),
              children: coercedInt(0, 20),
              child_ages: coercedAges(),
            })
            .strict(),
        )
        .min(2)
        .max(10)
        .optional()
        .describe(
          "One entry per room after the advisor confirms who sleeps where. Required when rooms > 1 and the party does not divide evenly (or when ages per room are stated). Matching or mixed adult/child counts are OK — Studio dual-shops mixed layouts. child_ages may differ per room. Do not invent.",
        ),
      hotel_codes: z
        .record(z.string().trim().min(1).max(120), z.string().trim().min(1).max(32))
        .optional()
        .describe(
          "Long Sabre HotelCode values keyed by hotel name from hotel_find sabre_hotel_code, including contracted hotels and live suggestions. Pass every returned code so the shop can use the saved mapping.",
        ),
      property_ids: z
        .record(z.string().trim().min(1).max(120), z.string().uuid())
        .optional()
        .describe(
          "Rate Layer property_id values keyed by hotel name from hotel_find. Pass every returned property_id so the shop uses that hotel record and does not rematch by name.",
        ),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/, "Use a 3-letter ISO currency code (e.g. GBP, JPY, USD, EUR).")
        .optional()
        .describe(
          "Optional 3-letter ISO currency override (e.g. GBP, JPY, USD, EUR). Omit to use the hotel's native currency automatically.",
        ),
      rate_programs: z
        .array(z.string().trim().min(1).max(80))
        .max(20)
        .optional()
        .describe(
          "Optional partner/programme names to filter negotiated rates. Display labels and old-connector keys both work (e.g. [\"Four Seasons\", \"four_seasons\", \"Hyatt Prive\", \"hyatt\", \"Hilton for Luxury\", \"Serandipians\"]). Omit to include all active programmes.",
        ),
      include_negotiated: z
        .boolean()
        .optional()
        .describe(
          "Include partner/negotiated programme rates alongside public rates (default true). Set false for public rates only.",
        ),
      compare_gds: z
        .boolean()
        .optional()
        .describe(
          "Set true only when the advisor asks to compare live rates on a contracted hotel. Default false. Never set this for Waldorf Astoria Maldives.",
        ),
      compact: z
        .boolean()
        .optional()
        .describe(
          "MCP ignores this and returns every room and every plan, like old get_hotel_details. Studio may still compact.",
        ),
      refundable_only: z
        .boolean()
        .optional()
        .describe(
          "MCP ignores this and returns refundable and non-refundable plans. The host filters refundable rows after the shop.",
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
          "Sticky client from client_get when no trip is open. Keep until they switch or clear the client. Room fit for that client; shop is not saved for quoting. Omit for a general shop.",
        ),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: (input) =>
    input.hotels.length > 1 ? "Searching rates for several hotels…" : "Searching rates…",
  rateCompare: (result, trip) =>
    clientChoseRoom(trip) || !shouldShowCompareCard(result) ? null : asCompare(result),
  choices: (result) => {
    const compare = asCompare(result);
    if (!compare) return [];
    const buttons: Array<{ label: string; action: string; args: Record<string, unknown> }> = [];
    const ratesArgs = (hotels: string[]) => ({
      destination: compare.destination,
      hotels,
      check_in: compare.check_in,
      check_out: compare.check_out,
      rooms: compare.rooms,
      adults: compare.adults,
      children: compare.children,
    });
    // Missed hotels only — room Adds are via chat (quote_add_options), not chips on the rate table.
    const altNames = uniqueLabels(
      compare.hotels.flatMap((hotel) =>
        hotel.status === "ok" ? [] : hotel.alternatives.slice(0, 3),
      ),
    );
    for (const alt of altNames) {
      buttons.push({
        label: `Rates · ${alt}`,
        action: "rates_search",
        args: ratesArgs([alt]),
      });
    }
    // Verified nearby windows after sold-out — search those dates only (does not change trip stays).
    for (const hotel of compare.hotels) {
      if (hotel.status === "ok" && !(hotel.nearby_dates && hotel.nearby_dates.length > 0)) {
        continue;
      }
      if (hotel.status !== "ok" && hotel.status !== "no_rates") continue;
      for (const nearby of hotel.nearby_dates?.slice(0, 2) ?? []) {
        buttons.push({
          label: `Rates · ${hotel.hotel} · ${nearby.check_in}`,
          action: "rates_search",
          args: {
            ...ratesArgs([hotel.hotel]),
            check_in: nearby.check_in,
            check_out: nearby.check_out,
          },
        });
      }
    }
    return buttons.slice(0, 8);
  },
  run: async (input, handlers, _call, trip) => {
    const place = resolveRateSearchDestination(
      typeof input.destination === "string" ? input.destination : undefined,
      trip ?? null,
    );
    if ("error" in place) {
      return { error: place.error, missing: place.missing, code: place.code };
    }
    const resolved = resolveRateSearchInput(
      {
        check_in: input.check_in ?? "",
        check_out: input.check_out ?? "",
        rooms: input.rooms,
        adults: input.adults ?? 0,
        children: input.children,
        destination: place.destination,
        room_occupancies: input.room_occupancies?.map((row) => ({
          adults: row.adults,
          children: row.children,
          childAges: row.child_ages,
        })),
      },
      trip ?? null,
    );
    if ("error" in resolved) {
      return { error: resolved.error, missing: resolved.missing, code: resolved.code };
    }
    const hotelCodes =
      input.hotel_codes && Object.keys(input.hotel_codes).length > 0
        ? Object.fromEntries(
            Object.entries(input.hotel_codes)
              .map(([name, code]) => [name.trim(), code.trim()] as const)
              .filter(([name, code]) => name.length > 0 && code.length > 0),
          )
        : undefined;
    const propertyIds =
      input.property_ids && Object.keys(input.property_ids).length > 0
        ? Object.fromEntries(
            Object.entries(input.property_ids)
              .map(([name, id]) => [name.trim(), id.trim()] as const)
              .filter(([name, id]) => name.length > 0 && id.length > 0),
          )
        : undefined;
    const roomOccupancies =
      input.room_occupancies?.map((row) => ({
        adults: row.adults,
        children: row.children,
        childAges: row.child_ages,
      })) ?? resolved.roomOccupancies;

    return handlers.searchRates({
      destination: place.destination,
      hotels: input.hotels,
      checkIn: resolved.checkIn,
      checkOut: resolved.checkOut,
      rooms: resolved.rooms,
      adults: resolved.adults,
      children: resolved.children,
      infants: resolved.infants,
      childAges: input.child_ages,
      roomOccupancies,
      hotelCodes:
        hotelCodes && Object.keys(hotelCodes).length > 0 ? hotelCodes : undefined,
      propertyIds:
        propertyIds && Object.keys(propertyIds).length > 0 ? propertyIds : undefined,
      currency: input.currency ? input.currency.trim().toUpperCase() : undefined,
      ratePrograms:
        input.rate_programs && input.rate_programs.length > 0
          ? input.rate_programs
          : undefined,
      includeNegotiated: input.include_negotiated,
      compareGds: input.compare_gds,
      compact: input.compact,
      refundableOnly: input.refundable_only,
      clientId: input.client_id,
      travellerIds: input.traveller_ids,
    });
  },
});

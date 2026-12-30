import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  tickets: [] as Array<Record<string, any>>,
  searches: [] as Array<{ event: Record<string, any>; results: Array<Record<string, any>> }>,
}));
const priceCheck = vi.hoisted(() => vi.fn());

vi.mock("@pureluxe/rates", async (original) => ({
  ...(await original<typeof import("@pureluxe/rates")>()),
  priceCheckSabreRate: priceCheck,
}));

// In-memory rate tables. Values go through JSON, as they do on the way to Postgres.
vi.mock("@pureluxe/db", async (original) => {
  const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const allResults = () => store.searches.flatMap((search) => search.results);
  const addResult = (eventId: string, row: Record<string, any>) => ({
    ...json(row),
    id: crypto.randomUUID(),
    search_event_id: eventId,
  });
  return {
    ...(await original<typeof import("@pureluxe/db")>()),
    listPropertiesWithoutLiveRates: async () => [],
    insertRatePriceChecks: vi.fn(async (rows: Array<Record<string, any>>) => {
      const saved = rows.map((row) => ({
        ...json(row),
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      }));
      store.tickets.push(...saved);
      return saved;
    }),
    updateRatePriceCheck: vi.fn(async (id: string, patch: any) => {
      Object.assign(store.tickets.find((row) => row.id === id)!, json(patch));
    }),
    findTripById: vi.fn(async (id: string) => ({
      id, relationship_owner_id: MEMBER, is_demo: false, archived_at: null, status: "building",
    })),
    findRatePriceCheckById: vi.fn(
      async (id: string) => store.tickets.find((row) => row.id === id) ?? null,
    ),
    listTripLegs: vi.fn(async () => []),
    listOpenRateSearchesForTrip: vi.fn(async () => store.searches),
    insertRateSearch: vi.fn(async (input: any) => {
      const event = { ...json(input.event), id: crypto.randomUUID(), created_at: new Date().toISOString() };
      const search = { event, results: input.results.map((row: any) => addResult(event.id, row)) };
      store.searches.push(search);
      return search;
    }),
    insertRateSearchResult: vi.fn(async (eventId: string, row: any) => {
      const saved = addResult(eventId, row);
      store.searches.find((search) => search.event.id === eventId)!.results.push(saved);
      return saved;
    }),
    updateRateSearchResult: vi.fn(async (id: string, patch: any) => {
      Object.assign(allResults().find((row) => row.id === id)!, json(patch));
    }),
    refreshRateSearchEventWindow: vi.fn(async () => {}),
    findRateSearchResultById: vi.fn(
      async (id: string) => allResults().find((row) => row.id === id) ?? null,
    ),
    findRateSearchByEventId: vi.fn(
      async (id: string) => store.searches.find((search) => search.event.id === id) ?? null,
    ),
  };
});

import {
  loadRatePriceCheckTicket,
  recheckRatePriceCheckTicket,
  resolveQuoteRateByRef,
  saveRatePriceCheckTickets,
  teamRateOptionFromNormalized,
  type HotelRateSearchOutcome,
} from "@pureluxe/domain";
import { mapHotelDetailsToQuotes, normalizeRate } from "@pureluxe/rates";

const TRIP = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const CHECK_IN = "2027-01-10";
const CHECK_OUT = "2027-01-15";

const stay = (patch: Record<string, unknown> = {}) => ({
  leg_id: "leg-1",
  city: "Tokyo",
  check_in: CHECK_IN,
  check_out: CHECK_OUT,
  property_id: null,
  property_name: null,
  destination_profile_id: null,
  adults: 2,
  children: 0,
  rooms: 1,
  ...patch,
});

/** Shaped like the 29 Dec 2026 failures: one room type, several plans, a richer name in the text. */
const ROOM = {
  RoomType: "Deluxe Room",
  RoomDescription: {
    Name: "Deluxe Room",
    Text: ["DELUXE PREMIER ROOM - 1 KING BED", "USD 100 HOTEL CREDIT INCLUSIVE OF TAX"],
  },
};

function plan(patch: Record<string, unknown> = {}) {
  return {
    RatePlanName: "FLEXIBLE RATE",
    ProductCode: "A1KRAC",
    RateKey: "key-flex",
    SomethingStudioNeverReads: "kept",
    ConvertedRateInfo: { AmountAfterTax: 5000, CurrencyCode: "USD" },
    ...patch,
  };
}

function shop(hotel: string, plans: Array<Record<string, unknown>>): HotelRateSearchOutcome {
  const quotes = mapHotelDetailsToQuotes({
    source: "gds_public",
    propertyId: null,
    hotelCode: "100",
    checkIn: CHECK_IN,
    checkOut: CHECK_OUT,
    currency: "USD",
    rooms: 1,
    response: {
      GetHotelDetailsRS: {
        HotelDetailsInfo: {
          HotelInfo: { HotelName: hotel, HotelCode: "100" },
          HotelRateInfo: { Rooms: { Room: [{ ...ROOM, RatePlans: { RatePlan: plans } }] } },
        },
      },
    },
  } as never);
  return {
    hotel,
    status: "ok",
    property_id: null,
    options: quotes.map((quote) => normalizeRate(quote)),
    result_ids: [],
    min_markup_percent: null,
    note: null,
    alternatives: [],
  };
}

async function search(
  hotels: HotelRateSearchOutcome[],
  patch: Record<string, unknown> = {},
): Promise<string[][]> {
  return saveRatePriceCheckTickets({
    memberId: MEMBER,
    tripId: TRIP,
    destination: "Tokyo",
    checkIn: CHECK_IN,
    checkOut: CHECK_OUT,
    adults: 2,
    children: 0,
    rooms: 1,
    childAges: [],
    hotels,
    ...patch,
  });
}

async function add(rateRef: string, stays = [stay()], namedStay: ReturnType<typeof stay> | null = null) {
  const ticket = await loadRatePriceCheckTicket(rateRef);
  return resolveQuoteRateByRef({
    ticket: ticket!,
    tripId: TRIP,
    actor: { memberId: MEMBER },
    stays,
    namedStay,
  });
}

/** Sabre confirms the key at `cost`, wording the plan differently than the search did. */
function sabreConfirms(cost: number) {
  priceCheck.mockResolvedValue({
    status: "ok",
    check: {
      ok: true,
      priceChanged: false,
      currency: "USD",
      costInternal: cost,
      confirmed: {
        rate_plan_name: "FLEXIBLE RATE - BEST AVAILABLE",
        meals_included: null,
        meal_plan_description: null,
        inclusions: [],
        nightly_rates: [],
        rate_notes: [],
        room_description: null,
        rate_plan_description: null,
        refundable: true,
      },
    },
  });
}

beforeEach(() => {
  store.tickets.length = 0;
  store.searches.length = 0;
  priceCheck.mockReset();
  sabreConfirms(5000);
});

const TWO_PLANS = [
  plan(),
  plan({
    RatePlanName: "ADVANCE PURCHASE",
    ProductCode: "A1KADV",
    RateKey: "key-adv",
    ConvertedRateInfo: { AmountAfterTax: 4200, CurrencyCode: "USD" },
  }),
];

describe("rates_search saves each rate once, unchanged", () => {
  it("keeps the supplier row exactly as sent, and out of every other payload", async () => {
    const outcome = shop("Mandarin Oriental Tokyo", TWO_PLANS);
    expect(outcome.options).toHaveLength(2);
    await search([outcome]);

    const saved = store.tickets.map((row) => row.supplier_rate);
    for (const row of TWO_PLANS) expect(saved).toContainEqual({ room: ROOM, plan: row });
    expect(JSON.stringify(outcome)).not.toContain("SomethingStudioNeverReads");
    expect(JSON.stringify(store.tickets[0]!.rate_option)).not.toContain("SomethingStudioNeverReads");
  });

  it("sends Claude all of the supplier's room text, not just the first part", () => {
    const [option] = shop("Mandarin Oriental Tokyo", [plan()]).options;
    expect(teamRateOptionFromNormalized(option!, null).room_description).toContain(
      "USD 100 HOTEL CREDIT INCLUSIVE OF TAX",
    );
  });
});

describe("quote_add_options by rate_ref", () => {
  it("adds the chosen plan although the shown name differs and two plans share a room", async () => {
    const outcome = shop("Mandarin Oriental Tokyo", TWO_PLANS);
    const shown = teamRateOptionFromNormalized(outcome.options[0]!, null);
    expect(shown.room_name).toBe("Deluxe Premier Room");
    expect(outcome.options[0]!.room_name).toBe("Deluxe Room");

    const [refs] = await search([outcome]);
    const picked = outcome.options.findIndex((row) => row.raw.rate_key === "key-adv");
    sabreConfirms(4200);
    const added = await add(refs![picked]!);

    expect(priceCheck).toHaveBeenCalledTimes(1);
    expect(priceCheck.mock.calls[0]![0].rateKey).toBe("key-adv");
    expect(added.rateOption.cost_internal).toBe(4200);
    expect(added.rateOption.raw.rate_plan_name).toBe("ADVANCE PURCHASE");
    expect(added.legId).toBe("leg-1");
  });

  it("keeps two plans of one room as two quote rows, and re-adding updates the row", async () => {
    const outcome = shop("Mandarin Oriental Tokyo", TWO_PLANS);
    const [refs] = await search([outcome]);
    const first = await add(refs![0]!);
    const second = await add(refs![1]!);
    expect(second.resultId).not.toBe(first.resultId);

    const [again] = await search([shop("Mandarin Oriental Tokyo", TWO_PLANS)]);
    expect((await add(again![0]!)).resultId).toBe(first.resultId);
  });

  it("still adds a hotel after a later search for another hotel on the same stay", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", TWO_PLANS)]);
    await search([shop("Palace Hotel Tokyo", [plan()])]);
    expect((await add(refs![0]!)).rateOption.property_name).toBe("Mandarin Oriental Tokyo");
  });

  it("uses the live cost and reports the searched one when the price moved", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", [plan()])]);
    sabreConfirms(5250);
    const added = await add(refs![0]!);
    expect(added.rateOption.cost_internal).toBe(5250);
    expect(added.searchedCost).toBe(5000);
  });

  it("adds a contracted rate as saved, without a live check", async () => {
    const outcome = shop("Kanuhura", [plan()]);
    outcome.options = [
      normalizeRate({
        property_name: "Kanuhura",
        room_name: "Beach Villa",
        check_in: CHECK_IN,
        check_out: CHECK_OUT,
        currency: "USD",
        cost_internal: 9000,
        rate_source_code: "offline_contracted",
        raw: { contract_id: "c1" },
      }),
    ];
    const [refs] = await search([outcome]);
    const added = await add(refs![0]!);
    expect(added.rateOption.cost_internal).toBe(9000);
    expect(added.searchedCost).toBeUndefined();
    expect(priceCheck).not.toHaveBeenCalled();
  });

  it("asks for a new search when Sabre withdrew the rate, and never swaps in another", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", TWO_PLANS)]);
    priceCheck.mockResolvedValue({
      status: "unavailable",
      message: "gone",
      reason: "rate_gone",
      requiresReshop: true,
    });
    await expect(add(refs![0]!)).rejects.toMatchObject({ code: "rates.price_check_plan_missing" });
    expect(store.searches).toHaveLength(0);
  });

  it("puts the room on the stay with its dates when a city repeats", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", [plan()])]);
    const arrival = stay({ leg_id: "leg-0", check_in: "2027-01-05", check_out: "2027-01-08" });
    expect((await add(refs![0]!, [arrival, stay()])).legId).toBe("leg-1");
    await expect(add(refs![0]!, [arrival, stay()], arrival)).rejects.toMatchObject({
      code: "trips.quote_stay_mismatch",
    });
  });

  it("refuses a rate priced for other guests, another trip, another advisor, or an old search", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", [plan()])]);
    const ref = refs![0]!;
    await expect(add(ref, [stay({ rooms: 2 })])).rejects.toMatchObject({
      code: "trips.quote_party_mismatch",
    });
    const row = store.tickets[0]!;
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ trip_id: "33333333-3333-4333-8333-333333333333" }, "trips.unknown_rate_ref"],
      [{ requested_by_id: "33333333-3333-4333-8333-333333333333" }, "trips.unknown_rate_ref"],
      [{ trip_id: null }, "trips.research_rate_ref"],
      [{ created_at: new Date(Date.now() - 7 * 3600_000).toISOString() }, "trips.shop_expired"],
      [{ rate_option: null }, "trips.shop_expired"],
    ];
    const original = { ...row };
    for (const [patch, code] of cases) {
      Object.assign(row, original, patch);
      await expect(add(ref)).rejects.toMatchObject({ code });
    }
  });
});

describe("rates_price_check by rate_ref", () => {
  const check = async (ref: string) =>
    recheckRatePriceCheckTicket({
      ticket: (await loadRatePriceCheckTicket(ref))!,
      actor: { memberId: MEMBER },
      tripId: TRIP,
    });

  it("still checks a hotel after a later search for another hotel on the same dates", async () => {
    const [first] = await search([shop("Mandarin Oriental Tokyo", TWO_PLANS)]);
    await search([shop("Palace Hotel Tokyo", [plan()])]);
    expect(await check(first![0]!)).toMatchObject({ hotel: "Mandarin Oriental Tokyo", cost_today: 5000 });
  });

  it("still checks a quoted rate days later", async () => {
    const [refs] = await search([shop("Mandarin Oriental Tokyo", [plan()])]);
    const old = new Date(Date.now() - 3 * 86_400_000).toISOString();
    Object.assign(store.tickets[0]!, { created_at: old, expires_at: old });
    expect(await check(refs![0]!)).toMatchObject({ cost_today: 5000 });
  });
});

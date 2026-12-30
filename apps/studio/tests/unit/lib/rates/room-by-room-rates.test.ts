import { beforeEach, describe, expect, it, vi } from "vitest";

const priceCheck = vi.hoisted(() => vi.fn());
const updateTicket = vi.hoisted(() => vi.fn());
vi.mock("@pureluxe/rates", async (original) => ({
  ...(await original<typeof import("@pureluxe/rates")>()),
  priceCheckSabreRate: priceCheck,
}));
vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  listPropertiesWithoutLiveRates: async () => [],
  updateRatePriceCheck: updateTicket,
}));

import type { RatePriceCheck } from "@pureluxe/db";
import {
  mergeSabreOccupancyShopQuotes,
  occupancyRoomsOf,
  type NormalizedRateOption,
  type RawRateInput,
} from "@pureluxe/rates";
import { optionsQuoteFromTrip, type TripDetail } from "@pureluxe/domain";
import { confirmSelectedGdsRate } from "../../../../../../packages/domain/src/rates/save-selected-quote-rate";
import {
  groupTeamRateRooms,
  shownTeamMcpRate,
  slimMcpPriceCheckResult,
  teamRateOptionFromNormalized,
} from "../../../../../../packages/domain/src/rates/mcp-rate-payload";
import { recheckRatePriceCheckTicket } from "../../../../../../packages/domain/src/rates/rate-price-check-tickets";

type Facts = {
  key: string;
  room: string;
  plan: string;
  cost: number;
  tax: number;
  refundable: boolean;
  deadline?: string;
  board?: string;
};

function quote(facts: Facts): RawRateInput {
  return {
    property_id: "hotel",
    property_name: "Park Hyatt Kyoto",
    room_name: facts.room,
    board: facts.board ?? "Room only",
    check_in: "2027-05-13",
    check_out: "2027-05-16",
    currency: "JPY",
    cost_internal: facts.cost,
    rate_source_code: "gds_public",
    inclusions: [],
    cancellation_summary: facts.refundable
      ? `Refundable; deadline ${facts.deadline}`
      : "Non-refundable",
    payment_summary: facts.refundable ? "Card guarantee" : "Full prepayment due 29 Dec 2026",
    availability_status: "available",
    raw: {
      hotel_phone: "+81 75 000 0000",
      hotel_images: ["photo"],
      rate_key: facts.key,
      rate_plan_name: facts.plan,
      room_description: `${facts.room.toUpperCase()}, 45 SQM`,
      tax_amount: facts.tax,
      tax_currency: "JPY",
      amount_before_tax: facts.cost - facts.tax,
      amount_after_tax: facts.cost,
      refundable: facts.refundable,
      cancel_deadline: facts.deadline ?? null,
      prepaid: !facts.refundable,
    },
  };
}

const senior = { plan: "Senior Citizen", refundable: true, deadline: "2027-05-10" };
const advance = { plan: "Advance Purchase", refundable: false };
const twoAdults = [
  quote({ key: "2-senior", room: "Deluxe King", cost: 1000, tax: 100, ...senior }),
  quote({ key: "2-advance", room: "Deluxe King", cost: 1100, tax: 110, ...advance }),
];
const oneAdult = [
  quote({ key: "1-advance", room: "Deluxe King", cost: 700, tax: 70, ...advance }),
  quote({ key: "1-senior", room: "Deluxe King", cost: 900, tax: 90, ...senior }),
];
const guests = (adults: number, rooms = 1) => ({
  adults,
  children: 0,
  rooms,
  occupancies: [],
  roomIndexes: [adults],
});

function merge(a: RawRateInput[], b: RawRateInput[], rooms = 1): NormalizedRateOption[] {
  const merged = mergeSabreOccupancyShopQuotes([
    { group: guests(2, rooms), quotes: a },
    { group: guests(1), quotes: b },
  ]);
  if (!merged.ok) throw new Error("no rates");
  return merged.quotes.map((row) => ({ recommended: false, ...row }) as NormalizedRateOption);
}

const keysOf = (option: NormalizedRateOption) =>
  occupancyRoomsOf(option)!.map((room) => room.quote.raw.rate_key);

/** What a saved row looks like after the database. */
const saved = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function check(facts: Partial<Facts> & { cost: number; tax: number; refundable: boolean }) {
  return {
    status: "ok",
    check: {
      ok: true,
      priceChanged: false,
      priceDifference: null,
      currency: "JPY",
      costInternal: facts.cost,
      bookingKey: `book-${facts.key}`,
      rateKey: facts.key,
      confirmed: {
        amount_before_tax: facts.cost - facts.tax,
        amount_after_tax: facts.cost,
        currency: "JPY",
        rate_plan_name: facts.plan ?? null,
        meal_plan_description: facts.board ?? "Room only",
        meals_included: null,
        inclusions: [],
        refundable: facts.refundable,
        cancellation_deadline: facts.deadline ?? null,
        cancellation_policy: facts.refundable ? `Free until ${facts.deadline}` : "Non-refundable",
        cancel_penalty_nights: null,
        cancel_penalty_amount: null,
        cancel_penalty_currency: null,
        guarantee_rule: facts.refundable ? "Card guarantee" : "Full prepayment",
        rate_notes: [],
        nightly_rates: [],
        tax_amount: facts.tax,
        tax_currency: "JPY",
        fee_amount: null,
        fee_currency: null,
        tax_inclusive: true,
        fees_inclusive: null,
        commission: null,
        room_description: null,
        rate_plan_description: null,
      },
    },
  };
}

beforeEach(() => vi.resetAllMocks());

describe("two adults in one room, one adult in the other", () => {
  it("puts the same plan in both rooms, and still returns the cheapest total", () => {
    const pairs = merge(twoAdults, oneAdult).map((row) => [row.cost_internal, ...keysOf(row)]);
    expect(pairs).toEqual([
      [1700, "2-senior", "1-advance"],
      [1800, "2-advance", "1-advance"],
      [1900, "2-senior", "1-senior"],
    ]);
  });

  it("returns every plan of every room", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      quote({ key: `k${i}`, room: `Room ${i}`, cost: 500 + i, tax: 50, ...senior }),
    );
    const seen = merge(many, oneAdult).flatMap(keysOf);
    expect(new Set(seen)).toEqual(new Set([...many.map((_, i) => `k${i}`), "1-advance", "1-senior"]));
  });

  it("never adds up two currencies", () => {
    const dollars = oneAdult.map((row) => ({ ...row, currency: "USD" }));
    expect(merge(twoAdults, dollars)).toEqual([]);
  });

  it("shows both rooms' names, plans, tax, and terms on the row", () => {
    const [mixed] = merge(
      twoAdults,
      [quote({ key: "1-advance", room: "Deluxe Premier", cost: 700, tax: 70, ...advance })],
    );
    const row = teamRateOptionFromNormalized(mixed!, "ref");
    expect(row).toMatchObject({
      room_name: "Deluxe King + Deluxe Premier",
      rate_plan_name: "Senior Citizen + Advance Purchase",
      stay_total: 1700,
      tax_amount: 170,
      tax_amount_note: null,
      amount_after_tax: 1700,
      refundable: false,
      cancel_deadline: null,
      prepaid: true,
    });
    expect(row.cancellation_summary).toBe(
      "Room for 2 adults: Refundable; deadline 2027-05-10 · Room for 1 adult: Non-refundable",
    );
    expect(row.room_rates).toMatchObject([
      { guests: "Room for 2 adults", rate_plan_name: "Senior Citizen", stay_total: 1000, tax_amount: 100, refundable: true, prepaid: false },
      { guests: "Room for 1 adult", rate_plan_name: "Advance Purchase", stay_total: 700, tax_amount: 70, refundable: false, prepaid: true },
    ]);
    // It reaches the reply Claude reads, with no booking keys or photos.
    const group = groupTeamRateRooms([row])[0]!;
    const shown = shownTeamMcpRate(group.rates[0] as unknown as Record<string, unknown>);
    expect(shown.room_rates).toHaveLength(2);
    expect(JSON.stringify(shown)).not.toMatch(/rate_key|2-senior|photo/);
  });

  it("does not give one room's breakfast to both", () => {
    const [row] = merge(
      [quote({ key: "bb", room: "Deluxe King", cost: 1000, tax: 100, ...senior, plan: "Breakfast Included", board: "Breakfast" })],
      [quote({ key: "ro", room: "Deluxe King", cost: 700, tax: 70, ...senior })],
    );
    const shown = shownTeamMcpRate(
      teamRateOptionFromNormalized(row!, "ref") as unknown as Record<string, unknown>,
    );
    expect(shown.meal).toBe("Room for 2 adults: Breakfast · Room for 1 adult: Room only");
  });
});

describe("the client quote", () => {
  it("prints each room's own cancellation, from that room's facts", () => {
    const option = saved(merge(twoAdults, oneAdult)[0]!);
    const stay = {
      leg_id: "leg", city: "Kyoto", check_in: "2027-05-13", check_out: "2027-05-16",
      property_id: "hotel", property_name: "Park Hyatt Kyoto", adults: 3, children: 0, rooms: 2,
    };
    const row = {
      id: "row", leg_id: "leg", title: "Park Hyatt Kyoto", property_name: "Park Hyatt Kyoto",
      subtitle: "Deluxe King + Deluxe King", currency: "JPY", sell_amount: 2000,
      cost_internal: 1700, cancellation_policy: option.cancellation_summary,
      payment_policy: null, season_code: null, property_id: "hotel", contract_id: null,
      rate_note: null, max_adults: 3, max_children: 0, inclusions: [],
      extracted_raw: option.raw, status: "draft", selected: false, option_rank: 1,
    };
    const detail = {
      trip: { title: "Demo", start_date: "2027-05-13", end_date: "2027-05-16" },
      client: { display_name: "Demo Client" },
      stays: [stay], stay, travellers: [], party: { adults: 3, children: 0, rooms: 2 },
      rates: { candidates: [row] }, options_quote: { edits: {} },
    } as unknown as TripDetail;
    const room = optionsQuoteFromTrip(detail, null, null).stays[0]!.hotels[0]!.rooms[0]!;
    expect(room.segments).toMatchObject([
      { label: "Deluxe King (2 adults)", cancellation: "Free cancellation until 10 May 2027." },
      { label: "Deluxe King (1 adult)", cancellation: "Non-refundable." },
    ]);
    expect(room.cancellation).toBeNull();
    // The rooms' own prices are our cost, so the quote carries only the client total.
    expect(JSON.stringify(room)).not.toMatch(/1000|1700|700|2-senior/);
  });
});

describe("price check and quote add, room by room", () => {
  const live: Record<string, ReturnType<typeof check>> = {
    "2-senior": check({ key: "2-senior", cost: 1050, tax: 105, ...senior }),
    "1-advance": check({ key: "1-advance", cost: 700, tax: 70, ...advance }),
  };

  it("quotes each room at its own confirmed price and terms", async () => {
    priceCheck.mockImplementation(async ({ rateKey }) => live[rateKey]);
    const option = saved(merge(twoAdults, oneAdult)[0]!);
    const confirmed = saved(await confirmSelectedGdsRate(option, 2, { byKey: true }));
    expect(confirmed.cost_internal).toBe(1750);
    expect(confirmed.raw).toMatchObject({ price_checked: true, refundable: false, tax_amount: 175 });
    expect(occupancyRoomsOf(confirmed)!.map((room) => room.quote)).toMatchObject([
      { cost_internal: 1050, raw: { refundable: true, cancel_deadline: "2027-05-10", booking_key: "book-2-senior" } },
      { cost_internal: 700, raw: { refundable: false, cancel_deadline: null, booking_key: "book-1-advance" } },
    ]);
  });

  function ticket(option: NormalizedRateOption, rooms = 2): RatePriceCheck {
    return saved({
      id: "ticket",
      requested_by_id: "member",
      trip_id: null,
      hotel_name: "Park Hyatt Kyoto",
      room_title: option.room_name,
      rate_plan_name: null,
      rate_source_code: "gds_public",
      rate_key: null,
      combo_rate_keys: occupancyRoomsOf(option)!.map(({ group, quote: room }) => ({
        rate_key: room.raw.rate_key,
        room_name: room.room_name,
        adults: group.adults,
        children: group.children,
      })),
      currency: "JPY",
      cost_on_file: option.cost_internal,
      check_in: option.check_in,
      check_out: option.check_out,
      rooms,
      adults: 3,
      children: 0,
      child_ages: [],
      expires_at: "2999-01-01T00:00:00Z",
      rate_option: option,
    }) as unknown as RatePriceCheck;
  }

  it("reports each room, and the strictest terms for the stay", async () => {
    priceCheck.mockImplementation(async ({ rateKey }) => live[rateKey]);
    const result = await recheckRatePriceCheckTicket({
      ticket: ticket(merge(twoAdults, oneAdult)[0]!),
      actor: { memberId: "member" },
    });
    expect(result).toMatchObject({ status: "changed", cost_on_file: 1700, cost_today: 1750 });
    expect(result.confirmed).toMatchObject({
      refundable: false,
      amount_after_tax: 1750,
      tax_amount: 175,
      guarantee_rule: "Room for 2 adults: Card guarantee · Room for 1 adult: Full prepayment",
    });
    const reply = slimMcpPriceCheckResult(result as unknown as Record<string, unknown>);
    expect(reply.room_checks).toMatchObject([
      { guests: "Room for 2 adults", cost_today: 1050, confirmed: { refundable: true } },
      { guests: "Room for 1 adult", cost_today: 700, confirmed: { refundable: false } },
    ]);
  });

  it("counts both rooms when two of the three rooms share a rate", async () => {
    // Searched for two rooms: 2,000. Sabre checks one room: 1,000.
    const pair = quote({ key: "pair", room: "Deluxe King", cost: 2000, tax: 200, ...senior });
    pair.raw = { ...pair.raw, rooms_shopped: 2 };
    const option = merge([pair], [oneAdult[1]!], 2)[0]!;
    priceCheck.mockImplementation(async ({ rateKey }) =>
      rateKey === "pair"
        ? check({ key: "pair", cost: 1000, tax: 100, ...senior })
        : check({ key: "1-senior", cost: 900, tax: 90, ...senior }),
    );
    const result = await recheckRatePriceCheckTicket({
      ticket: ticket(option, 3),
      actor: { memberId: "member" },
    });
    expect(result).toMatchObject({ status: "unchanged", cost_today: 2900 });
    expect((await confirmSelectedGdsRate(option, 3, { byKey: true })).cost_internal).toBe(2900);
  });

  it("asks for a new search when one room's rate is gone", async () => {
    priceCheck.mockImplementation(async ({ rateKey }) =>
      rateKey === "1-advance"
        ? { status: "unavailable", reason: "rate_gone", requiresReshop: true, message: "gone" }
        : live[rateKey],
    );
    const result = await recheckRatePriceCheckTicket({
      ticket: ticket(merge(twoAdults, oneAdult)[0]!),
      actor: { memberId: "member" },
    });
    expect(result).toMatchObject({ status: "unavailable", requires_reshop: true, cost_today: null });
    expect(result.note).toContain("Room for 1 adult");
  });
});

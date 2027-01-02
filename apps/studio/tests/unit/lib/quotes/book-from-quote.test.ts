import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  trip: {} as Record<string, unknown>,
  stays: [] as Array<Record<string, unknown>>,
  lines: [] as Array<Record<string, unknown>>,
  quote: null as Record<string, unknown> | null,
  tickets: [] as Array<Record<string, unknown>>,
  bookings: [] as Array<Record<string, unknown>>,
  recorded: [] as Array<Record<string, unknown>>,
}));

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  findLatestTripQuote: async () => structuredClone(db.quote),
  findLatestTripQuoteContent: async () => structuredClone(db.quote),
  hasTripQuote: async () => db.quote != null,
  findRatePriceChecksForQuote: async (ids: string[]) =>
    db.tickets.filter((row) => ids.includes(row.id as string)),
  findActivePropertyById: async () => null,
  findOpenHotelBookingForTrip: async (_trip: string, legId: string) =>
    db.bookings.find((row) => row.source === "trip_builder" && row.trip_leg_id === legId) ?? null,
  listQuoteBookings: async () =>
    db.bookings.filter(
      (row) => row.status !== "cancelled" && (row.service_details as Row).quote_rate_ref,
    ),
  insertBooking: async (row: Row) => {
    const saved = { ...row, id: `b${db.bookings.length + 1}` };
    db.bookings.push(saved);
    return saved;
  },
  updateBooking: async ({ id, ...patch }: Row) =>
    Object.assign(db.bookings.find((row) => row.id === id)!, patch),
  insertBookingAuditLogs: async () => undefined,
  insertBookingTraveller: async () => ({}),
  listBookingTravellers: async () => [],
  listClientDocuments: async () => [],
  findClientById: async () => null,
  replaceFamilyBookingMembers: async () => undefined,
  listPricedAccommodationLineItems: async () => db.lines,
  findTripById: async () => db.trip,
  findTripDocument: async () => null,
  updateTrip: async (_id: string, patch: Row) => void Object.assign(db.trip, patch),
  findTripChangeResult: async () => null,
  recordTripChange: async (input: Row) => {
    db.recorded.push(input);
    return 2;
  },
}));
const detail = vi.hoisted(() => () => ({
  trip: db.trip,
  pricing_locked: Boolean(db.trip.pricing_locked_at),
  client: { id: "client", display_name: "Demo Client" },
  stays: db.stays,
  stay: null,
  travellers: [],
  rates: { candidates: db.lines, selected: null },
}));
vi.mock("../../../../../../packages/domain/src/trip/get-trip-detail", () => ({
  getTripDetail: async () => detail(),
}));
vi.mock("../../../../../../packages/domain/src/trip/trip-detail", () => ({
  buildTripDetail: async () => detail(),
}));
vi.mock("../../../../../../packages/domain/src/actions/quote-undo", () => ({
  tripUndoSnapshotOf: async () => ({}),
}));

import { recordQuoteBookingSchema } from "@pureluxe/shared";

import { buildAdvisorPath } from "@/lib/trips/advisor-path";
import { statusNextStep } from "@/lib/trips/journey-next-step";
import { savedQuoteContent } from "@/lib/trips/saved-quote-model";

import { listBookedQuoteRooms, recordQuoteBooking } from "../../../../../../packages/domain/src/quotes/book-from-quote";

const KYOTO = "11111111-1111-4111-8111-111111111111";
const TOKYO = "22222222-2222-4222-8222-222222222222";
const LEG_1 = "33333333-3333-4333-8333-333333333333";
const LEG_2 = "44444444-4444-4444-8444-444444444444";

function quotedRoom(ref: string, patch: Row = {}) {
  return {
    rate_ref: ref, room: "Deluxe King Room", guests: null,
    check_in: "2027-05-13", check_out: "2027-05-16", rooms: 1, adults: 2, children: 0,
    meal: "Breakfast", inclusions: [], cancellation: "Free cancellation until 10 May 2027.",
    payment: null, notes: [], client_price: 1125000, currency: "JPY", ...patch,
  };
}
function quotedRate(ref: string, patch: Row = {}) {
  return {
    rate_ref: ref, origin: "search", hotel: "Park Hyatt Kyoto", room: "Deluxe", rate_plan: "Best Available",
    rate_source_code: "gds_public", check_in: "2027-05-13", check_out: "2027-05-16",
    rooms: 1, adults: 2, children: 0, child_ages: [], cost: 1000000, currency: "JPY",
    markup_percent: 12.5, client_price: 1125000, client_currency: "JPY",
    searched_at: "2026-12-30T06:00:00Z", price_checked_at: null, price_check: null,
    rate_option: null, supplier_rate: null, ...patch,
  };
}
const stay = (leg_id: string, city: string, check_in: string, check_out: string) => ({
  leg_id, city, check_in, check_out, property_id: null, property_name: null, adults: 2, children: 0, rooms: 1,
});

const book = (input: Row = {}) =>
  recordQuoteBooking(
    { tripId: "trip", actor: { memberId: "me" }, tool: "booking_record", args: {}, idempotencyKey: "k" },
    recordQuoteBookingSchema.parse({ rate_ref: KYOTO, confirmation_number: "HX123", ...input }),
  );

beforeEach(() => {
  db.trip = {
    id: "trip", version: 1, status: "quote_sent", relationship_owner_id: "me", primary_client_id: "client",
    is_demo: false, archived_at: null, pricing_locked_at: null, sell_total: null, sell_currency: null,
  };
  db.stays = [stay(LEG_1, "Kyoto", "2027-05-13", "2027-05-16")];
  db.lines = [];
  db.tickets = [];
  db.bookings = [];
  db.recorded = [];
  db.quote = {
    id: "q1", trip_id: "trip", version: 2, saved_by_id: "me", sent_at: "2026-12-30T08:00:00Z",
    created_at: "2026-12-30T07:00:00Z",
    quote: {
      title: "Kyoto", intro: null, extras: [], notes: [],
      hotels: [{ hotel: "Park Hyatt Kyoto", city: "Kyoto", about: null, notes: [], rooms: [quotedRoom(KYOTO)] }],
    },
    rates: [quotedRate(KYOTO)],
  };
});

function addTokyo() {
  const quote = db.quote as { quote: { hotels: Row[] }; rates: Row[] };
  const dates = { check_in: "2027-05-10", check_out: "2027-05-13" };
  quote.quote.hotels.push({
    hotel: "Park Hyatt Tokyo", city: "Tokyo", about: null, notes: [],
    rooms: [quotedRoom(TOKYO, { ...dates, client_price: 500000 })],
  });
  quote.rates.push(quotedRate(TOKYO, { ...dates, hotel: "Park Hyatt Tokyo", cost: 400000, client_price: 500000 }));
  db.stays.unshift(stay(LEG_2, "Tokyo", "2027-05-10", "2027-05-13"));
}

describe("recording a booking from the saved quote", () => {
  it("copies the quoted room onto one confirmed booking and records the yes", async () => {
    const result = await book();
    expect(db.bookings).toHaveLength(1);
    expect(db.bookings[0]).toMatchObject({
      status: "confirmed", supplier_ref: "HX123", trip_leg_id: LEG_1, client_id: "client",
      hotel_name: "Park Hyatt Kyoto", start_date: "2027-05-13", end_date: "2027-05-16", nights: 3,
      num_rooms: 1, num_adults: 2, cost_amount: 1000000, sell_amount: 1125000, currency: "JPY",
      supplier_name: "Sabre", cancellation_deadline: "2027-05-10",
      service_details: { quote_rate_ref: KYOTO, quote_version: 2, room_type: "Deluxe King Room" },
    });
    expect(db.trip).toMatchObject({
      status: "booking", sell_total: 1125000, sell_currency: "JPY",
      cost_total_internal: 1000000, margin_internal: 125000,
    });
    expect(db.trip.pricing_locked_at).toBeTruthy();
    expect(result).toMatchObject({ stays_not_booked: [], advisor_only: { booking: { cost: 1000000 } } });
    expect(result.summary).not.toMatch(/1000000/);
    // The trip then says this stay is booked, without our cost.
    expect(await listBookedQuoteRooms("trip")).toEqual([
      {
        leg_id: LEG_1, hotel: "Park Hyatt Kyoto", room: "Deluxe King Room",
        check_in: "2027-05-13", check_out: "2027-05-16", confirmation_number: "HX123",
      },
    ]);
  });

  it("does not store it twice", async () => {
    await book();
    expect(await book({ confirmation_number: " hx123 " })).toMatchObject({ unchanged: true });
    await expect(book({ confirmation_number: "OTHER" })).rejects.toMatchObject({ code: "quotes.already_booked" });
    expect(db.bookings).toHaveLength(1);
  });

  it("puts each room on its own stay, and waits for all stays before setting the trip price", async () => {
    addTokyo();
    const first = await book();
    expect(first.stays_not_booked).toMatchObject([{ leg_id: LEG_2, city: "Tokyo" }]);
    expect(db.trip.sell_total).toBeNull();
    await book({ rate_ref: TOKYO, confirmation_number: "TK9" });
    expect(db.bookings.map((row) => row.trip_leg_id)).toEqual([LEG_1, LEG_2]);
    expect(db.trip).toMatchObject({ sell_total: 1625000, cost_total_internal: 1400000 });
  });

  it("asks which stay when the dates do not decide it", async () => {
    addTokyo();
    db.stays = [stay(LEG_1, "Kyoto", "2027-05-13", "2027-05-17"), stay(LEG_2, "Tokyo", "2027-05-10", "2027-05-13")];
    await expect(book()).rejects.toMatchObject({ code: "quotes.stay_needed" });
    expect(db.bookings).toEqual([]);
    expect(db.trip.status).toBe("quote_sent");
    await book({ leg_id: LEG_1 });
    expect(db.bookings[0]).toMatchObject({ trip_leg_id: LEG_1 });
  });

  it("asks for the booked cost when a later price check found another price", async () => {
    db.tickets = [{ id: KYOTO, cost_today: 1050000, currency: "JPY" }];
    await expect(book()).rejects.toMatchObject({ code: "quotes.booked_cost_needed" });
    expect(db.bookings).toEqual([]);
    await book({ cost: 1050000 });
    expect(db.bookings[0]).toMatchObject({ cost_amount: 1050000, sell_amount: 1125000 });
  });

  it("keeps a client price in another currency apart from our cost", async () => {
    Object.assign((db.quote!.rates as Row[])[0]!, { client_price: 8200, client_currency: "USD" });
    await book();
    expect(db.bookings[0]).toMatchObject({
      currency: "JPY", cost_amount: 1000000, sell_amount: null,
      service_details: { client_price: 8200, client_currency: "USD" },
    });
    expect(db.trip).toMatchObject({ sell_total: 8200, sell_currency: "USD", margin_internal: null });
  });

  it("uses the strictest confirmed cancellation date, or the one on the confirmation", async () => {
    Object.assign((db.quote!.rates as Row[])[0]!, {
      price_check: {
        confirmed: { cancellation_deadline: "2027-05-09T18:00" },
        room_checks: [{ confirmed: { cancellation_deadline: "2027-05-08" } }],
      },
    });
    await book();
    expect(db.bookings[0]).toMatchObject({ cancellation_deadline: "2027-05-08" });
    db.bookings = [];
    await book({ cancellation_deadline: "2027-05-01" });
    expect(db.bookings[0]).toMatchObject({ cancellation_deadline: "2027-05-01" });
  });

  it("replaces the pending booking a Trip Builder room left on the stay", async () => {
    db.bookings = [{ id: "b1", source: "trip_builder", status: "pending", trip_leg_id: LEG_1, service_details: {} }];
    db.lines = [{ leg_id: LEG_1, selected: true, cost_internal: 5, sell_amount: 6, currency: "JPY" }];
    await book();
    expect(db.bookings).toHaveLength(1);
    expect(db.bookings[0]).toMatchObject({ status: "confirmed", supplier_ref: "HX123", source: "manual" });
    expect(db.trip).toMatchObject({ sell_total: 1125000, cost_total_internal: 1000000 });
  });

  it("refuses a room that is not on the quote, an unsent quote, and a cancelled trip", async () => {
    await expect(book({ rate_ref: TOKYO })).rejects.toMatchObject({ code: "quotes.room_not_on_quote" });
    db.trip.status = "building";
    await expect(book()).rejects.toMatchObject({ code: "quotes.not_sent" });
    db.trip.status = "cancelled";
    await expect(book()).rejects.toMatchObject({ code: "trips.cancelled" });
    expect(db.bookings).toEqual([]);
  });

  it("says what to do when the trip changed after the quote was saved", async () => {
    db.trip.status = "building";
    db.stays = [stay(LEG_1, "Kyoto", "2027-05-14", "2027-05-17")];
    await expect(book()).rejects.toMatchObject({
      code: "quotes.out_of_date",
      userMessage: expect.stringMatching(/changed.*new version.*mark it as sent/i),
    });
    expect(db.bookings).toEqual([]);
  });

  it("says what to do when the stay hotel changed after the quote was saved", async () => {
    db.trip.status = "building";
    db.stays = [{ ...stay(LEG_1, "Kyoto", "2027-05-13", "2027-05-16"), property_name: "Aman Kyoto" }];
    await expect(book()).rejects.toMatchObject({
      code: "quotes.out_of_date",
      userMessage: expect.stringMatching(/changed.*new version.*mark it as sent/i),
    });
    expect(db.bookings).toEqual([]);
  });

  it("needs a real confirmation number", () => {
    const parse = (confirmation_number?: string) =>
      recordQuoteBookingSchema.safeParse({ rate_ref: KYOTO, confirmation_number }).success;
    expect(parse("HX123")).toBe(true);
    expect(parse("  ")).toBe(false);
    expect(parse()).toBe(false);
  });
});

describe("the trip page", () => {
  const path = (patch: Partial<Parameters<typeof buildAdvisorPath>[0]> = {}) =>
    buildAdvisorPath({
      status: "booking", quoteFile: true, quoteReady: true, roomsChosen: false, bookFromQuote: true,
      staysConfirmed: false, paymentStatus: "not_started", travelPrepCount: 0, ...patch,
    });

  it("goes from yes straight to booking for a saved quote", () => {
    expect(path().steps.map((step) => step.id)).toEqual([
      "quote_sent", "client_said_yes", "confirm_hotel", "payment", "trip_ready",
    ]);
    expect(path().progressLabel).toBe("Step 3 of 5 · Book hotel, then record it");
    expect(path({ staysConfirmed: true }).progressLabel).toBe("Step 4 of 5 · Record payment");
  });

  it("asks for a new version, not for Quote sent, when the saved quote is out of date", () => {
    const step = path({ status: "building", quoteOutOfDate: true }).steps.find((row) => row.current)!;
    expect(step.id).toBe("quote_sent");
    expect(step.hint).toMatch(/new version/);
    const next = { status: "building", quoteReady: false, quoteStale: false, roomsChosen: false, bookFromQuote: true } as const;
    expect(statusNextStep({ ...next, quoteOutOfDate: true })).toBe("Update the saved quote");
    expect(statusNextStep(next)).toBe("Send the options quote");
  });

  it("keeps the room step for a Trip Builder quote", () => {
    expect(path({ bookFromQuote: false }).progressLabel).toBe("Step 3 of 6 · Record their room");
    expect(path({ bookFromQuote: false, roomsChosen: true }).progressLabel).toBe(
      "Step 4 of 6 · Book offline & confirm hotel",
    );
    expect(path({ status: "building", quoteFile: false, quoteReady: false }).progressLabel).toBeNull();
  });

  it("shows the quote in the client's words, without our cost", () => {
    const shown = savedQuoteContent(db.quote!.quote as Parameters<typeof savedQuoteContent>[0]);
    expect(shown.hotels[0]!.rooms[0]).toMatchObject({ name: "Deluxe King Room", rateRef: KYOTO });
    expect(shown.hotels[0]!.rooms[0]!.terms.map((term) => term.label)).toEqual(["Meals", "Cancellation"]);
    expect(JSON.stringify(shown)).not.toMatch(/cost|markup|1,?000,?000/i);
  });
});

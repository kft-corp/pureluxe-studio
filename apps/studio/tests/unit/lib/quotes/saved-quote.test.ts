import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  tickets: [] as Array<Record<string, unknown>>,
  quotes: [] as Array<Record<string, unknown>>,
  trip: { status: "building" },
  version: 1,
  stays: [] as Array<Record<string, unknown>>,
  travellers: [] as Array<Record<string, unknown>>,
  locked: false,
  conflict: false,
  done: new Map<string, Record<string, unknown>>(),
  undo: [] as Array<Record<string, unknown>>,
}));
const setTrip = vi.hoisted(() => vi.fn());
/** The stays as a loaded trip has them. */
const staysNow = vi.hoisted(() => () =>
  db.stays.map((row) => {
    const { hotel, ...stay } = row;
    return {
      ...stay,
      property_id: stay.property_id ?? null,
      property_name: stay.property_name ?? hotel ?? null,
    };
  }),
);

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  findRatePriceChecksForQuote: async (ids: string[]) =>
    structuredClone(db.tickets.filter((row) => ids.includes(row.id as string))),
  findLatestTripQuote: async () => structuredClone(db.quotes.at(-1) ?? null),
  findLatestTripQuoteContent: async () => structuredClone(db.quotes.at(-1) ?? null),
  findTripQuoteVersion: async (_trip: string, version: number) =>
    structuredClone(db.quotes.find((row) => row.version === version) ?? null),
  listTripQuoteContents: async () => structuredClone([...db.quotes].reverse()),
  findLatestTripUndo: async () => structuredClone(db.undo.at(-1) ?? null),
  recordTripUndo: async ({ undoId, idempotencyKey }: { undoId: string; idempotencyKey: string }) => {
    db.undo = db.undo.filter((row) => row.id !== undoId);
    db.done.set(idempotencyKey, {});
    return 3;
  },
  listQuoteBookings: async () => [],
  hasTripQuote: async () => db.quotes.length > 0,
  insertTripQuote: async (row: Record<string, unknown>) => {
    if (db.conflict) return null;
    // jsonb drops undefined and does not keep key order.
    const reversed = JSON.parse(JSON.stringify(row), (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value,
    ) as Record<string, unknown>;
    const saved = { ...reversed, id: `q${db.quotes.length + 1}`, sent_at: null, created_at: "2026-12-30T08:00:00Z" };
    db.quotes.push(saved);
    return structuredClone(saved);
  },
  markTripQuoteSent: async (id: string, at: string) => {
    db.quotes.find((row) => row.id === id)!.sent_at = at;
  },
  findTripById: async () => ({ ...db.trip, id: "trip", relationship_owner_id: "me", is_demo: false, archived_at: null }),
  findTripDocument: async () => null,
  listTripLegs: async () =>
    db.stays.map(({ leg_id, city, ...stay }) => ({ ...stay, id: leg_id, destination: city })),
  findSelectedAccommodationLineItem: async () => null,
  findStayShellLineItem: async (_trip: string, legId: string) => {
    const stay = db.stays.find((row) => row.leg_id === legId);
    return {
      extracted_json: stay,
      property_id: stay?.property_id ?? null,
      property_name: stay?.property_name ?? stay?.hotel ?? null,
    };
  },
  listTripTravellers: async () => structuredClone(db.travellers),
  updateTrip: async (_id: string, patch: { status: string }) => {
    setTrip(patch);
    Object.assign(db.trip, patch);
  },
  findTripChangeResult: async ({ idempotencyKey }: { idempotencyKey: string }) => db.done.get(idempotencyKey) ?? null,
  recordTripChange: async (input: { idempotencyKey: string; summary: string; before: unknown }) => {
    if (input.before) db.undo.push({ id: input.idempotencyKey, summary: input.summary, before_payload: input.before });
    db.done.set(input.idempotencyKey, { summary: input.summary });
    return ++db.version;
  },
}));
vi.mock("../../../../../../packages/domain/src/trip/get-trip-detail", () => ({
  getTripDetail: async () => ({
    trip: { id: "trip", version: db.version, status: db.trip.status },
    pricing_locked: db.locked,
    client: { display_name: "Demo Client" },
    stays: staysNow(), stay: null, travellers: structuredClone(db.travellers), rates: { candidates: [] },
  }),
}));
vi.mock("../../../../../../packages/domain/src/actions/quote-undo", () => ({
  isTripUndoSnapshot: () => false,
  tripUndoSnapshotOf: async () => ({}),
}));

import { findTeamMcpTool, listTeamMcpTools, findAgentTool, TRIP_AGENT_TOOLS } from "@pureluxe/ai";
import { savedQuoteInputSchema, teamMcpToolPermission } from "@pureluxe/shared";
import {
  getSavedQuote,
  getSavedQuoteBrief,
  markSavedQuoteSent,
  restoreQuote,
  saveQuote,
} from "../../../../../../packages/domain/src/quotes/saved-quote";

import { setJourneyStatus } from "../../../../../../packages/domain/src/trip/set-journey-status";
import { undoTripChange } from "../../../../../../packages/domain/src/actions/trip-changes";

const KYOTO = "11111111-1111-4111-8111-111111111111";
const TOKYO = "22222222-2222-4222-8222-222222222222";

function ticket(id: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    requested_by_id: "me",
    trip_id: "trip",
    hotel_name: "Park Hyatt Kyoto",
    room_title: "Deluxe King",
    rate_plan_name: "Senior Citizen",
    rate_source_code: "gds_public",
    rate_key: "SECRET-KEY",
    currency: "JPY",
    cost_on_file: 1000000,
    cost_today: null,
    check_in: "2027-05-13",
    check_out: "2027-05-16",
    rooms: 1,
    adults: 2,
    children: 0,
    child_ages: [],
    price_checked_at: null,
    price_check: null,
    created_at: "2026-12-30T06:00:00Z",
    rate_option: { raw: { rate_key: "SECRET-KEY" } },
    supplier_rate: { RateKey: "SECRET-KEY" },
    ...patch,
  };
}

const room = (patch: Record<string, unknown> = {}) => ({
  rate_ref: KYOTO,
  room: "Deluxe King Room",
  meal: "Room only",
  cancellation: "Free cancellation until 10 May 2027.",
  markup_percent: 12.5,
  ...patch,
});
const quote = (rooms: Array<Record<string, unknown>>, patch: Record<string, unknown> = {}) =>
  savedQuoteInputSchema.parse({
    title: "Kyoto in May",
    hotels: [{ hotel: "Park Hyatt Kyoto", rooms }],
    ...patch,
  });

let request = 0;
const save = (input: ReturnType<typeof quote>, memberId = "me") =>
  saveQuote(
    { tripId: "trip", actor: { memberId }, tool: "quote_save", args: {}, idempotencyKey: `r${++request}` },
    input,
  );

beforeEach(() => {
  db.tickets = [ticket(KYOTO)];
  db.quotes = [];
  db.trip = { status: "building" };
  db.version = 1;
  db.stays = [];
  db.travellers = [];
  db.locked = false;
  db.conflict = false;
  db.done.clear();
  db.undo = [];
  setTrip.mockClear();
});

describe("saving a quote", () => {
  it("copies cost, dates and party from the saved rate and adds the markup", async () => {
    const result = await save(quote([room()]));
    expect(result).toMatchObject({ ok: true, version: 1 });
    expect(result.quote!.hotels[0]!.rooms[0]).toEqual({
      rate_ref: KYOTO,
      room: "Deluxe King Room",
      guests: null,
      check_in: "2027-05-13",
      check_out: "2027-05-16",
      rooms: 1,
      adults: 2,
      children: 0,
      meal: "Room only",
      inclusions: [],
      cancellation: "Free cancellation until 10 May 2027.",
      payment: null,
      notes: [],
      client_price: 1125000,
      currency: "JPY",
    });
    expect(result.advisor_only!.rooms[0]).toMatchObject({
      cost: 1000000, markup_percent: 12.5, client_price: 1125000, rate_plan: "Senior Citizen", price_check_needed: true,
    });
  });

  it("uses the price confirmed by the last price check, and keeps the confirmed terms", async () => {
    const terms = { confirmed: { refundable: true, cancellation_deadline: "2027-05-10" } };
    db.tickets = [ticket(KYOTO, { cost_today: 1050000, price_checked_at: new Date().toISOString(), price_check: terms })];
    const result = await save(quote([room({ markup_percent: 0 })]));
    expect(result.advisor_only!.rooms[0]).toMatchObject({ cost: 1050000, client_price: 1050000, price_check_needed: false });
    expect(db.quotes[0]!.rates).toMatchObject([{ price_check: terms, supplier_rate: { RateKey: "SECRET-KEY" } }]);
  });

  it("keeps cost out of the client's side, and keys out of every reply", async () => {
    const result = await save(quote([room()]));
    expect(JSON.stringify(db.quotes[0]!.quote)).not.toMatch(/1000000|markup|cost|SECRET/);
    expect(JSON.stringify(result)).not.toMatch(/SECRET|supplier_rate|rate_option/);
    expect(JSON.stringify(await getSavedQuote("trip", { memberId: "me" }))).not.toMatch(/SECRET|supplier_rate|rate_option/);
  });

  it("keeps the advisor's own price, in the currency they gave", async () => {
    const result = await save(quote([room({ markup_percent: undefined, client_price: 8200, currency: "usd" })]));
    expect(result.quote!.hotels[0]!.rooms[0]).toMatchObject({ client_price: 8200, currency: "USD" });
    expect(result.advisor_only!.rooms[0]).toMatchObject({ cost_currency: "JPY", client_currency: "USD", markup_percent: null });
  });

  it("names each hotel once, and points out a client price below our cost", async () => {
    const fine = await save(quote([room(), room({ room: "Twin Room" })]));
    expect(fine.summary).toBe("Saved the quote as version 1: Park Hyatt Kyoto.");
    const typo = await save(quote([room({ markup_percent: undefined, client_price: 100000 })]));
    expect(typo.summary).toMatch(/below our cost for Deluxe King Room at Park Hyatt Kyoto/);
  });

  it("saves the advisor's wording as written, a passed cancellation date included", async () => {
    const cancellation = "Free cancellation ended on 20 December 2026. Cancelling now costs one night.";
    const inclusions = ["USD 100 hotel credit, inclusive of tax", "Guests may enjoy a complimentary upgrade"];
    const result = await save(quote([room({ cancellation, inclusions })]));
    expect(result.quote!.hotels[0]!.rooms[0]).toMatchObject({ cancellation, inclusions });
  });

  it("matches each room to its own rate across hotels", async () => {
    db.tickets.push(ticket(TOKYO, { hotel_name: "Park Hyatt Tokyo", cost_on_file: 500, currency: "USD", trip_id: null }));
    const result = await save(
      quote([], {
        hotels: [
          { hotel: "Park Hyatt Tokyo", rooms: [room({ rate_ref: TOKYO, markup_percent: 10 })] },
          { hotel: "Park Hyatt Kyoto", rooms: [room()] },
        ],
      }),
    );
    expect(result.advisor_only!.rooms.map((row) => [row.hotel, row.rate_hotel, row.client_price])).toEqual([
      ["Park Hyatt Tokyo", "Park Hyatt Tokyo", 550],
      ["Park Hyatt Kyoto", "Park Hyatt Kyoto", 1125000],
    ]);
  });

  it.each([
    ["is unknown", []],
    ["belongs to a colleague", [ticket(KYOTO, { requested_by_id: "other" })]],
    ["was searched for another trip", [ticket(KYOTO, { trip_id: "other-trip" })]],
  ])("refuses a rate that %s, and saves nothing", async (_why, tickets) => {
    db.tickets = tickets;
    await expect(save(quote([room()]))).rejects.toMatchObject({ code: "trips.unknown_rate_ref" });
    expect(db.quotes).toEqual([]);
  });

  it("saves a pasted supplier quote as a rate with its own id", async () => {
    const pasted = {
      text: "Garden villa, AED 9,000 for 3 nights, B&B",
      cost: 9000, currency: "AED", check_in: "2027-01-03", check_out: "2027-01-06", rooms: 1, adults: 2,
    };
    const input = quote([room({ rate_ref: undefined, supplier_quote: pasted, markup_percent: 10 })]);
    const first = await save(input);
    const ref = first.quote!.hotels[0]!.rooms[0]!.rate_ref;
    expect(first.advisor_only!.rooms[0]).toMatchObject({ client_price: 9900, price_check_needed: false });
    // The same paste again is the same quote, not a second version.
    expect(await save(input)).toMatchObject({ version: 1, unchanged: true });
    const edited = await save(quote([room({ rate_ref: ref, markup_percent: 20 })]));
    expect(edited).toMatchObject({ version: 2 });
    expect(edited.quote!.hotels[0]!.rooms[0]).toMatchObject({ client_price: 10800, check_in: "2027-01-03" });
  });
});

describe("a quote that shows our cost", () => {
  it("is not saved, and the reply says where", async () => {
    const payment = "Deposit JPY 500,000 at booking.";
    await expect(save(quote([room({ payment })]))).rejects.toMatchObject({
      code: "quotes.cost_shown",
      userMessage: expect.stringContaining("payment, shows JPY 500,000"),
    });
    expect(db.quotes).toEqual([]);
    expect(await save(quote([room({ payment: "50% deposit at booking." })]))).toMatchObject({ version: 1 });
  });
});

describe("saving it again", () => {
  it("adds a version and leaves the earlier one as it was", async () => {
    await save(quote([room()]));
    const first = structuredClone(db.quotes[0]);
    expect(await save(quote([room({ markup_percent: 20 })]))).toMatchObject({ version: 2 });
    expect(db.quotes).toHaveLength(2);
    expect(db.quotes[0]).toEqual(first);
  });

  it("does not add a version when nothing changed", async () => {
    await save(quote([room()]));
    expect(await save(quote([room()]))).toMatchObject({ version: 1, unchanged: true });
    expect(db.quotes).toHaveLength(1);
  });

  it("can go back to an earlier quote", async () => {
    await save(quote([room()]));
    await save(quote([room({ markup_percent: 20 })]));
    expect(await save(quote([room()]))).toMatchObject({ version: 3 });
  });

  it("still works after the search is deleted or a colleague takes the trip over", async () => {
    await save(quote([room()]));
    db.tickets = [];
    const result = await save(quote([room({ meal: "Breakfast" })]), "other");
    expect(result).toMatchObject({ version: 2 });
    expect(result.advisor_only!.rooms[0]).toMatchObject({ cost: 1000000 });
  });

  it("moves a sent quote back to Building", async () => {
    await save(quote([room()]));
    db.trip.status = "quote_sent";
    const result = await save(quote([room({ markup_percent: 20 })]));
    expect(setTrip).toHaveBeenCalledWith({ status: "building" });
    expect(result.summary).toContain("back in Building");
  });

  it("does not change a quote the client accepted, or a cancelled trip", async () => {
    db.trip.status = "booking";
    await expect(save(quote([room()]))).rejects.toMatchObject({ code: "trips.quote_accepted" });
    db.trip.status = "cancelled";
    await expect(save(quote([room()]))).rejects.toMatchObject({ code: "trips.cancelled" });
  });

  it("says so when another save took the same version", async () => {
    db.conflict = true;
    await expect(save(quote([room()]))).rejects.toMatchObject({ code: "quotes.save_conflict" });
  });
});

describe("going back", () => {
  const context = (tool: string, key = `r${++request}`) =>
    ({ tripId: "trip", actor: { memberId: "me" }, tool, args: {}, idempotencyKey: key });
  beforeEach(() => {
    db.stays = [{
      leg_id: "Kyoto", city: "Kyoto", check_in: "2027-05-13", check_out: "2027-05-16",
      rooms: 1, adults: 2, children: 0, property_name: null,
    }];
  });
  const restore = (version: number) => restoreQuote(context("quote_restore"), { version });
  const undo = (key?: string) => undoTripChange(context("trip_undo", key));
  const markup = (version: number) =>
    (db.quotes[version - 1]!.rates as Array<{ markup_percent: number }>)[0]!.markup_percent;
  const saveAt = (...percents: number[]) =>
    percents.reduce<Promise<unknown>>(
      (before, markup_percent) => before.then(() => save(quote([room({ markup_percent })]))),
      Promise.resolve(),
    );

  it("saves a copy of the old version as the newest and keeps the rest", async () => {
    await saveAt(10, 20);
    // The saved search is long gone: the copy needs only what was saved then.
    db.tickets = [];
    const result = await restore(1);
    expect(result).toMatchObject({ version: 3, undo: true, summary: "Went back to quote version 1, saved as version 3." });
    expect(db.quotes.map((_row, index) => markup(index + 1))).toEqual([10, 20, 10]);
    expect(db.quotes[2]!.quote).toEqual(db.quotes[0]!.quote);
    expect(db.quotes[2]!.sent_at).toBeNull();
  });

  it("says so when nothing would change, or the version is not there", async () => {
    await saveAt(10, 20);
    expect(await restore(2)).toMatchObject({ unchanged: true, version: 2 });
    await expect(restore(9)).rejects.toMatchObject({ code: "quotes.version_not_found" });
    expect(db.quotes).toHaveLength(2);
  });

  it("reopens a trip whose quote is with the client, and stops once they said yes", async () => {
    await saveAt(10, 20);
    db.trip.status = "quote_sent";
    expect((await restore(1)).summary).toMatch(/back in Building/);
    expect(db.trip.status).toBe("building");
    for (const status of ["booking", "confirmed", "cancelled"]) {
      db.trip.status = status;
      await expect(restore(2)).rejects.toMatchObject({ status: 409 });
      await expect(undo()).rejects.toMatchObject({ status: 409 });
    }
    expect(db.quotes).toHaveLength(3);
  });

  it("undoes one save at a time, back to the first version", async () => {
    await saveAt(10, 20, 30);
    expect(await undo("tap")).toMatchObject({ ok: true, summary: expect.stringContaining("version 3") });
    expect(markup(4)).toBe(20);
    expect(await undo("tap")).toMatchObject({ unchanged: true });
    await undo();
    expect(markup(5)).toBe(10);
    await expect(undo()).rejects.toMatchObject({ code: "trips.undo_none" });
    expect(db.quotes).toHaveLength(5);
  });

  it("undoes going back", async () => {
    await saveAt(10, 20);
    await restore(1);
    await undo();
    expect(markup(4)).toBe(20);
  });

  it("does not offer undo for a first version or a repeat", async () => {
    expect((await save(quote([room()]))).undo).toBe(false);
    expect((await save(quote([room()]))).undo).toBe(false);
    expect(db.undo).toEqual([]);
  });

  it("lists every version without cost, and reads an old one in full", async () => {
    await saveAt(10, 20);
    const newest = await getSavedQuote("trip", { memberId: "me" });
    expect(newest).toMatchObject({ version: 2, versions: [{ version: 2 }, { version: 1 }] });
    expect(JSON.stringify(newest!.versions)).not.toMatch(/cost|markup|SECRET/);
    const old = await getSavedQuote("trip", { memberId: "me" }, 1);
    expect(old!.version).toBe(1);
    expect(old!.advisor_only.rooms[0]!.markup_percent).toBe(10);
    await expect(getSavedQuote("trip", { memberId: "someone" }, 1)).rejects.toThrow();
  });
});

describe("marking it sent", () => {
  const send = () =>
    markSavedQuoteSent({ tripId: "trip", actor: { memberId: "me" }, tool: "quote_send", args: {}, idempotencyKey: "send" });
  beforeEach(() => {
    db.stays = [{
      leg_id: "Kyoto", city: "Kyoto", check_in: "2027-05-13", check_out: "2027-05-16",
      rooms: 1, adults: 2, children: 0, property_name: null,
    }];
    db.tickets = [ticket(KYOTO, { price_checked_at: new Date().toISOString() })];
  });

  it("needs no PDF, and works again for a later version", async () => {
    await save(quote([room()]));
    expect(await send()).toMatchObject({ summary: "Marked quote version 1 as sent to Demo Client." });
    expect(db.trip.status).toBe("quote_sent");
    await save(quote([room({ markup_percent: 20 })]));
    expect(await send()).toMatchObject({ summary: "Marked quote version 2 as sent to Demo Client." });
    expect(db.trip.status).toBe("quote_sent");
    expect(db.quotes.every((row) => row.sent_at)).toBe(true);
  });

  it("leaves a Trip Builder quote to its own path", async () => {
    expect(await send()).toBeNull();
  });
});

describe("when the trip changes after the quote was saved", () => {
  const stay = (city: string, check_in: string | null, check_out: string | null, patch: Record<string, unknown> = {}) => ({
    leg_id: city, city, check_in, check_out, rooms: 1, adults: 2, children: 0, property_name: null, ...patch,
  });
  const child = (stated_age: number) => ({
    party_role: "child", stated_age, date_of_birth: null,
  });
  const KYOTO_STAY = stay("Kyoto", "2027-05-13", "2027-05-16");
  const KYOTO_HOTEL = stay("Kyoto", "2027-05-13", "2027-05-16", { property_name: "Park Hyatt Kyoto" });
  const context = (tool: string, idempotencyKey: string) =>
    ({ tripId: "trip", actor: { memberId: "me" }, tool, args: {}, idempotencyKey });
  // The connector gives every quote_send on a trip the same key.
  const send = () => markSavedQuoteSent(context("quote_send", "send"));
  /** As Studio does it: the trip takes the new stays, and a sent quote goes back to Building. */
  const changeStays = (...stays: Array<Record<string, unknown>>) => {
    db.stays = stays;
    db.trip.status = "building";
    db.version += 1;
  };
  const changeTravellers = (...travellers: Array<Record<string, unknown>>) => {
    db.travellers = travellers;
    db.trip.status = "building";
    db.version += 1;
  };
  const outOfDate = async () =>
    (await getSavedQuoteBrief({
      trip: { ...db.trip, id: "trip" },
      stays: staysNow(),
      travellers: db.travellers,
    } as never))!.out_of_date;

  beforeEach(async () => {
    db.stays = [KYOTO_STAY];
    db.travellers = [];
    db.tickets = [ticket(KYOTO, { price_checked_at: new Date().toISOString() })];
    await save(quote([room()]));
  });

  it.each([
    ["new dates", [stay("Kyoto", "2027-05-14", "2027-05-17")]],
    ["another city on the same dates", [stay("Nara", "2027-05-13", "2027-05-16")]],
    ["one more city", [KYOTO_STAY, stay("Osaka", "2027-05-16", "2027-05-18")]],
    ["another party", [stay("Kyoto", "2027-05-13", "2027-05-16", { adults: 3 })]],
    ["another room count", [stay("Kyoto", "2027-05-13", "2027-05-16", { rooms: 2 })]],
    ["no stays left", []],
  ])("is out of date after %s, and cannot be marked as sent", async (_change, stays) => {
    expect(await outOfDate()).toBe(false);
    changeStays(...stays);
    expect(await outOfDate()).toBe(true);
    expect(await getSavedQuote("trip", { memberId: "me" })).toMatchObject({
      out_of_date: true, versions: [{ version: 1, out_of_date: true }],
    });
    await expect(send()).rejects.toMatchObject({ code: "quotes.out_of_date" });
    await expect(setJourneyStatus("trip", "waiting", { memberId: "me" })).rejects.toMatchObject({ code: "quotes.out_of_date" });
    expect(db.trip.status).toBe("building");
    expect(db.quotes[0]!.sent_at).toBeNull();
  });

  it("is not out of date when a city only gets a stay label or a country", async () => {
    changeStays(stay("Kyoto, Japan (arrival)", "2027-05-13", "2027-05-16"));
    expect(await outOfDate()).toBe(false);
  });

  it("is valid again when the dates go back, and the same version can be marked as sent again", async () => {
    await send();
    changeStays(stay("Kyoto", "2027-05-14", "2027-05-17"));
    await expect(send()).rejects.toMatchObject({ code: "quotes.out_of_date" });
    changeStays(KYOTO_STAY);
    expect(await outOfDate()).toBe(false);
    expect(await send()).toMatchObject({ summary: "Marked quote version 1 as sent to Demo Client." });
    expect(db.trip.status).toBe("quote_sent");
  });

  it("does nothing when it is marked as sent twice", async () => {
    await send();
    expect(await send()).toMatchObject({ unchanged: true });
    db.trip.status = "waiting_on_client";
    expect(await send()).toMatchObject({ unchanged: true });
    expect(db.trip.status).toBe("waiting_on_client");
  });

  it("is up to date once the same wording is saved again for the new plan", async () => {
    changeStays(stay("Nara", "2027-05-13", "2027-05-16"));
    expect(await save(quote([room()]))).toMatchObject({ version: 2 });
    expect(await outOfDate()).toBe(false);
    expect(await send()).toMatchObject({ summary: "Marked quote version 2 as sent to Demo Client." });
  });

  it("says so when an earlier version made for other cities is brought back", async () => {
    changeStays(stay("Nara", "2027-05-13", "2027-05-16"));
    await save(quote([room({ markup_percent: 20 })]));
    const result = await restoreQuote(context("quote_restore", "back"), { version: 1 });
    expect(result.summary).toMatch(/out of date/i);
    expect(await outOfDate()).toBe(true);
  });

  it("keeps the trip's stays out of the client's quote", async () => {
    expect((await getSavedQuote("trip", { memberId: "me" }))!.quote).not.toHaveProperty("trip_stays");
  });

  it("checks a version saved before this rule by its dates and guests", async () => {
    delete (db.quotes[0]!.quote as Record<string, unknown>).trip_stays;
    expect(await outOfDate()).toBe(false);
    changeStays(stay("Kyoto", "2027-05-14", "2027-05-17"));
    expect(await outOfDate()).toBe(true);
  });

  it("does not hold dates added later against a quote saved without them", async () => {
    db.stays = [stay("Kyoto", null, null)];
    await save(quote([room({ markup_percent: 20 })]));
    changeStays(KYOTO_STAY);
    expect(await outOfDate()).toBe(false);
  });

  it("can be sent when the stay already named a hotel that is not in the quote", async () => {
    // For example, the named hotel is full, so the quote offers others.
    changeStays({ ...KYOTO_STAY, hotel: "Aman Kyoto" });
    await save(quote([room({ markup_percent: 20 })]));
    expect(await outOfDate()).toBe(false);
    await send();
    expect(db.trip.status).toBe("quote_sent");
  });

  it("stays valid when the stay moves to another hotel in the quote, not to one outside it", async () => {
    changeStays({ ...KYOTO_STAY, hotel: "Aman Kyoto" });
    await save(quote([room({ markup_percent: 20 })]));
    changeStays({ ...KYOTO_STAY, hotel: "Park Hyatt Kyoto" });
    expect(await outOfDate()).toBe(false);
    changeStays({ ...KYOTO_STAY, hotel: "Hoshinoya Kyoto" });
    expect(await outOfDate()).toBe(true);
  });

  it("can be sent from a trip with no stays yet, and fits the stays added for it", async () => {
    changeStays();
    await save(quote([room({ markup_percent: 20 })]));
    expect(await outOfDate()).toBe(false);
    changeStays(KYOTO_STAY);
    expect(await outOfDate()).toBe(false);
    changeStays(KYOTO_STAY, stay("Osaka", "2027-05-16", "2027-05-18"));
    expect(await outOfDate()).toBe(true);
  });

  it("leaves a quote the client accepted alone", async () => {
    changeStays(stay("Kyoto", "2027-05-14", "2027-05-17"));
    db.trip.status = "booking";
    expect(await outOfDate()).toBe(false);
  });

  it("is out of date after a child age change, and current again when the age goes back", async () => {
    db.stays = [stay("Kyoto", "2027-05-13", "2027-05-16", { children: 1 })];
    db.travellers = [child(6)];
    db.tickets = [ticket(KYOTO, { children: 1, child_ages: [6], price_checked_at: new Date().toISOString() })];
    db.quotes = [];
    await save(quote([room()]));
    expect(await outOfDate()).toBe(false);
    changeTravellers(child(12));
    expect(await outOfDate()).toBe(true);
    await expect(send()).rejects.toMatchObject({ code: "quotes.out_of_date" });
    changeTravellers(child(6));
    expect(await outOfDate()).toBe(false);
  });

  it("is out of date after the stay hotel changes, and current again when the hotel goes back", async () => {
    db.stays = [KYOTO_HOTEL];
    db.quotes = [];
    await save(quote([room()]));
    expect(await outOfDate()).toBe(false);
    changeStays(stay("Kyoto", "2027-05-13", "2027-05-16", { property_name: "Aman Kyoto" }));
    expect(await outOfDate()).toBe(true);
    await expect(send()).rejects.toMatchObject({ code: "quotes.out_of_date" });
    changeStays(KYOTO_HOTEL);
    expect(await outOfDate()).toBe(false);
  });

  it("is out of date when a later stay hotel is not the hotel on the quote", async () => {
    expect(await outOfDate()).toBe(false);
    changeStays(stay("Kyoto", "2027-05-13", "2027-05-16", { property_name: "Aman Kyoto" }));
    expect(await outOfDate()).toBe(true);
    changeStays(KYOTO_HOTEL);
    expect(await outOfDate()).toBe(false);
  });

  it("is out of date when an older quote with no stay list no longer covers every stay", async () => {
    delete (db.quotes[0]!.quote as Record<string, unknown>).trip_stays;
    changeStays(KYOTO_STAY, stay("Osaka", "2027-05-16", "2027-05-18"));
    expect(await outOfDate()).toBe(true);
  });
});

describe("the connector's quote tools", () => {
  it("are save, get and send, each with a permission", () => {
    const names = listTeamMcpTools().map((tool) => tool.name);
    expect(names.filter((name) => name.startsWith("quote_")).sort()).toEqual(["quote_get", "quote_restore", "quote_save", "quote_send"]);
    expect(names).toContain("booking_record");
    expect(teamMcpToolPermission("booking_record")).toBe("bookings.write");
    expect(names).not.toContain("rates_use_pasted_quote");
    for (const name of names) expect(teamMcpToolPermission(name)).toBeTruthy();
  });

  it("leave Trip Builder's chat as it was", () => {
    const names = TRIP_AGENT_TOOLS.map((tool) => tool.name);
    expect(names).toContain("quote_add_options");
    expect(names).not.toContain("quote_save");
  });

  it("check the whole quote before it reaches Studio", () => {
    const schema = findTeamMcpTool("quote_save")!.inputSchema;
    const trip_id = KYOTO;
    const parse = (rooms: Array<Record<string, unknown>>, extra = {}) =>
      schema.safeParse({ trip_id, title: "Kyoto", hotels: [{ hotel: "Park Hyatt", rooms }], ...extra }).success;
    expect(parse([room()])).toBe(true);
    expect(parse([room({ markup_percent: undefined })])).toBe(false);
    expect(parse([room({ client_price: 10 })])).toBe(false);
    expect(parse([room({ rate_ref: undefined })])).toBe(false);
    expect(parse([room({ cost: 100 })])).toBe(false);
    expect(parse([])).toBe(false);
    expect(findAgentTool("quote_save")!.schema.safeParse(quote([room()])).success).toBe(true);
  });
});

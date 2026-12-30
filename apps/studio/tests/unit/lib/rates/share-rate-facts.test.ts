import { describe, expect, it } from "vitest";
import { teamMcpOutputSchema } from "../../../../../../packages/ai/src/mcp/team-connector-output";
import { TEAM_MCP_TOOL_DESCRIPTIONS } from "../../../../../../packages/ai/src/mcp/team-connector-descriptions";
import { ADVISOR_SKILL_RULES } from "../../../../../../packages/ai/src/skills/advisor-skill";
import { slimTeamMcpRateSearchHotels } from "../../../../../../packages/domain/src/rates/mcp-rate-payload";
import {
  shareRateFacts,
  type SharedRateFacts,
} from "../../../../../../packages/domain/src/rates/share-rate-facts";

type Row = Record<string, unknown>;

const night = (start: string, end: string, amount: number, currency = "THB") => ({
  start,
  end,
  amount,
  currency,
});

function rate(ref: string, over: Row = {}): Row {
  return {
    room_name: "Deluxe Room",
    bed: "1 x King Bed",
    rate_ref: ref,
    stay_total: 60000,
    average_nightly: 20000,
    currency: "THB",
    meal: "Room only",
    refundable: true,
    cancel_deadline: "2027-05-12",
    cancellation_summary: "Refundable; deadline 2027-05-12",
    payment: "Guarantee required",
    rate_plan_name: "ROOM RATE",
    rate_terms: "INCLUDES TAXES AND SURCHARGES",
    inclusions: ["Free wifi"],
    nightly_rates: [
      night("2027-05-13", "2027-05-14", 18500),
      night("2027-05-14", "2027-05-16", 17500),
    ],
    ...over,
  };
}

/** Put every fact back on its row, the way the connector tells Claude to read it. */
function readBack(shared: SharedRateFacts): Row[] {
  return shared.rooms.flatMap((room) => {
    const { rates, client_fit: _fit, ...roomFacts } = room;
    return (rates as Row[]).map((row) => ({
      ...shared.every_rate,
      ...roomFacts,
      ...shared.plans?.[String(row.rate_plan_name ?? "")],
      ...row,
    }));
  });
}

const nightsAsText = (row: Row): Row => ({
  ...row,
  nightly_rates: (row.nightly_rates as Row[]).map((n) => `${n.start} to ${n.end}: ${n.amount}`),
});

const advance = {
  rate_plan_name: "ADVANCE PURCHASE",
  refundable: false,
  cancel_deadline: null,
  cancellation_summary: "Non-refundable",
  payment: "Deposit required",
};
const suite = { room_name: "River Suite", bed: "2 x Twin Bed" };

const fit = {
  status: "fits",
  fits: [{ kind: "prefer", label: "River view" }],
  watch: [],
  unconfirmed: [],
};

const rooms = (): Row[] => [
  {
    room_name: "Deluxe Room",
    bed: "1 x King Bed",
    rates: [rate("a"), rate("b", { ...advance, stay_total: 45000 })],
  },
  {
    room_name: "River Suite",
    bed: "2 x Twin Bed",
    client_fit: fit,
    rates: [
      rate("c", { ...suite, stay_total: 90000 }),
      rate("d", { ...suite, ...advance, stay_total: 70000 }),
    ],
  },
];

describe("shareRateFacts", () => {
  it("loses no rate, room, plan, or fact", () => {
    const before = rooms().flatMap((room) => room.rates as Row[]).map(nightsAsText);
    expect(readBack(shareRateFacts(rooms()))).toEqual(before);
  });

  it("says each repeated fact once, in the place it belongs", () => {
    const shared = shareRateFacts(rooms());
    expect(shared.every_rate).toEqual(
      expect.objectContaining({ currency: "THB", rate_terms: "INCLUDES TAXES AND SURCHARGES" }),
    );
    expect(shared.plans?.["ADVANCE PURCHASE"]).toEqual({
      cancellation_summary: "Non-refundable",
      payment: "Deposit required",
    });
    expect(Object.keys((shared.rooms[0]!.rates as Row[])[0]!)).not.toContain("payment");
    expect(JSON.stringify(shared).length).toBeLessThan(JSON.stringify(rooms()).length);
  });

  it("always keeps price, meal, refund, deadline, and plan name on the row", () => {
    for (const room of shareRateFacts(rooms()).rooms) {
      for (const row of room.rates as Row[]) {
        for (const key of [
          "rate_ref",
          "stay_total",
          "average_nightly",
          "meal",
          "refundable",
          "cancel_deadline",
          "rate_plan_name",
        ]) {
          expect(row).toHaveProperty(key);
        }
      }
    }
  });

  it("does not lift a fact that is missing on even one rate", () => {
    const list = rooms();
    delete (list[0]!.rates as Row[])[0]!.payment;
    delete (list[0]!.rates as Row[])[0]!.inclusions;
    const shared = shareRateFacts(list);
    expect(shared.every_rate).not.toHaveProperty("inclusions");
    expect(readBack(shared)[0]).not.toHaveProperty("payment");
    expect(readBack(shared)[0]).not.toHaveProperty("inclusions");
  });

  it("keeps a room name on the rate when the room row says something else", () => {
    const list = rooms();
    list[0]!.room_name = "Deluxe";
    const back = readBack(shareRateFacts(list));
    expect(back.map((row) => row.room_name)).toEqual([
      "Deluxe Room",
      "Deluxe Room",
      "River Suite",
      "River Suite",
    ]);
  });

  it("never lets a plan carry a room fact into another room", () => {
    const shared = shareRateFacts(rooms());
    for (const facts of Object.values(shared.plans ?? {})) {
      expect(facts).not.toHaveProperty("room_name");
      expect(facts).not.toHaveProperty("bed");
    }
  });

  it("handles one rate, no rates, and rates with no plan name", () => {
    const one = [{ room_name: "Villa", rates: [rate("x", { room_name: "Villa" })] }];
    expect(readBack(shareRateFacts(one))).toEqual([
      nightsAsText(rate("x", { room_name: "Villa" })),
    ]);
    expect(shareRateFacts([])).toEqual({ rooms: [] });
    expect(shareRateFacts([{ room_name: "Villa", rates: [] }]).rooms[0]!.rates).toEqual([]);

    const unnamed = rooms();
    for (const row of unnamed[0]!.rates as Row[]) delete row.rate_plan_name;
    const before = unnamed.flatMap((room) => room.rates as Row[]).map(nightsAsText);
    expect(readBack(shareRateFacts(unnamed))).toEqual(before);
  });

  it("leaves nightly prices alone when a night is in another currency", () => {
    const nights = [night("2027-05-13", "2027-05-14", 500, "USD")];
    const shared = shareRateFacts([{ room_name: "Villa", rates: [rate("x", { nightly_rates: nights })] }]);
    expect((shared.rooms[0]!.rates as Row[])[0]!.nightly_rates).toEqual(nights);
  });

  it("the connector text tells Claude how to read a shared fact", () => {
    for (const text of [ADVISOR_SKILL_RULES, TEAM_MCP_TOOL_DESCRIPTIONS.rates_search!]) {
      expect(text).toContain("every_rate");
      expect(text).toContain("plans[rate_plan_name]");
    }
  });

  it("does not change the rows it was given", () => {
    const list = rooms();
    shareRateFacts(list);
    expect(list).toEqual(rooms());
  });
});

describe("rates_search reply", () => {
  it("carries the shared facts and passes the connector's reply check", () => {
    const [hotel] = slimTeamMcpRateSearchHotels([
      { hotel: "Demo Hotel", status: "ok", rooms: rooms(), hotel_facts: null },
    ]);
    expect(hotel!.every_rate).toHaveProperty("currency", "THB");
    expect(hotel!.plans).toHaveProperty(["ADVANCE PURCHASE", "payment"], "Deposit required");
    expect((hotel!.rooms as Row[]).flatMap((room) => room.rates as Row[])).toHaveLength(4);
    // Fit belongs to the room, so it is said on the room and not on each rate.
    const [, river] = hotel!.rooms as Row[];
    expect(river!.client_fit).toEqual(fit);
    expect((river!.rates as Row[])[0]).not.toHaveProperty("client_fit");
    expect(
      teamMcpOutputSchema("rates_search").safeParse({ hotels: [hotel] }).error?.issues,
    ).toBeUndefined();
  });
});

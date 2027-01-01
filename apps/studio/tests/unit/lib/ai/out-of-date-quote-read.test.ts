import { describe, expect, it } from "vitest";

import { toTeamMcpTripRead } from "../../../../../../packages/ai/src/mcp/to-team-mcp-trip";

function read(out_of_date: boolean, status = "building") {
  return toTeamMcpTripRead({
    detail: {
      trip: { id: "trip", status }, client: null, travellers: [], family_suggestions: [], stays: [], stay: null,
      rates: { candidates: [], selected: null }, options_quote: {}, quote: {}, pricing_locked: false,
    },
    planningStatus: { shops: [], quote: {}, pdf: { status: null, has_file: false, stale: false } },
    planningPack: null, stage: null, readiness: [], openRateOffers: [],
    savedQuote: { version: 1, title: "Kyoto", saved_at: "", sent_at: null, out_of_date, rooms: [] },
  } as unknown as Parameters<typeof toTeamMcpTripRead>[0]);
}

describe("a trip with a saved quote, as Claude reads it", () => {
  it("asks for an update when the quote is out of date", () => {
    expect(read(true)).toMatchObject({ next_action: "update_quote", flags: { quote_out_of_date: true } });
  });

  it("asks for a review when it still fits", () => {
    expect(read(false)).toMatchObject({ next_action: "review_quote", flags: { quote_out_of_date: false } });
    expect(read(false, "quote_sent").next_action).toBe("continue_planning");
  });
});

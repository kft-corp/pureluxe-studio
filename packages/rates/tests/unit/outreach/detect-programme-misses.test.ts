import { describe, expect, it } from "vitest";

import { detectProgrammeRateMisses } from "../../../src/outreach";
import { CODES, negotiatedEmpty, publicOk } from "./fixtures";

const run = (results: Parameters<typeof detectProgrammeRateMisses>[0]["results"]) =>
  detectProgrammeRateMisses({ results, programme_codes: ["V2M"], negotiated_rate_codes: CODES });

describe("detectProgrammeRateMisses", () => {
  it("flags Serandipians when public rates exist and the negotiated shop answered with none", () => {
    expect(run([publicOk(), negotiatedEmpty()])).toEqual([
      { programme_code: "V2M", programme_label: "Serandipians", sabre_hotel_code: "313319", public_rate_count: 1 },
    ]);
  });

  it("flags when other programmes came back but not Serandipians", () => {
    const neg = negotiatedEmpty({ outcome: "rates", returned_plan_codes: ["V8M"] });
    expect(run([publicOk(), { ...neg, status: "ok" }])).toHaveLength(1);
  });

  it("does not flag when the Serandipians rate came back", () => {
    const neg = negotiatedEmpty({ outcome: "rates", returned_plan_codes: ["V2M"] });
    expect(run([publicOk(), { ...neg, status: "ok" }])).toEqual([]);
  });

  it("does not flag a hotel that is not on Sabre (no shop ran)", () => {
    const pub = { source: "gds_public" as const, status: "empty" as const, quotes: [], message: "no hotel code" };
    const neg = { source: "gds_negotiated" as const, status: "empty" as const, quotes: [] };
    expect(run([pub, neg])).toEqual([]);
  });

  it("does not flag when the public shop found nothing (sold out / no inventory)", () => {
    const pub = { ...publicOk({ outcome: "no_rates", returned_plan_codes: [] }), status: "empty" as const, quotes: [] };
    expect(run([pub, negotiatedEmpty()])).toEqual([]);
  });

  it("does not flag when public rates are all unavailable", () => {
    const pub = publicOk();
    pub.quotes = [{ rate_source_code: "gds_public", availability_status: "unavailable" }];
    expect(run([pub, negotiatedEmpty()])).toEqual([]);
  });

  it("does not flag on a negotiated search error", () => {
    expect(run([publicOk(), negotiatedEmpty({ outcome: "error" })])).toEqual([]);
  });

  it("does not flag when Serandipians was not asked for", () => {
    expect(run([publicOk(), negotiatedEmpty({ requested_plan_codes: ["V8M"] })])).toEqual([]);
  });

  it("does not flag when negotiated rates had no plan code (can't tell programmes apart)", () => {
    const neg = negotiatedEmpty({ outcome: "rates", returned_plan_codes: [], unlabelled_quotes: 2 });
    expect(run([publicOk(), { ...neg, status: "ok" }])).toEqual([]);
  });

  it("does not flag multi-occupancy shops or mismatched hotel codes", () => {
    expect(run([publicOk(), negotiatedEmpty({ multi_shop: true, outcome: "error" })])).toEqual([]);
    expect(run([publicOk(), negotiatedEmpty({ hotel_code: "999" })])).toEqual([]);
  });

  it("does not flag when negotiated rates were skipped", () => {
    expect(run([publicOk()])).toEqual([]);
  });
});

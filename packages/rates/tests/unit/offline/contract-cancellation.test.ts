import { describe, expect, it } from "vitest";

import { cancellationSummaryForStay, contractCancelDeadline } from "../../../src";

// Same shape as the Kanuhura contract: one rule per season, under payment_rules.
const kanuhura = {
  schema_version: 2,
  payment_rules: [
    { season: "peak", prepay_days: 90, cancel_days: 90, charge_pct: 100 },
    { season: "high", prepay_days: 30, cancel_days: 30, charge_pct: 100 },
    { season: "low", prepay_days: 14, cancel_days: 14, charge_pct: 100 },
    { season: "shoulder", prepay_days: 21, cancel_days: 21, charge_pct: 100 },
  ],
};

describe("contract cancellation for one stay", () => {
  it("states only the season the stay is priced in, with its date", () => {
    expect(cancellationSummaryForStay(kanuhura, ["low"])).toBe(
      "Low: cancel within 14 days and the charge is 100%.",
    );
    expect(contractCancelDeadline(kanuhura, "2027-06-15", ["low"])).toBe("2027-06-01");
  });

  it("uses the stricter date when a stay crosses two seasons", () => {
    expect(cancellationSummaryForStay(kanuhura, ["High", "low"])).toBe(
      "High: cancel within 30 days and the charge is 100%. Low: cancel within 14 days and the charge is 100%.",
    );
    expect(contractCancelDeadline(kanuhura, "2027-06-15", ["High", "low"])).toBe("2027-05-16");
  });

  it("does not guess a date for a season the contract does not name", () => {
    expect(contractCancelDeadline(kanuhura, "2027-06-15", ["festive"])).toBeNull();
    expect(contractCancelDeadline(kanuhura, "2027-06-15")).toBeNull();
    expect(cancellationSummaryForStay(kanuhura, ["festive"])).toContain("Peak:");
  });

  it("ends free cancellation at the first charge when charges step up", () => {
    const stepped = {
      schema_version: 2,
      cancellation: [
        { text: "", audience: "client", cancel_days: 30, charge_pct: 50 },
        { text: "", audience: "client", cancel_days: 14, charge_pct: 100 },
      ],
    };
    expect(contractCancelDeadline(stepped, "2027-06-15", ["low"])).toBe("2027-05-16");
  });
});

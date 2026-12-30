import { describe, expect, it } from "vitest";

import {
  benefitLinesFromPriceCheck,
  lineAppliesToStay,
} from "@pureluxe/domain";

const lines = (inclusions: string[]) =>
  benefitLinesFromPriceCheck({
    roomDescription: null,
    inclusions,
    checkIn: "2027-03-10",
    checkOut: "2027-03-14",
  });

describe("benefits are not lost to word filters", () => {
  it.each([
    "USD 100 hotel credit, inclusive of tax",
    "Guests may enjoy a complimentary room upgrade",
    "Upgrade may be offered at check-in",
  ])("keeps %j", (line) => {
    expect(lines([line])).toEqual([line]);
  });

  it.each([
    "10% service charge and VAT",
    "Breakfast credit subject to 10% tax",
    "Commissionable at 10%",
    "Spa credit valid 1 May to 30 June",
    "Free dinner from May to October",
    "SPA CREDIT MAY 2027",
  ])("still drops %j", (line) => {
    expect(lines([line])).toEqual([]);
  });

  it("keeps a May offer for a May stay", () => {
    expect(lineAppliesToStay("Spa credit in May", "2027-05-10", "2027-05-12")).toBe(true);
  });
});

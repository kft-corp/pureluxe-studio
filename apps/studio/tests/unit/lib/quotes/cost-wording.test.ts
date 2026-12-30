import { describe, expect, it } from "vitest";

import type { SavedQuote, SavedQuoteRate } from "@pureluxe/db";
import { optionsQuoteFromTrip, type TripDetail } from "@pureluxe/domain";

import {
  clientPaymentText,
  costAmountsIn,
  costShownInQuote,
  moneyIn,
  type CostFacts,
} from "../../../../../../packages/domain/src/quotes/cost-wording";

// 4 nights, 1 room, cost 4,000, client pays 4,600 (15%).
const facts: CostFacts = {
  cost: 4000, currency: "USD", clientPrice: 4600, clientCurrency: "USD", rooms: 1, nights: 4,
};

describe("money in a text", () => {
  it.each([
    ["Deposit USD 2,000 due", [2000]],
    ["Deposit required ($2,000.00)", [2000]],
    ["Pay 2000 USD now", [2000]],
    ["Until 10 May 2027 USD 500 applies", [500]],
    ["usd 750 or Rs. 2,00,000 or US$90", [750, 200000, 90]],
    ["Free cancellation until 10 May 2027, 6 PM. 100% after.", []],
    ["45 SQM room, 2 adults, 3 nights", []],
  ])("%s", (text, amounts) => {
    expect(moneyIn(text).map((row) => row.amount)).toEqual(amounts);
  });

  it("takes plain numbers in terms, but not years, times, or percentages", () => {
    expect(moneyIn("2000 deposit by 1 May 2027 at 18:00, or 2027-05-01, or 100%", true).map((row) => row.amount)).toEqual([2000]);
    expect(moneyIn("Before May 10, 2027", true)).toEqual([]);
  });
});

describe("finding our cost in client wording", () => {
  it.each([
    ["the whole stay", "Total is USD 4,000.", false],
    ["one night", "USD 1,000 per night", false],
    ["a half deposit", "Deposit of $2,000 at booking.", true],
    ["a penalty of two nights", "Cancelling costs 2,000 USD.", true],
    ["a plain number in terms", "Deposit 2000 at booking", true],
  ])("catches %s", (_what, text, terms) => {
    expect(costAmountsIn(text, facts, terms)).toHaveLength(1);
  });

  it.each([
    ["the client's own price", "Total is USD 4,600.", false],
    ["a deposit worked out on the client price", "Deposit of USD 2,300 at booking.", true],
    ["a percentage", "50% deposit at booking.", true],
    ["a number of nights", "One night is charged.", true],
    ["another currency", "EUR 4,000 minimum spend", false],
    ["a credit that happens to be part of the cost", "USD 400 resort credit", false],
  ])("allows %s", (_what, text, terms) => {
    expect(costAmountsIn(text, facts, terms)).toEqual([]);
  });

  it("reads the share in the text, when a part of our cost equals another part of the client price", () => {
    // At a 25% markup, half of our cost is 40% of what the client pays.
    const at25 = { ...facts, clientPrice: 5000 };
    for (const text of [
      "A 50% deposit of USD 2,000 is due now.",
      "Deposit of USD 2,000 (50 per cent) at booking.",
      "Two nights (USD 2,000) are charged.",
    ]) {
      expect(costAmountsIn(text, at25, true)).toEqual(["USD 2,000"]);
    }
    expect(costAmountsIn("A 40% deposit of USD 2,000 is due now.", at25, true)).toEqual([]);
    expect(costAmountsIn("A 60% deposit of USD 3,000, then USD 2,000.", at25, true)).toEqual([]);
    expect(costAmountsIn("Deposit of USD 2,000 at booking.", at25, true)).toEqual([]);
  });

  it("knows an odd supplier deposit, but not a resort fee", () => {
    const supplierTerms = ["Deposit USD 1,234.50 required. Resort fee USD 45 per night."];
    expect(costAmountsIn("Deposit USD 1,234.50", { ...facts, supplierTerms }, true)).toHaveLength(1);
    expect(costAmountsIn("Resort fee USD 45 per night", { ...facts, supplierTerms }, true)).toEqual([]);
  });

  it("allows a credit the supplier lists, even when it equals a night's cost", () => {
    const text = "USD 1,000 dining credit";
    expect(costAmountsIn(text, facts)).toHaveLength(1);
    expect(costAmountsIn(text, { ...facts, inclusions: [text] })).toEqual([]);
  });

  it("has nothing to hide when the client pays our cost", () => {
    expect(costAmountsIn("Deposit USD 2,000", { ...facts, clientPrice: 4000 }, true)).toEqual([]);
  });
});

const room = (patch = {}) => ({
  rate_ref: "a", room: "Deluxe", guests: null, check_in: "2027-05-10", check_out: "2027-05-14",
  rooms: 1, adults: 2, children: 0, meal: "Breakfast", inclusions: [], cancellation: null, payment: null,
  notes: [], client_price: 4600, currency: "USD", ...patch,
});
const rate = (patch = {}) => ({
  rate_ref: "a", rooms: 1, check_in: "2027-05-10", check_out: "2027-05-14", cost: 4000, currency: "USD",
  client_price: 4600, client_currency: "USD", markup_percent: 15, price_check: null, rate_option: null, ...patch,
}) as unknown as SavedQuoteRate;
const quote = (rooms: Array<ReturnType<typeof room>>, patch = {}) =>
  ({
    title: "Bali", intro: null, extras: [], notes: [],
    hotels: [{ hotel: "Demo Hotel", city: null, about: null, notes: [], rooms }], ...patch,
  }) as SavedQuote;

describe("checking a whole quote", () => {
  it("passes a clean one", () => {
    const clean = room({
      payment: "50% deposit at booking, the rest at the hotel.",
      cancellation: "Free cancellation ended on 20 December 2026. Cancelling now costs one night.",
    });
    expect(costShownInQuote(quote([clean]), [rate()])).toEqual([]);
  });

  it("names each place", () => {
    const found = costShownInQuote(
      quote([room({ payment: "Deposit USD 2,000." })], {
        intro: "Our 15% markup is included.",
        extras: [{ title: "Transfer", details: "net rate", client_price: 100, currency: "USD" }],
      }),
      [rate()],
    );
    expect(found).toHaveLength(3);
    expect(found.join("\n")).toMatch(/Deluxe at Demo Hotel, payment, shows USD 2,000/);
  });

  it("uses the confirmed terms, and each room's own rate", () => {
    const checked = rate({
      price_check: { confirmed: { guarantee_rule: "Deposit 777.00", nightly_rates: [{ amount: 1111 }] } },
    });
    const other = rate({ rate_ref: "b", cost: 9000, client_price: 9900 });
    expect(costShownInQuote(quote([room({ payment: "USD 777 now" }), room()]), [checked, other])).toHaveLength(1);
    expect(costShownInQuote(quote([room({ notes: ["USD 1,111 on Friday"] }), room()]), [checked, other])).toHaveLength(1);
    expect(costShownInQuote(quote([room(), room({ payment: "USD 777 now" })]), [checked, other])).toEqual([]);
  });
});

describe("Trip Builder's PDF", () => {
  it("replaces only the sentence with the amount", () => {
    expect(clientPaymentText("Credit card required. Deposit USD 2,000.00 due at booking.", facts)).toBe(
      "Credit card required. A deposit is required. The amount will be confirmed before booking.",
    );
    expect(clientPaymentText("Prepay USD 4,000.", facts)).toBe("Payment terms will be confirmed before booking.");
    expect(clientPaymentText("30% deposit. Resort fee USD 45 per night at the hotel.", facts)).toBe(
      "30% deposit. Resort fee USD 45 per night at the hotel.",
    );
  });

  it("does not print a supplier deposit at our cost", () => {
    const stay = {
      leg_id: "leg", city: "Bali", check_in: "2027-05-10", check_out: "2027-05-14", property_id: null,
      property_name: "Demo Hotel", destination_profile_id: null, adults: 2, children: 0, rooms: 1,
    };
    const line = {
      id: "row", leg_id: "leg", selected: false, title: "Demo Hotel", subtitle: "Deluxe · Breakfast",
      property_name: "Demo Hotel", currency: "USD", cost_internal: 4000, sell_amount: 4600,
      cancellation_policy: null, payment_policy: "Deposit required (USD 1,234.00)", season_code: null,
      inclusions: [], extracted_raw: {}, rate_note: null, contract_id: null, max_adults: 2, max_children: 0,
      option_rank: 1, status: "candidate", quoted: true,
    };
    const detail = {
      trip: { id: "trip", title: "Bali", status: "building" }, client: null, travellers: [],
      stay, stays: [stay], rates: { candidates: [line], selected: null },
    } as unknown as TripDetail;
    const text = JSON.stringify(optionsQuoteFromTrip(detail, null, null));
    expect(text).toContain("A deposit is required.");
    expect(text).not.toMatch(/1,234|4,000/);
  });
});

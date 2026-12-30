import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  optionsQuoteFromTrip,
  packTeamRateHotel,
  teamRateOptionFromNormalized,
  type TripDetail,
} from "@pureluxe/domain";
import {
  mapHotelPriceCheckResponse,
  strictestCancelFacts,
  toLineItemFields,
  type NormalizedRateOption,
} from "@pureluxe/rates";
import {
  advisorCancelText,
  cancelTermsToday,
  clientCancelText,
} from "@pureluxe/shared";

const NOW = new Date("2026-12-30T06:30:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

function option(
  raw: Record<string, unknown>,
  cancellation_summary: string | null,
): NormalizedRateOption {
  return {
    property_id: "hotel-1",
    property_name: "Demo Hotel",
    room_name: "Deluxe Room",
    board: "Room only",
    check_in: "2027-01-03",
    check_out: "2027-01-06",
    currency: "USD",
    cost_internal: 2797.14,
    rate_source_code: "gds_public",
    inclusions: [],
    cancellation_summary,
    payment_summary: null,
    availability_status: "available",
    recommended: false,
    raw,
  };
}

// Four Seasons Bangkok, 3 to 6 Jan 2027, as Sabre returned it on 30 Dec 2026.
const bangkok = option(
  { refundable: true, cancel_deadline: "2026-12-20", cancel_penalty_nights: 1 },
  "Refundable; deadline 2026-12-20; then 1 night charge",
);

describe("a free-cancellation date that has passed", () => {
  it("is stated as ended to the advisor and the client", () => {
    const row = teamRateOptionFromNormalized(bangkok, "ref-1");
    expect(row.refundable).toBe(false);
    expect(row.cancellation_summary).toBe(
      "Free cancellation ended on 20 December 2026; then 1 night charge",
    );
    expect(row.rate_kind).not.toBe("Free cancel");
    expect(
      clientCancelText({ refundable: true, deadline: "2026-12-20", penaltyNights: 1 }),
    ).toBe("Free cancellation ended on 20 December 2026. Cancelling now costs one night.");
  });

  it("never drops the rate, even when only refundable rates were asked for", () => {
    const packed = packTeamRateHotel({
      hotel: "Demo Hotel",
      options: [bangkok],
      resultIds: ["ref-1"],
      refundableOnly: true,
    });
    expect(packed.options.map((row) => row.rate_ref)).toEqual(["ref-1"]);
  });

  it("does not tag the saved room as free cancel", () => {
    expect(toLineItemFields(bangkok).subtitle).toBe(
      "Deluxe Room · Room only · Cancellation charges apply",
    );
    expect(toLineItemFields(bangkok).cancellation_policy).toBe(bangkok.cancellation_summary);
  });

  it("reads the same after it was saved and read back", () => {
    const once = advisorCancelText({
      refundable: true,
      deadline: "2026-12-20",
      summary: bangkok.cancellation_summary,
    });
    expect(advisorCancelText({ refundable: false, deadline: "2026-12-20", summary: once })).toBe(once);
    expect(cancelTermsToday({ refundable: false, summary: once }).state).toBe("ended");
  });
});

describe("deadline clock", () => {
  it.each([
    ["2026-12-30", "free"],
    ["2026-12-29", "ended"],
    ["2026-12-30T18:00:00", "free"],
    ["2026-12-30T11:00:00", "ended"],
    ["2026-12-30T15:00:00+09:00", "ended"],
    ["2026-12-30T07:00:00Z", "free"],
    ["2027-01-03", "free"],
  ])("%s is %s", (deadline, state) => {
    expect(cancelTermsToday({ refundable: true, deadline }).state).toBe(state);
  });
});

describe("a rate whose own text says it is non-refundable", () => {
  const check = (roomText: string, planName = "PREPAY AND SAVE WITH") =>
    mapHotelPriceCheckResponse(
      {
        HotelPriceCheckRS: {
          PriceCheckInfo: {
            BookingKey: "test",
            HotelRateInfo: {
              Rooms: {
                Room: [
                  {
                    RoomDescription: { Name: "Deluxe Room", Text: [roomText] },
                    RatePlans: {
                      RatePlan: [
                        {
                          RatePlanName: planName,
                          ConvertedRateInfo: {
                            AmountAfterTax: 2596.86,
                            CurrencyCode: "USD",
                            CancelPenalties: {
                              CancelPenalty: [
                                {
                                  Refundable: true,
                                  Deadline: {
                                    OffsetTimeUnit: "Day",
                                    OffsetUnitMultiplier: 15,
                                    OffsetDropTime: "BeforeArrival",
                                  },
                                },
                              ],
                            },
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      },
      "test",
      "2027-01-14",
    ).confirmed;

  it("beats Sabre's refundable flag (Six Senses Kyoto, Prepay and Save)", () => {
    const confirmed = check(
      "PREPAY AND SAVE UP TO 33 PERCENT OFF BEST FLEXIBLE RATE AND COMPLIMENTARY BREAKFAST. A NON REFUNDABLE DEPOSIT OF THE FULL STAY IS REQUIRED UPON CONFIRMATION.",
    );
    expect(confirmed?.refundable).toBe(false);
    expect(confirmed?.cancellation_deadline).toBeNull();
    expect(confirmed?.cancellation_policy).toBe("Non-refundable");
  });

  it.each([
    "Deposit is non-refundable within 14 days of arrival.",
    "Rate becomes non-refundable after 1 January.",
    "A one night non-refundable deposit is due.",
    "Flexible rate with breakfast.",
  ])("leaves a conditional or partial rule alone: %s", (text) => {
    const confirmed = check(text, "FLEXIBLE");
    expect(confirmed?.refundable).toBe(true);
    expect(confirmed?.cancellation_deadline).toBe("2026-12-30");
  });
});

describe("a stay booked as two rooms", () => {
  it("is non-refundable when either room is", () => {
    expect(
      strictestCancelFacts([
        { refundable: true, cancel_deadline: "2027-05-10" },
        { refundable: false, cancel_deadline: null },
      ]),
    ).toEqual({ refundable: false, cancel_deadline: null });
  });

  it("uses the earliest date when both are refundable", () => {
    expect(
      strictestCancelFacts([
        { refundable: true, cancel_deadline: "2027-05-10" },
        { refundable: true, cancel_deadline: "2027-05-07" },
      ]),
    ).toEqual({ refundable: true, cancel_deadline: "2027-05-07" });
  });
});

describe("cancellation on the client quote", () => {
  function clientLine(
    policy: string | null,
    raw: Record<string, unknown>,
    season_code: string | null = null,
  ) {
    const stay = {
      leg_id: "leg-1", city: "Bangkok", check_in: "2027-01-03", check_out: "2027-01-06",
      property_id: "hotel-1", property_name: "Demo Hotel", adults: 2, children: 0, rooms: 1,
    };
    const row = {
      id: "row-1", leg_id: "leg-1", title: "Demo Hotel", property_name: "Demo Hotel",
      subtitle: "Deluxe Room · Room only", currency: "USD", sell_amount: 3200,
      cost_internal: 2797.14, cancellation_policy: policy, payment_policy: null,
      season_code, property_id: "hotel-1", contract_id: raw.contract_id ?? null,
      rate_note: null, max_adults: 2, max_children: 0, inclusions: [],
      extracted_raw: raw, status: "draft", selected: false, option_rank: 1,
    };
    const detail = {
      trip: { title: "Demo", start_date: "2027-01-03", end_date: "2027-01-06" },
      client: { display_name: "Demo Client" },
      stays: [stay], stay, travellers: [], party: { adults: 2, children: 0, rooms: 1 },
      rates: { candidates: [row] }, options_quote: { edits: {} },
    } as unknown as TripDetail;
    const room = optionsQuoteFromTrip(detail, null, null).stays[0]!.hotels[0]!.rooms[0]!;
    return { text: room.cancellation, chips: room.chips };
  }

  it("states a passed date as passed", () => {
    const { text, chips } = clientLine(bangkok.cancellation_summary, bangkok.raw);
    expect(text).toBe(
      "Free cancellation ended on 20 December 2026. Cancelling now costs one night.",
    );
    expect(chips).toContain("Cancellation charges apply");
    expect(chips).not.toContain("Free cancel ");
  });

  it("states a date still to come", () => {
    expect(
      clientLine("Refundable; deadline 2027-01-01T18:00:00", {
        refundable: true, cancel_deadline: "2027-01-01T18:00:00",
      }).text,
    ).toBe("Free cancellation until 1 January 2027.");
  });

  it("never shows the supplier's fee, which is at our cost", () => {
    for (const [policy, raw] of [
      ["422100 PENALTY AMT; Non-refundable", { refundable: false }],
      ["Refundable; deadline 2026-12-17; fee USD 2,596.86", { refundable: true, cancel_deadline: "2026-12-17" }],
      ["fee USD 2,596.86", {}],
      ["deadline 2027-01-01; fee USD 2,596.86", { cancel_deadline: "2027-01-01" }],
    ] as const) {
      expect(clientLine(policy, raw).text ?? "").not.toMatch(/2,?596|422100|USD/);
    }
  });

  it("puts the date in front of the contract rule", () => {
    expect(
      clientLine(
        "Low: cancel within 14 days and the charge is 100%.",
        { contract_id: "c-1", cancel_deadline: "2026-12-20" },
        "low",
      ).text,
    ).toBe(
      "Free cancellation ended on 20 December 2026. Cancel within 14 days and the charge is 100%.",
    );
  });

  it("keeps wording the advisor typed", () => {
    expect(
      clientLine("The hotel has agreed to waive charges for this stay.", bangkok.raw).text,
    ).toBe("The hotel has agreed to waive charges for this stay.");
  });
});

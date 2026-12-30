import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  findStayShellLineItem: vi.fn(),
  listTripLegs: vi.fn(),
  upsertStayShellLineItem: vi.fn(),
}));
const trip = vi.hoisted(() => ({ loadTripStays: vi.fn() }));

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  ...db,
}));
vi.mock("../../../../../../packages/domain/src/access/require-assigned-trip", async (original) => ({
  ...(await original<object>()),
  requireEditableTrip: vi.fn(),
}));
vi.mock("../../../../../../packages/domain/src/trip/trip-detail", async (original) => ({
  ...(await original<object>()),
  ...trip,
}));

import {
  persistStayPartyFromRatesSearch,
  pickStay,
  resolveShopParamsForAdd,
  searchRatesForHotels,
  type TripDetail,
} from "@pureluxe/domain";
import {
  resolveRateSearchInput,
  stayMatchingDestination,
} from "../../../../../../packages/ai/src/agent/tools/rate-search-gate";

function stay(leg_id: string, city: string, check_in: string, check_out: string, rooms = 1) {
  return {
    leg_id,
    city,
    check_in,
    check_out,
    rooms,
    adults: 2,
    children: 0,
    property_id: null,
    property_name: null as string | null,
    destination_profile_id: null,
  };
}

const arrival = stay("arrival", "Tokyo (arrival)", "2027-01-10", "2027-01-13", 2);
const kyoto = stay("kyoto", "Kyoto", "2027-01-13", "2027-01-16", 1);
const back = stay("return", "Tokyo (return)", "2027-01-16", "2027-01-18", 1);
const stays = [arrival, kyoto, back];

describe("pickStay on Tokyo, Kyoto, Tokyo", () => {
  it("uses the dates to tell the two Tokyo stays apart", () => {
    const pick = (checkIn: string, checkOut: string) =>
      pickStay(stays, { destination: "Tokyo", checkIn, checkOut })?.leg_id;
    expect(pick("2027-01-10", "2027-01-13")).toBe("arrival");
    expect(pick("2027-01-16", "2027-01-18")).toBe("return");
    // One night of the return stay is still the return stay.
    expect(pick("2027-01-17", "2027-01-18")).toBe("return");
  });

  it("picks nothing when Tokyo could be either stay", () => {
    expect(pickStay(stays, { destination: "Tokyo" })).toBeNull();
    expect(
      pickStay(stays, {
        destination: "Tokyo",
        checkIn: "2027-01-10",
        checkOut: "2027-01-18",
      }),
    ).toBeNull();
    expect(pickStay(stays, { hotel: "Palace Hotel Tokyo" })).toBeNull();
  });

  it("picks nothing for a city that is not on the trip, or dates of another city", () => {
    expect(pickStay(stays, { destination: "Osaka" })).toBeNull();
    expect(
      pickStay(stays, {
        destination: "Kyoto",
        checkIn: "2027-01-16",
        checkOut: "2027-01-18",
      }),
    ).toBeNull();
  });

  it("still works for a city that is there once, and for a one-stay trip", () => {
    expect(pickStay(stays, { destination: "Kyoto" })?.leg_id).toBe("kyoto");
    const only = stay("only", "Maldives", "2027-02-01", "2027-02-06");
    expect(pickStay([only], { destination: "Baa Atoll" })?.leg_id).toBe("only");
  });

  it("uses the hotel saved on a stay", () => {
    const chosen = { ...back, property_name: "Aman Tokyo" };
    expect(pickStay([arrival, kyoto, chosen], { hotel: "Aman Tokyo" })?.leg_id).toBe("return");
  });
});

describe("a rate search saves rooms on the searched stay only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    trip.loadTripStays.mockResolvedValue(stays);
    db.listTripLegs.mockResolvedValue(stays.map((row) => ({ id: row.leg_id })));
    db.findStayShellLineItem.mockResolvedValue(null);
  });

  const search = {
    tripId: "trip",
    destination: "Tokyo",
    rooms: 3,
    adults: 6,
    children: 0,
    memberId: "member",
  };

  it("3 rooms on the return stay leave the arrival stay alone", async () => {
    await persistStayPartyFromRatesSearch({
      ...search,
      checkIn: "2027-01-16",
      checkOut: "2027-01-18",
    });
    expect(db.upsertStayShellLineItem).toHaveBeenCalledTimes(1);
    expect(db.upsertStayShellLineItem.mock.calls[0]![0]).toMatchObject({
      leg_id: "return",
      rooms: 3,
      adults: 6,
    });
  });

  it("changes no stay when the search fits none or both", async () => {
    await persistStayPartyFromRatesSearch(search);
    await persistStayPartyFromRatesSearch({ ...search, destination: "Osaka" });
    expect(db.upsertStayShellLineItem).not.toHaveBeenCalled();
  });
});

describe("a Tokyo search with the whole trip's dates", () => {
  it("asks which Tokyo stay instead of pricing eight nights", async () => {
    trip.loadTripStays.mockResolvedValue(stays);
    await expect(
      searchRatesForHotels(
        {
          tripId: "trip",
          destination: "Tokyo",
          hotels: ["Palace Hotel Tokyo"],
          checkIn: "2027-01-10",
          checkOut: "2027-01-18",
          rooms: 1,
          adults: 2,
          children: 0,
        },
        { memberId: "member" },
      ),
    ).rejects.toMatchObject({
      code: "rates.stay_ambiguous",
      userMessage: expect.stringContaining("2027-01-16 to 2027-01-18"),
    });
  });
});

describe("adding a room uses the right stay", () => {
  const detail = { stays, stay: arrival } as unknown as TripDetail;

  it("takes the return stay's dates and rooms when that stay is named", async () => {
    expect(
      await resolveShopParamsForAdd("trip", detail, ["Palace Hotel Tokyo"], {
        checkIn: "2027-01-16",
        checkOut: "2027-01-18",
      }),
    ).toMatchObject({ checkIn: "2027-01-16", checkOut: "2027-01-18", rooms: 1 });
  });

  it("does not fall back to the first stay", async () => {
    expect(await resolveShopParamsForAdd("trip", detail, ["Palace Hotel Tokyo"])).toBeNull();
    expect(await resolveShopParamsForAdd("trip", detail, ["The Ritz"])).toBeNull();
  });
});

describe("Studio chat rate search", () => {
  const facts = {
    stays,
    stay: arrival,
    starts_on: "2027-01-10",
    ends_on: "2027-01-18",
    travellers: [],
  } as unknown as Parameters<typeof resolveRateSearchInput>[1];

  it("takes the room count from the stay with those dates", () => {
    const found = resolveRateSearchInput(
      { destination: "Tokyo", check_in: "2027-01-16", check_out: "2027-01-18", adults: 2 },
      facts,
    );
    expect(found).toMatchObject({ checkIn: "2027-01-16", checkOut: "2027-01-18", rooms: 1 });
  });

  it("asks for dates when Tokyo is named without them", () => {
    expect(stayMatchingDestination(facts, "Tokyo")).toBeNull();
    const asked = resolveRateSearchInput(
      { destination: "Tokyo", check_in: "", check_out: "", adults: 2, rooms: 1 },
      facts,
    );
    expect(asked).toHaveProperty("missing");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const RESORT = { id: "resort", name: "Demo Resort Maldives", aliases: ["Demo Ithaafushi", "Ithaafushi"] };
const db = vi.hoisted(() => ({ enabled: true, gdsCodes: vi.fn(async () => []) }));

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  listPropertiesWithoutLiveRates: async () => (db.enabled ? [] : [RESORT]),
  findActivePropertyById: async (id: string) =>
    id === RESORT.id ? { ...RESORT, live_rates_enabled: db.enabled, sabre_status: "mapped" } : null,
  getRateSourcesSetting: async () => ({
    offline_availability_check: true,
    default_currency: "USD",
    gds_undercut_pct: 0,
    gds_compare_mode: "cheaper_of_public_or_negotiated",
    sources: Object.fromEntries(
      ["gds_public", "gds_negotiated", "ota_bedbank", "wholesale", "offline_contracted", "offline_manual"].map(
        (source) => [source, { enabled: true }],
      ),
    ),
  }),
  // Read only when the plan is about to ask Sabre.
  listActiveNegotiatedRateCodes: db.gdsCodes,
  listActivePropertyContractsForProperty: async () => [],
  listActiveWholesalersForProfile: async () => [],
  findDestinationProfileByText: async () => null,
  findActiveRoutingOverride: async () => null,
  listActiveContractedRatesOverlappingStay: async () => [],
  listActiveDestinationTypeDefaults: async () => [],
  listActivePeakWindowsForStay: async () => [],
  listActiveSupplierCodesForProperty: async () => [],
  findSupplierCode: async () => null,
}));

import { isListedHotel, liveRatesOff, searchRatesForLeg } from "@pureluxe/rates";
import { rateMessages, updatePropertyBodySchema } from "@pureluxe/shared";
import { checkContractedStayAvailability } from "../../../../../../packages/domain/src/rates/contracted-availability-check";

beforeEach(() => {
  db.enabled = true;
  db.gdsCodes.mockClear();
});

describe("which hotels have live rates switched off", () => {
  it.each([
    ["its full name", "Demo Resort Maldives", true],
    ["a longer live name", "DEMO RESORT  Maldives, Villa Collection", true],
    ["an alias", "Demo Ithaafushi", true],
    ["a one-word alias on its own", "Ithaafushi", true],
    ["a sister hotel", "Demo Resort Osaka", false],
    ["the brand alone", "Demo Resort", false],
    ["another hotel on the same island", "Ithaafushi Lodge", false],
    ["no name", "", false],
  ])("%s", (_what, name, off) => {
    expect(isListedHotel({ name }, [RESORT])).toBe(off);
  });

  it("goes by id when it is known, whatever the name says", () => {
    expect(isListedHotel({ propertyId: "resort", name: "Renamed" }, [RESORT])).toBe(true);
    expect(isListedHotel({ propertyId: "other", name: RESORT.name }, [RESORT])).toBe(false);
  });

  it("follows the setting", async () => {
    expect(await liveRatesOff({ name: RESORT.name })).toBe(false);
    db.enabled = false;
    expect(await liveRatesOff({ name: RESORT.name })).toBe(true);
  });
});

describe("searching a hotel", () => {
  const search = (compare_gds = false) =>
    searchRatesForLeg({
      destination_text: "Maldives", property_id: "resort", check_in: "2027-05-10", check_out: "2027-05-14",
      adults: 2, children: 0, infants: 0, rooms: 1, compare_gds, channel: "studio",
    } as Parameters<typeof searchRatesForLeg>[0]);

  it("asks Sabre when live rates are on", async () => {
    await search();
    expect(db.gdsCodes).toHaveBeenCalled();
  });

  it.each([false, true])("never asks Sabre when they are off (compare: %s)", async (compare) => {
    db.enabled = false;
    const result = await search(compare);
    expect(db.gdsCodes).not.toHaveBeenCalled();
    expect(result.options).toEqual([]);
    expect(result.message).toContain(rateMessages.warn.liveRatesOff);
  });

  it("does not check availability on Sabre either", async () => {
    db.enabled = false;
    const stay = { hotelName: RESORT.name, checkIn: "2027-05-10", checkOut: "2027-05-14" };
    for (const propertyId of ["resort", null]) {
      expect(await checkContractedStayAvailability({ ...stay, propertyId })).toEqual({
        status: "unknown",
        message: rateMessages.warn.liveRatesOff,
      });
    }
  });
});

it("can be changed on its own from the Rates page", () => {
  expect(updatePropertyBodySchema.safeParse({ live_rates_enabled: false }).success).toBe(true);
  expect(updatePropertyBodySchema.safeParse({}).success).toBe(false);
});

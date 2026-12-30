import type { Property } from "@pureluxe/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  searchPropertiesRanked: vi.fn(),
  findActivePropertyById: vi.fn(),
  searchActivePropertiesByName: vi.fn(),
  searchKbHotelsByName: vi.fn(),
  listActiveKbCountries: vi.fn(),
  findActiveKbCitiesByName: vi.fn(),
  findActiveKbCountryByCode: vi.fn(),
  findActiveKbCountryById: vi.fn(),
  listActiveContractedRatesOverlappingStay: vi.fn(),
  readHotelCatalogStamp: vi.fn(),
  readStampedCache: vi.fn(),
}));

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  ...db,
}));

import { matchPropertyByName } from "@pureluxe/domain";

type Hotel = Pick<Property, "id" | "name" | "city" | "country" | "destination" | "aliases">;

function hotel(name: string, city: string | null, country: string, aliases: string[] = []): Hotel {
  return { id: name, name, city, country, destination: city ?? country, aliases };
}

const CITIES: Record<string, string> = {
  bangkok: "Thailand",
  tokyo: "Japan",
  kyoto: "Japan",
  shanghai: "China",
  london: "United Kingdom",
  "baa atoll": "Maldives",
  male: "Maldives",
};
const COUNTRIES = [...new Set(Object.values(CITIES))];

/** Stands in for the database search: brand word match, city filter when one is asked. */
function useHotels(hotels: Hotel[], score = 0.6) {
  const find = (query: string, place: string | null | undefined) => {
    const brand = query.toLowerCase().split(" ").filter((word) => word !== "the");
    return hotels
      .filter((row) => brand.some((word) => row.name.toLowerCase().includes(word)))
      .filter((row) => !place || [row.city, row.country].some((v) => v?.toLowerCase() === place.toLowerCase()))
      .map((row) => ({ ...row, property_id: row.id, score: row.name === query ? 1 : score }))
      .sort((a, b) => b.score - a.score);
  };
  db.searchPropertiesRanked.mockImplementation(async ({ query, destination }) => find(query, destination));
  db.searchKbHotelsByName.mockImplementation(async ({ query, place }) => find(query, place));
  db.searchActivePropertiesByName.mockImplementation(async (query: string) => find(query, null));
  db.findActivePropertyById.mockImplementation(async (id: string) => hotels.find((row) => row.id === id) ?? null);
}

beforeEach(() => {
  vi.resetAllMocks();
  db.readStampedCache.mockImplementation(async ({ load }) => load());
  db.listActiveKbCountries.mockResolvedValue(COUNTRIES.map((name) => ({ id: name, name })));
  db.findActiveKbCitiesByName.mockImplementation(async (name: string) => {
    const country = CITIES[name.toLowerCase()];
    return country ? [{ id: name, name, country_id: country }] : [];
  });
  db.findActiveKbCountryById.mockImplementation(async (id: string) => ({ id, name: id }));
  db.listActiveContractedRatesOverlappingStay.mockResolvedValue([]);
});

const peninsulas = [
  hotel("The Peninsula Tokyo", "Tokyo", "Japan"),
  hotel("The Peninsula Shanghai", "Shanghai", "China"),
  hotel("The Peninsula London", "London", "United Kingdom"),
];
const none = { status: "none", names: [], property: null };

describe("sister hotels in other cities", () => {
  it("does not offer other Peninsulas for The Peninsula Bangkok", async () => {
    useHotels(peninsulas);
    expect(await matchPropertyByName("The Peninsula Bangkok", { destination: "Bangkok" })).toEqual(none);
    expect(await matchPropertyByName("The Peninsula", { destination: "Bangkok" })).toEqual(none);
  });

  it("does not offer them when Bangkok is missing from our city list", async () => {
    useHotels(peninsulas);
    db.findActiveKbCitiesByName.mockResolvedValue([]);
    expect(await matchPropertyByName("The Peninsula Bangkok", { destination: "Bangkok" })).toEqual(none);
  });

  it("does not price Park Hyatt Tokyo for a Kyoto stay, even on contract", async () => {
    useHotels([hotel("Park Hyatt Tokyo", "Tokyo", "Japan")], 0.8);
    db.listActiveContractedRatesOverlappingStay.mockResolvedValue([{ id: "rate" }]);
    const dates = { checkIn: "2027-01-13", checkOut: "2027-01-16" };
    expect(await matchPropertyByName("Park Hyatt", { destination: "Kyoto", ...dates })).toEqual(none);
    expect(await matchPropertyByName("Park Hyatt Kyoto", { destination: "Kyoto", ...dates })).toEqual(none);
  });

  it("still finds the hotel that is in the asked city", async () => {
    useHotels([...peninsulas, hotel("The Peninsula Bangkok", "Bangkok", "Thailand")]);
    const found = await matchPropertyByName("The Peninsula Bangkok", { destination: "Bangkok" });
    expect(found).toMatchObject({ status: "linked", names: ["The Peninsula Bangkok"] });
  });
});

describe("Maldives hotels searched by atoll or area still link", () => {
  it.each([
    ["Kanuhura", hotel("Six Senses Kanuhura", null, "Maldives"), "Baa Atoll"],
    ["COMO Cocoa", hotel("COMO Cocoa Island", "South Male Atoll", "Maldives"), "Male"],
    ["Waldorf Astoria", hotel("Waldorf Astoria Maldives Ithaafushi", "South Male Atoll", "Maldives"), "Baa Atoll"],
  ])("%s", async (query, row, destination) => {
    useHotels([row], 0.8);
    expect(await matchPropertyByName(query, { destination })).toMatchObject({
      status: "linked",
      names: [row.name],
    });
  });
});

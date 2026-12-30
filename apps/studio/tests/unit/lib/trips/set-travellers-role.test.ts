import { beforeEach, describe, expect, it, vi } from "vitest";

const IDS = vi.hoisted(() =>
  Object.fromEntries(
    ["kid", "baby", "grown", "son", "there", "unknown"].map((name, index) => [
      name, `00000000-0000-4000-8000-00000000000${index}`,
    ]),
  ) as Record<string, string>,
);
const trip = vi.hoisted(() => ({ travellers: [] as unknown[], family: [] as unknown[], target: null as any }));

vi.mock("@pureluxe/db", async (original) => ({
  ...(await original<typeof import("@pureluxe/db")>()),
  findClientById: async (id: string) => ({
    id,
    active: true,
    display_name: id,
    date_of_birth:
      { [IDS.kid!]: "2019-06-06", [IDS.baby!]: "2026-06-06", [IDS.grown!]: "1985-02-02" }[id] ?? null,
  }),
}));
vi.mock("../../../../../../packages/domain/src/actions/with-trip-change", () => ({
  changeTripShape: async (_context: unknown, build: (before: unknown) => { target: unknown }) => {
    const { target } = build({
      trip: {}, stays: [], client: { id: "lead" }, travellers: trip.travellers, family_suggestions: trip.family,
    });
    trip.target = target;
    return {};
  },
}));
vi.mock("../../../../../../packages/domain/src/actions/trip-shape", () => ({
  tripShapeOf: () => ({
    lead_client_id: "lead",
    companions: (trip.travellers as Array<{ client_id: string; party_role: string }>),
    stays: [],
  }),
}));

import { findAgentTool } from "@pureluxe/ai";

import { setTripTravellers } from "../../../../../../packages/domain/src/actions/trip-changes";

async function add(people: Array<Record<string, unknown>>) {
  const tool = findAgentTool("trip_set_travellers")!;
  await tool.run(
    tool.schema.parse({ add: people }) as never,
    {
      setTravellers: (input: never) =>
        setTripTravellers({ loaded: { trip: { starts_on: "2027-02-08" }, stays: [] } } as never, input),
    } as never,
    { id: "r1" },
    null as never,
  );
  return Object.fromEntries(
    trip.target.companions.map((row: { client_id: string; party_role: string }) => [
      Object.keys(IDS).find((name) => IDS[name] === row.client_id),
      row.party_role,
    ]),
  );
}

const id = (name: string) => ({ client_id: IDS[name] });

beforeEach(() => Object.assign(trip, { travellers: [], family: [], target: null }));

describe("adding a traveller without saying adult or child", () => {
  it("reads the birth date and the family, and leaves someone on the trip as they are", async () => {
    trip.travellers = [{ client_id: IDS.there, party_role: "child" }];
    trip.family = [{ client_id: IDS.son, family_role: "child" }];
    expect(await add(["kid", "baby", "grown", "son", "there", "unknown"].map(id))).toEqual({
      kid: "child", baby: "infant", grown: "adult", son: "child", there: "child", unknown: "adult",
    });
  });

  it("follows the advisor when they do say", async () => {
    expect(await add([{ ...id("kid"), child: false }, { ...id("grown"), child: true }])).toEqual({
      kid: "adult", grown: "child",
    });
  });
});

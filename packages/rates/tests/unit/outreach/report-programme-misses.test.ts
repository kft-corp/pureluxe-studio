import { describe, expect, it, vi } from "vitest";

import { DEFAULT_RATE_PROGRAMME_OUTREACH } from "@pureluxe/db";

import {
  reportProgrammeRateMisses,
  type ProgrammeOutreachDeps,
} from "../../../src/outreach";
import type { SearchRatesRequest } from "../../../src/types";
import { CODES, contact, hotel, negotiatedEmpty, publicOk } from "./fixtures";

const SETTING = {
  ...DEFAULT_RATE_PROGRAMME_OUTREACH,
  iata: "11111111",
  cc: ["ops-a@example.com", "ops-b@example.com"],
};

const request = {
  property_id: "p1",
  check_in: "2026-12-23",
  check_out: "2026-12-28",
  adults: 2,
} as SearchRatesRequest;

function makeDeps(over: Partial<ProgrammeOutreachDeps> = {}) {
  const send = vi.fn(async () => ({ id: "msg-1" }));
  const deps: ProgrammeOutreachDeps = {
    getSetting: vi.fn(async () => SETTING),
    loadHotel: vi.fn(async () => hotel([contact({ email: "rev@h.com", title: "Revenue Manager" })])),
    insertMiss: vi.fn(async () => ({ id: "miss-1" })),
    linkMiss: vi.fn(async () => {}),
    claim: vi.fn(async () => true),
    release: vi.fn(async () => {}),
    markSent: vi.fn(async () => {}),
    insertOutreach: vi.fn(async () => ({ id: "out-1" })),
    getMailer: () => ({ send }),
    disabledByEnv: () => false,
    livePcc: () => "AB1C",
    signature: () => "PureLuxe Rates Team",
    iataFromEnv: () => null,
    ccFromEnv: () => [],
    ...over,
  };
  return { deps, send };
}

const missResults = [publicOk(), negotiatedEmpty()];
const call = (deps: ProgrammeOutreachDeps, results = missResults) =>
  reportProgrammeRateMisses({ request, results, negotiated_rate_codes: CODES }, deps);

describe("reportProgrammeRateMisses", () => {
  it("logs the miss and emails the hotel, cc the rates team", async () => {
    const { deps, send } = makeDeps();
    expect(await call(deps)).toEqual(["sent"]);
    expect(deps.insertMiss).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: ["rev@h.com"], cc: ["ops-a@example.com", "ops-b@example.com"] }),
    );
    expect(deps.insertOutreach).toHaveBeenCalledWith(expect.objectContaining({ status: "sent" }));
    expect(deps.markSent).toHaveBeenCalledOnce();
    expect(deps.linkMiss).toHaveBeenCalledWith("miss-1", "out-1");
  });

  it("sends nothing inside the 30-day window", async () => {
    const { deps, send } = makeDeps({ claim: vi.fn(async () => false) });
    expect(await call(deps)).toEqual(["deduped"]);
    expect(deps.insertMiss).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });

  it("kill switch in settings: logs the miss, never emails or claims", async () => {
    const { deps, send } = makeDeps({
      getSetting: vi.fn(async () => ({ ...SETTING, enabled: false })),
    });
    expect(await call(deps)).toEqual(["logged_only"]);
    expect(deps.claim).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("env kill switch also stops email", async () => {
    const { deps, send } = makeDeps({ disabledByEnv: () => true });
    expect(await call(deps)).toEqual(["logged_only"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("never emails from Sabre CERT or a PCC other than the configured one", async () => {
    for (const livePcc of [() => null, () => "ZZ9Z"]) {
      const { deps, send } = makeDeps({
        livePcc,
        getSetting: vi.fn(async () => ({ ...SETTING, pcc: "AB1C" })),
      });
      expect(await call(deps)).toEqual(["logged_only"]);
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("uses IATA and cc from env when the DB row has none", async () => {
    const { deps, send } = makeDeps({
      getSetting: vi.fn(async () => DEFAULT_RATE_PROGRAMME_OUTREACH),
      iataFromEnv: () => "22222222",
      ccFromEnv: () => ["env-cc@example.com"],
    });
    expect(await call(deps)).toEqual(["sent"]);
    const message = send.mock.calls[0]![0] as { cc: string[]; text: string };
    expect(message.cc).toEqual(["env-cc@example.com"]);
    expect(message.text).toContain("IATA: 22222222");
    expect(message.text).toContain("PCC: AB1C");
  });

  it("logs only when no IATA is configured anywhere", async () => {
    const { deps, send } = makeDeps({
      getSetting: vi.fn(async () => DEFAULT_RATE_PROGRAMME_OUTREACH),
    });
    expect(await call(deps)).toEqual(["logged_only"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("logs only (no claim) when SMTP is not configured", async () => {
    const { deps } = makeDeps({ getMailer: () => null });
    expect(await call(deps)).toEqual(["logged_only"]);
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it("ignores hotels that are not Serandipians partners", async () => {
    const { deps, send } = makeDeps({
      loadHotel: vi.fn(async () => hotel([], { source_name: "Leading Hotels of the World" })),
    });
    expect(await call(deps)).toEqual(["not_member"]);
    expect(deps.insertMiss).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("records a no-contact skip and keeps the window", async () => {
    const { deps, send } = makeDeps({ loadHotel: vi.fn(async () => hotel([])) });
    expect(await call(deps)).toEqual(["skipped_no_contact"]);
    expect(deps.insertOutreach).toHaveBeenCalledWith(expect.objectContaining({ status: "skipped_no_contact" }));
    expect(deps.release).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("on send failure logs it and releases the window for a retry", async () => {
    const { deps } = makeDeps({
      getMailer: () => ({ send: vi.fn(async () => { throw new Error("SMTP down"); }) }),
    });
    expect(await call(deps)).toEqual(["failed"]);
    expect(deps.release).toHaveBeenCalledOnce();
    expect(deps.insertOutreach).toHaveBeenCalledWith(expect.objectContaining({ status: "failed", error: "SMTP down" }));
  });

  it("does nothing on a search error and never throws on DB errors", async () => {
    const { deps } = makeDeps();
    expect(await call(deps, [publicOk(), negotiatedEmpty({ outcome: "error" })])).toEqual(["no_miss"]);
    expect(deps.loadHotel).not.toHaveBeenCalled();

    const broken = makeDeps({ loadHotel: vi.fn(async () => { throw new Error("db down"); }) });
    expect(await call(broken.deps)).toEqual([]);
  });

  it("skips open-GDS shops with no property", async () => {
    const { deps } = makeDeps();
    expect(
      await reportProgrammeRateMisses(
        { request: { ...request, property_id: null }, results: missResults, negotiated_rate_codes: CODES },
        deps,
      ),
    ).toEqual([]);
  });
});

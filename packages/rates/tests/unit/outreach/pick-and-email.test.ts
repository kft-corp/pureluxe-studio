import { describe, expect, it } from "vitest";

import {
  buildProgrammeOutreachEmail,
  pickOutreachRecipients,
  programmeMemberEntities,
} from "../../../src/outreach";
import { contact, hotel } from "./fixtures";

const CC = ["ops-a@example.com", "ops-b@example.com"];

describe("programmeMemberEntities", () => {
  it("treats Traveller Made directory hotels as Serandipians members", () => {
    expect(programmeMemberEntities("V2M", hotel())).toHaveLength(1);
  });

  it("ignores hotels from other sources", () => {
    expect(programmeMemberEntities("V2M", hotel([], { source_name: "Leading Hotels of the World" }))).toHaveLength(0);
  });

  it("has no membership rule for other programmes yet", () => {
    expect(programmeMemberEntities("S72", hotel())).toHaveLength(0);
  });
});

describe("pickOutreachRecipients", () => {
  it("prefers revenue, then sales, over the GM and reservations", () => {
    const h = hotel([
      contact({ email: "gm@h.com", role_tags: ["gm"] }),
      contact({ email: "res@h.com", role_tags: ["reservations"] }),
      contact({ email: "sales@h.com", title: "Director of Sales" }),
      contact({ email: "rev@h.com", title: "Revenue Manager" }),
    ]);
    expect(pickOutreachRecipients({ hotel: h, member_entity_ids: ["e-tm"], cc: CC }).map((r) => r.email)).toEqual([
      "rev@h.com",
      "sales@h.com",
    ]);
  });

  it("skips bad emails, inactive contacts and cc addresses", () => {
    const h = hotel([
      contact({ email: "not-an-email" }),
      contact({ email: "old@h.com", active: false }),
      contact({ email: "Ops-A@example.com" }),
      contact({ email: "ok@h.com" }),
    ]);
    expect(pickOutreachRecipients({ hotel: h, member_entity_ids: ["e-tm"], cc: CC }).map((r) => r.email)).toEqual(["ok@h.com"]);
  });

  it("falls back to the property's reservations email", () => {
    const h = hotel([], { reservations_email: "rsvn@h.com" });
    expect(pickOutreachRecipients({ hotel: h, member_entity_ids: ["e-tm"], cc: CC })).toEqual([{ email: "rsvn@h.com", name: null }]);
  });

  it("returns nobody when there is no contact at all", () => {
    expect(pickOutreachRecipients({ hotel: hotel(), member_entity_ids: ["e-tm"], cc: CC })).toEqual([]);
  });
});

describe("buildProgrammeOutreachEmail", () => {
  it("names the hotel, PCC, IATA and access code", () => {
    const email = buildProgrammeOutreachEmail({
      hotel_name: "Capella Shanghai",
      programme_label: "Serandipians",
      programme_code: "V2M",
      sabre_hotel_code: "313319",
      pcc: "AB1C",
      iata: "11111111",
      check_in: "2026-12-23",
      check_out: "2026-12-28",
      recipients: [{ email: "a@h.com", name: "Mei Lin" }],
      signature: "PureLuxe Rates Team",
    });
    expect(email.subject).toBe("Serandipians rate not loaded in Sabre for PCC AB1C – Capella Shanghai");
    expect(email.text).toContain("Dear Mei,");
    expect(email.text).toContain("PCC: AB1C");
    expect(email.text).toContain("IATA: 11111111");
    expect(email.text).toContain("Rate access code: V2M");
    expect(email.text).toContain("hotel code 313319");
  });

  it("uses a team greeting for several recipients", () => {
    const email = buildProgrammeOutreachEmail({
      hotel_name: "H", programme_label: "Serandipians", programme_code: "V2M", sabre_hotel_code: "1",
      pcc: "AB1C", iata: "1", check_in: "a", check_out: "b",
      recipients: [{ email: "a@h.com", name: "A B" }, { email: "b@h.com", name: "C D" }],
      signature: "x",
    });
    expect(email.text.startsWith("Dear Team,")).toBe(true);
  });
});

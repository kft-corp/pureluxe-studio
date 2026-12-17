import type {
  KbEntityContact,
  NegotiatedRateCode,
  ProgrammeOutreachHotel,
} from "@pureluxe/db";

import type {
  AdapterResult,
  SabreShopDiagnostic,
} from "../../../src/adapters/types";

export const CODES: NegotiatedRateCode[] = [
  { id: "1", code: "V2M", label: "Serandipians", supplier_key: "sabre", chains: [], aliases: [], notes: null, active: true, created_at: "", updated_at: "" },
  { id: "2", code: "V8M", label: "LHW", supplier_key: "sabre", chains: [], aliases: [], notes: null, active: true, created_at: "", updated_at: "" },
];

export function diag(over: Partial<SabreShopDiagnostic> = {}): SabreShopDiagnostic {
  return {
    hotel_code: "313319",
    outcome: "rates",
    requested_plan_codes: [],
    returned_plan_codes: [],
    unlabelled_quotes: 0,
    multi_shop: false,
    ...over,
  };
}

export function publicOk(over: Partial<SabreShopDiagnostic> = {}): AdapterResult {
  return {
    source: "gds_public",
    status: "ok",
    quotes: [{ rate_source_code: "gds_public", availability_status: "available", raw: { rate_plan_code: "BAR" } }],
    sabre: diag({ returned_plan_codes: ["BAR"], ...over }),
  };
}

export function negotiatedEmpty(over: Partial<SabreShopDiagnostic> = {}): AdapterResult {
  return {
    source: "gds_negotiated",
    status: "empty",
    quotes: [],
    sabre: diag({ outcome: "no_rates", requested_plan_codes: ["V2M", "V8M"], ...over }),
  };
}

export function contact(over: Partial<KbEntityContact>): KbEntityContact {
  return {
    id: Math.random().toString(36).slice(2),
    entity_id: "e-tm",
    title: null,
    name: null,
    email: null,
    phone: null,
    mobile: null,
    role_tags: [],
    source: null,
    kb_tier: "kb_verified",
    active: true,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

export function hotel(contacts: KbEntityContact[] = [], over: { source_name?: string; reservations_email?: string | null } = {}): ProgrammeOutreachHotel {
  return {
    property: { id: "p1", name: "Capella Shanghai", reservations_email: over.reservations_email ?? null },
    entities: [
      {
        entity: {
          id: "e-tm",
          name: "Capella Shanghai",
          brand: null,
          source_name: over.source_name ?? "Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)",
        },
        guide_partner: null,
        contacts,
      },
    ],
  };
}

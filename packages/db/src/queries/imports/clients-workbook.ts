/**
 * PureLuxe_Clients.xlsx — Families → Clients (membership, health, prefs, passport).
 * Dry-run plans create/update; apply upserts by agency_family_code / agency_client_code.
 */
import {
  AppError,
  AGENCY_CLIENT_CODE_PATTERN,
  AGENCY_FAMILY_CODE_PATTERN,
  CLIENTS_IMPORT_HARD_WARN_MULTIPLIER,
  CLIENTS_IMPORT_SOFT_LIMIT,
  CLIENT_WORKBOOK_FAMILY_CATEGORIES,
  CLIENT_WORKBOOK_RELATIONSHIPS,
  FAMILIES_IMPORT_SOFT_LIMIT,
  importMessages,
  mapFamilyCategoryToTierSlug,
  mapWorkbookRelationship,
  messages,
  type ClientsImportPlanSummary,
  type ClientsImportTabSummary,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
  type ClientTierSlug,
} from "@pureluxe/shared";

import type {
  Client,
  ClientGender,
  PreferredContactMethod,
} from "../../schema";
import { findTeamMemberByEmail } from "../auth/team-members";
import { insertClientAuditLogs } from "../clients/client-audit";
import {
  findClientByAgencyClientCode,
  insertClient,
  updateClient,
} from "../clients/clients";
import { findClientTierBySlug } from "../clients/client-tiers";
import {
  findClientFamily,
  findFamilyByAgencyFamilyCode,
  insertClientDocument,
  insertClientPreference,
  insertFamily,
  insertFamilyMember,
  listClientDocuments,
  listClientPreferences,
  updateClientDocument,
  updateClientPreference,
  updateFamily,
  updateFamilyMember,
  upsertClientHealth,
} from "../clients/client-profile";
import { cellDateIso, cellText } from "./cells";
import { createImportBatch, finishImportBatch } from "./batches";
import { makeImportIssue } from "./issue";
import {
  findWorkbookSheet,
  parseWorkbookBuffer,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const FAMILIES_TAB = "Families";
const CLIENTS_TAB = "Clients";

const FAMILIES_REQUIRED = ["family_id", "family_label"] as const;
const CLIENTS_REQUIRED = [
  "client_id",
  "family_name",
  "relationship_to_family",
] as const;

const FAMILY_CATEGORY_SET = new Set<string>(CLIENT_WORKBOOK_FAMILY_CATEGORIES);
const RELATIONSHIP_SET = new Set<string>(CLIENT_WORKBOOK_RELATIONSHIPS);

const CONTACT_METHODS = new Set(["email", "phone", "whatsapp"]);
const GENDERS = new Set(["male", "female", "unspecified"]);

export type FamilyParsedRow = {
  sheet_row: number;
  agency_family_code: string;
  family_label: string;
  category: string | null;
  relationship_owner_email: string | null;
  notes: string | null;
};

export type ClientParsedRow = {
  sheet_row: number;
  agency_client_code: string;
  family_code: string | null;
  family_label: string | null;
  relationship: string;
  title: string | null;
  first_name: string | null;
  last_name: string | null;
  legal_name: string | null;
  company: string | null;
  date_of_birth: string | null;
  gender: ClientGender | null;
  nationality: string | null;
  pan_number: string | null;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  preferred_contact_method: PreferredContactMethod | null;
  hotel_membership: string | null;
  frequent_flyer: string | null;
  flight_seat_preference: string | null;
  meal_preference: string | null;
  dietary_other: string | null;
  wheelchair_required: string | null;
  mobility_notes: string | null;
  medication_notes: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  preference_notes: string | null;
  city_of_residence: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  address_city: string | null;
  address_state: string | null;
  address_postal_code: string | null;
  address_country: string | null;
  client_since: string | null;
  last_verified_date: string | null;
  guest_notes: string | null;
  internal_notes: string | null;
  passport_number: string | null;
  passport_issue_date: string | null;
  passport_place_of_issue: string | null;
  passport_expiry_date: string | null;
};

export type ClientsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
};

export type FamiliesImportPlan = {
  tab_name: "Families";
  counts: ImportPlanCounts;
  rows: ClientsImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
  parsed: FamilyParsedRow[];
  /** Planned agency_family_code → label (for Clients resolution). */
  label_by_code: Map<string, string>;
  /** Planned label (lower) → agency_family_code. */
  code_by_label: Map<string, string>;
  owner_id_by_code: Map<string, string | null>;
  category_by_code: Map<string, string | null>;
  existing_id_by_code: Map<string, string>;
};

export type ClientsTabImportPlan = {
  tab_name: "Clients";
  counts: ImportPlanCounts;
  rows: ClientsImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
  parsed: ClientParsedRow[];
  existing_id_by_code: Map<string, string>;
  /** Resolved family code per client row (agency_family_code). */
  family_code_by_client: Map<string, string>;
};

export type ClientsImportPlan = {
  workbook_kind: "clients";
  families: FamiliesImportPlan;
  clients: ClientsTabImportPlan;
};

function emptyCounts(): ImportPlanCounts {
  return { total: 0, create: 0, update: 0, skip: 0, fail: 0 };
}

function addCounts(a: ImportPlanCounts, b: ImportPlanCounts): ImportPlanCounts {
  return {
    total: a.total + b.total,
    create: a.create + b.create,
    update: a.update + b.update,
    skip: a.skip + b.skip,
    fail: a.fail + b.fail,
  };
}

function bump(
  counts: ImportPlanCounts,
  action: ImportRowAction,
): void {
  counts.total += 1;
  counts[action] += 1;
}

/** Headers may include format suffixes, e.g. date_of_birth (yyyy-mm-dd). */
function cellByHeader(
  values: Record<string, unknown>,
  ...candidates: string[]
): unknown {
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (key in values) return values[key];
  }
  for (const candidate of candidates) {
    const prefix = candidate.toLowerCase();
    const hit = Object.keys(values).find(
      (h) => h === prefix || h.startsWith(`${prefix} `) || h.startsWith(`${prefix}(`),
    );
    if (hit) return values[hit];
  }
  return null;
}

function textByHeader(
  values: Record<string, unknown>,
  ...candidates: string[]
): string | null {
  return cellText(cellByHeader(values, ...candidates));
}

function dateByHeader(
  values: Record<string, unknown>,
  ...candidates: string[]
): { ok: true; value: string | null } | { ok: false } {
  return cellDateIso(cellByHeader(values, ...candidates));
}

function isPlaceholderId(value: string | null): boolean {
  if (!value) return true;
  const lower = value.toLowerCase();
  return (
    lower.startsWith("(auto)") ||
    lower.includes("sample") ||
    lower === "client_id" ||
    lower === "family_id"
  );
}

function parseFamilyNameRef(raw: string): {
  label: string;
  familyCode: string | null;
} {
  const trimmed = raw.trim();
  const match = trimmed.match(
    /^(.*?)\s*\[([A-Za-z]{2,4}F[0-9]{6})\]\s*$/,
  );
  if (match) {
    return {
      label: (match[1] ?? "").trim(),
      familyCode: (match[2] ?? "").toUpperCase(),
    };
  }
  return { label: trimmed, familyCode: null };
}

function displayNameFromParts(input: {
  title: string | null;
  first_name: string | null;
  last_name: string | null;
  legal_name: string | null;
}): string {
  if (input.legal_name) return input.legal_name;
  const parts = [input.title, input.first_name, input.last_name].filter(Boolean);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function computeImportCompleteness(input: {
  display_name: string;
  email: string | null;
  phone: string | null;
  nationality: string | null;
  city_of_residence: string | null;
  guest_notes: string | null;
  relationship_owner_id: string | null;
  has_family: boolean;
  has_health: boolean;
  has_preference: boolean;
  has_passport: boolean;
}): number {
  let score = 0;
  if (input.display_name.trim()) score += 10;
  if (input.email || input.phone) score += 10;
  if (input.nationality) score += 10;
  if (input.city_of_residence) score += 10;
  if (input.guest_notes || input.has_preference) score += 10;
  if (input.has_passport) score += 15;
  if (input.has_family) score += 10;
  if (input.relationship_owner_id) score += 10;
  if (input.has_health) score += 10;
  return Math.min(100, score);
}

function softLimits(total: number, soft: number) {
  return {
    soft_limit_exceeded: total > soft,
    hard_warn_exceeded: total > soft * CLIENTS_IMPORT_HARD_WARN_MULTIPLIER,
  };
}

function emptyFamiliesPlan(skipped: boolean): FamiliesImportPlan {
  return {
    tab_name: "Families",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped,
    parsed: [],
    label_by_code: new Map(),
    code_by_label: new Map(),
    owner_id_by_code: new Map(),
    category_by_code: new Map(),
    existing_id_by_code: new Map(),
  };
}

function emptyClientsPlan(skipped: boolean): ClientsTabImportPlan {
  return {
    tab_name: "Clients",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped,
    parsed: [],
    existing_id_by_code: new Map(),
    family_code_by_client: new Map(),
  };
}

function tabSummary(
  plan: FamiliesImportPlan | ClientsTabImportPlan,
): ClientsImportTabSummary {
  return {
    tab_name: plan.tab_name,
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      sheet_row: r.sheet_row,
      action: r.action,
      external_key: r.external_key,
      label: r.label,
      entity_id: r.entity_id,
      message: r.message,
    })),
    soft_limit_exceeded: plan.soft_limit_exceeded,
    hard_warn_exceeded: plan.hard_warn_exceeded,
    skipped: plan.skipped,
  };
}

function toClientsSummary(plan: ClientsImportPlan): ClientsImportPlanSummary {
  const tabs = [tabSummary(plan.families), tabSummary(plan.clients)];
  const counts = tabs.reduce(
    (acc, tab) => (tab.skipped ? acc : addCounts(acc, tab.counts)),
    emptyCounts(),
  );
  return {
    workbook_kind: "clients",
    tabs,
    counts,
    issues: [...plan.families.issues, ...plan.clients.issues],
    soft_limit_exceeded: tabs.some((t) => t.soft_limit_exceeded),
    hard_warn_exceeded: tabs.some((t) => t.hard_warn_exceeded),
  };
}

function activeTabNames(summary: ClientsImportPlanSummary): string | null {
  const names = summary.tabs
    .filter((t) => !t.skipped)
    .map((t) => t.tab_name)
    .join(", ");
  return names || null;
}

function batchMeta(summary: ClientsImportPlanSummary) {
  return {
    soft_limit_exceeded: summary.soft_limit_exceeded,
    hard_warn_exceeded: summary.hard_warn_exceeded,
    tabs: summary.tabs.map((t) => ({
      tab_name: t.tab_name,
      counts: t.counts,
      skipped: t.skipped,
    })),
  };
}

async function planFamiliesImport(
  workbook: ParsedWorkbook,
): Promise<FamiliesImportPlan> {
  const sheet = findWorkbookSheet(workbook, FAMILIES_TAB);
  if (!sheet) {
    return emptyFamiliesPlan(true);
  }
  if (!sheetHasHeaders(sheet, FAMILIES_REQUIRED)) {
    throw new AppError({
      userMessage: importMessages.error.clientsFamiliesSheetMissing,
      code: "import.clients_families_headers_missing",
      status: 400,
    });
  }

  const plan = emptyFamiliesPlan(false);
  const seenCodes = new Set<string>();

  for (const row of sheet.rows) {
    const agencyRaw = textByHeader(row.values, "family_id");
    if (isPlaceholderId(agencyRaw)) continue;

    const agency_family_code = (agencyRaw ?? "").trim().toUpperCase();
    const family_label = textByHeader(row.values, "family_label");
    const category = textByHeader(row.values, "family_category");
    const ownerEmail = textByHeader(
      row.values,
      "relationship_owner_email",
    );
    const notes = textByHeader(row.values, "notes");

    const issues: ImportRowIssue[] = [];
    let action: ImportRowAction = "fail";
    let entityId: string | null = null;
    let message: string | null = null;

    if (!agency_family_code) {
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "clients_family_id_required",
          message: importMessages.error.clientsFamilyIdRequired,
          level: "error",
          column: "family_id",
        }),
      );
    } else if (!AGENCY_FAMILY_CODE_PATTERN.test(agency_family_code)) {
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "clients_family_id_invalid",
          message: importMessages.error.clientsFamilyIdInvalid,
          level: "error",
          external_key: agency_family_code,
          column: "family_id",
        }),
      );
    } else if (seenCodes.has(agency_family_code)) {
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "clients_duplicate_family_id",
          message: importMessages.error.clientsDuplicateFamilyId,
          level: "error",
          external_key: agency_family_code,
          column: "family_id",
        }),
      );
    }

    if (!family_label) {
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "clients_family_label_required",
          message: importMessages.error.clientsFamilyLabelRequired,
          level: "error",
          external_key: agency_family_code || null,
          column: "family_label",
        }),
      );
    }

    if (category && !FAMILY_CATEGORY_SET.has(category)) {
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "clients_family_category_invalid",
          message: importMessages.error.clientsFamilyCategoryInvalid,
          level: "error",
          external_key: agency_family_code || null,
          column: "family_category",
        }),
      );
    }

    let ownerId: string | null = null;
    if (ownerEmail) {
      const member = await findTeamMemberByEmail(ownerEmail);
      if (!member) {
        issues.push(
          makeImportIssue({
            sheet: FAMILIES_TAB,
            row: row.sheet_row,
            code: "clients_owner_email_unknown",
            message: importMessages.error.clientsOwnerEmailUnknown,
            level: "warn",
            external_key: agency_family_code || null,
            column: "relationship_owner_email",
          }),
        );
      } else {
        ownerId = member.id;
      }
    }

    if (issues.some((i) => i.level === "error")) {
      action = "fail";
      message = issues.find((i) => i.level === "error")?.message ?? null;
    } else if (agency_family_code && family_label) {
      seenCodes.add(agency_family_code);
      const existing = await findFamilyByAgencyFamilyCode(agency_family_code);
      if (existing) {
        action = "update";
        entityId = existing.id;
        plan.existing_id_by_code.set(agency_family_code, existing.id);
      } else {
        action = "create";
      }
      plan.parsed.push({
        sheet_row: row.sheet_row,
        agency_family_code,
        family_label,
        category: category && FAMILY_CATEGORY_SET.has(category) ? category : null,
        relationship_owner_email: ownerEmail,
        notes,
      });
      plan.label_by_code.set(agency_family_code, family_label);
      plan.code_by_label.set(family_label.toLowerCase(), agency_family_code);
      plan.owner_id_by_code.set(agency_family_code, ownerId);
      plan.category_by_code.set(
        agency_family_code,
        category && FAMILY_CATEGORY_SET.has(category) ? category : null,
      );
    }

    plan.issues.push(...issues);
    bump(plan.counts, action);
    plan.rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: agency_family_code || null,
      label: family_label,
      entity_id: entityId,
      message,
    });
  }

  const limits = softLimits(plan.counts.total, FAMILIES_IMPORT_SOFT_LIMIT);
  plan.soft_limit_exceeded = limits.soft_limit_exceeded;
  plan.hard_warn_exceeded = limits.hard_warn_exceeded;
  if (plan.counts.total === 0) {
    plan.skipped = true;
  }
  return plan;
}

async function planClientsTabImport(
  workbook: ParsedWorkbook,
  families: FamiliesImportPlan,
): Promise<ClientsTabImportPlan> {
  const sheet = findWorkbookSheet(workbook, CLIENTS_TAB);
  if (!sheet) {
    return emptyClientsPlan(true);
  }
  if (!sheetHasHeaders(sheet, CLIENTS_REQUIRED)) {
    throw new AppError({
      userMessage: importMessages.error.clientsClientsSheetMissing,
      code: "import.clients_clients_headers_missing",
      status: 400,
    });
  }

  const plan = emptyClientsPlan(false);
  const seenCodes = new Set<string>();
  const headsByFamily = new Map<string, number>();

  for (const row of sheet.rows) {
    const agencyRaw = textByHeader(row.values, "client_id");
    if (isPlaceholderId(agencyRaw)) continue;

    const agency_client_code = (agencyRaw ?? "").trim().toUpperCase();
    const familyNameRaw = textByHeader(row.values, "family_name");
    const familyIdCell = textByHeader(row.values, "family_id");
    const relationship = textByHeader(row.values, "relationship_to_family");

    const title = textByHeader(row.values, "title");
    const first_name = textByHeader(row.values, "first_name");
    const last_name = textByHeader(row.values, "last_name");
    const legal_name = textByHeader(row.values, "legal_name");
    const company = textByHeader(row.values, "company");
    const nationality = textByHeader(row.values, "nationality");
    const pan_number = textByHeader(row.values, "pan_number");
    const phone = textByHeader(row.values, "phone");
    const email = textByHeader(row.values, "email");
    const whatsapp = textByHeader(row.values, "whatsapp");
    const preferredRaw = textByHeader(row.values, "preferred_contact_method");
    const hotel_membership = textByHeader(row.values, "hotel_membership");
    const frequent_flyer = textByHeader(row.values, "frequent_flyer");
    const flight_seat_preference = textByHeader(
      row.values,
      "flight_seat_preference",
    );
    const meal_preference = textByHeader(row.values, "meal_preference");
    const dietary_other = textByHeader(row.values, "dietary_other");
    const wheelchair_required = textByHeader(row.values, "wheelchair_required");
    const mobility_notes = textByHeader(row.values, "mobility_notes");
    const medication_notes = textByHeader(row.values, "medication_notes");
    const emergency_contact_name = textByHeader(
      row.values,
      "emergency_contact_name",
    );
    const emergency_contact_phone = textByHeader(
      row.values,
      "emergency_contact_phone",
    );
    const preference_notes = textByHeader(row.values, "preference_notes");
    const city_of_residence = textByHeader(row.values, "city_of_residence");
    const address_line_1 = textByHeader(row.values, "address_line_1");
    const address_line_2 = textByHeader(row.values, "address_line_2");
    const address_city = textByHeader(row.values, "address_city");
    const address_state = textByHeader(row.values, "address_state");
    const address_postal_code = textByHeader(row.values, "address_postal_code");
    const address_country = textByHeader(row.values, "address_country");
    const guest_notes = textByHeader(row.values, "guest_notes");
    const internal_notes = textByHeader(row.values, "internal_notes");
    const passport_number = textByHeader(row.values, "passport_number");
    const passport_place_of_issue = textByHeader(
      row.values,
      "passport_place_of_issue",
    );
    const genderRaw = textByHeader(row.values, "gender");

    const dob = dateByHeader(row.values, "date_of_birth");
    const passportIssue = dateByHeader(row.values, "passport_issue_date");
    const passportExpiry = dateByHeader(row.values, "passport_expiry_date");
    const clientSince = dateByHeader(row.values, "client_since");
    const lastVerified = dateByHeader(row.values, "last_verified_date");

    const issues: ImportRowIssue[] = [];
    let action: ImportRowAction = "fail";
    let entityId: string | null = null;
    let message: string | null = null;

    if (!agency_client_code) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_client_id_required",
          message: importMessages.error.clientsClientIdRequired,
          level: "error",
          column: "client_id",
        }),
      );
    } else if (!AGENCY_CLIENT_CODE_PATTERN.test(agency_client_code)) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_client_id_invalid",
          message: importMessages.error.clientsClientIdInvalid,
          level: "error",
          external_key: agency_client_code,
          column: "client_id",
        }),
      );
    } else if (seenCodes.has(agency_client_code)) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_duplicate_client_id",
          message: importMessages.error.clientsDuplicateClientId,
          level: "error",
          external_key: agency_client_code,
          column: "client_id",
        }),
      );
    }

    if (!familyNameRaw) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_family_name_required",
          message: importMessages.error.clientsFamilyNameRequired,
          level: "error",
          external_key: agency_client_code || null,
          column: "family_name",
        }),
      );
    }

    if (!relationship) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_relationship_required",
          message: importMessages.error.clientsRelationshipRequired,
          level: "error",
          external_key: agency_client_code || null,
          column: "relationship_to_family",
        }),
      );
    } else if (!RELATIONSHIP_SET.has(relationship)) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_relationship_invalid",
          message: importMessages.error.clientsRelationshipInvalid,
          level: "error",
          external_key: agency_client_code || null,
          column: "relationship_to_family",
        }),
      );
    }

    if (!first_name && !last_name && !legal_name) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_name_required",
          message: importMessages.error.clientsNameRequired,
          level: "error",
          external_key: agency_client_code || null,
          column: "first_name, last_name",
        }),
      );
    }

    for (const [ok, col] of [
      [dob.ok, "date_of_birth"],
      [passportIssue.ok, "passport_issue_date"],
      [passportExpiry.ok, "passport_expiry_date"],
      [clientSince.ok, "client_since"],
      [lastVerified.ok, "last_verified_date"],
    ] as const) {
      if (!ok) {
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "invalid_date",
            message: messages.error.invalidDate,
            level: "error",
            external_key: agency_client_code || null,
            column: col,
          }),
        );
      }
    }

    let preferred_contact_method: PreferredContactMethod | null = null;
    if (preferredRaw) {
      const lower = preferredRaw.toLowerCase();
      if (!CONTACT_METHODS.has(lower)) {
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "invalid_preferred_contact",
            message: "preferred_contact_method must be email, phone, or whatsapp.",
            level: "error",
            external_key: agency_client_code || null,
            column: "preferred_contact_method",
          }),
        );
      } else {
        preferred_contact_method = lower as PreferredContactMethod;
      }
    }

    let gender: ClientGender | null = null;
    if (genderRaw) {
      const lower = genderRaw.toLowerCase();
      if (!GENDERS.has(lower)) {
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "invalid_gender",
            message: "gender must be male, female, or unspecified.",
            level: "error",
            external_key: agency_client_code || null,
            column: "gender",
          }),
        );
      } else {
        gender = lower as ClientGender;
      }
    }

    const roleMap = mapWorkbookRelationship(relationship);
    if (!roleMap.contact_optional && !email && !phone) {
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "clients_contact_required",
          message: importMessages.error.clientsContactRequired,
          level: "error",
          external_key: agency_client_code || null,
          column: "email, phone",
        }),
      );
    }

    let family_code: string | null = null;
    let family_label: string | null = null;
    if (familyNameRaw) {
      const parsed = parseFamilyNameRef(familyNameRaw);
      family_label = parsed.label || null;
      family_code =
        (familyIdCell && AGENCY_FAMILY_CODE_PATTERN.test(familyIdCell.trim().toUpperCase())
          ? familyIdCell.trim().toUpperCase()
          : null) ??
        parsed.familyCode ??
        (family_label
          ? families.code_by_label.get(family_label.toLowerCase()) ?? null
          : null);

      if (!family_code && family_label) {
        // Fallback: family may already exist in DB by matching planned label only
        family_code =
          [...families.label_by_code.entries()].find(
            ([, label]) => label.toLowerCase() === family_label!.toLowerCase(),
          )?.[0] ?? null;
      }

      if (!family_code) {
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "clients_family_not_found",
            message: importMessages.error.clientsFamilyNotFound,
            level: "error",
            external_key: agency_client_code || null,
            column: "family_name",
          }),
        );
      } else if (
        !families.label_by_code.has(family_code) &&
        !(await findFamilyByAgencyFamilyCode(family_code))
      ) {
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "clients_family_not_found",
            message: importMessages.error.clientsFamilyNotFound,
            level: "error",
            external_key: agency_client_code || null,
            column: "family_name",
          }),
        );
      }
    }

    if (
      relationship === "Head of Family" &&
      family_code &&
      !issues.some((i) => i.level === "error")
    ) {
      headsByFamily.set(family_code, (headsByFamily.get(family_code) ?? 0) + 1);
    }

    if (issues.some((i) => i.level === "error")) {
      action = "fail";
      message = issues.find((i) => i.level === "error")?.message ?? null;
    } else if (agency_client_code) {
      seenCodes.add(agency_client_code);
      const existing = await findClientByAgencyClientCode(agency_client_code);
      if (existing) {
        action = "update";
        entityId = existing.id;
        plan.existing_id_by_code.set(agency_client_code, existing.id);
      } else {
        action = "create";
      }
      if (family_code) {
        plan.family_code_by_client.set(agency_client_code, family_code);
      }
      plan.parsed.push({
        sheet_row: row.sheet_row,
        agency_client_code,
        family_code,
        family_label,
        relationship: relationship!,
        title,
        first_name,
        last_name,
        legal_name,
        company,
        date_of_birth: dob.ok ? dob.value : null,
        gender,
        nationality,
        pan_number,
        phone,
        email,
        whatsapp,
        preferred_contact_method,
        hotel_membership,
        frequent_flyer,
        flight_seat_preference,
        meal_preference,
        dietary_other,
        wheelchair_required,
        mobility_notes,
        medication_notes,
        emergency_contact_name,
        emergency_contact_phone,
        preference_notes,
        city_of_residence,
        address_line_1,
        address_line_2,
        address_city,
        address_state,
        address_postal_code,
        address_country,
        client_since: clientSince.ok ? clientSince.value : null,
        last_verified_date: lastVerified.ok ? lastVerified.value : null,
        guest_notes,
        internal_notes,
        passport_number,
        passport_issue_date: passportIssue.ok ? passportIssue.value : null,
        passport_place_of_issue,
        passport_expiry_date: passportExpiry.ok ? passportExpiry.value : null,
      });
    }

    plan.issues.push(...issues);
    bump(plan.counts, action);
    plan.rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: agency_client_code || null,
      label: displayNameFromParts({
        title,
        first_name,
        last_name,
        legal_name,
      }) || null,
      entity_id: entityId,
      message,
    });
  }

  // Household head checks (warn when zero, fail when >1 among non-failed rows)
  for (const [familyCode, count] of headsByFamily) {
    if (count > 1) {
      for (const parsed of plan.parsed) {
        if (
          parsed.family_code === familyCode &&
          parsed.relationship === "Head of Family"
        ) {
          const row = plan.rows.find((r) => r.sheet_row === parsed.sheet_row);
          if (row && row.action !== "fail") {
            plan.counts[row.action] -= 1;
            plan.counts.fail += 1;
            row.action = "fail";
            row.message = importMessages.error.clientsMultipleHeads;
            plan.issues.push(
              makeImportIssue({
                sheet: CLIENTS_TAB,
                row: parsed.sheet_row,
                code: "clients_multiple_heads",
                message: importMessages.error.clientsMultipleHeads,
                level: "error",
                external_key: parsed.agency_client_code,
                column: "relationship_to_family",
              }),
            );
          }
        }
      }
    }
  }

  for (const familyCode of families.label_by_code.keys()) {
    if ((headsByFamily.get(familyCode) ?? 0) === 0) {
      const sample = plan.parsed.find((p) => p.family_code === familyCode);
      plan.issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: sample?.sheet_row ?? 2,
          code: "clients_head_missing",
          message: importMessages.error.clientsHeadMissing,
          level: "warn",
          external_key: familyCode,
          column: "relationship_to_family",
        }),
      );
    }
  }

  const limits = softLimits(plan.counts.total, CLIENTS_IMPORT_SOFT_LIMIT);
  plan.soft_limit_exceeded = limits.soft_limit_exceeded;
  plan.hard_warn_exceeded = limits.hard_warn_exceeded;
  if (plan.counts.total === 0) {
    plan.skipped = true;
  }
  return plan;
}

/** Plan Families + Clients from a parsed workbook. */
export async function planClientsImport(
  workbook: ParsedWorkbook,
): Promise<ClientsImportPlan> {
  const families = await planFamiliesImport(workbook);
  const clients = await planClientsTabImport(workbook, families);

  const hasWork =
    families.counts.create +
      families.counts.update +
      families.counts.fail +
      clients.counts.create +
      clients.counts.update +
      clients.counts.fail >
    0;

  if (!hasWork) {
    throw new AppError({
      userMessage: importMessages.error.clientsWorkbookEmpty,
      code: "import.clients_workbook_empty",
      status: 400,
    });
  }

  return { workbook_kind: "clients", families, clients };
}

export async function planClientsImportFromBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Promise<ClientsImportPlan> {
  const workbook = await parseWorkbookBuffer(buffer);
  return planClientsImport(workbook);
}

export function clientsImportPlanToSummary(
  plan: ClientsImportPlan,
): ClientsImportPlanSummary {
  return toClientsSummary(plan);
}

export type DryRunClientsImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

async function saveClientsBatch(
  input: {
    source_path: string;
    started_by_id?: string | null;
    batch_id?: string | null;
  },
  dry_run: boolean,
  summary: ClientsImportPlanSummary,
) {
  const finish = (id: string) =>
    finishImportBatch({
      id,
      dry_run,
      counts: summary.counts,
      issues: summary.issues,
      workbook_kind: "clients",
      tab_name: activeTabNames(summary),
      meta: batchMeta(summary),
    });

  if (input.batch_id != null) {
    return finish(input.batch_id);
  }

  const created = await createImportBatch({
    source_path: input.source_path,
    workbook_kind: "clients",
    tab_name: activeTabNames(summary),
    dry_run,
    started_by_id: input.started_by_id ?? null,
  });
  return finish(created.id);
}

export async function dryRunClientsImport(
  input: DryRunClientsImportInput,
): Promise<{
  plan: ClientsImportPlanSummary;
  batch_id: string;
  full: ClientsImportPlan;
}> {
  const full = await planClientsImportFromBuffer(input.buffer);
  const summary = toClientsSummary(full);
  const batch = await saveClientsBatch(input, true, summary);
  if (!batch) {
    throw new AppError({
      userMessage: importMessages.error.dryRunFailed,
      code: "import.dry_run_batch_missing",
      status: 500,
    });
  }
  return { plan: summary, batch_id: batch.id, full };
}

export type ApplyClientsImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

async function resolveTierId(slug: ClientTierSlug): Promise<string | null> {
  const tier = await findClientTierBySlug(slug);
  return tier?.id ?? null;
}

function buildDietary(row: ClientParsedRow): string[] {
  const parts: string[] = [];
  if (row.meal_preference && row.meal_preference !== "No Preference") {
    parts.push(row.meal_preference);
  }
  if (row.dietary_other) parts.push(row.dietary_other);
  return parts;
}

function buildMobility(row: ClientParsedRow): string | null {
  const bits = [row.wheelchair_required, row.mobility_notes].filter(Boolean);
  return bits.length > 0 ? bits.join(" · ") : null;
}

function hasHealthPayload(row: ClientParsedRow): boolean {
  return Boolean(
    buildDietary(row).length ||
      buildMobility(row) ||
      row.medication_notes ||
      row.emergency_contact_name ||
      row.emergency_contact_phone,
  );
}

function preferenceRows(
  row: ClientParsedRow,
  actorId: string | null,
): Array<{
  category: string;
  label: string;
  sentiment: "prefer";
  source: "import";
  is_confirmed: boolean;
  notes: string | null;
  created_by_id: string | null;
}> {
  const out: Array<{
    category: string;
    label: string;
    sentiment: "prefer";
    source: "import";
    is_confirmed: boolean;
    notes: string | null;
    created_by_id: string | null;
  }> = [];

  if (row.hotel_membership) {
    out.push({
      category: "hotel_membership",
      label: row.hotel_membership,
      sentiment: "prefer",
      source: "import",
      is_confirmed: false,
      notes: null,
      created_by_id: actorId,
    });
  }
  if (row.frequent_flyer) {
    for (const part of row.frequent_flyer.split(/[,;]/).map((p) => p.trim()).filter(Boolean)) {
      out.push({
        category: "frequent_flyer",
        label: part,
        sentiment: "prefer",
        source: "import",
        is_confirmed: false,
        notes: null,
        created_by_id: actorId,
      });
    }
  }
  if (row.flight_seat_preference && row.flight_seat_preference !== "No Preference") {
    out.push({
      category: "flight_seat",
      label: row.flight_seat_preference,
      sentiment: "prefer",
      source: "import",
      is_confirmed: false,
      notes: null,
      created_by_id: actorId,
    });
  }
  if (row.preference_notes) {
    out.push({
      category: "general",
      label: "Preference notes",
      sentiment: "prefer",
      source: "import",
      is_confirmed: false,
      notes: row.preference_notes,
      created_by_id: actorId,
    });
  }
  return out;
}

async function replaceImportPreferences(
  clientId: string,
  row: ClientParsedRow,
  actorId: string | null,
): Promise<void> {
  const prefs = preferenceRows(row, actorId);
  if (prefs.length === 0) return;

  const existing = await listClientPreferences(clientId);
  for (const pref of existing) {
    if (pref.source === "import" && pref.active) {
      await updateClientPreference(pref.id, { active: false });
    }
  }
  for (const pref of prefs) {
    await insertClientPreference(clientId, pref);
  }
}

async function upsertPassportFromRow(
  clientId: string,
  row: ClientParsedRow,
  actorId: string | null,
): Promise<void> {
  if (
    !row.passport_number &&
    !row.passport_expiry_date &&
    !row.passport_issue_date &&
    !row.passport_place_of_issue
  ) {
    return;
  }

  const docs = await listClientDocuments(clientId, {
    limit: 20,
    includePendingUpload: true,
  });
  const passport = docs.find((d) => d.document_type === "passport") ?? null;
  const metadata = {
    ...(row.passport_place_of_issue
      ? { place_of_issue: row.passport_place_of_issue }
      : {}),
    ...(row.passport_issue_date ? { issue_date: row.passport_issue_date } : {}),
    source: "import",
  };

  if (passport) {
    await updateClientDocument(passport.id, {
      document_number: row.passport_number ?? passport.document_number,
      expiry_date: row.passport_expiry_date ?? passport.expiry_date,
      date_of_birth: row.date_of_birth ?? passport.date_of_birth,
      metadata: { ...passport.metadata, ...metadata },
      status:
        passport.status === "pending_upload"
          ? "pending_review"
          : passport.status,
    });
    return;
  }

  await insertClientDocument(clientId, {
    document_type: "passport",
    document_number: row.passport_number,
    issuing_country: row.nationality,
    expiry_date: row.passport_expiry_date,
    date_of_birth: row.date_of_birth,
    file_path: null,
    file_name: null,
    mime_type: null,
    file_size_bytes: null,
    uploaded_by_id: actorId,
    status: "pending_review",
    metadata,
  });
}

async function applyFamiliesTab(
  plan: FamiliesImportPlan,
  actorId: string,
): Promise<{
  id_by_code: Map<string, string>;
  counts: ImportPlanCounts;
  rows: ClientsImportPlanRow[];
  issues: ImportRowIssue[];
}> {
  const id_by_code = new Map(plan.existing_id_by_code);
  const counts = emptyCounts();
  const rows: ClientsImportPlanRow[] = [];
  const issues = [...plan.issues];

  for (const row of plan.rows) {
    if (row.action === "fail" || row.action === "skip") {
      bump(counts, row.action);
      rows.push(row);
      continue;
    }

    const parsed = plan.parsed.find((p) => p.sheet_row === row.sheet_row);
    if (!parsed) {
      bump(counts, "fail");
      rows.push({ ...row, action: "fail", message: "Missing parsed family row." });
      continue;
    }

    try {
      if (row.action === "create") {
        const created = await insertFamily({
          name: parsed.family_label,
          notes: parsed.notes,
          agency_family_code: parsed.agency_family_code,
          category: parsed.category,
          created_by_id: actorId,
        });
        id_by_code.set(parsed.agency_family_code, created.id);
        bump(counts, "create");
        rows.push({ ...row, entity_id: created.id });
      } else {
        const familyId =
          id_by_code.get(parsed.agency_family_code) ?? row.entity_id;
        if (!familyId) {
          bump(counts, "fail");
          rows.push({ ...row, action: "fail", message: "Family id missing." });
          continue;
        }
        await updateFamily(familyId, {
          name: parsed.family_label,
          notes: parsed.notes,
          category: parsed.category,
          agency_family_code: parsed.agency_family_code,
        });
        id_by_code.set(parsed.agency_family_code, familyId);
        bump(counts, "update");
        rows.push({ ...row, entity_id: familyId });
      }
    } catch (cause) {
      bump(counts, "fail");
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : importMessages.error.applyFailed;
      issues.push(
        makeImportIssue({
          sheet: FAMILIES_TAB,
          row: row.sheet_row,
          code: "apply_failed",
          message,
          level: "error",
          external_key: parsed.agency_family_code,
          column: "family_id",
        }),
      );
      rows.push({ ...row, action: "fail", message });
    }
  }

  return { id_by_code, counts, rows, issues };
}

async function applyClientsTab(
  plan: ClientsTabImportPlan,
  families: FamiliesImportPlan,
  familyIdByCode: Map<string, string>,
  actorId: string,
): Promise<{
  counts: ImportPlanCounts;
  rows: ClientsImportPlanRow[];
  issues: ImportRowIssue[];
}> {
  const counts = emptyCounts();
  const rows: ClientsImportPlanRow[] = [];
  const issues = [...plan.issues];
  const tierCache = new Map<ClientTierSlug, string | null>();

  async function tierIdFor(slug: ClientTierSlug): Promise<string | null> {
    if (tierCache.has(slug)) return tierCache.get(slug) ?? null;
    const id = await resolveTierId(slug);
    tierCache.set(slug, id);
    return id;
  }

  for (const row of plan.rows) {
    if (row.action === "fail" || row.action === "skip") {
      bump(counts, row.action);
      rows.push(row);
      continue;
    }

    const parsed = plan.parsed.find((p) => p.sheet_row === row.sheet_row);
    if (!parsed || !parsed.family_code) {
      bump(counts, "fail");
      rows.push({ ...row, action: "fail", message: "Missing parsed client row." });
      continue;
    }

    try {
      let familyUuid = familyIdByCode.get(parsed.family_code) ?? null;
      if (!familyUuid) {
        const existingFamily = await findFamilyByAgencyFamilyCode(
          parsed.family_code,
        );
        familyUuid = existingFamily?.id ?? null;
      }
      if (!familyUuid) {
        throw new AppError({
          userMessage: importMessages.error.clientsFamilyNotFound,
          code: "import.clients_family_missing_on_apply",
          status: 400,
        });
      }

      const category =
        families.category_by_code.get(parsed.family_code) ?? null;
      const tierSlug = mapFamilyCategoryToTierSlug(category);
      const tierId = await tierIdFor(tierSlug);
      const ownerId =
        families.owner_id_by_code.get(parsed.family_code) ?? actorId;
      const roleMap = mapWorkbookRelationship(parsed.relationship);
      const display_name = displayNameFromParts(parsed);
      const hasPrefs = preferenceRows(parsed, actorId).length > 0;
      const hasHealth = hasHealthPayload(parsed);
      const hasPassport = Boolean(
        parsed.passport_number || parsed.passport_expiry_date,
      );

      const completeness = computeImportCompleteness({
        display_name,
        email: parsed.email,
        phone: parsed.phone,
        nationality: parsed.nationality,
        city_of_residence: parsed.city_of_residence,
        guest_notes: parsed.guest_notes,
        relationship_owner_id: ownerId,
        has_family: true,
        has_health: hasHealth,
        has_preference: hasPrefs,
        has_passport: hasPassport,
      });

      let client: Client;
      if (row.action === "create") {
        if (!tierId) {
          throw new AppError({
            userMessage: "Client tier is missing. Apply migration 045 first.",
            code: "import.clients_tier_missing",
            status: 500,
          });
        }
        const now = new Date().toISOString();
        client = await insertClient({
          display_name,
          title: parsed.title,
          first_name: parsed.first_name,
          last_name: parsed.last_name,
          legal_name: parsed.legal_name,
          email: parsed.email,
          phone: parsed.phone,
          whatsapp: parsed.whatsapp,
          preferred_contact_method: parsed.preferred_contact_method,
          nationality: parsed.nationality,
          date_of_birth: parsed.date_of_birth,
          gender: parsed.gender,
          city_of_residence: parsed.city_of_residence,
          company: parsed.company,
          address_line_1: parsed.address_line_1,
          address_line_2: parsed.address_line_2,
          address_city: parsed.address_city,
          address_state: parsed.address_state,
          address_postal_code: parsed.address_postal_code,
          address_country: parsed.address_country,
          relationship_owner_id: ownerId,
          tier_id: tierId,
          client_since: parsed.client_since,
          last_verified_date: parsed.last_verified_date,
          guest_notes: parsed.guest_notes,
          internal_notes: parsed.internal_notes,
          source: "import",
          review_status: "approved",
          reviewed_by_id: actorId,
          reviewed_at: now,
          profile_completeness: completeness,
          agency_client_code: parsed.agency_client_code,
          pan_number: parsed.pan_number,
          contact_optional: roleMap.contact_optional,
          created_by_id: actorId,
          updated_by_id: actorId,
        });
        await insertClientAuditLogs([
          {
            client_id: client.id,
            action: "created",
            team_member_id: actorId,
            metadata: {
              source: "import",
              agency_client_code: parsed.agency_client_code,
            },
          },
        ]);
      } else {
        const clientId =
          plan.existing_id_by_code.get(parsed.agency_client_code) ??
          row.entity_id;
        if (!clientId) {
          throw new AppError({
            userMessage: "Client id missing on update.",
            code: "import.clients_update_id_missing",
            status: 500,
          });
        }
        client = await updateClient({
          id: clientId,
          display_name,
          title: parsed.title,
          first_name: parsed.first_name,
          last_name: parsed.last_name,
          legal_name: parsed.legal_name,
          email: parsed.email,
          phone: parsed.phone,
          whatsapp: parsed.whatsapp,
          preferred_contact_method: parsed.preferred_contact_method,
          nationality: parsed.nationality,
          date_of_birth: parsed.date_of_birth,
          gender: parsed.gender,
          city_of_residence: parsed.city_of_residence,
          company: parsed.company,
          address_line_1: parsed.address_line_1,
          address_line_2: parsed.address_line_2,
          address_city: parsed.address_city,
          address_state: parsed.address_state,
          address_postal_code: parsed.address_postal_code,
          address_country: parsed.address_country,
          ...(ownerId ? { relationship_owner_id: ownerId } : {}),
          ...(tierId ? { tier_id: tierId } : {}),
          client_since: parsed.client_since,
          last_verified_date: parsed.last_verified_date,
          guest_notes: parsed.guest_notes,
          internal_notes: parsed.internal_notes,
          pan_number: parsed.pan_number,
          contact_optional: roleMap.contact_optional,
          agency_client_code: parsed.agency_client_code,
          profile_completeness: completeness,
          updated_by_id: actorId,
        });
      }

      const membership = await findClientFamily(client.id);
      if (!membership) {
        await insertFamilyMember({
          family_id: familyUuid,
          client_id: client.id,
          role: roleMap.role,
          is_primary: roleMap.is_primary,
        });
      } else if (membership.family_id === familyUuid) {
        await updateFamilyMember(familyUuid, client.id, {
          role: roleMap.role,
          is_primary: roleMap.is_primary,
        });
      } else {
        // Already in another household — warn and leave membership unchanged
        issues.push(
          makeImportIssue({
            sheet: CLIENTS_TAB,
            row: row.sheet_row,
            code: "clients_family_membership_conflict",
            message:
              "Client already belongs to a different household; profile updated, membership left unchanged.",
            level: "warn",
            external_key: parsed.agency_client_code,
            column: "family_name",
          }),
        );
      }

      if (hasHealth) {
        await upsertClientHealth(client.id, {
          dietary_restrictions: buildDietary(parsed),
          mobility_notes: buildMobility(parsed),
          medication_notes: parsed.medication_notes,
          emergency_contact_name: parsed.emergency_contact_name,
          emergency_contact_phone: parsed.emergency_contact_phone,
          share_with_hotels: false,
          notes: null,
          updated_by_id: actorId,
        });
      }

      await replaceImportPreferences(client.id, parsed, actorId);
      await upsertPassportFromRow(client.id, parsed, actorId);

      bump(counts, row.action);
      rows.push({ ...row, entity_id: client.id });
    } catch (cause) {
      bump(counts, "fail");
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : importMessages.error.applyFailed;
      issues.push(
        makeImportIssue({
          sheet: CLIENTS_TAB,
          row: row.sheet_row,
          code: "apply_failed",
          message,
          level: "error",
          external_key: parsed.agency_client_code,
          column: "client_id",
        }),
      );
      rows.push({ ...row, action: "fail", message });
    }
  }

  return { counts, rows, issues };
}

export async function applyClientsImport(
  input: ApplyClientsImportInput,
): Promise<{
  plan: ClientsImportPlanSummary;
  batch_id: string;
  applied: ImportPlanCounts;
}> {
  const actorId = input.started_by_id?.trim() || null;
  if (!actorId) {
    throw new AppError({
      userMessage: importMessages.error.applyFailed,
      code: "import.clients_actor_required",
      status: 400,
    });
  }

  const full = await planClientsImportFromBuffer(input.buffer);

  const familiesResult = await applyFamiliesTab(full.families, actorId);
  const clientsResult = await applyClientsTab(
    full.clients,
    full.families,
    familiesResult.id_by_code,
    actorId,
  );

  const resultPlan: ClientsImportPlan = {
    workbook_kind: "clients",
    families: {
      ...full.families,
      counts: familiesResult.counts,
      rows: familiesResult.rows,
      issues: familiesResult.issues,
    },
    clients: {
      ...full.clients,
      counts: clientsResult.counts,
      rows: clientsResult.rows,
      issues: clientsResult.issues,
    },
  };

  const summary = toClientsSummary(resultPlan);
  const batch = await saveClientsBatch(input, false, summary);
  if (!batch) {
    throw new AppError({
      userMessage: importMessages.error.applyFailed,
      code: "import.apply_batch_missing",
      status: 500,
    });
  }

  return { plan: summary, batch_id: batch.id, applied: summary.counts };
}

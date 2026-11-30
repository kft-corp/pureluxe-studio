/**
 * Atlas Contacts tab — dry-run + replace-by-hotel apply.
 */
import {
  AppError,
  CONTACTS_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import {
  deactivateKbEntityContactsExcept,
  insertKbEntityContact,
  listKbEntityContacts,
} from "../kb/contacts";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  cellBool,
  cellStringList,
  cellText,
  normalizeExternalKey,
  parseKbTier,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const CONTACTS_TAB = "Contacts";
const REQUIRED_HEADERS = ["external_key"] as const;
const ROLE_ALLOW = new Set(["gm", "sales", "reservations"]);

export type ContactsParsedRow = {
  sheet_row: number;
  external_key: string;
  contact_title: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  role_tags: string[];
  source: string | null;
  kb_tier: KbTier;
  active: boolean;
};

export type ContactsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  contact_label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: ContactsParsedRow | null;
};

export type ContactsImportPlan = {
  tab_name: "Contacts";
  counts: ImportPlanCounts;
  rows: ContactsImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
  /** Hotels that will be fully replaced on apply. */
  replace_entity_ids: string[];
};

function emptyCounts(): ImportPlanCounts {
  return { total: 0, create: 0, update: 0, skip: 0, fail: 0 };
}

function bump(counts: ImportPlanCounts, action: ImportRowAction): void {
  counts.total += 1;
  counts[action] += 1;
}

function issue(
  row: number,
  code: string,
  message: string,
  level: "error" | "warn",
  external_key?: string | null,
): ImportRowIssue {
  return makeImportIssue({
    sheet: CONTACTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): ContactsImportPlan {
  return {
    tab_name: "Contacts",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
    replace_entity_ids: [],
  };
}

function contactLabel(parsed: ContactsParsedRow): string {
  return (
    parsed.contact_name ??
    parsed.email ??
    parsed.phone ??
    parsed.mobile ??
    "—"
  );
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function parseContactsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): ContactsParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const contact_name = cellText(values.contact_name);
  const email = cellText(values.email);
  const phone = cellText(values.phone);
  const mobile = cellText(values.mobile);

  if (!external_key && !contact_name && !email && !phone && !mobile) {
    return null;
  }

  if (!external_key) {
    issues.push(
      issue(
        sheetRow,
        "invalid_external_key",
        messages.error.invalidExternalKey,
        "error",
      ),
    );
    return null;
  }

  if (!contact_name && !email && !phone && !mobile) {
    issues.push(
      issue(
        sheetRow,
        "contact_row_sparse",
        messages.warn.contactRowSparse,
        "warn",
        external_key,
      ),
    );
    return null;
  }

  if (email && !looksLikeEmail(email)) {
    issues.push(
      issue(
        sheetRow,
        "invalid_email",
        messages.error.invalidEmail,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_kb_tier",
        messages.error.invalidKbTier,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_boolean",
        messages.error.invalidBoolean,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const isReservations = cellBool(values.is_reservations);
  if (!isReservations.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_boolean",
        messages.error.invalidBoolean,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const role_tags = cellStringList(values.role_tags)
    .map((t) => t.toLowerCase())
    .filter((t) => ROLE_ALLOW.has(t));
  if (isReservations.value && !role_tags.includes("reservations")) {
    role_tags.push("reservations");
  }

  return {
    sheet_row: sheetRow,
    external_key,
    contact_title: cellText(values.contact_title),
    contact_name,
    email,
    phone,
    mobile,
    role_tags,
    source: cellText(values.source),
    kb_tier: tier.value ?? "kb_scraped",
    active: active.value ?? true,
  };
}

/** Plan Contacts tab; skip when missing/empty. */
export async function planContactsImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<ContactsImportPlan> {
  const sheet = findWorkbookSheet(workbook, CONTACTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.contactsHeadersMissing,
      code: "import.contacts_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: ContactsImportPlanRow[] = [];
  const counts = emptyCounts();
  const replaceEntityIds = new Set<string>();
  const warnedReplace = new Set<string>();
  /** hotel external_key → normalized emails seen in this sheet. */
  const emailsByHotel = new Map<string, Set<string>>();

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseContactsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        bump(counts, "fail");
        rows.push({
          sheet_row: row.sheet_row,
          action: "fail",
          external_key: normalizeExternalKey(row.values.external_key),
          contact_label: cellText(row.values.contact_name),
          entity_id: null,
          message: newErrors[0]?.message ?? messages.error.invalidExternalKey,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: normalizeExternalKey(row.values.external_key),
          contact_label: null,
          entity_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    if (parsed.email) {
      const emailKey = parsed.email.trim().toLowerCase();
      let seen = emailsByHotel.get(parsed.external_key);
      if (!seen) {
        seen = new Set();
        emailsByHotel.set(parsed.external_key, seen);
      }
      if (seen.has(emailKey)) {
        issues.push(
          issue(
            row.sheet_row,
            "duplicate_contact_email",
            messages.error.duplicateContactEmail,
            "error",
            parsed.external_key,
          ),
        );
        bump(counts, "fail");
        rows.push({
          sheet_row: row.sheet_row,
          action: "fail",
          external_key: parsed.external_key,
          contact_label: contactLabel(parsed),
          entity_id: null,
          message: messages.error.duplicateContactEmail,
          parsed: null,
        });
        continue;
      }
      seen.add(emailKey);
    }

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          contact_label: contactLabel(parsed),
          entity_id: null,
          message: null,
          parsed,
        });
        continue;
      }

      issues.push(
        issue(
          row.sheet_row,
          "parent_hotel_missing",
          messages.error.parentHotelMissing,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        contact_label: contactLabel(parsed),
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    replaceEntityIds.add(parent.id);
    if (!warnedReplace.has(parent.id)) {
      warnedReplace.add(parent.id);
      const existing = await listKbEntityContacts(parent.id, {
        activeOnly: true,
      });
      if (existing.length > 0) {
        issues.push(
          issue(
            row.sheet_row,
            "contacts_replace_by_hotel",
            messages.warn.contactsReplaceByHotel,
            "warn",
            parsed.external_key,
          ),
        );
      }
    }

    const existing = await listKbEntityContacts(parent.id, {
      activeOnly: true,
    });
    const action: ImportRowAction = existing.length > 0 ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      contact_label: contactLabel(parsed),
      entity_id: parent.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > CONTACTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > CONTACTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

  if (soft_limit_exceeded) {
    issues.unshift(
      issue(1, "soft_limit_exceeded", messages.warn.softLimitExceeded, "warn"),
    );
  }
  if (hard_warn_exceeded) {
    issues.unshift(
      issue(1, "hard_warn_exceeded", messages.warn.hardWarnExceeded, "warn"),
    );
  }

  return {
    tab_name: "Contacts",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
    replace_entity_ids: [...replaceEntityIds],
  };
}

/** Replace-by-hotel: insert planned rows first, then deactivate contacts not kept. */
export async function applyContactsImport(
  plan: ContactsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: ContactsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: ContactsImportPlanRow[] = [];
  const keepIdsByEntity = new Map<string, string[]>();

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed || !row.entity_id) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const inserted = await insertKbEntityContact({
        entity_id: row.entity_id,
        title: row.parsed.contact_title,
        name: row.parsed.contact_name,
        email: row.parsed.email,
        phone: row.parsed.phone,
        mobile: row.parsed.mobile,
        role_tags: row.parsed.role_tags,
        source: row.parsed.source,
        kb_tier: row.parsed.kb_tier,
        active: row.parsed.active,
      });
      const keep = keepIdsByEntity.get(row.entity_id) ?? [];
      keep.push(inserted.id);
      keepIdsByEntity.set(row.entity_id, keep);
      bump(applied, row.action === "update" ? "update" : "create");
      resultRows.push(row);
    } catch (cause) {
      bump(applied, "fail");
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : messages.error.applyFailed;
      issues.push(
        issue(row.sheet_row, "apply_failed", message, "error", row.external_key),
      );
      resultRows.push({ ...row, action: "fail", message });
    }
  }

  for (const entityId of plan.replace_entity_ids) {
    await deactivateKbEntityContactsExcept(
      entityId,
      keepIdsByEntity.get(entityId) ?? [],
    );
  }

  return { counts: applied, issues, rows: resultRows };
}

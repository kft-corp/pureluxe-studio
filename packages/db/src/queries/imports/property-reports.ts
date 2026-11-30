/**
 * Atlas Property_Reports tab — dry-run plan + upsert by (entity, title).
 * visibility: staff→draft, studio|client_safe→published; active=false→archived.
 * Blank visibility preserves existing status on update (no published→draft downgrade).
 * author: team_members UUID when provided; else signed-in import admin on Apply.
 * travel_date is not a DB column on kb_property_reports — soft-noted when present.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  PROPERTY_REPORTS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbPropertyReportStatus } from "../../schema";
import { findTeamMemberById } from "../auth/team-members";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findPropertyReportByEntityAndTitle,
  upsertKbPropertyReport,
} from "../kb/hotel-extras";
import {
  cellBool,
  cellText,
  normalizeExternalKey,
  parseFeedbackVisibility,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const REPORTS_TAB = "Property_Reports";
const REQUIRED_HEADERS = ["external_key", "body"] as const;
const DERIVED_TITLE_MAX = 80;

const TEAM_MEMBER_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PropertyReportsParsedRow = {
  sheet_row: number;
  external_key: string;
  title: string;
  body: string;
  /**
   * Resolved status for write. Null only before parent/existing resolution when
   * visibility was blank (Apply/plan fills draft or preserves existing).
   */
  status: KbPropertyReportStatus;
  /** True when Excel visibility cell was blank — used to avoid downgrading published. */
  visibility_blank: boolean;
  /** Resolved team_members.id from Excel author when valid; else null (Apply uses admin). */
  author_id: string | null;
};

export type PropertyReportsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: PropertyReportsParsedRow | null;
};

export type PropertyReportsImportPlan = {
  tab_name: "Property_Reports";
  counts: ImportPlanCounts;
  rows: PropertyReportsImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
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
    sheet: REPORTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): PropertyReportsImportPlan {
  return {
    tab_name: "Property_Reports",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

async function parseReportRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): Promise<PropertyReportsParsedRow | null> {
  const external_key = normalizeExternalKey(values.external_key);
  const body = cellText(values.body);
  const titleText = cellText(values.title);

  if (!external_key && !body && !titleText) {
    return null;
  }

  const fail = (code: string, message: string) => {
    issues.push(issue(sheetRow, code, message, "error", external_key));
    return null;
  };

  if (!external_key || !body) {
    return fail(
      "property_reports_row_required",
      messages.error.propertyReportsRowRequiredMissing,
    );
  }

  const visibility = parseFeedbackVisibility(values.visibility);
  if (!visibility.ok) {
    return fail("invalid_visibility", messages.error.invalidVisibility);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  if (cellText(values.travel_date) != null) {
    issues.push(
      issue(
        sheetRow,
        "property_report_travel_date_ignored",
        messages.warn.propertyReportTravelDateIgnored,
        "warn",
        external_key,
      ),
    );
  }

  const authorRaw = cellText(values.author);
  let author_id: string | null = null;
  if (authorRaw) {
    if (TEAM_MEMBER_UUID_RE.test(authorRaw)) {
      const member = await findTeamMemberById(authorRaw);
      if (member) {
        author_id = member.id;
      } else {
        issues.push(
          issue(
            sheetRow,
            "property_report_author_unresolved",
            messages.warn.propertyReportAuthorUnresolved,
            "warn",
            external_key,
          ),
        );
      }
    } else {
      issues.push(
        issue(
          sheetRow,
          "property_report_author_unresolved",
          messages.warn.propertyReportAuthorUnresolved,
          "warn",
          external_key,
        ),
      );
    }
  }

  const visibility_blank = visibility.value == null;
  let status: KbPropertyReportStatus = "draft";
  if (active.value === false) {
    status = "archived";
  } else if (visibility.value === "staff") {
    status = "draft";
  } else if (
    visibility.value === "studio" ||
    visibility.value === "client_safe"
  ) {
    status = "published";
    if (visibility.value === "client_safe") {
      issues.push(
        issue(
          sheetRow,
          "property_report_visibility_collapsed",
          messages.warn.propertyReportVisibilityCollapsed,
          "warn",
          external_key,
        ),
      );
    }
  }
  // visibility blank + active → status stays draft for creates; plan/apply may
  // replace with existing.status when updating so published is not downgraded.

  return {
    sheet_row: sheetRow,
    external_key,
    title: titleText ?? body.slice(0, DERIVED_TITLE_MAX).trim(),
    body,
    status,
    visibility_blank: visibility_blank && active.value !== false,
    author_id,
  };
}

/** Plan Property_Reports tab; skip quietly when sheet missing/empty. */
export async function planPropertyReportsImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<PropertyReportsImportPlan> {
  const sheet = findWorkbookSheet(workbook, REPORTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.propertyReportsHeadersMissing,
      code: "import.property_reports_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: PropertyReportsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();

  const pushRow = (row: PropertyReportsImportPlanRow): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = await parseReportRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      pushRow({
        sheet_row: row.sheet_row,
        action: newErrors.length > 0 ? "fail" : "skip",
        external_key:
          newErrors.length > 0
            ? normalizeExternalKey(row.values.external_key)
            : null,
        label: null,
        entity_id: null,
        message: newErrors[0]?.message ?? null,
        parsed: null,
      });
      continue;
    }

    const dupKey = `${parsed.external_key}|${parsed.title.toLowerCase()}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_property_report",
          messages.error.duplicatePropertyReport,
          "error",
          parsed.external_key,
        ),
      );
      pushRow({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.title,
        entity_id: null,
        message: messages.error.duplicatePropertyReport,
        parsed: null,
      });
      continue;
    }
    seen.add(dupKey);

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        pushRow({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          label: parsed.title,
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
      pushRow({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.title,
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findPropertyReportByEntityAndTitle(
      parent.id,
      parsed.title,
    );
    const action: ImportRowAction = existing ? "update" : "create";
    let resolved = parsed;
    if (
      parsed.visibility_blank &&
      existing &&
      existing.status !== "archived"
    ) {
      resolved = { ...parsed, status: existing.status };
      if (existing.status === "published") {
        issues.push(
          issue(
            row.sheet_row,
            "property_report_visibility_blank_preserved",
            messages.warn.propertyReportVisibilityBlankPreserved,
            "warn",
            parsed.external_key,
          ),
        );
      }
    }
    pushRow({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      label: parsed.title,
      entity_id: parent.id,
      message: null,
      parsed: resolved,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > PROPERTY_REPORTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    PROPERTY_REPORTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Property_Reports",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Property_Reports plan rows (Hotels must already be applied). */
export async function applyPropertyReportsImport(
  plan: PropertyReportsImportPlan,
  opts?: { started_by_id?: string | null },
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: PropertyReportsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: PropertyReportsImportPlanRow[] = [];
  const fallbackAuthorId = opts?.started_by_id?.trim() || null;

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
      const existing = await findPropertyReportByEntityAndTitle(
        row.entity_id,
        row.parsed.title,
      );
      let status = row.parsed.status;
      if (
        row.parsed.visibility_blank &&
        existing &&
        existing.status !== "archived"
      ) {
        status = existing.status;
      }
      // Author: Excel UUID when resolved; admin fallback on create only — never
      // overwrite an existing author with the importer.
      const author_id = row.parsed.author_id
        ? row.parsed.author_id
        : existing
          ? undefined
          : fallbackAuthorId;
      await upsertKbPropertyReport({
        entity_id: row.entity_id,
        title: row.parsed.title,
        body: row.parsed.body,
        status,
        ...(author_id !== undefined ? { author_id } : {}),
      });
      bump(applied, row.action);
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

  return { counts: applied, issues, rows: resultRows };
}

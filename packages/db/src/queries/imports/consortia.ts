/**
 * Atlas Consortia tab — dry-run plan + upsert by (entity_id, club_key).
 * active=false removes the link (table has no active column).
 */
import {
  AppError,
  CONSORTIA_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import { findKbEntityByExternalKey } from "../kb/entities";
import {
  deleteKbHotelConsortia,
  findKbHotelConsortiaByClubKey,
  upsertKbHotelConsortia,
} from "../kb/hotel-extras";
import { cellBool, cellText, normalizeExternalKey } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const CONSORTIA_TAB = "Consortia";
const REQUIRED_HEADERS = ["external_key", "club_key", "club_name"] as const;

export type ConsortiaParsedRow = {
  sheet_row: number;
  external_key: string;
  club_key: string;
  club_name: string;
  active: boolean;
};

export type ConsortiaImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: ConsortiaParsedRow | null;
};

export type ConsortiaImportPlan = {
  tab_name: "Consortia";
  counts: ImportPlanCounts;
  rows: ConsortiaImportPlanRow[];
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
    sheet: CONSORTIA_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): ConsortiaImportPlan {
  return {
    tab_name: "Consortia",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseConsortiaRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): ConsortiaParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const club_key = normalizeExternalKey(values.club_key);
  const club_name = cellText(values.club_name);

  if (!external_key && !club_key && !club_name) {
    return null;
  }

  if (!external_key || !club_key || !club_name) {
    issues.push(
      issue(
        sheetRow,
        "consortia_row_required",
        messages.error.consortiaRowRequiredMissing,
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

  return {
    sheet_row: sheetRow,
    external_key,
    club_key,
    club_name,
    active: active.value ?? true,
  };
}

/** Plan Consortia tab; skip quietly when sheet missing/empty. */
export async function planConsortiaImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<ConsortiaImportPlan> {
  const sheet = findWorkbookSheet(workbook, CONSORTIA_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.consortiaHeadersMissing,
      code: "import.consortia_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: ConsortiaImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();

  const pushRow = (
    row: ConsortiaImportPlanRow,
  ): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseConsortiaRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      pushRow({
        sheet_row: row.sheet_row,
        action: newErrors.length > 0 ? "fail" : "skip",
        external_key:
          newErrors.length > 0 ? normalizeExternalKey(row.values.external_key) : null,
        label: null,
        entity_id: null,
        message:
          newErrors[0]?.message ?? null,
        parsed: null,
      });
      continue;
    }

    const label = `${parsed.external_key} · ${parsed.club_key}`;
    const dupKey = `${parsed.external_key}|${parsed.club_key}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_consortia",
          messages.error.duplicateConsortia,
          "error",
          parsed.external_key,
        ),
      );
      pushRow({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label,
        entity_id: null,
        message: messages.error.duplicateConsortia,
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
          label,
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
        label,
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findKbHotelConsortiaByClubKey(
      parent.id,
      parsed.club_key,
    );
    let action: ImportRowAction = existing ? "update" : "create";
    if (!parsed.active && !existing) {
      action = "skip";
    }
    if (!parsed.active && existing) {
      issues.push(
        issue(
          row.sheet_row,
          "consortia_active_false_deletes",
          messages.warn.consortiaActiveFalseDeletes,
          "warn",
          parsed.external_key,
        ),
      );
    }
    pushRow({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      label,
      entity_id: parent.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > CONSORTIA_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > CONSORTIA_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Consortia",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Consortia plan rows (Hotels must already be applied). */
export async function applyConsortiaImport(
  plan: ConsortiaImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: ConsortiaImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: ConsortiaImportPlanRow[] = [];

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
      if (row.parsed.active) {
        await upsertKbHotelConsortia({
          entity_id: row.entity_id,
          club_key: row.parsed.club_key,
          club_name: row.parsed.club_name,
        });
      } else {
        await deleteKbHotelConsortia(row.entity_id, row.parsed.club_key);
      }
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

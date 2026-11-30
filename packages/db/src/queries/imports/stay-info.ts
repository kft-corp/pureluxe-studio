/**
 * Atlas Stay_Info tab — dry-run + 1:1 upsert per hotel (present-only fields).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  STAY_INFO_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbHotelStayInfo,
  upsertKbHotelStayInfo,
} from "../kb/stay-info";
import {
  cellBool,
  cellNumber,
  cellText,
  normalizeExternalKey,
  parseKbTier,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const STAY_TAB = "Stay_Info";
const REQUIRED_HEADERS = ["external_key"] as const;

export type StayInfoParsedRow = {
  sheet_row: number;
  external_key: string;
  check_in_time: string | null;
  check_out_time: string | null;
  min_age: number | null;
  pets_allowed: boolean | null;
  smoking_policy: string | null;
  id_requirements: string | null;
  couple_policy: string | null;
  kb_tier: KbTier;
  present: {
    check_in_time: boolean;
    check_out_time: boolean;
    min_age: boolean;
    pets_allowed: boolean;
    smoking_policy: boolean;
    id_requirements: boolean;
    couple_policy: boolean;
    kb_tier: boolean;
  };
};

export type StayInfoImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: StayInfoParsedRow | null;
};

export type StayInfoImportPlan = {
  tab_name: "Stay_Info";
  counts: ImportPlanCounts;
  rows: StayInfoImportPlanRow[];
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
    sheet: STAY_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): StayInfoImportPlan {
  return {
    tab_name: "Stay_Info",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseStayInfoRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): StayInfoParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const check_in_time = cellText(values.check_in_time);
  const check_out_time = cellText(values.check_out_time);
  const smoking_policy = cellText(values.smoking_policy);
  const id_requirements = cellText(values.id_requirements);
  const couple_policy = cellText(values.couple_policy);

  const hasAnyField =
    check_in_time ||
    check_out_time ||
    cellText(values.min_age) ||
    cellText(values.pets_allowed) ||
    smoking_policy ||
    id_requirements ||
    couple_policy ||
    cellText(values.kb_tier);

  if (!external_key && !hasAnyField) {
    return null;
  }

  if (!external_key) {
    issues.push(
      issue(
        sheetRow,
        "stay_info_row_required",
        messages.error.stayInfoRowRequiredMissing,
        "error",
      ),
    );
    return null;
  }

  const minAge = cellNumber(values.min_age);
  if (!minAge.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_number",
        messages.error.invalidNumber,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const pets = cellBool(values.pets_allowed);
  if (!pets.ok) {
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

  return {
    sheet_row: sheetRow,
    external_key,
    check_in_time,
    check_out_time,
    min_age: minAge.value,
    pets_allowed: pets.value,
    smoking_policy,
    id_requirements,
    couple_policy,
    kb_tier: tier.value ?? "kb_scraped",
    present: {
      check_in_time: check_in_time != null,
      check_out_time: check_out_time != null,
      min_age: minAge.value != null,
      pets_allowed: pets.value != null,
      smoking_policy: smoking_policy != null,
      id_requirements: id_requirements != null,
      couple_policy: couple_policy != null,
      kb_tier: tier.value != null,
    },
  };
}

export async function planStayInfoImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<StayInfoImportPlan> {
  const sheet = findWorkbookSheet(workbook, STAY_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.stayInfoHeadersMissing,
      code: "import.stay_info_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: StayInfoImportPlanRow[] = [];
  const counts = emptyCounts();
  const seenHotels = new Set<string>();

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseStayInfoRow(row.sheet_row, row.values, issues);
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
          label: null,
          entity_id: null,
          message:
            newErrors[0]?.message ?? messages.error.stayInfoRowRequiredMissing,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          entity_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    if (seenHotels.has(parsed.external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_stay_info_hotel",
          messages.error.duplicateStayInfoHotel,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.external_key,
        entity_id: null,
        message: messages.error.duplicateStayInfoHotel,
        parsed: null,
      });
      continue;
    }
    seenHotels.add(parsed.external_key);

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          label: parsed.external_key,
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
        label: parsed.external_key,
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findKbHotelStayInfo(parent.id);
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      label: parsed.external_key,
      entity_id: parent.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > STAY_INFO_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > STAY_INFO_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Stay_Info",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

export async function applyStayInfoImport(
  plan: StayInfoImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: StayInfoImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: StayInfoImportPlanRow[] = [];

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
      const input: Parameters<typeof upsertKbHotelStayInfo>[0] = {
        entity_id: row.entity_id,
        present_only: true,
      };
      if (row.parsed.present.check_in_time) {
        input.check_in_time = row.parsed.check_in_time;
      }
      if (row.parsed.present.check_out_time) {
        input.check_out_time = row.parsed.check_out_time;
      }
      if (row.parsed.present.min_age) {
        input.min_age = row.parsed.min_age;
      }
      if (row.parsed.present.pets_allowed) {
        input.pets_allowed = row.parsed.pets_allowed;
      }
      if (row.parsed.present.smoking_policy) {
        input.smoking_policy = row.parsed.smoking_policy;
      }
      if (row.parsed.present.id_requirements) {
        input.id_requirements = row.parsed.id_requirements;
      }
      if (row.parsed.present.couple_policy) {
        input.couple_policy = row.parsed.couple_policy;
      }
      if (row.parsed.present.kb_tier) {
        input.kb_tier = row.parsed.kb_tier;
      }

      const before = await findKbHotelStayInfo(row.entity_id);
      await upsertKbHotelStayInfo(input);
      bump(applied, before ? "update" : "create");
      resultRows.push({
        ...row,
        action: before ? "update" : "create",
      });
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

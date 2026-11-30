/**
 * Atlas Amenities tab — dry-run plan + catalog upsert + hotel link (active=false removes link).
 */
import {
  AMENITIES_IMPORT_SOFT_LIMIT,
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbAmenityCatalog,
  findKbEntityAmenityLink,
  upsertKbAmenityCatalog,
  upsertKbEntityAmenity,
} from "../kb/hotel-extras";
import { cellBool, cellText, normalizeExternalKey } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const AMENITIES_TAB = "Amenities";
const REQUIRED_HEADERS = ["external_key", "amenity_key"] as const;
const AMENITY_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

export type AmenitiesParsedRow = {
  sheet_row: number;
  external_key: string;
  amenity_key: string;
  label: string | null;
  category: string | null;
  active: boolean;
};

export type AmenitiesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: AmenitiesParsedRow | null;
};

export type AmenitiesImportPlan = {
  tab_name: "Amenities";
  counts: ImportPlanCounts;
  rows: AmenitiesImportPlanRow[];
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
    sheet: AMENITIES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): AmenitiesImportPlan {
  return {
    tab_name: "Amenities",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

/** `private_pool` → `Private pool` when Excel label is blank on a new catalog key. */
function humanizeAmenityKey(key: string): string {
  const spaced = key.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function parseAmenityRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): AmenitiesParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const amenity_key = cellText(values.amenity_key)?.toLowerCase() ?? null;

  if (!external_key && !amenity_key) {
    return null;
  }

  const fail = (code: string, message: string) => {
    issues.push(issue(sheetRow, code, message, "error", external_key));
    return null;
  };

  if (!external_key || !amenity_key) {
    return fail("amenities_row_required", messages.error.amenitiesRowRequiredMissing);
  }

  if (!AMENITY_KEY_PATTERN.test(amenity_key)) {
    return fail("invalid_amenity_key", messages.error.invalidAmenityKey);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    external_key,
    amenity_key,
    label: cellText(values.label),
    category: cellText(values.category),
    active: active.value ?? true,
  };
}

/** Plan Amenities tab; skip quietly when sheet missing/empty. */
export async function planAmenitiesImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<AmenitiesImportPlan> {
  const sheet = findWorkbookSheet(workbook, AMENITIES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.amenitiesHeadersMissing,
      code: "import.amenities_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: AmenitiesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();

  const pushRow = (row: AmenitiesImportPlanRow): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseAmenityRow(row.sheet_row, row.values, issues);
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

    const label = parsed.label ?? parsed.amenity_key;
    const dupKey = `${parsed.external_key}|${parsed.amenity_key}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_amenity",
          messages.error.duplicateAmenity,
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
        message: messages.error.duplicateAmenity,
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

    const linked = await findKbEntityAmenityLink(
      parent.id,
      parsed.amenity_key,
    );
    let action: ImportRowAction = linked ? "update" : "create";
    if (!parsed.active && !linked) {
      action = "skip";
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
  const soft_limit_exceeded = dataRows > AMENITIES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > AMENITIES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Amenities",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOneAmenity(
  parsed: AmenitiesParsedRow,
  entityId: string,
): Promise<void> {
  if (parsed.active) {
    const catalog = await findKbAmenityCatalog(parsed.amenity_key);
    // Seed catalog only when missing — never let one hotel rewrite shared master.
    if (!catalog) {
      await upsertKbAmenityCatalog({
        amenity_key: parsed.amenity_key,
        label: parsed.label ?? humanizeAmenityKey(parsed.amenity_key),
        category: parsed.category ?? undefined,
      });
    }
  }
  await upsertKbEntityAmenity(entityId, parsed.amenity_key, parsed.active);
}

/** Apply Amenities plan rows (Hotels must already be applied). */
export async function applyAmenitiesImport(
  plan: AmenitiesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: AmenitiesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: AmenitiesImportPlanRow[] = [];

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
      await applyOneAmenity(row.parsed, row.entity_id);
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

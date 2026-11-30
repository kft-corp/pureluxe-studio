/**
 * Supplier_Codes tab — dry-run plan + apply (Sabre / Hotelbeds hotel ids).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  RATES_SUPPLIER_CODES_IMPORT_SOFT_LIMIT,
  RATES_SUPPLIER_KEYS,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import {
  findSupplierCode,
  upsertSupplierCode,
} from "../rates/contract-writes";
import { findPropertyByExternalKey } from "../rates/properties";
import { cellBool, cellText, normalizeExternalKey } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const SUPPLIER_CODES_TAB = "Supplier_Codes";
const REQUIRED_HEADERS = [
  "property_external_key",
  "supplier_key",
  "supplier_property_code",
] as const;

export type SupplierCodesParsedRow = {
  sheet_row: number;
  property_external_key: string;
  supplier_key: string;
  supplier_property_code: string;
  notes: string | null;
  active: boolean | null;
};

export type SupplierCodesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  property_id: string | null;
  message: string | null;
  parsed: SupplierCodesParsedRow | null;
};

export type SupplierCodesImportPlan = {
  tab_name: "Supplier_Codes";
  counts: ImportPlanCounts;
  rows: SupplierCodesImportPlanRow[];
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
    sheet: SUPPLIER_CODES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): SupplierCodesImportPlan {
  return {
    tab_name: "Supplier_Codes",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseSupplierCodesRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): SupplierCodesParsedRow | null {
  const property_external_key = normalizeExternalKey(
    values.property_external_key,
  );
  const supplier_key = cellText(values.supplier_key)?.toLowerCase() ?? null;
  const supplier_property_code = cellText(values.supplier_property_code);

  if (!property_external_key && !supplier_key && !supplier_property_code) {
    return null;
  }

  const fail = (code: string, message: string): null => {
    issues.push(
      issue(sheetRow, code, message, "error", property_external_key),
    );
    return null;
  };

  if (!property_external_key || !supplier_key || !supplier_property_code) {
    return fail(
      "supplier_codes_row_required",
      messages.error.supplierCodesRowRequiredMissing,
    );
  }
  if (
    !(RATES_SUPPLIER_KEYS as readonly string[]).includes(supplier_key)
  ) {
    return fail("invalid_supplier_key", messages.error.invalidSupplierKey);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    property_external_key,
    supplier_key,
    supplier_property_code,
    notes: cellText(values.notes),
    active: active.value,
  };
}

/** Plan Supplier_Codes; skip quietly when sheet missing/empty. */
export async function planSupplierCodesImport(
  workbook: ParsedWorkbook,
  opts?: { pendingPropertyKeys?: ReadonlySet<string> },
): Promise<SupplierCodesImportPlan> {
  const sheet = findWorkbookSheet(workbook, SUPPLIER_CODES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.supplierCodesHeadersMissing,
      code: "import.supplier_codes_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: SupplierCodesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const propertyByKey = new Map<
    string,
    Awaited<ReturnType<typeof findPropertyByExternalKey>>
  >();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    label: string | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      label,
      property_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseSupplierCodesRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        failRow(
          row.sheet_row,
          normalizeExternalKey(row.values.property_external_key),
          cellText(row.values.supplier_key),
          newErrors[0]?.message ??
            messages.error.supplierCodesRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          property_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const dupKey = `${parsed.property_external_key}\u0000${parsed.supplier_key}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_supplier_code",
          messages.error.duplicateSupplierCode,
          "error",
          parsed.property_external_key,
        ),
      );
      failRow(
        row.sheet_row,
        parsed.property_external_key,
        parsed.supplier_key,
        messages.error.duplicateSupplierCode,
      );
      continue;
    }
    seen.add(dupKey);

    if (!propertyByKey.has(parsed.property_external_key)) {
      propertyByKey.set(
        parsed.property_external_key,
        await findPropertyByExternalKey(parsed.property_external_key),
      );
    }
    const property = propertyByKey.get(parsed.property_external_key) ?? null;
    if (!property) {
      if (opts?.pendingPropertyKeys?.has(parsed.property_external_key)) {
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.property_external_key,
          label: `${parsed.supplier_key}: ${parsed.supplier_property_code}`,
          property_id: null,
          message: null,
          parsed,
        });
        continue;
      }

      issues.push(
        issue(
          row.sheet_row,
          "parent_property_missing",
          messages.error.parentPropertyMissing,
          "error",
          parsed.property_external_key,
        ),
      );
      failRow(
        row.sheet_row,
        parsed.property_external_key,
        parsed.supplier_key,
        messages.error.parentPropertyMissing,
      );
      continue;
    }

    const existing = await findSupplierCode(property.id, parsed.supplier_key);
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.property_external_key,
      label: `${parsed.supplier_key}: ${parsed.supplier_property_code}`,
      property_id: property.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded =
    dataRows > RATES_SUPPLIER_CODES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    RATES_SUPPLIER_CODES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Supplier_Codes",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOneSupplierCode(
  parsed: SupplierCodesParsedRow,
  propertyId: string,
): Promise<"create" | "update"> {
  const existing = await findSupplierCode(propertyId, parsed.supplier_key);
  await upsertSupplierCode({
    property_id: propertyId,
    supplier_key: parsed.supplier_key,
    supplier_property_code: parsed.supplier_property_code,
    ...(parsed.notes ? { meta: { ...existing?.meta, notes: parsed.notes } } : {}),
    ...(parsed.active != null ? { active: parsed.active } : {}),
  });
  return existing ? "update" : "create";
}

/** Apply Supplier_Codes plan rows (Contracts must already be applied). */
export async function applySupplierCodesImport(
  plan: SupplierCodesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: SupplierCodesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: SupplierCodesImportPlanRow[] = [];

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed || !row.property_id) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const action = await applyOneSupplierCode(row.parsed, row.property_id);
      bump(applied, action);
      resultRows.push({ ...row, action });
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

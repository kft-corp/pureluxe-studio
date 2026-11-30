/**
 * Atlas Visa_Rules tab — dry-run plan + apply upsert by destination + passport.
 * upsertKbVisaRule overwrites every column, so apply merges blanks from the
 * existing row (Excel blank = keep).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  VISA_RULES_IMPORT_SOFT_LIMIT,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier, KbVisaEntryType } from "../../schema";
import {
  findActiveKbCountryByCode,
  findKbCountryVisaRule,
  upsertKbCountryByCode,
  upsertKbRegionByName,
  upsertKbVisaRule,
} from "../kb/places";
import { cellBool, cellText, parseKbTier } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const VISA_RULES_TAB = "Visa_Rules";
const REQUIRED_HEADERS = [
  "country_code",
  "passport_country_code",
  "summary",
] as const;
const UNKNOWN_REGION = "Unknown";

const ENTRY_TYPES: readonly KbVisaEntryType[] = [
  "visa_free",
  "e_visa",
  "visa_on_arrival",
  "embassy",
];

const TEXT_FIELDS = [
  "details",
  "official_url",
  "fee_text",
  "processing_text",
  "where_to_apply",
  "documents_text",
  "advisor_tips",
  "alternate_routes",
] as const;

type VisaTextField = (typeof TEXT_FIELDS)[number];

export type VisaRulesParsedRow = {
  sheet_row: number;
  country_code: string;
  passport_country_code: string;
  summary: string;
  fields: Partial<Record<VisaTextField, string>>;
  entry_type: KbVisaEntryType | null;
  is_pureluxe_default: boolean | null;
  kb_tier: KbTier | null;
  active: boolean | null;
};

export type VisaRulesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  /** Resolved visa rule id (update) or upserted id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  message: string | null;
  parsed: VisaRulesParsedRow | null;
};

export type VisaRulesImportPlan = {
  tab_name: "Visa_Rules";
  counts: ImportPlanCounts;
  rows: VisaRulesImportPlanRow[];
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
    sheet: VISA_RULES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function visaExternalKey(countryCode: string, passportCode: string): string {
  return `${countryCode}:${passportCode}`.toLowerCase();
}

function emptySkippedPlan(): VisaRulesImportPlan {
  return {
    tab_name: "Visa_Rules",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseVisaRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): VisaRulesParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const passport_raw = cellText(values.passport_country_code);
  const summary = cellText(values.summary);

  if (!country_code_raw && !passport_raw && !summary) return null;

  const rawKey =
    country_code_raw && passport_raw
      ? visaExternalKey(country_code_raw.toUpperCase(), passport_raw.toUpperCase())
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !passport_raw || !summary) {
    return fail(
      "visa_rules_row_required",
      messages.error.visaRulesRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  const passport_country_code = passport_raw.toUpperCase();
  if (
    !isValidCountryCode(country_code) ||
    !isValidCountryCode(passport_country_code)
  ) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  const entryText = cellText(values.entry_type)?.toLowerCase() ?? null;
  if (entryText != null && !ENTRY_TYPES.includes(entryText as KbVisaEntryType)) {
    return fail("invalid_entry_type", messages.error.invalidVisaEntryType);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const isDefault = cellBool(values.is_pureluxe_default);
  const active = cellBool(values.active);
  if (!isDefault.ok || !active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  const fields: Partial<Record<VisaTextField, string>> = {};
  for (const key of TEXT_FIELDS) {
    const text = cellText(values[key]);
    if (text != null) fields[key] = text;
  }

  return {
    sheet_row: sheetRow,
    country_code,
    passport_country_code,
    summary,
    fields,
    entry_type: entryText as KbVisaEntryType | null,
    is_pureluxe_default: isDefault.value,
    kb_tier: tier.value,
    active: active.value,
  };
}

/** Plan Visa_Rules tab; skip quietly when sheet missing/empty. */
export async function planVisaRulesImport(
  workbook: ParsedWorkbook,
): Promise<VisaRulesImportPlan> {
  const sheet = findWorkbookSheet(workbook, VISA_RULES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.visaRulesHeadersMissing,
      code: "import.visa_rules_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: VisaRulesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const countryIdByCode = new Map<string, string | null>();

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
      entity_id: null,
      country_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseVisaRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const passport = cellText(row.values.passport_country_code)?.toUpperCase();
        failRow(
          row.sheet_row,
          code && passport ? visaExternalKey(code, passport) : null,
          passport ?? null,
          newErrors[0]?.message ?? messages.error.visaRulesRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          entity_id: null,
          country_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = visaExternalKey(
      parsed.country_code,
      parsed.passport_country_code,
    );
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_visa_rule",
          messages.error.duplicateVisaRule,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.passport_country_code,
        messages.error.duplicateVisaRule,
      );
      continue;
    }
    seen.add(external_key);

    let countryId = countryIdByCode.get(parsed.country_code);
    if (countryId === undefined) {
      countryId =
        (await findActiveKbCountryByCode(parsed.country_code))?.id ?? null;
      countryIdByCode.set(parsed.country_code, countryId);
    }

    const existing = countryId
      ? await findKbCountryVisaRule(countryId, parsed.passport_country_code)
      : null;

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      label: parsed.passport_country_code,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > VISA_RULES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    VISA_RULES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Visa_Rules",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  parsed: VisaRulesParsedRow,
  cache: Map<string, string>,
): Promise<string> {
  const cached = cache.get(parsed.country_code);
  if (cached) return cached;

  const region = await upsertKbRegionByName(UNKNOWN_REGION);
  const country = await upsertKbCountryByCode({
    country_code: parsed.country_code,
    name: getCountryName(parsed.country_code) ?? parsed.country_code,
    region_id: region.id,
  });
  cache.set(parsed.country_code, country.id);
  return country.id;
}

async function applyOneVisaRule(
  row: VisaRulesImportPlanRow,
  parsed: VisaRulesParsedRow,
  countryCache: Map<string, string>,
): Promise<string> {
  const countryId =
    row.country_id ?? (await resolveCountryId(parsed, countryCache));
  const existing = await findKbCountryVisaRule(
    countryId,
    parsed.passport_country_code,
  );

  const text = (key: VisaTextField): string | null =>
    parsed.fields[key] ?? existing?.[key] ?? null;

  const rule = await upsertKbVisaRule({
    country_id: countryId,
    passport_country_code: parsed.passport_country_code,
    summary: parsed.summary,
    details: text("details"),
    official_url: text("official_url"),
    fee_text: text("fee_text"),
    processing_text: text("processing_text"),
    where_to_apply: text("where_to_apply"),
    documents_text: text("documents_text"),
    advisor_tips: text("advisor_tips"),
    alternate_routes: text("alternate_routes"),
    entry_type: parsed.entry_type ?? existing?.entry_type ?? null,
    is_pureluxe_default:
      parsed.is_pureluxe_default ?? existing?.is_pureluxe_default,
    kb_tier: parsed.kb_tier ?? existing?.kb_tier,
    provenance: existing?.provenance,
    verified_by_id: existing?.verified_by_id,
    verified_at: existing?.verified_at,
    last_reviewed_at: existing?.last_reviewed_at,
    active: parsed.active ?? existing?.active,
  });
  return rule.id;
}

/** Apply Visa_Rules plan rows. */
export async function applyVisaRulesImport(
  plan: VisaRulesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: VisaRulesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: VisaRulesImportPlanRow[] = [];
  const countryCache = new Map<string, string>();

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const id = await applyOneVisaRule(row, row.parsed, countryCache);
      bump(applied, row.action);
      resultRows.push({ ...row, entity_id: id });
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

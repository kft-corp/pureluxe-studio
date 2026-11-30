/**
 * Atlas Country_Facts tab — dry-run plan + apply upsert by country_code.
 * advisor_take writes as the signed-in admin (human writer + author id).
 */
import {
  AppError,
  COUNTRY_FACTS_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import { writeKbCountryFactsAdvisorTake } from "../kb/advisor-take-write";
import {
  findActiveKbCountryByCode,
  findKbCountryFacts,
  upsertKbCountryByCode,
  upsertKbCountryFacts,
  upsertKbRegionByName,
  type UpsertKbCountryFactsInput,
} from "../kb/places";
import { cellText, parseKbTier } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const COUNTRY_FACTS_TAB = "Country_Facts";
const REQUIRED_HEADERS = ["country_code"] as const;
const UNKNOWN_REGION = "Unknown";

const TEXT_FIELDS = [
  "currency_code",
  "currency_notes",
  "best_season",
  "safety_notes",
  "general_notes",
  "getting_there",
  "getting_around",
  "etiquette_notes",
  "dining_notes",
  "pitfalls",
  "ideal_trip_length",
] as const;

type CountryFactsTextField = (typeof TEXT_FIELDS)[number];

export type CountryFactsParsedRow = {
  sheet_row: number;
  country_code: string;
  fields: Partial<Record<CountryFactsTextField, string>>;
  kb_tier: KbTier | null;
  advisor_take: string | null;
  advisor_take_present: boolean;
};

export type CountryFactsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  country_code: string | null;
  /** Resolved country id (null when the country will be created on apply). */
  entity_id: string | null;
  country_id: string | null;
  message: string | null;
  parsed: CountryFactsParsedRow | null;
};

export type CountryFactsImportPlan = {
  tab_name: "Country_Facts";
  counts: ImportPlanCounts;
  rows: CountryFactsImportPlanRow[];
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
    sheet: COUNTRY_FACTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): CountryFactsImportPlan {
  return {
    tab_name: "Country_Facts",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseCountryFactsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): CountryFactsParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const rawKey = country_code_raw?.toLowerCase() ?? null;

  if (!country_code_raw) {
    const hasOther = [...TEXT_FIELDS, "kb_tier", "advisor_take"].some(
      (key) => cellText(values[key]) != null,
    );
    if (!hasOther) return null;
  }

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw) {
    return fail(
      "country_facts_row_required",
      messages.error.countryFactsRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const fields: Partial<Record<CountryFactsTextField, string>> = {};
  for (const key of TEXT_FIELDS) {
    const text = cellText(values[key]);
    if (text != null) {
      fields[key] = key === "currency_code" ? text.toUpperCase() : text;
    }
  }

  const advisor_take = cellText(values.advisor_take);

  return {
    sheet_row: sheetRow,
    country_code,
    fields,
    kb_tier: tier.value,
    advisor_take,
    advisor_take_present: advisor_take != null,
  };
}

/** Plan Country_Facts tab; skip quietly when sheet missing/empty. */
export async function planCountryFactsImport(
  workbook: ParsedWorkbook,
): Promise<CountryFactsImportPlan> {
  const sheet = findWorkbookSheet(workbook, COUNTRY_FACTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.countryFactsHeadersMissing,
      code: "import.country_facts_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: CountryFactsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    country_code: string | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      country_code,
      entity_id: null,
      country_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseCountryFactsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code);
        failRow(
          row.sheet_row,
          code?.toLowerCase() ?? null,
          code?.toUpperCase() ?? null,
          newErrors[0]?.message ?? messages.error.countryFactsRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          country_code: null,
          entity_id: null,
          country_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = parsed.country_code.toLowerCase();
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_country_facts_row",
          messages.error.duplicateCountryFacts,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.country_code,
        messages.error.duplicateCountryFacts,
      );
      continue;
    }
    seen.add(external_key);

    const country = await findActiveKbCountryByCode(parsed.country_code);
    const existing = country ? await findKbCountryFacts(country.id) : null;

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      country_code: parsed.country_code,
      entity_id: existing ? (country?.id ?? null) : null,
      country_id: country?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > COUNTRY_FACTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    COUNTRY_FACTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Country_Facts",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  parsed: CountryFactsParsedRow,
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

async function applyOneCountryFacts(
  row: CountryFactsImportPlanRow,
  parsed: CountryFactsParsedRow,
  countryCache: Map<string, string>,
  authorId: string | null,
): Promise<{ country_id: string; advisor_take_skipped: boolean }> {
  const countryId =
    row.country_id ?? (await resolveCountryId(parsed, countryCache));

  const input: UpsertKbCountryFactsInput = {
    country_id: countryId,
    ...parsed.fields,
    ...(parsed.kb_tier ? { kb_tier: parsed.kb_tier } : {}),
  };
  await upsertKbCountryFacts(input);

  let advisor_take_skipped = false;
  if (parsed.advisor_take_present) {
    if (authorId) {
      await writeKbCountryFactsAdvisorTake({
        country_id: countryId,
        advisor_take: parsed.advisor_take,
        author_id: authorId,
      });
    } else {
      advisor_take_skipped = true;
    }
  }

  return { country_id: countryId, advisor_take_skipped };
}

/** Apply Country_Facts plan rows. */
export async function applyCountryFactsImport(
  plan: CountryFactsImportPlan,
  opts?: { started_by_id?: string | null },
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: CountryFactsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: CountryFactsImportPlanRow[] = [];
  const countryCache = new Map<string, string>();
  const authorId = opts?.started_by_id ?? null;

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
      const result = await applyOneCountryFacts(
        row,
        row.parsed,
        countryCache,
        authorId,
      );
      bump(applied, row.action);
      if (result.advisor_take_skipped) {
        issues.push(
          issue(
            row.sheet_row,
            "advisor_take_skipped",
            messages.warn.advisorTakeSkipped,
            "warn",
            row.external_key,
          ),
        );
      }
      resultRows.push({
        ...row,
        entity_id: result.country_id,
        country_id: result.country_id,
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

/**
 * Atlas Destination_Facts tab — dry-run plan + apply upsert by city.
 * City must already exist (Cities tab) — rows with a missing city fail.
 */
import {
  AppError,
  DESTINATION_FACTS_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import {
  findActiveKbCityByCountryAndName,
  findActiveKbCountryByCode,
  findKbDestinationFacts,
  upsertKbDestinationFacts,
  type UpsertKbDestinationFactsInput,
} from "../kb/places";
import { cellText, parseKbTier } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";
import { cityPendingKey } from "./pending-parents";

const DESTINATION_FACTS_TAB = "Destination_Facts";
const REQUIRED_HEADERS = ["country_code", "city_name"] as const;

const TEXT_FIELDS = [
  "vibe",
  "ideal_length_of_stay",
  "best_for",
  "best_time_to_visit",
  "staff_notes",
] as const;

type DestinationFactsTextField = (typeof TEXT_FIELDS)[number];

export type DestinationFactsParsedRow = {
  sheet_row: number;
  country_code: string;
  city_name: string;
  fields: Partial<Record<DestinationFactsTextField, string>>;
  kb_tier: KbTier | null;
};

export type DestinationFactsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  city_name: string | null;
  /** City id (facts are 1:1 on city). */
  entity_id: string | null;
  country_id: string | null;
  message: string | null;
  parsed: DestinationFactsParsedRow | null;
};

export type DestinationFactsImportPlan = {
  tab_name: "Destination_Facts";
  counts: ImportPlanCounts;
  rows: DestinationFactsImportPlanRow[];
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
    sheet: DESTINATION_FACTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function cityExternalKey(countryCode: string, cityName: string): string {
  return `${countryCode}:${cityName}`.toLowerCase();
}

function emptySkippedPlan(): DestinationFactsImportPlan {
  return {
    tab_name: "Destination_Facts",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseDestinationFactsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): DestinationFactsParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const city_name = cellText(values.city_name);

  if (!country_code_raw && !city_name) return null;

  const rawKey =
    country_code_raw && city_name
      ? cityExternalKey(country_code_raw.toUpperCase(), city_name)
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !city_name) {
    return fail(
      "destination_facts_row_required",
      messages.error.destinationFactsRowRequiredMissing,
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

  const fields: Partial<Record<DestinationFactsTextField, string>> = {};
  for (const key of TEXT_FIELDS) {
    const text = cellText(values[key]);
    if (text != null) fields[key] = text;
  }

  return {
    sheet_row: sheetRow,
    country_code,
    city_name,
    fields,
    kb_tier: tier.value,
  };
}

/** Plan Destination_Facts tab; skip quietly when sheet missing/empty. */
export async function planDestinationFactsImport(
  workbook: ParsedWorkbook,
  opts?: { pendingCityKeys?: ReadonlySet<string> },
): Promise<DestinationFactsImportPlan> {
  const sheet = findWorkbookSheet(workbook, DESTINATION_FACTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.destinationFactsHeadersMissing,
      code: "import.destination_facts_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: DestinationFactsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const countryIdByCode = new Map<string, string | null>();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    city_name: string | null,
    message: string,
    country_id: string | null = null,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      city_name,
      entity_id: null,
      country_id,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseDestinationFactsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const name = cellText(row.values.city_name);
        failRow(
          row.sheet_row,
          code && name ? cityExternalKey(code, name) : null,
          name,
          newErrors[0]?.message ??
            messages.error.destinationFactsRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          city_name: null,
          entity_id: null,
          country_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = cityExternalKey(parsed.country_code, parsed.city_name);
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_destination_facts_row",
          messages.error.duplicateDestinationFacts,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.city_name,
        messages.error.duplicateDestinationFacts,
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

    const city = countryId
      ? await findActiveKbCityByCountryAndName(countryId, parsed.city_name)
      : null;
    const cityPending = opts?.pendingCityKeys?.has(
      cityPendingKey(parsed.country_code, parsed.city_name),
    );
    if (!city && !cityPending) {
      issues.push(
        issue(
          row.sheet_row,
          "parent_city_missing",
          messages.error.parentCityMissing,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.city_name,
        messages.error.parentCityMissing,
        countryId,
      );
      continue;
    }

    const existing = city ? await findKbDestinationFacts(city.id) : null;
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      city_name: parsed.city_name,
      entity_id: city?.id ?? null,
      country_id: countryId,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > DESTINATION_FACTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    DESTINATION_FACTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Destination_Facts",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Destination_Facts plan rows (Cities must already exist). */
export async function applyDestinationFactsImport(
  plan: DestinationFactsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: DestinationFactsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: DestinationFactsImportPlanRow[] = [];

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
      const input: UpsertKbDestinationFactsInput = {
        city_id: row.entity_id,
        ...row.parsed.fields,
        ...(row.parsed.kb_tier ? { kb_tier: row.parsed.kb_tier } : {}),
      };
      await upsertKbDestinationFacts(input);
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

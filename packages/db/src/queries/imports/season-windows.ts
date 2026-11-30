/**
 * Atlas Season_Windows tab — dry-run plan + apply upsert by country + season_key.
 * Blank season_key → slug of label (warn). sort_order = index per country.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  SEASON_WINDOWS_IMPORT_SOFT_LIMIT,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbSeasonDemandLevel, KbTier } from "../../schema";
import {
  findActiveKbCountryByCode,
  findKbCountrySeasonWindow,
  upsertKbCountryByCode,
  upsertKbCountrySeasonWindow,
  upsertKbRegionByName,
  type UpsertKbCountrySeasonWindowInput,
} from "../kb/places";
import {
  cellBool,
  cellNumber,
  cellText,
  parseKbTier,
  slugLabel,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const SEASON_WINDOWS_TAB = "Season_Windows";
const REQUIRED_HEADERS = ["country_code", "label"] as const;
const UNKNOWN_REGION = "Unknown";

const DEMAND_LEVELS: readonly KbSeasonDemandLevel[] = [
  "peak",
  "shoulder",
  "value",
  "avoid",
];

const TEXT_FIELDS = [
  "months_label",
  "climate_notes",
  "best_for",
  "watch_outs",
  "book_ahead_notes",
] as const;

type SeasonTextField = (typeof TEXT_FIELDS)[number];

export type SeasonWindowsParsedRow = {
  sheet_row: number;
  country_code: string;
  label: string;
  season_key: string;
  fields: Partial<Record<SeasonTextField, string>>;
  month_from: number | null;
  month_to: number | null;
  day_from: number | null;
  day_to: number | null;
  demand_level: KbSeasonDemandLevel | null;
  kb_tier: KbTier | null;
  active: boolean | null;
  /** 0-based among valid rows of the same country on this sheet. */
  sort_order: number;
};

export type SeasonWindowsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  /** Resolved season window id (update) or upserted id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  message: string | null;
  parsed: SeasonWindowsParsedRow | null;
};

export type SeasonWindowsImportPlan = {
  tab_name: "Season_Windows";
  counts: ImportPlanCounts;
  rows: SeasonWindowsImportPlanRow[];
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
    sheet: SEASON_WINDOWS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function seasonExternalKey(countryCode: string, seasonKey: string): string {
  return `${countryCode}:${seasonKey}`.toLowerCase();
}

function emptySkippedPlan(): SeasonWindowsImportPlan {
  return {
    tab_name: "Season_Windows",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseIntInRange(
  value: unknown,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false } {
  const n = cellNumber(value);
  if (!n.ok) return { ok: false };
  if (n.value == null) return { ok: true, value: null };
  if (!Number.isInteger(n.value) || n.value < min || n.value > max) {
    return { ok: false };
  }
  return { ok: true, value: n.value };
}

function parseSeasonRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): Omit<SeasonWindowsParsedRow, "sort_order"> | null {
  const country_code_raw = cellText(values.country_code);
  const label = cellText(values.label);

  if (!country_code_raw && !label) return null;

  const rawKey =
    country_code_raw && label
      ? seasonExternalKey(
          country_code_raw.toUpperCase(),
          cellText(values.season_key) ?? slugLabel(label, "season"),
        )
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !label) {
    return fail(
      "season_windows_row_required",
      messages.error.seasonWindowsRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  const monthFrom = parseIntInRange(values.month_from, 1, 12);
  const monthTo = parseIntInRange(values.month_to, 1, 12);
  if (!monthFrom.ok || !monthTo.ok) {
    return fail("invalid_month_range", messages.error.invalidMonthRange);
  }

  const dayFrom = parseIntInRange(values.day_from, 1, 31);
  const dayTo = parseIntInRange(values.day_to, 1, 31);
  if (!dayFrom.ok || !dayTo.ok) {
    return fail("invalid_day_range", messages.error.invalidDayRange);
  }

  const demandText = cellText(values.demand_level)?.toLowerCase() ?? null;
  if (
    demandText != null &&
    !DEMAND_LEVELS.includes(demandText as KbSeasonDemandLevel)
  ) {
    return fail("invalid_demand_level", messages.error.invalidDemandLevel);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  let season_key = cellText(values.season_key);
  if (!season_key) {
    season_key = slugLabel(label, "season");
    issues.push(
      issue(
        sheetRow,
        "season_key_slugified",
        messages.warn.seasonKeySlugified,
        "warn",
        seasonExternalKey(country_code, season_key),
      ),
    );
  }

  const fields: Partial<Record<SeasonTextField, string>> = {};
  for (const key of TEXT_FIELDS) {
    const text = cellText(values[key]);
    if (text != null) fields[key] = text;
  }

  return {
    sheet_row: sheetRow,
    country_code,
    label,
    season_key,
    fields,
    month_from: monthFrom.value,
    month_to: monthTo.value,
    day_from: dayFrom.value,
    day_to: dayTo.value,
    demand_level: demandText as KbSeasonDemandLevel | null,
    kb_tier: tier.value,
    active: active.value,
  };
}

/** Plan Season_Windows tab; skip quietly when sheet missing/empty. */
export async function planSeasonWindowsImport(
  workbook: ParsedWorkbook,
): Promise<SeasonWindowsImportPlan> {
  const sheet = findWorkbookSheet(workbook, SEASON_WINDOWS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.seasonWindowsHeadersMissing,
      code: "import.season_windows_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: SeasonWindowsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const sortByCountry = new Map<string, number>();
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
    const base = parseSeasonRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!base) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const label = cellText(row.values.label);
        failRow(
          row.sheet_row,
          code && label
            ? seasonExternalKey(
                code,
                cellText(row.values.season_key) ?? slugLabel(label, "season"),
              )
            : null,
          label,
          newErrors[0]?.message ??
            messages.error.seasonWindowsRowRequiredMissing,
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

    const external_key = seasonExternalKey(base.country_code, base.season_key);
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_season_window",
          messages.error.duplicateSeasonWindow,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        base.label,
        messages.error.duplicateSeasonWindow,
      );
      continue;
    }
    seen.add(external_key);

    const sort_order = sortByCountry.get(base.country_code) ?? 0;
    sortByCountry.set(base.country_code, sort_order + 1);
    const parsed: SeasonWindowsParsedRow = { ...base, sort_order };

    let countryId = countryIdByCode.get(parsed.country_code);
    if (countryId === undefined) {
      countryId =
        (await findActiveKbCountryByCode(parsed.country_code))?.id ?? null;
      countryIdByCode.set(parsed.country_code, countryId);
    }

    const existing = countryId
      ? await findKbCountrySeasonWindow({
          country_id: countryId,
          season_key: parsed.season_key,
          label: parsed.label,
        })
      : null;

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      label: parsed.label,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > SEASON_WINDOWS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    SEASON_WINDOWS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Season_Windows",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  parsed: SeasonWindowsParsedRow,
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

async function applyOneSeasonWindow(
  row: SeasonWindowsImportPlanRow,
  parsed: SeasonWindowsParsedRow,
  countryCache: Map<string, string>,
): Promise<string> {
  const countryId =
    row.country_id ?? (await resolveCountryId(parsed, countryCache));

  const input: UpsertKbCountrySeasonWindowInput = {
    country_id: countryId,
    season_key: parsed.season_key,
    label: parsed.label,
    sort_order: parsed.sort_order,
    ...parsed.fields,
    ...(parsed.month_from != null ? { month_from: parsed.month_from } : {}),
    ...(parsed.month_to != null ? { month_to: parsed.month_to } : {}),
    ...(parsed.day_from != null ? { day_from: parsed.day_from } : {}),
    ...(parsed.day_to != null ? { day_to: parsed.day_to } : {}),
    ...(parsed.demand_level ? { demand_level: parsed.demand_level } : {}),
    ...(parsed.kb_tier ? { kb_tier: parsed.kb_tier } : {}),
    ...(parsed.active != null ? { active: parsed.active } : {}),
  };
  const season = await upsertKbCountrySeasonWindow(input);
  return season.id;
}

/** Apply Season_Windows plan rows. */
export async function applySeasonWindowsImport(
  plan: SeasonWindowsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: SeasonWindowsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: SeasonWindowsImportPlanRow[] = [];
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
      const id = await applyOneSeasonWindow(row, row.parsed, countryCache);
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

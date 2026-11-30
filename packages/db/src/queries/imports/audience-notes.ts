/**
 * Atlas Audience_Notes tab — dry-run plan + apply upsert by city + trip_style.
 * City must already exist (Cities tab) — rows with a missing city fail.
 */
import {
  AppError,
  AUDIENCE_NOTES_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier, KbTripStyle } from "../../schema";
import {
  findActiveKbCityByCountryAndName,
  findActiveKbCountryByCode,
  findActiveKbDestinationAudienceNote,
  upsertKbDestinationAudienceNote,
  type UpsertKbDestinationAudienceNoteInput,
} from "../kb/places";
import { cellBool, cellText, parseKbTier } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";
import { cityPendingKey } from "./pending-parents";

const AUDIENCE_NOTES_TAB = "Audience_Notes";
const REQUIRED_HEADERS = [
  "country_code",
  "city_name",
  "trip_style",
  "note",
] as const;

const TRIP_STYLES: readonly KbTripStyle[] = [
  "honeymoon",
  "family",
  "business",
  "solo",
  "group",
];

export type AudienceNotesParsedRow = {
  sheet_row: number;
  country_code: string;
  city_name: string;
  trip_style: KbTripStyle;
  note: string;
  kb_tier: KbTier | null;
  active: boolean | null;
};

export type AudienceNotesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  city_name: string | null;
  /** Resolved note id (update) or upserted id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  city_id: string | null;
  message: string | null;
  parsed: AudienceNotesParsedRow | null;
};

export type AudienceNotesImportPlan = {
  tab_name: "Audience_Notes";
  counts: ImportPlanCounts;
  rows: AudienceNotesImportPlanRow[];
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
    sheet: AUDIENCE_NOTES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function noteExternalKey(
  countryCode: string,
  cityName: string,
  tripStyle: string,
): string {
  return `${countryCode}:${cityName}:${tripStyle}`.toLowerCase();
}

function emptySkippedPlan(): AudienceNotesImportPlan {
  return {
    tab_name: "Audience_Notes",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseAudienceNoteRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): AudienceNotesParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const city_name = cellText(values.city_name);
  const styleText = cellText(values.trip_style)?.toLowerCase() ?? null;
  const note = cellText(values.note);

  if (!country_code_raw && !city_name && !styleText && !note) return null;

  const rawKey =
    country_code_raw && city_name && styleText
      ? noteExternalKey(country_code_raw.toUpperCase(), city_name, styleText)
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !city_name || !styleText || !note) {
    return fail(
      "audience_notes_row_required",
      messages.error.audienceNotesRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  if (!TRIP_STYLES.includes(styleText as KbTripStyle)) {
    return fail("invalid_trip_style", messages.error.invalidTripStyle);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    country_code,
    city_name,
    trip_style: styleText as KbTripStyle,
    note,
    kb_tier: tier.value,
    active: active.value,
  };
}

/** Plan Audience_Notes tab; skip quietly when sheet missing/empty. */
export async function planAudienceNotesImport(
  workbook: ParsedWorkbook,
  opts?: { pendingCityKeys?: ReadonlySet<string> },
): Promise<AudienceNotesImportPlan> {
  const sheet = findWorkbookSheet(workbook, AUDIENCE_NOTES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.audienceNotesHeadersMissing,
      code: "import.audience_notes_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: AudienceNotesImportPlanRow[] = [];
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
      city_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseAudienceNoteRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const name = cellText(row.values.city_name);
        const style = cellText(row.values.trip_style);
        failRow(
          row.sheet_row,
          code && name && style ? noteExternalKey(code, name, style) : null,
          name,
          newErrors[0]?.message ??
            messages.error.audienceNotesRowRequiredMissing,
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
          city_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = noteExternalKey(
      parsed.country_code,
      parsed.city_name,
      parsed.trip_style,
    );
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_audience_note",
          messages.error.duplicateAudienceNote,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.city_name,
        messages.error.duplicateAudienceNote,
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
    const cityPending =
      !city &&
      Boolean(
        opts?.pendingCityKeys?.has(
          cityPendingKey(parsed.country_code, parsed.city_name),
        ),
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

    const existing = city
      ? await findActiveKbDestinationAudienceNote(city.id, parsed.trip_style)
      : null;
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      city_name: parsed.city_name,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      city_id: city?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > AUDIENCE_NOTES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    AUDIENCE_NOTES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Audience_Notes",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Audience_Notes plan rows (Cities must already exist). */
export async function applyAudienceNotesImport(
  plan: AudienceNotesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: AudienceNotesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: AudienceNotesImportPlanRow[] = [];

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed || !row.city_id) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const input: UpsertKbDestinationAudienceNoteInput = {
        city_id: row.city_id,
        trip_style: row.parsed.trip_style,
        note: row.parsed.note,
        ...(row.parsed.kb_tier ? { kb_tier: row.parsed.kb_tier } : {}),
        ...(row.parsed.active != null ? { active: row.parsed.active } : {}),
      };
      const saved = await upsertKbDestinationAudienceNote(input);
      bump(applied, row.action);
      resultRows.push({ ...row, entity_id: saved.id });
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

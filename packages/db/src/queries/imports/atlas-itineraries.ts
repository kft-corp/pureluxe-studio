/**
 * Atlas Itineraries tab — dry-run plan + apply upsert by country + title.
 * Templates only (not live trips). sort_order = index per country on the sheet.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  ITINERARIES_IMPORT_SOFT_LIMIT,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import { findKbItineraryByCountryAndTitle, upsertKbItinerary } from "../kb/itineraries";
import {
  findActiveKbCountryByCode,
  upsertKbCountryByCode,
  upsertKbRegionByName,
} from "../kb/places";
import { cellBool, cellNumber, cellText, parseKbTier } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const ITINERARIES_TAB = "Itineraries";
const REQUIRED_HEADERS = ["country_code", "title"] as const;
const UNKNOWN_REGION = "Unknown";

export type AtlasItinerariesParsedRow = {
  sheet_row: number;
  country_code: string;
  title: string;
  destination_summary: string | null;
  duration_nights: number | null;
  suits: string | null;
  seasonal_notes: string | null;
  is_default_first_trip: boolean | null;
  kb_tier: KbTier | null;
  client_ready: boolean | null;
  active: boolean | null;
  /** 0-based among valid rows of the same country on this sheet. */
  sort_order: number;
};

export type AtlasItinerariesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  title: string | null;
  /** Resolved itinerary id (update) or upserted id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  message: string | null;
  parsed: AtlasItinerariesParsedRow | null;
};

export type AtlasItinerariesImportPlan = {
  tab_name: "Itineraries";
  counts: ImportPlanCounts;
  rows: AtlasItinerariesImportPlanRow[];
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
    sheet: ITINERARIES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function itineraryExternalKey(countryCode: string, title: string): string {
  return `${countryCode}:${title}`.toLowerCase();
}

function emptySkippedPlan(): AtlasItinerariesImportPlan {
  return {
    tab_name: "Itineraries",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseItineraryRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): Omit<AtlasItinerariesParsedRow, "sort_order"> | null {
  const country_code_raw = cellText(values.country_code);
  const title = cellText(values.title);

  if (!country_code_raw && !title) return null;

  const rawKey =
    country_code_raw && title
      ? itineraryExternalKey(country_code_raw.toUpperCase(), title)
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !title) {
    return fail(
      "itineraries_row_required",
      messages.error.itinerariesRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  const nights = cellNumber(values.duration_nights);
  if (
    !nights.ok ||
    (nights.value != null &&
      (!Number.isInteger(nights.value) || nights.value < 0))
  ) {
    return fail("invalid_number", messages.error.invalidNumber);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const isDefault = cellBool(values.is_default_first_trip);
  const clientReady = cellBool(values.client_ready);
  const active = cellBool(values.active);
  if (!isDefault.ok || !clientReady.ok || !active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  if (tier.value === "kb_verified") {
    issues.push(
      issue(
        sheetRow,
        "kb_verified_gated",
        messages.warn.kbVerifiedGated,
        "warn",
        rawKey,
      ),
    );
  }
  return {
    sheet_row: sheetRow,
    country_code,
    title,
    destination_summary: cellText(values.destination_summary),
    duration_nights: nights.value,
    suits: cellText(values.suits),
    seasonal_notes: cellText(values.seasonal_notes),
    is_default_first_trip: isDefault.value,
    kb_tier: tier.value,
    client_ready: clientReady.value,
    active: active.value,
  };
}

/** Plan Itineraries tab; skip quietly when sheet missing/empty. */
export async function planAtlasItinerariesImport(
  workbook: ParsedWorkbook,
): Promise<AtlasItinerariesImportPlan> {
  const sheet = findWorkbookSheet(workbook, ITINERARIES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.itinerariesHeadersMissing,
      code: "import.itineraries_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: AtlasItinerariesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const sortByCountry = new Map<string, number>();
  const countryIdByCode = new Map<string, string | null>();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    title: string | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      title,
      entity_id: null,
      country_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const base = parseItineraryRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!base) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const title = cellText(row.values.title);
        failRow(
          row.sheet_row,
          code && title ? itineraryExternalKey(code, title) : null,
          title,
          newErrors[0]?.message ?? messages.error.itinerariesRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          title: null,
          entity_id: null,
          country_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = itineraryExternalKey(base.country_code, base.title);
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_itinerary_title",
          messages.error.duplicateItineraryTitle,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        base.title,
        messages.error.duplicateItineraryTitle,
      );
      continue;
    }
    seen.add(external_key);

    const sort_order = sortByCountry.get(base.country_code) ?? 0;
    sortByCountry.set(base.country_code, sort_order + 1);
    const parsed: AtlasItinerariesParsedRow = { ...base, sort_order };

    let countryId = countryIdByCode.get(parsed.country_code);
    if (countryId === undefined) {
      countryId =
        (await findActiveKbCountryByCode(parsed.country_code))?.id ?? null;
      countryIdByCode.set(parsed.country_code, countryId);
    }

    const existing = countryId
      ? await findKbItineraryByCountryAndTitle(countryId, parsed.title)
      : null;

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      title: parsed.title,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > ITINERARIES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    ITINERARIES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Itineraries",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  parsed: AtlasItinerariesParsedRow,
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

async function applyOneItinerary(
  row: AtlasItinerariesImportPlanRow,
  parsed: AtlasItinerariesParsedRow,
  countryCache: Map<string, string>,
): Promise<string> {
  const countryId =
    row.country_id ?? (await resolveCountryId(parsed, countryCache));

  const itinerary = await upsertKbItinerary({
    country_id: countryId,
    title: parsed.title,
    sort_order: parsed.sort_order,
    ...(parsed.destination_summary != null
      ? { destination_summary: parsed.destination_summary }
      : {}),
    ...(parsed.duration_nights != null
      ? { duration_nights: parsed.duration_nights }
      : {}),
    ...(parsed.suits != null ? { suits: parsed.suits } : {}),
    ...(parsed.seasonal_notes != null
      ? { seasonal_notes: parsed.seasonal_notes }
      : {}),
    ...(parsed.is_default_first_trip != null
      ? { is_default_first_trip: parsed.is_default_first_trip }
      : {}),
    ...(parsed.kb_tier && parsed.kb_tier !== "kb_verified"
      ? { kb_tier: parsed.kb_tier }
      : {}),
    ...(parsed.client_ready === false ? { client_ready: false } : {}),
    ...(parsed.active != null ? { active: parsed.active } : {}),
  });
  return itinerary.id;
}

/** Apply Itineraries plan rows. */
export async function applyAtlasItinerariesImport(
  plan: AtlasItinerariesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: AtlasItinerariesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: AtlasItinerariesImportPlanRow[] = [];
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
      const id = await applyOneItinerary(row, row.parsed, countryCache);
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

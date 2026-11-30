/**
 * Atlas Airports tab — dry-run plan + apply upsert by IATA code.
 */
import {
  AIRPORTS_IMPORT_SOFT_LIMIT,
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import {
  findActiveKbCityByCountryAndName,
  findActiveKbCountryByCode,
  findKbAirportByIata,
  upsertKbAirportByIata,
  upsertKbCountryByCode,
  upsertKbRegionByName,
  type UpsertKbAirportInput,
} from "../kb/places";
import { cellBool, cellNumber, cellText } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const AIRPORTS_TAB = "Airports";
const REQUIRED_HEADERS = ["iata_code", "name"] as const;
const UNKNOWN_REGION = "Unknown";

export type AirportsParsedRow = {
  sheet_row: number;
  iata_code: string;
  name: string;
  country_code: string | null;
  city_name: string | null;
  latitude: number | null;
  longitude: number | null;
  active: boolean;
  present: {
    lat_lng: boolean;
    active: boolean;
  };
};

export type AirportsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  name: string | null;
  /** Airport id (update) or created id (after apply). */
  entity_id: string | null;
  message: string | null;
  parsed: AirportsParsedRow | null;
};

export type AirportsImportPlan = {
  tab_name: "Airports";
  counts: ImportPlanCounts;
  rows: AirportsImportPlanRow[];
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
    sheet: AIRPORTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): AirportsImportPlan {
  return {
    tab_name: "Airports",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseAirportsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): AirportsParsedRow | null {
  const iata_raw = cellText(values.iata_code);
  const name = cellText(values.name);

  if (!iata_raw && !name) {
    return null;
  }

  const iata_code = iata_raw?.toUpperCase() ?? null;
  const rawKey = iata_code?.toLowerCase() ?? null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!iata_code || !name) {
    return fail("airports_row_required", messages.error.airportsRowRequiredMissing);
  }
  if (!/^[A-Z]{3}$/.test(iata_code)) {
    return fail("invalid_iata_code", messages.error.invalidIataCode);
  }

  const country_code = cellText(values.country_code)?.toUpperCase() ?? null;
  if (country_code && !isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  const lat = cellNumber(values.latitude);
  const lng = cellNumber(values.longitude);
  if (!lat.ok || !lng.ok) {
    return fail("invalid_number", messages.error.invalidNumber);
  }
  if ((lat.value == null) !== (lng.value == null)) {
    return fail("lat_lng_pair_required", messages.error.latLngPairRequired);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    iata_code,
    name,
    country_code,
    city_name: cellText(values.city_name),
    latitude: lat.value,
    longitude: lng.value,
    active: active.value ?? true,
    present: {
      lat_lng: lat.value != null && lng.value != null,
      active: active.value != null,
    },
  };
}

/** Plan Airports tab; skip quietly when sheet missing/empty. */
export async function planAirportsImport(
  workbook: ParsedWorkbook,
  opts?: { pendingCityKeys?: ReadonlySet<string> },
): Promise<AirportsImportPlan> {
  const sheet = findWorkbookSheet(workbook, AIRPORTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.airportsHeadersMissing,
      code: "import.airports_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: AirportsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    name: string | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      name,
      entity_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseAirportsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        failRow(
          row.sheet_row,
          cellText(row.values.iata_code)?.toLowerCase() ?? null,
          cellText(row.values.name),
          newErrors[0]?.message ?? messages.error.airportsRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          name: null,
          entity_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = parsed.iata_code.toLowerCase();
    if (seen.has(parsed.iata_code)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_iata_code",
          messages.error.duplicateIataCode,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.name,
        messages.error.duplicateIataCode,
      );
      continue;
    }
    seen.add(parsed.iata_code);

    if (parsed.city_name) {
      const country = parsed.country_code
        ? await findActiveKbCountryByCode(parsed.country_code)
        : null;
      const city = country
        ? await findActiveKbCityByCountryAndName(country.id, parsed.city_name)
        : null;
      const pendingCity =
        parsed.country_code != null &&
        opts?.pendingCityKeys?.has(
          `${parsed.country_code.trim().toUpperCase()}:${parsed.city_name.trim().toLowerCase()}`,
        );
      if (!city && !pendingCity) {
        issues.push(
          issue(
            row.sheet_row,
            "airports_city_unmatched",
            messages.warn.airportsCityUnmatched,
            "warn",
            external_key,
          ),
        );
      }
    }

    const existing = await findKbAirportByIata(parsed.iata_code);
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      name: parsed.name,
      entity_id: existing?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > AIRPORTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > AIRPORTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Airports",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  countryCode: string,
  cache: Map<string, string>,
): Promise<string> {
  const cached = cache.get(countryCode);
  if (cached) return cached;

  const existing = await findActiveKbCountryByCode(countryCode);
  if (existing) {
    cache.set(countryCode, existing.id);
    return existing.id;
  }

  const region = await upsertKbRegionByName(UNKNOWN_REGION);
  const country = await upsertKbCountryByCode({
    country_code: countryCode,
    name: getCountryName(countryCode) ?? countryCode,
    region_id: region.id,
  });
  cache.set(countryCode, country.id);
  return country.id;
}

async function applyOneAirport(
  parsed: AirportsParsedRow,
  countryCache: Map<string, string>,
): Promise<{ airport_id: string; created: boolean }> {
  const input: UpsertKbAirportInput = {
    iata_code: parsed.iata_code,
    name: parsed.name,
  };

  if (parsed.country_code) {
    const countryId = await resolveCountryId(parsed.country_code, countryCache);
    input.country_id = countryId;
    if (parsed.city_name) {
      const city = await findActiveKbCityByCountryAndName(
        countryId,
        parsed.city_name,
      );
      if (city) input.city_id = city.id;
    }
  }
  if (parsed.present.lat_lng) {
    input.latitude = parsed.latitude;
    input.longitude = parsed.longitude;
  }
  if (parsed.present.active) input.active = parsed.active;

  const { airport, created } = await upsertKbAirportByIata(input);
  return { airport_id: airport.id, created };
}

/** Apply Airports plan rows. */
export async function applyAirportsImport(
  plan: AirportsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: AirportsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: AirportsImportPlanRow[] = [];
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
      const result = await applyOneAirport(row.parsed, countryCache);
      const action = result.created ? "create" : "update";
      bump(applied, action);
      resultRows.push({ ...row, action, entity_id: result.airport_id });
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

/**
 * Atlas Cities tab — dry-run plan + apply upsert by country + city name.
 * Preferred airports are linked in a second pass (after Airports apply).
 */
import {
  AppError,
  CITIES_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  getCountryName,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbSearchUom } from "../../schema";
import {
  findActiveKbCityByCountryAndName,
  findActiveKbCountryByCode,
  findKbAirportByIata,
  updateKbCityGeo,
  upsertKbCityByCountryAndName,
  upsertKbCountryByCode,
  upsertKbRegionByName,
  type UpdateKbCityGeoInput,
} from "../kb/places";
import { findDestinationProfileByText } from "../rates/destination-profiles";
import { cellBool, cellNumber, cellText } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const CITIES_TAB = "Cities";
const REQUIRED_HEADERS = ["country_code", "city_name"] as const;
const UNKNOWN_REGION = "Unknown";

export type CitiesParsedRow = {
  sheet_row: number;
  country_code: string;
  city_name: string;
  latitude: number | null;
  longitude: number | null;
  default_search_radius: number | null;
  default_search_uom: KbSearchUom | null;
  preferred_airport_iata: string | null;
  active: boolean;
  present: {
    lat_lng: boolean;
    default_search_radius: boolean;
    default_search_uom: boolean;
    active: boolean;
  };
};

export type CitiesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  city_name: string | null;
  /** Resolved city id (update) or created id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  destination_profile_id: string | null;
  message: string | null;
  parsed: CitiesParsedRow | null;
};

export type CitiesImportPlan = {
  tab_name: "Cities";
  counts: ImportPlanCounts;
  rows: CitiesImportPlanRow[];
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
    sheet: CITIES_TAB,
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

function emptySkippedPlan(): CitiesImportPlan {
  return {
    tab_name: "Cities",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseCitiesRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): CitiesParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const city_name = cellText(values.city_name);

  if (!country_code_raw && !city_name) {
    return null;
  }

  const rawKey =
    country_code_raw && city_name
      ? cityExternalKey(country_code_raw.toUpperCase(), city_name)
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !city_name) {
    return fail("cities_row_required", messages.error.citiesRowRequiredMissing);
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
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

  const radius = cellNumber(values.default_search_radius);
  if (!radius.ok) {
    return fail("invalid_number", messages.error.invalidNumber);
  }

  const uomText = cellText(values.default_search_uom)?.toUpperCase() ?? null;
  if (uomText != null && uomText !== "MI" && uomText !== "KM") {
    return fail("invalid_search_uom", messages.error.invalidSearchUom);
  }

  const airportText = cellText(values.preferred_airport_iata)?.toUpperCase();
  if (airportText != null && !/^[A-Z]{3}$/.test(airportText)) {
    return fail("invalid_iata_code", messages.error.invalidIataCode);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    country_code,
    city_name,
    latitude: lat.value,
    longitude: lng.value,
    default_search_radius: radius.value,
    default_search_uom: uomText as KbSearchUom | null,
    preferred_airport_iata: airportText ?? null,
    active: active.value ?? true,
    present: {
      lat_lng: lat.value != null && lng.value != null,
      default_search_radius: radius.value != null,
      default_search_uom: uomText != null,
      active: active.value != null,
    },
  };
}

/** Plan Cities tab; skip quietly when sheet missing/empty. */
export async function planCitiesImport(
  workbook: ParsedWorkbook,
): Promise<CitiesImportPlan> {
  const sheet = findWorkbookSheet(workbook, CITIES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.citiesHeadersMissing,
      code: "import.cities_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: CitiesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const countryIdByCode = new Map<string, string | null>();
  const airportExistsByIata = new Map<string, boolean>();
  /** IATAs present on this workbook's Airports tab (apply links after that tab). */
  const workbookAirportIatas = new Set<string>();
  const airportsSheet = findWorkbookSheet(workbook, "Airports");
  if (airportsSheet) {
    for (const row of airportsSheet.rows) {
      const iata = cellText(row.values.iata_code)?.toUpperCase();
      if (iata && /^[A-Z]{3}$/.test(iata)) workbookAirportIatas.add(iata);
    }
  }

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    city_name: string | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      city_name,
      entity_id: null,
      country_id: null,
      destination_profile_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseCitiesRow(row.sheet_row, row.values, issues);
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
          newErrors[0]?.message ?? messages.error.citiesRowRequiredMissing,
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
          destination_profile_id: null,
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
          "duplicate_city_row",
          messages.error.duplicateCityRow,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.city_name,
        messages.error.duplicateCityRow,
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
      ? await findActiveKbCityByCountryAndName(countryId, parsed.city_name)
      : null;

    const profile = await findDestinationProfileByText(parsed.city_name);

    const iata = parsed.preferred_airport_iata;
    if (iata && !workbookAirportIatas.has(iata)) {
      let exists = airportExistsByIata.get(iata);
      if (exists === undefined) {
        exists = (await findKbAirportByIata(iata)) != null;
        airportExistsByIata.set(iata, exists);
      }
      if (!exists) {
        issues.push(
          issue(
            row.sheet_row,
            "cities_airport_unresolved",
            messages.warn.citiesAirportUnresolved,
            "warn",
            external_key,
          ),
        );
      }
    }

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      city_name: parsed.city_name,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      destination_profile_id: profile?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > CITIES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > CITIES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Cities",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveCountryId(
  parsed: CitiesParsedRow,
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

async function applyOneCity(
  row: CitiesImportPlanRow,
  parsed: CitiesParsedRow,
  countryCache: Map<string, string>,
): Promise<string> {
  const countryId =
    row.country_id ?? (await resolveCountryId(parsed, countryCache));

  const city = await upsertKbCityByCountryAndName({
    country_id: countryId,
    name: parsed.city_name,
    destination_profile_id: row.destination_profile_id,
  });

  const patch: UpdateKbCityGeoInput = { id: city.id };
  if (parsed.present.lat_lng) {
    patch.latitude = parsed.latitude;
    patch.longitude = parsed.longitude;
  }
  if (parsed.present.default_search_radius) {
    patch.default_search_radius = parsed.default_search_radius;
  }
  if (parsed.present.default_search_uom) {
    patch.default_search_uom = parsed.default_search_uom;
  }
  if (parsed.present.active) patch.active = parsed.active;

  if (Object.keys(patch).length > 1) {
    await updateKbCityGeo(patch);
  }
  return city.id;
}

/** Apply Cities plan rows (preferred airports linked separately). */
export async function applyCitiesImport(
  plan: CitiesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: CitiesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: CitiesImportPlanRow[] = [];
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
      const cityId = await applyOneCity(row, row.parsed, countryCache);
      bump(applied, row.action);
      resultRows.push({ ...row, entity_id: cityId });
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

/**
 * Second pass: set preferred_airport_id after Airports apply.
 * Pass rows from `applyCitiesImport` (entity_id = city id).
 */
export async function linkCitiesPreferredAirports(
  plan: Pick<CitiesImportPlan, "rows" | "skipped">,
): Promise<{ linked: number; issues: ImportRowIssue[] }> {
  const issues: ImportRowIssue[] = [];
  let linked = 0;
  if (plan.skipped) return { linked, issues };

  for (const row of plan.rows) {
    const iata = row.parsed?.preferred_airport_iata;
    if (
      !iata ||
      !row.entity_id ||
      (row.action !== "create" && row.action !== "update")
    ) {
      continue;
    }

    try {
      const airport = await findKbAirportByIata(iata);
      if (!airport) {
        issues.push(
          issue(
            row.sheet_row,
            "cities_airport_unresolved",
            messages.warn.citiesAirportUnresolved,
            "warn",
            row.external_key,
          ),
        );
        continue;
      }
      await updateKbCityGeo({
        id: row.entity_id,
        preferred_airport_id: airport.id,
      });
      linked += 1;
    } catch (cause) {
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : messages.error.applyFailed;
      issues.push(
        issue(row.sheet_row, "apply_failed", message, "error", row.external_key),
      );
    }
  }

  return { linked, issues };
}

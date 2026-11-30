/**
 * Atlas Nearby_POIs tab — dry-run plan + upsert by (entity, name, poi_type).
 * sort_order is sheet order within each hotel.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  NEARBY_POIS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbNearbyPoiType } from "../../schema";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findNearbyPoiMatch,
  hasNearbyPoiOtherName,
  upsertKbNearbyPoi,
} from "../kb/hotel-extras";
import {
  cellBool,
  cellNumber,
  cellText,
  normalizeExternalKey,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const POIS_TAB = "Nearby_POIs";
const REQUIRED_HEADERS = ["external_key", "name", "poi_type"] as const;

const POI_TYPES: readonly KbNearbyPoiType[] = [
  "airport",
  "beach",
  "landmark",
  "restaurant",
  "other",
];

export type NearbyPoisParsedRow = {
  sheet_row: number;
  external_key: string;
  name: string;
  poi_type: KbNearbyPoiType;
  distance_text: string | null;
  distance_m: number | null;
  lat: number | null;
  lng: number | null;
  sort_order: number;
  active: boolean;
  present: {
    distance_text: boolean;
    distance_m: boolean;
    lat_lng: boolean;
    active: boolean;
  };
};

export type NearbyPoisImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: NearbyPoisParsedRow | null;
};

export type NearbyPoisImportPlan = {
  tab_name: "Nearby_POIs";
  counts: ImportPlanCounts;
  rows: NearbyPoisImportPlanRow[];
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
    sheet: POIS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): NearbyPoisImportPlan {
  return {
    tab_name: "Nearby_POIs",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parsePoiRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
  sortOrder: number,
): NearbyPoisParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const name = cellText(values.name);
  const typeText = cellText(values.poi_type)?.toLowerCase() ?? null;

  if (!external_key && !name && !typeText) {
    return null;
  }

  const fail = (code: string, message: string) => {
    issues.push(issue(sheetRow, code, message, "error", external_key));
    return null;
  };

  if (!external_key || !name || !typeText) {
    return fail("nearby_pois_row_required", messages.error.nearbyPoisRowRequiredMissing);
  }

  if (!POI_TYPES.includes(typeText as KbNearbyPoiType)) {
    return fail("invalid_poi_type", messages.error.invalidPoiType);
  }

  const distanceM = cellNumber(values.distance_m);
  if (
    !distanceM.ok ||
    (distanceM.value != null &&
      (!Number.isInteger(distanceM.value) || distanceM.value < 0))
  ) {
    return fail("invalid_number", messages.error.invalidNumber);
  }

  const lat = cellNumber(values.latitude);
  const lng = cellNumber(values.longitude);
  if (!lat.ok || !lng.ok) {
    return fail("invalid_number", messages.error.invalidNumber);
  }
  if ((lat.value == null) !== (lng.value == null)) {
    return fail("lat_lng_pair_required", messages.error.latLngPairRequired);
  }
  if (
    lat.value != null &&
    lng.value != null &&
    (lat.value < -90 || lat.value > 90 || lng.value < -180 || lng.value > 180)
  ) {
    return fail("invalid_number", messages.error.invalidNumber);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  const distance_text = cellText(values.distance_text);

  return {
    sheet_row: sheetRow,
    external_key,
    name,
    poi_type: typeText as KbNearbyPoiType,
    distance_text,
    distance_m: distanceM.value,
    lat: lat.value,
    lng: lng.value,
    sort_order: sortOrder,
    active: active.value ?? true,
    present: {
      distance_text: distance_text != null,
      distance_m: distanceM.value != null,
      lat_lng: lat.value != null,
      active: active.value != null,
    },
  };
}

/** Plan Nearby_POIs tab; skip quietly when sheet missing/empty. */
export async function planNearbyPoisImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<NearbyPoisImportPlan> {
  const sheet = findWorkbookSheet(workbook, POIS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.nearbyPoisHeadersMissing,
      code: "import.nearby_pois_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: NearbyPoisImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const sortByHotel = new Map<string, number>();

  const pushRow = (row: NearbyPoisImportPlanRow): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const hotelKeyHint = normalizeExternalKey(row.values.external_key) ?? "";
    const nextSort = sortByHotel.get(hotelKeyHint) ?? 0;
    const beforeIssues = issues.length;
    const parsed = parsePoiRow(row.sheet_row, row.values, issues, nextSort);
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

    sortByHotel.set(parsed.external_key, nextSort + 1);

    const dupKey = `${parsed.external_key}|${parsed.poi_type}|${parsed.name.toLowerCase()}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_nearby_poi",
          messages.error.duplicateNearbyPoi,
          "error",
          parsed.external_key,
        ),
      );
      pushRow({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.name,
        entity_id: null,
        message: messages.error.duplicateNearbyPoi,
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
          label: parsed.name,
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
        label: parsed.name,
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findNearbyPoiMatch(
      parent.id,
      parsed.name,
      parsed.poi_type,
    );
    if (
      !existing &&
      (await hasNearbyPoiOtherName(parent.id, parsed.name, parsed.poi_type))
    ) {
      issues.push(
        issue(
          row.sheet_row,
          "nearby_poi_rename_orphan",
          messages.warn.nearbyPoiRenameOrphan,
          "warn",
          parsed.external_key,
        ),
      );
    }
    pushRow({
      sheet_row: row.sheet_row,
      action: existing ? "update" : "create",
      external_key: parsed.external_key,
      label: parsed.name,
      entity_id: parent.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > NEARBY_POIS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    NEARBY_POIS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Nearby_POIs",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Nearby_POIs plan rows (Hotels must already be applied). */
export async function applyNearbyPoisImport(
  plan: NearbyPoisImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: NearbyPoisImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: NearbyPoisImportPlanRow[] = [];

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
      const { parsed } = row;
      await upsertKbNearbyPoi({
        entity_id: row.entity_id,
        name: parsed.name,
        poi_type: parsed.poi_type,
        distance_text: parsed.present.distance_text
          ? parsed.distance_text
          : undefined,
        distance_m: parsed.present.distance_m ? parsed.distance_m : undefined,
        lat: parsed.present.lat_lng ? parsed.lat : undefined,
        lng: parsed.present.lat_lng ? parsed.lng : undefined,
        sort_order: parsed.sort_order,
        active: parsed.present.active ? parsed.active : undefined,
      });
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

/**
 * Atlas Rooms tab — dry-run plan + apply upsert by room_name (BTS key on create).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  ROOMS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbHotelRoomCategoryByExternalKey,
  findKbHotelRoomCategoryByName,
  insertKbHotelRoomCategory,
  listKbHotelRoomCategories,
  updateKbHotelRoomCategory,
} from "../kb/rooms";
import {
  buildRoomExternalKey,
  cellBool,
  cellNumber,
  cellStringList,
  cellText,
  normalizeExternalKey,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const ROOMS_TAB = "Rooms";
const REQUIRED_HEADERS = ["external_key", "room_name"] as const;

export type RoomsParsedRow = {
  sheet_row: number;
  external_key: string;
  room_name: string;
  room_size: string | null;
  bed_type: string | null;
  room_view: string | null;
  description: string | null;
  max_adults: number | null;
  max_children: number | null;
  amenities: string[];
  active: boolean;
  /** Legacy Excel key if present — match path 2. */
  legacy_room_external_key: string | null;
  sort_order: number;
  present: {
    room_size: boolean;
    bed_type: boolean;
    room_view: boolean;
    description: boolean;
    max_adults: boolean;
    max_children: boolean;
    amenities: boolean;
    active: boolean;
  };
};

export type RoomsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  room_name: string | null;
  entity_id: string | null;
  room_id: string | null;
  message: string | null;
  parsed: RoomsParsedRow | null;
};

export type RoomsImportPlan = {
  tab_name: "Rooms";
  counts: ImportPlanCounts;
  rows: RoomsImportPlanRow[];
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
    sheet: ROOMS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): RoomsImportPlan {
  return {
    tab_name: "Rooms",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseRoomsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
  sortOrder: number,
): RoomsParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const room_name = cellText(values.room_name);

  if (!external_key && !room_name) {
    return null;
  }

  if (!external_key || !room_name) {
    issues.push(
      issue(
        sheetRow,
        "rooms_row_required",
        messages.error.roomsRowRequiredMissing,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const maxAdults = cellNumber(values.max_adults);
  if (!maxAdults.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_number",
        messages.error.invalidNumber,
        "error",
        external_key,
      ),
    );
    return null;
  }
  const maxChildren = cellNumber(values.max_children);
  if (!maxChildren.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_number",
        messages.error.invalidNumber,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_boolean",
        messages.error.invalidBoolean,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const legacy = normalizeExternalKey(
    values.room_external_key ?? values.room_key,
  );

  return {
    sheet_row: sheetRow,
    external_key,
    room_name,
    room_size: cellText(values.room_size),
    bed_type: cellText(values.bed_type),
    room_view: cellText(values.room_view),
    description: cellText(values.description),
    max_adults: maxAdults.value,
    max_children: maxChildren.value,
    amenities: cellStringList(values.amenities),
    active: active.value ?? true,
    legacy_room_external_key: legacy,
    sort_order: sortOrder,
    present: {
      room_size: cellText(values.room_size) != null,
      bed_type: cellText(values.bed_type) != null,
      room_view: cellText(values.room_view) != null,
      description: cellText(values.description) != null,
      max_adults: maxAdults.value != null,
      max_children: maxChildren.value != null,
      amenities: cellStringList(values.amenities).length > 0,
      active: active.value != null,
    },
  };
}

/** Plan Rooms tab; skip quietly when sheet missing/empty. */
export async function planRoomsImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<RoomsImportPlan> {
  const sheet = findWorkbookSheet(workbook, ROOMS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.roomsHeadersMissing,
      code: "import.rooms_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: RoomsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seenByHotel = new Map<string, Set<string>>();
  const sortByHotel = new Map<string, number>();

  for (const row of sheet.rows) {
    const hotelKeyHint = normalizeExternalKey(row.values.external_key) ?? "";
    const nextSort = sortByHotel.get(hotelKeyHint) ?? 0;
    const beforeIssues = issues.length;
    const parsed = parseRoomsRow(
      row.sheet_row,
      row.values,
      issues,
      nextSort,
    );
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        bump(counts, "fail");
        rows.push({
          sheet_row: row.sheet_row,
          action: "fail",
          external_key: normalizeExternalKey(row.values.external_key),
          room_name: cellText(row.values.room_name),
          entity_id: null,
          room_id: null,
          message: newErrors[0]?.message ?? messages.error.roomsRowRequiredMissing,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          room_name: null,
          entity_id: null,
          room_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    sortByHotel.set(parsed.external_key, nextSort + 1);

    const nameKey = parsed.room_name.trim().toLowerCase();
    let seen = seenByHotel.get(parsed.external_key);
    if (!seen) {
      seen = new Set();
      seenByHotel.set(parsed.external_key, seen);
    }
    if (seen.has(nameKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_room_name",
          messages.error.duplicateRoomName,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        room_name: parsed.room_name,
        entity_id: null,
        room_id: null,
        message: messages.error.duplicateRoomName,
        parsed: null,
      });
      continue;
    }
    seen.add(nameKey);

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          room_name: parsed.room_name,
          entity_id: null,
          room_id: null,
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
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        room_name: parsed.room_name,
        entity_id: null,
        room_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const byName = await findKbHotelRoomCategoryByName({
      entity_id: parent.id,
      name: parsed.room_name,
    });

    let existing = byName;
    if (!existing && parsed.legacy_room_external_key) {
      existing = await findKbHotelRoomCategoryByExternalKey({
        entity_id: parent.id,
        external_key: parsed.legacy_room_external_key,
      });
    }

    const action: ImportRowAction = existing ? "update" : "create";
    if (action === "create") {
      const siblings = await listKbHotelRoomCategories(parent.id);
      if (siblings.length > 0) {
        issues.push(
          issue(
            row.sheet_row,
            "room_rename_orphan",
            messages.warn.roomRenameOrphan,
            "warn",
            parsed.external_key,
          ),
        );
      }
    }
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      room_name: parsed.room_name,
      entity_id: parent.id,
      room_id: existing?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > ROOMS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > ROOMS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Rooms",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOneRoom(
  parsed: RoomsParsedRow,
  entityId: string,
  roomId: string | null,
): Promise<{ room_id: string; action: "create" | "update" }> {
  if (roomId) {
    const patch: Parameters<typeof updateKbHotelRoomCategory>[0] = {
      id: roomId,
      name: parsed.room_name,
      sort_order: parsed.sort_order,
    };
    if (parsed.present.room_size) patch.room_size = parsed.room_size;
    if (parsed.present.bed_type) patch.bed_type = parsed.bed_type;
    if (parsed.present.room_view) patch.room_view = parsed.room_view;
    if (parsed.present.description) patch.description = parsed.description;
    if (parsed.present.max_adults) patch.max_adults = parsed.max_adults;
    if (parsed.present.max_children) patch.max_children = parsed.max_children;
    if (parsed.present.amenities) patch.amenities = parsed.amenities;
    if (parsed.present.active) patch.active = parsed.active;

    const updated = await updateKbHotelRoomCategory(patch);
    return { room_id: updated?.id ?? roomId, action: "update" };
  }

  const created = await insertKbHotelRoomCategory({
    entity_id: entityId,
    name: parsed.room_name,
    external_key: buildRoomExternalKey(parsed.external_key, parsed.room_name),
    room_size: parsed.room_size,
    bed_type: parsed.bed_type,
    room_view: parsed.room_view,
    description: parsed.description,
    max_adults: parsed.max_adults,
    max_children: parsed.max_children,
    amenities: parsed.amenities,
    sort_order: parsed.sort_order,
    active: parsed.active,
  });
  return { room_id: created.id, action: "create" };
}

/** Apply Rooms plan rows (Hotels must already be applied). */
export async function applyRoomsImport(
  plan: RoomsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: RoomsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: RoomsImportPlanRow[] = [];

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
      const result = await applyOneRoom(
        row.parsed,
        row.entity_id,
        row.room_id,
      );
      bump(applied, result.action);
      resultRows.push({
        ...row,
        action: result.action,
        room_id: result.room_id,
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

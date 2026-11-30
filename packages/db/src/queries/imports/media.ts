/**
 * Atlas Media tab — dry-run + upsert by (hotel, url); link room by room_name.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  MEDIA_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbEntityMediaKind, KbTier } from "../../schema";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbEntityMediaByUrl,
  insertKbEntityMedia,
  updateKbEntityMedia,
} from "../kb/media";
import { findKbHotelRoomCategoryByName } from "../kb/rooms";
import {
  cellBool,
  cellText,
  isHttpUrl,
  normalizeExternalKey,
  parseKbTier,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";
import { roomPendingKey } from "./pending-parents";

const MEDIA_TAB = "Media";
const REQUIRED_HEADERS = ["external_key", "kind", "url"] as const;
const MEDIA_KINDS = new Set<KbEntityMediaKind>([
  "hero",
  "gallery",
  "room",
  "dining",
  "spa",
]);

export type MediaParsedRow = {
  sheet_row: number;
  external_key: string;
  kind: KbEntityMediaKind;
  url: string;
  room_name: string | null;
  caption: string | null;
  kb_tier: KbTier;
  active: boolean;
  sort_order: number;
  present: {
    caption: boolean;
    room_name: boolean;
    kb_tier: boolean;
    active: boolean;
  };
};

export type MediaImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  media_id: string | null;
  room_category_id: string | null;
  message: string | null;
  parsed: MediaParsedRow | null;
};

export type MediaImportPlan = {
  tab_name: "Media";
  counts: ImportPlanCounts;
  rows: MediaImportPlanRow[];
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
    sheet: MEDIA_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): MediaImportPlan {
  return {
    tab_name: "Media",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseMediaKind(value: unknown): KbEntityMediaKind | null {
  const text = cellText(value)?.toLowerCase();
  if (!text) return null;
  if (MEDIA_KINDS.has(text as KbEntityMediaKind)) {
    return text as KbEntityMediaKind;
  }
  return null;
}

function parseMediaRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
  sortOrder: number,
): MediaParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const kindRaw = cellText(values.kind);
  const url = cellText(values.url);

  if (!external_key && !kindRaw && !url) {
    return null;
  }

  if (!external_key || !kindRaw || !url) {
    issues.push(
      issue(
        sheetRow,
        "media_row_required",
        messages.error.mediaRowRequiredMissing,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const kind = parseMediaKind(kindRaw);
  if (!kind) {
    issues.push(
      issue(
        sheetRow,
        "invalid_media_kind",
        messages.error.invalidMediaKind,
        "error",
        external_key,
      ),
    );
    return null;
  }

  if (!isHttpUrl(url)) {
    issues.push(
      issue(
        sheetRow,
        "invalid_website_url",
        messages.error.invalidWebsiteUrl,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_kb_tier",
        messages.error.invalidKbTier,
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

  return {
    sheet_row: sheetRow,
    external_key,
    kind,
    url,
    room_name: cellText(values.room_name),
    caption: cellText(values.caption),
    kb_tier: tier.value ?? "kb_scraped",
    active: active.value ?? true,
    sort_order: sortOrder,
    present: {
      caption: cellText(values.caption) != null,
      room_name: cellText(values.room_name) != null,
      kb_tier: tier.value != null,
      active: active.value != null,
    },
  };
}

export async function planMediaImport(
  workbook: ParsedWorkbook,
  opts?: {
    pendingHotelKeys?: ReadonlySet<string>;
    pendingRoomKeys?: ReadonlySet<string>;
  },
): Promise<MediaImportPlan> {
  const sheet = findWorkbookSheet(workbook, MEDIA_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.mediaHeadersMissing,
      code: "import.media_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: MediaImportPlanRow[] = [];
  const counts = emptyCounts();
  const seenByHotel = new Map<string, Set<string>>();
  const sortByHotel = new Map<string, number>();

  for (const row of sheet.rows) {
    const hotelHint = normalizeExternalKey(row.values.external_key) ?? "";
    const nextSort = sortByHotel.get(hotelHint) ?? 0;
    const beforeIssues = issues.length;
    const parsed = parseMediaRow(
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
          label: cellText(row.values.kind),
          entity_id: null,
          media_id: null,
          room_category_id: null,
          message: newErrors[0]?.message ?? messages.error.mediaRowRequiredMissing,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          entity_id: null,
          media_id: null,
          room_category_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    sortByHotel.set(parsed.external_key, nextSort + 1);

    let seen = seenByHotel.get(parsed.external_key);
    if (!seen) {
      seen = new Set();
      seenByHotel.set(parsed.external_key, seen);
    }
    const urlKey = parsed.url.toLowerCase();
    if (seen.has(urlKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_media_url",
          messages.error.duplicateMediaUrl,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.kind,
        entity_id: null,
        media_id: null,
        room_category_id: null,
        message: messages.error.duplicateMediaUrl,
        parsed: null,
      });
      continue;
    }
    seen.add(urlKey);

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        if (
          parsed.room_name &&
          !opts?.pendingRoomKeys?.has(
            roomPendingKey(parsed.external_key, parsed.room_name),
          )
        ) {
          issues.push(
            issue(
              row.sheet_row,
              "media_room_unmatched",
              messages.warn.mediaRoomUnmatched,
              "warn",
              parsed.external_key,
            ),
          );
        }
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          label: parsed.kind,
          entity_id: null,
          media_id: null,
          room_category_id: null,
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
        label: parsed.kind,
        entity_id: null,
        media_id: null,
        room_category_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findKbEntityMediaByUrl({
      entity_id: parent.id,
      url: parsed.url,
    });

    let roomCategoryId: string | null = null;
    if (parsed.room_name) {
      const room = await findKbHotelRoomCategoryByName({
        entity_id: parent.id,
        name: parsed.room_name,
      });
      if (room) {
        roomCategoryId = room.id;
      } else if (
        opts?.pendingRoomKeys?.has(
          roomPendingKey(parsed.external_key, parsed.room_name),
        )
      ) {
        // Same-workbook Rooms row — link resolves on Apply after Rooms write.
      } else {
        issues.push(
          issue(
            row.sheet_row,
            "media_room_unmatched",
            messages.warn.mediaRoomUnmatched,
            "warn",
            parsed.external_key,
          ),
        );
      }
    } else if (existing?.room_category_id) {
      // Blank room_name is present-only: keep existing link.
      roomCategoryId = existing.room_category_id;
      issues.push(
        issue(
          row.sheet_row,
          "media_room_blank_preserved",
          messages.warn.mediaRoomBlankPreserved,
          "warn",
          parsed.external_key,
        ),
      );
    }

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      label: `${parsed.kind}: ${parsed.url}`,
      entity_id: parent.id,
      media_id: existing?.id ?? null,
      room_category_id: roomCategoryId,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > MEDIA_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > MEDIA_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Media",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

export async function applyMediaImport(
  plan: MediaImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: MediaImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: MediaImportPlanRow[] = [];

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
      let roomCategoryId = row.room_category_id;
      if (row.parsed.room_name && !roomCategoryId) {
        const room = await findKbHotelRoomCategoryByName({
          entity_id: row.entity_id,
          name: row.parsed.room_name,
        });
        roomCategoryId = room?.id ?? null;
      }

      if (row.media_id) {
        const patch: Parameters<typeof updateKbEntityMedia>[0] = {
          id: row.media_id,
          kind: row.parsed.kind,
          sort_order: row.parsed.sort_order,
        };
        // Only patch room when Excel provided room_name; blanks do not clear.
        if (row.parsed.room_name) {
          patch.room_category_id = roomCategoryId;
        }
        if (row.parsed.present.caption) patch.caption = row.parsed.caption;
        if (row.parsed.present.kb_tier) patch.kb_tier = row.parsed.kb_tier;
        if (row.parsed.present.active) patch.active = row.parsed.active;
        await updateKbEntityMedia(patch);
        bump(applied, "update");
        resultRows.push({
          ...row,
          action: "update",
          room_category_id: roomCategoryId,
        });
      } else {
        const created = await insertKbEntityMedia({
          entity_id: row.entity_id,
          kind: row.parsed.kind,
          url: row.parsed.url,
          caption: row.parsed.caption,
          room_category_id: roomCategoryId,
          sort_order: row.parsed.sort_order,
          kb_tier: row.parsed.kb_tier,
          active: row.parsed.active,
        });
        bump(applied, "create");
        resultRows.push({
          ...row,
          action: "create",
          media_id: created.id,
          room_category_id: roomCategoryId,
        });
      }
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

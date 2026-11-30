/**
 * Atlas Feedback tab — dry-run plan + upsert by hotel+rating+travel_date+comments.
 * score_rooms→facilities, score_service→value, score_food→food. active=false skips the row.
 */
import {
  AppError,
  FEEDBACK_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbFeedbackVisibility, KbTripStyle } from "../../schema";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbCustomerFeedbackImportMatch,
  upsertKbCustomerFeedbackImport,
} from "../kb/hotel-extras";
import {
  cellBool,
  cellDateIso,
  cellNumber,
  cellText,
  normalizeExternalKey,
  parseFeedbackVisibility,
  parseTripStyle,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const FEEDBACK_TAB = "Feedback";
const REQUIRED_HEADERS = ["external_key", "rating"] as const;

/** Excel column → kb_customer_feedback.category_scores key. */
const SCORE_COLUMNS = [
  ["score_rooms", "facilities"],
  ["score_service", "value"],
  ["score_food", "food"],
] as const;

export type FeedbackParsedRow = {
  sheet_row: number;
  external_key: string;
  rating: number;
  comments: string | null;
  visibility: KbFeedbackVisibility;
  travel_date: string | null;
  trip_style: KbTripStyle | null;
  category_scores: Record<string, number>;
  active: boolean;
};

export type FeedbackImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  message: string | null;
  parsed: FeedbackParsedRow | null;
};

export type FeedbackImportPlan = {
  tab_name: "Feedback";
  counts: ImportPlanCounts;
  rows: FeedbackImportPlanRow[];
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
    sheet: FEEDBACK_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): FeedbackImportPlan {
  return {
    tab_name: "Feedback",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function feedbackLabel(parsed: FeedbackParsedRow): string {
  return `${parsed.external_key} · ${parsed.rating}★`;
}

function parseFeedbackRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): FeedbackParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const ratingCell = cellNumber(values.rating);
  const comments = cellText(values.comments);

  if (!external_key && ratingCell.ok && ratingCell.value == null && !comments) {
    return null;
  }

  const fail = (code: string, message: string) => {
    issues.push(issue(sheetRow, code, message, "error", external_key));
    return null;
  };

  if (!ratingCell.ok) {
    return fail("invalid_number", messages.error.invalidNumber);
  }
  if (!external_key || ratingCell.value == null) {
    return fail("feedback_row_required", messages.error.feedbackRowRequiredMissing);
  }
  const rating = ratingCell.value;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return fail("invalid_rating", messages.error.invalidRating);
  }

  const visibility = parseFeedbackVisibility(values.visibility);
  if (!visibility.ok) {
    return fail("invalid_visibility", messages.error.invalidVisibility);
  }

  const tripStyle = parseTripStyle(values.trip_style);
  if (!tripStyle.ok) {
    return fail("invalid_trip_style", messages.error.invalidTripStyle);
  }

  const travelDate = cellDateIso(values.travel_date);
  if (!travelDate.ok) {
    return fail("invalid_date", messages.error.invalidDate);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  const category_scores: Record<string, number> = {};
  for (const [column, scoreKey] of SCORE_COLUMNS) {
    const score = cellNumber(values[column]);
    if (!score.ok || (score.value != null && (score.value < 1 || score.value > 5))) {
      return fail("invalid_score", messages.error.invalidScore);
    }
    if (score.value != null) {
      category_scores[scoreKey] = score.value;
    }
  }

  return {
    sheet_row: sheetRow,
    external_key,
    rating,
    comments,
    visibility: visibility.value ?? "staff",
    travel_date: travelDate.value,
    trip_style: tripStyle.value,
    category_scores,
    active: active.value ?? true,
  };
}

/** Plan Feedback tab; skip quietly when sheet missing/empty. */
export async function planFeedbackImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<FeedbackImportPlan> {
  const sheet = findWorkbookSheet(workbook, FEEDBACK_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.feedbackHeadersMissing,
      code: "import.feedback_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: FeedbackImportPlanRow[] = [];
  const counts = emptyCounts();

  const pushRow = (row: FeedbackImportPlanRow): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseFeedbackRow(row.sheet_row, row.values, issues);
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

    const label = feedbackLabel(parsed);

    if (!parsed.active) {
      pushRow({
        sheet_row: row.sheet_row,
        action: "skip",
        external_key: parsed.external_key,
        label,
        entity_id: null,
        message: null,
        parsed: null,
      });
      continue;
    }

    const parent = await findKbEntityByExternalKey(parsed.external_key);
    if (!parent || parent.entity_type !== "hotel") {
      if (opts?.pendingHotelKeys?.has(parsed.external_key)) {
        pushRow({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.external_key,
          label,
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
        label,
        entity_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    const existing = await findKbCustomerFeedbackImportMatch({
      entity_id: parent.id,
      rating: parsed.rating,
      comments: parsed.comments,
      travel_date: parsed.travel_date,
    });
    pushRow({
      sheet_row: row.sheet_row,
      action: existing ? "update" : "create",
      external_key: parsed.external_key,
      label,
      entity_id: parent.id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > FEEDBACK_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > FEEDBACK_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Feedback",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Feedback plan rows (Hotels must already be applied). Upserts matched rows. */
export async function applyFeedbackImport(
  plan: FeedbackImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: FeedbackImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: FeedbackImportPlanRow[] = [];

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
      const result = await upsertKbCustomerFeedbackImport({
        entity_id: row.entity_id,
        rating: parsed.rating,
        comments: parsed.comments,
        visibility: parsed.visibility,
        travel_date: parsed.travel_date,
        trip_style: parsed.trip_style,
        category_scores: parsed.category_scores,
      });
      bump(applied, result.action);
      resultRows.push({ ...row, action: result.action });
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

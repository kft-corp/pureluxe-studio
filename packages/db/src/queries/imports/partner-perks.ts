/**
 * Atlas Partner_Perks tab — dry-run plan + upsert by (entity, perk_key, label).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  PARTNER_PERKS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbPartnerPerkKey } from "../../schema";
import { findKbEntityByExternalKey } from "../kb/entities";
import {
  findKbHotelConsortiaByClubKey,
  findPartnerPerkMatch,
  hasPartnerPerkOtherLabel,
  upsertKbHotelPartnerPerk,
} from "../kb/hotel-extras";
import { cellBool, cellText, normalizeExternalKey } from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const PERKS_TAB = "Partner_Perks";
const REQUIRED_HEADERS = ["external_key", "perk_key", "label"] as const;

const PERK_KEYS: readonly KbPartnerPerkKey[] = [
  "breakfast",
  "upgrade",
  "resort_credit",
  "early_check_in",
  "late_checkout",
  "other",
];

export type PartnerPerksParsedRow = {
  sheet_row: number;
  external_key: string;
  perk_key: KbPartnerPerkKey;
  label: string;
  club_key: string | null;
  notes: string | null;
  active: boolean;
  present: { notes: boolean; active: boolean };
};

export type PartnerPerksImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  entity_id: string | null;
  consortia_id: string | null;
  message: string | null;
  parsed: PartnerPerksParsedRow | null;
};

export type PartnerPerksImportPlan = {
  tab_name: "Partner_Perks";
  counts: ImportPlanCounts;
  rows: PartnerPerksImportPlanRow[];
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
    sheet: PERKS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): PartnerPerksImportPlan {
  return {
    tab_name: "Partner_Perks",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parsePerkRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): PartnerPerksParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const perkText = cellText(values.perk_key)?.toLowerCase() ?? null;
  const label = cellText(values.label);

  if (!external_key && !perkText && !label) {
    return null;
  }

  const fail = (code: string, message: string) => {
    issues.push(issue(sheetRow, code, message, "error", external_key));
    return null;
  };

  if (!external_key || !perkText || !label) {
    return fail("partner_perks_row_required", messages.error.partnerPerksRowRequiredMissing);
  }

  if (!PERK_KEYS.includes(perkText as KbPartnerPerkKey)) {
    return fail("invalid_perk_key", messages.error.invalidPerkKey);
  }

  const active = cellBool(values.active);
  if (!active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  const notes = cellText(values.notes);

  return {
    sheet_row: sheetRow,
    external_key,
    perk_key: perkText as KbPartnerPerkKey,
    label,
    club_key: normalizeExternalKey(values.club_key),
    notes,
    active: active.value ?? true,
    present: { notes: notes != null, active: active.value != null },
  };
}

/** club_key pairs defined on this workbook's Consortia tab (not yet applied in dry-run). */
function workbookClubKeys(workbook: ParsedWorkbook): Set<string> {
  const keys = new Set<string>();
  const sheet = findWorkbookSheet(workbook, "Consortia");
  for (const row of sheet?.rows ?? []) {
    const hotel = normalizeExternalKey(row.values.external_key);
    const club = normalizeExternalKey(row.values.club_key);
    if (hotel && club) keys.add(`${hotel}|${club}`);
  }
  return keys;
}

/** Plan Partner_Perks tab; skip quietly when sheet missing/empty. */
export async function planPartnerPerksImport(
  workbook: ParsedWorkbook,
  opts?: { pendingHotelKeys?: ReadonlySet<string> },
): Promise<PartnerPerksImportPlan> {
  const sheet = findWorkbookSheet(workbook, PERKS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.partnerPerksHeadersMissing,
      code: "import.partner_perks_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: PartnerPerksImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const sheetClubs = workbookClubKeys(workbook);

  const pushRow = (row: PartnerPerksImportPlanRow): void => {
    bump(counts, row.action);
    rows.push(row);
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parsePerkRow(row.sheet_row, row.values, issues);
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
        consortia_id: null,
        message: newErrors[0]?.message ?? null,
        parsed: null,
      });
      continue;
    }

    const dupKey = `${parsed.external_key}|${parsed.perk_key}|${parsed.label.toLowerCase()}`;
    if (seen.has(dupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_partner_perk",
          messages.error.duplicatePartnerPerk,
          "error",
          parsed.external_key,
        ),
      );
      pushRow({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        label: parsed.label,
        entity_id: null,
        consortia_id: null,
        message: messages.error.duplicatePartnerPerk,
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
          label: parsed.label,
          entity_id: null,
          consortia_id: null,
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
        label: parsed.label,
        entity_id: null,
        consortia_id: null,
        message: messages.error.parentHotelMissing,
        parsed: null,
      });
      continue;
    }

    let consortia_id: string | null = null;
    if (parsed.club_key) {
      const club = await findKbHotelConsortiaByClubKey(
        parent.id,
        parsed.club_key,
      );
      consortia_id = club?.id ?? null;
      if (
        !club &&
        !sheetClubs.has(`${parsed.external_key}|${parsed.club_key}`)
      ) {
        issues.push(
          issue(
            row.sheet_row,
            "partner_perk_club_unmatched",
            messages.warn.partnerPerkClubUnmatched,
            "warn",
            parsed.external_key,
          ),
        );
      }
    }

    const existing = await findPartnerPerkMatch(
      parent.id,
      parsed.perk_key,
      parsed.label,
    );
    if (
      !existing &&
      (await hasPartnerPerkOtherLabel(
        parent.id,
        parsed.perk_key,
        parsed.label,
      ))
    ) {
      issues.push(
        issue(
          row.sheet_row,
          "partner_perk_label_orphan",
          messages.warn.partnerPerkLabelOrphan,
          "warn",
          parsed.external_key,
        ),
      );
    }
    pushRow({
      sheet_row: row.sheet_row,
      action: existing ? "update" : "create",
      external_key: parsed.external_key,
      label: parsed.label,
      entity_id: parent.id,
      consortia_id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > PARTNER_PERKS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    PARTNER_PERKS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Partner_Perks",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

/** Apply Partner_Perks plan rows (Hotels + Consortia must already be applied). */
export async function applyPartnerPerksImport(
  plan: PartnerPerksImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: PartnerPerksImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: PartnerPerksImportPlanRow[] = [];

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
      await upsertKbHotelPartnerPerk({
        entity_id: row.entity_id,
        perk_key: parsed.perk_key,
        label: parsed.label,
        notes: parsed.present.notes ? parsed.notes : undefined,
        consortia_id: row.consortia_id ?? undefined,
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

/**
 * Rate_Perks tab — dry-run plan + apply (property + optional contract link).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  RATES_PERKS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import {
  findContractByExternalKey,
  findContractedRateByRoomCategory,
  findRatePerkMatch,
  hasRatePerkOtherLabel,
  insertRatePerk,
  updateRatePerk,
} from "../rates/contract-writes";
import { findPropertyByExternalKey } from "../rates/properties";
import type { PropertyRatePerkKey } from "../../schema";
import {
  cellBool,
  cellText,
  normalizeExternalKey,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";

const PERKS_TAB = "Rate_Perks";
const REQUIRED_HEADERS = [
  "property_external_key",
  "perk_key",
  "label",
] as const;

const PERK_KEYS: readonly PropertyRatePerkKey[] = [
  "breakfast",
  "upgrade",
  "resort_credit",
  "early_check_in",
  "late_checkout",
  "other",
];

export type RatePerksParsedRow = {
  sheet_row: number;
  property_external_key: string;
  contract_external_key: string | null;
  room_category: string | null;
  perk_key: PropertyRatePerkKey;
  label: string;
  applies_to_all_rates: boolean | null;
  active: boolean | null;
};

export type RatePerksImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  property_id: string | null;
  contract_id: string | null;
  contracted_rate_id: string | null;
  perk_id: string | null;
  message: string | null;
  parsed: RatePerksParsedRow | null;
};

export type RatePerksImportPlan = {
  tab_name: "Rate_Perks";
  counts: ImportPlanCounts;
  rows: RatePerksImportPlanRow[];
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

function emptySkippedPlan(): RatePerksImportPlan {
  return {
    tab_name: "Rate_Perks",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parsePerksRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): RatePerksParsedRow | null {
  const property_external_key = normalizeExternalKey(
    values.property_external_key,
  );
  const contract_external_key = normalizeExternalKey(
    values.contract_external_key,
  );
  const perkText = cellText(values.perk_key)?.toLowerCase() ?? null;
  const label = cellText(values.label);
  const key = contract_external_key ?? property_external_key;

  if (!property_external_key && !perkText && !label) return null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", key));
    return null;
  };

  if (!property_external_key || !perkText || !label) {
    return fail("rate_perks_row_required", messages.error.ratePerksRowRequiredMissing);
  }
  if (!PERK_KEYS.includes(perkText as PropertyRatePerkKey)) {
    return fail("invalid_perk_key", messages.error.invalidPerkKey);
  }

  const applies = cellBool(values.applies_to_all_rates);
  const active = cellBool(values.active);
  if (!applies.ok || !active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  return {
    sheet_row: sheetRow,
    property_external_key,
    contract_external_key,
    room_category: cellText(values.room_category),
    perk_key: perkText as PropertyRatePerkKey,
    label,
    applies_to_all_rates: applies.value,
    active: active.value,
  };
}

/** Plan Rate_Perks; skip quietly when sheet missing/empty. */
export async function planRatePerksImport(
  workbook: ParsedWorkbook,
  opts?: {
    pendingContractKeys?: ReadonlySet<string>;
    pendingPropertyKeys?: ReadonlySet<string>;
  },
): Promise<RatePerksImportPlan> {
  const sheet = findWorkbookSheet(workbook, PERKS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.ratePerksHeadersMissing,
      code: "import.rate_perks_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: RatePerksImportPlanRow[] = [];
  const counts = emptyCounts();
  const seenPerkKeys = new Set<string>();
  const propertyByKey = new Map<
    string,
    Awaited<ReturnType<typeof findPropertyByExternalKey>>
  >();
  const contractByKey = new Map<
    string,
    Awaited<ReturnType<typeof findContractByExternalKey>>
  >();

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
      property_id: null,
      contract_id: null,
      contracted_rate_id: null,
      perk_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parsePerksRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        failRow(
          row.sheet_row,
          normalizeExternalKey(row.values.property_external_key),
          cellText(row.values.label),
          newErrors[0]?.message ?? messages.error.ratePerksRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          property_id: null,
          contract_id: null,
          contracted_rate_id: null,
          perk_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const externalKey =
      parsed.contract_external_key ?? parsed.property_external_key;

    const perkDupKey = [
      parsed.property_external_key,
      parsed.perk_key,
      parsed.label.trim().toLowerCase(),
      parsed.contract_external_key ?? "",
      parsed.room_category?.trim().toLowerCase() ?? "",
    ].join("\u0000");
    if (seenPerkKeys.has(perkDupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_rate_perk",
          messages.error.duplicateRatePerk,
          "error",
          externalKey,
        ),
      );
      failRow(
        row.sheet_row,
        externalKey,
        parsed.label,
        messages.error.duplicateRatePerk,
      );
      continue;
    }
    seenPerkKeys.add(perkDupKey);

    if (!propertyByKey.has(parsed.property_external_key)) {
      propertyByKey.set(
        parsed.property_external_key,
        await findPropertyByExternalKey(parsed.property_external_key),
      );
    }
    const property = propertyByKey.get(parsed.property_external_key) ?? null;
    if (!property) {
      if (opts?.pendingPropertyKeys?.has(parsed.property_external_key)) {
        if (
          parsed.contract_external_key &&
          !opts.pendingContractKeys?.has(parsed.contract_external_key)
        ) {
          const existingContract = await findContractByExternalKey(
            parsed.contract_external_key,
          );
          if (!existingContract) {
            issues.push(
              issue(
                row.sheet_row,
                "parent_contract_missing",
                messages.error.parentContractMissing,
                "error",
                externalKey,
              ),
            );
            failRow(
              row.sheet_row,
              externalKey,
              parsed.label,
              messages.error.parentContractMissing,
            );
            continue;
          }
        }
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: externalKey,
          label: parsed.label,
          property_id: null,
          contract_id: null,
          contracted_rate_id: null,
          perk_id: null,
          message: null,
          parsed,
        });
        continue;
      }

      issues.push(
        issue(
          row.sheet_row,
          "parent_property_missing",
          messages.error.parentPropertyMissing,
          "error",
          externalKey,
        ),
      );
      failRow(
        row.sheet_row,
        externalKey,
        parsed.label,
        messages.error.parentPropertyMissing,
      );
      continue;
    }

    let contractId: string | null = null;
    if (parsed.contract_external_key) {
      if (!contractByKey.has(parsed.contract_external_key)) {
        contractByKey.set(
          parsed.contract_external_key,
          await findContractByExternalKey(parsed.contract_external_key),
        );
      }
      const contract = contractByKey.get(parsed.contract_external_key) ?? null;
      if (!contract) {
        if (opts?.pendingContractKeys?.has(parsed.contract_external_key)) {
          bump(counts, "create");
          rows.push({
            sheet_row: row.sheet_row,
            action: "create",
            external_key: externalKey,
            label: parsed.label,
            property_id: property.id,
            contract_id: null,
            contracted_rate_id: null,
            perk_id: null,
            message: null,
            parsed,
          });
          continue;
        }
        issues.push(
          issue(
            row.sheet_row,
            "parent_contract_missing",
            messages.error.parentContractMissing,
            "error",
            externalKey,
          ),
        );
        failRow(
          row.sheet_row,
          externalKey,
          parsed.label,
          messages.error.parentContractMissing,
        );
        continue;
      }
      if (contract.property_id !== property.id) {
        issues.push(
          issue(
            row.sheet_row,
            "parent_contract_missing",
            messages.error.parentContractMissing,
            "error",
            externalKey,
          ),
        );
        failRow(
          row.sheet_row,
          externalKey,
          parsed.label,
          messages.error.parentContractMissing,
        );
        continue;
      }
      contractId = contract.id;
    }

    let contractedRateId: string | null = null;
    if (parsed.room_category) {
      const rate = await findContractedRateByRoomCategory({
        property_id: property.id,
        contract_id: contractId,
        room_category: parsed.room_category,
      });
      contractedRateId = rate?.id ?? null;
      if (!rate) {
        issues.push(
          issue(
            row.sheet_row,
            "rates_perk_room_unmatched",
            messages.warn.ratesPerkRoomUnmatched,
            "warn",
            externalKey,
          ),
        );
      }
    }

    const existing = await findRatePerkMatch({
      property_id: property.id,
      perk_key: parsed.perk_key,
      label: parsed.label,
      contract_id: contractId,
      contracted_rate_id: contractedRateId,
    });

    if (
      !existing &&
      (await hasRatePerkOtherLabel(
        property.id,
        parsed.perk_key,
        parsed.label,
      ))
    ) {
      issues.push(
        issue(
          row.sheet_row,
          "rate_perk_label_orphan",
          messages.warn.ratePerkLabelOrphan,
          "warn",
          externalKey,
        ),
      );
    }

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: externalKey,
      label: parsed.label,
      property_id: property.id,
      contract_id: contractId,
      contracted_rate_id: contractedRateId,
      perk_id: existing?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > RATES_PERKS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    RATES_PERKS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Rate_Perks",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOnePerk(
  row: RatePerksImportPlanRow,
  parsed: RatePerksParsedRow,
  propertyId: string,
): Promise<{ perk_id: string; action: "create" | "update" }> {
  // Room-linked perk: not "all rates" unless Excel explicitly says true.
  const appliesToAll =
    parsed.applies_to_all_rates ?? (row.contracted_rate_id ? false : undefined);

  if (row.perk_id) {
    const updated = await updateRatePerk({
      id: row.perk_id,
      ...(row.contracted_rate_id
        ? { contracted_rate_id: row.contracted_rate_id }
        : {}),
      ...(appliesToAll != null ? { applies_to_all_rates: appliesToAll } : {}),
      ...(parsed.active != null ? { active: parsed.active } : {}),
    });
    return { perk_id: updated?.id ?? row.perk_id, action: "update" };
  }

  const created = await insertRatePerk({
    property_id: propertyId,
    contract_id: row.contract_id,
    contracted_rate_id: row.contracted_rate_id,
    perk_key: parsed.perk_key,
    label: parsed.label,
    applies_to_all_rates: appliesToAll,
    active: parsed.active ?? undefined,
  });
  return { perk_id: created.id, action: "create" };
}

/** Apply Rate_Perks plan rows (Contracts must already be applied). */
export async function applyRatePerksImport(
  plan: RatePerksImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: RatePerksImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: RatePerksImportPlanRow[] = [];

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed || !row.property_id) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const result = await applyOnePerk(row, row.parsed, row.property_id);
      bump(applied, result.action);
      resultRows.push({
        ...row,
        action: result.action,
        perk_id: result.perk_id,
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

/**
 * Extras_And_Terms tab — row_kind addon | offer | rule | benefit.
 * addon/offer → rows; rule/benefit → merge policies by category and benefits by type.
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  RATES_EXTRAS_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import {
  findContractByExternalKey,
  findContractById,
  findContractOfferMatch,
  findRateAddonMatch,
  hasContractOfferOtherName,
  hasRateAddonOtherName,
  insertContractOffer,
  insertRateAddon,
  updateContractOffer,
  updatePropertyContract,
  updateRateAddon,
  type InsertContractOfferInput,
  type InsertRateAddonInput,
} from "../rates/contract-writes";
import { findPropertyByExternalKey } from "../rates/properties";
import type {
  PropertyContractBenefit,
  PropertyContractOfferType,
  PropertyContractPolicies,
  PropertyRateAddonType,
  PropertyRateAddonUnit,
} from "../../schema";
import {
  cellBool,
  cellDateIso,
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

const EXTRAS_TAB = "Extras_And_Terms";
const REQUIRED_HEADERS = [
  "property_external_key",
  "contract_external_key",
  "row_kind",
] as const;

const ROW_KINDS = ["addon", "offer", "rule", "benefit"] as const;
export type ExtrasRowKind = (typeof ROW_KINDS)[number];

const ADDON_TYPES: readonly PropertyRateAddonType[] = [
  "transfer",
  "green_tax",
  "meal",
  "beverage",
  "festive",
  "extra_adult",
  "extra_child",
  "other",
];
const ADDON_UNITS: readonly PropertyRateAddonUnit[] = [
  "per_person",
  "per_person_per_night",
  "per_night",
  "per_villa_per_night",
  "per_event",
  "per_stay",
];
const OFFER_TYPES: readonly PropertyContractOfferType[] = [
  "percent_off_villa",
  "free_board_upgrade",
  "transfer_discount",
  "family",
  "bundle",
  "other",
];
const RULE_CATEGORIES = [
  "stay",
  "payment",
  "cancellation",
  "transfer",
  "legal",
] as const;
type RuleCategory = (typeof RULE_CATEGORIES)[number];

const POLICIES_SCHEMA_VERSION = 2;

type AddonFields = Omit<InsertRateAddonInput, "property_id" | "contract_id">;
type OfferFields = Omit<InsertContractOfferInput, "property_id" | "contract_id">;

type ExtrasParsedBase = {
  sheet_row: number;
  property_external_key: string;
  contract_external_key: string;
};

export type ExtrasParsedRow = ExtrasParsedBase &
  (
    | { kind: "addon"; addon: AddonFields }
    | { kind: "offer"; offer: OfferFields }
    | {
        kind: "rule";
        category: RuleCategory;
        text: string;
        audience: string;
        cancel_days: number | null;
        charge_pct: number | null;
        active: boolean;
      }
    | {
        kind: "benefit";
        benefit_key: string;
        text: string;
        audience: string;
        /** True only when the sheet sets included. Missing fails closed. */
        included: boolean;
        min_nights: number | null;
        requires: string | null;
        active: boolean;
      }
  );

export type ExtrasImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  row_kind: ExtrasRowKind | null;
  property_id: string | null;
  contract_id: string | null;
  /** addon / offer row id when matched. */
  record_id: string | null;
  message: string | null;
  parsed: ExtrasParsedRow | null;
};

export type ExtrasImportPlan = {
  tab_name: "Extras_And_Terms";
  counts: ImportPlanCounts;
  rows: ExtrasImportPlanRow[];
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
    sheet: EXTRAS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): ExtrasImportPlan {
  return {
    tab_name: "Extras_And_Terms",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

type Problem = { code: string; message: string };

function parseExtrasRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): ExtrasParsedRow | null {
  const property_external_key = normalizeExternalKey(
    values.property_external_key,
  );
  const contract_external_key = normalizeExternalKey(
    values.contract_external_key,
  );
  const kindText = cellText(values.row_kind)?.toLowerCase() ?? null;
  const key = contract_external_key ?? property_external_key;

  if (!property_external_key && !contract_external_key && !kindText) {
    return null;
  }

  const fail = (problem: Problem): null => {
    issues.push(issue(sheetRow, problem.code, problem.message, "error", key));
    return null;
  };

  if (!property_external_key || !contract_external_key || !kindText) {
    return fail({
      code: "extras_row_required",
      message: messages.error.extrasRowRequiredMissing,
    });
  }
  if (!ROW_KINDS.includes(kindText as ExtrasRowKind)) {
    return fail({
      code: "invalid_row_kind",
      message: messages.error.invalidRowKind,
    });
  }
  const kind = kindText as ExtrasRowKind;
  const base: ExtrasParsedBase = {
    sheet_row: sheetRow,
    property_external_key,
    contract_external_key,
  };

  const problems: Problem[] = [];
  const num = (column: string): number | null => {
    const n = cellNumber(values[column]);
    if (!n.ok) {
      problems.push({
        code: "invalid_number",
        message: messages.error.invalidNumber,
      });
      return null;
    }
    return n.value;
  };
  const bool = (column: string): boolean | null => {
    const b = cellBool(values[column]);
    if (!b.ok) {
      problems.push({
        code: "invalid_boolean",
        message: messages.error.invalidBoolean,
      });
      return null;
    }
    return b.value;
  };
  const date = (column: string): string | null => {
    const d = cellDateIso(values[column]);
    if (!d.ok) {
      problems.push({ code: "invalid_date", message: messages.error.invalidDate });
      return null;
    }
    return d.value;
  };
  const missing = (): null =>
    fail({
      code: "extras_kind_fields_missing",
      message: messages.error.extrasKindFieldsMissing,
    });
  const finish = <T>(parsed: T): T | null =>
    problems.length > 0 ? fail(problems[0]!) : parsed;

  const name = cellText(values.name);
  const notes = cellText(values.notes);
  const active = bool("active");

  if (kind === "addon") {
    const addonType = cellText(values.addon_type)?.toLowerCase() ?? null;
    const amount = num("amount");
    if (!addonType || !name || amount == null) {
      return problems.length > 0 ? fail(problems[0]!) : missing();
    }
    if (!ADDON_TYPES.includes(addonType as PropertyRateAddonType)) {
      return fail({
        code: "invalid_addon_type",
        message: messages.error.invalidAddonType,
      });
    }
    const unitText = cellText(values.unit)?.toLowerCase() ?? null;
    if (unitText && !ADDON_UNITS.includes(unitText as PropertyRateAddonUnit)) {
      return fail({
        code: "invalid_addon_unit",
        message: messages.error.invalidAddonUnit,
      });
    }

    const addon: AddonFields = {
      addon_type: addonType as PropertyRateAddonType,
      name,
      amount,
    };
    const currency = cellText(values.currency)?.toUpperCase();
    if (currency) addon.currency = currency;
    if (unitText) addon.unit = unitText as PropertyRateAddonUnit;
    const mandatory = bool("mandatory");
    if (mandatory != null) addon.mandatory = mandatory;
    const ageFrom = num("age_from");
    if (ageFrom != null) addon.age_from = ageFrom;
    const ageTo = num("age_to");
    if (ageTo != null) addon.age_to = ageTo;
    const validFrom = date("valid_from");
    if (validFrom) addon.valid_from = validFrom;
    const validTo = date("valid_to");
    if (validTo) addon.valid_to = validTo;
    if (validFrom && validTo && validFrom > validTo) {
      return fail({
        code: "invalid_date_range",
        message: messages.error.invalidDateRange,
      });
    }
    const boardRequired = cellText(values.board_required);
    if (boardRequired) addon.board_required = boardRequired;
    const rooms = cellStringList(values.applies_to_room_categories);
    if (rooms.length > 0) addon.applies_to_room_categories = rooms;
    if (notes) addon.notes = notes;
    if (active != null) addon.active = active;

    return finish<ExtrasParsedRow>({ ...base, kind: "addon", addon });
  }

  if (kind === "offer") {
    const offerType = cellText(values.offer_type)?.toLowerCase() ?? null;
    if (!offerType || !name) return missing();
    if (!OFFER_TYPES.includes(offerType as PropertyContractOfferType)) {
      return fail({
        code: "invalid_offer_type",
        message: messages.error.invalidOfferType,
      });
    }

    const offer: OfferFields = {
      offer_type: offerType as PropertyContractOfferType,
      name,
    };
    const percentOff = num("percent_off_villa");
    if (percentOff != null) offer.percent_off_villa = percentOff;
    const freeBoard = cellText(values.free_board);
    if (freeBoard) offer.free_board = freeBoard;
    const transferDiscount = num("transfer_discount_percent");
    if (transferDiscount != null) {
      offer.transfer_discount_percent = transferDiscount;
    }
    const validFrom = date("valid_from");
    if (validFrom) offer.valid_from = validFrom;
    const validTo = date("valid_to");
    if (validTo) offer.valid_to = validTo;
    if (validFrom && validTo && validFrom > validTo) {
      return fail({
        code: "invalid_date_range",
        message: messages.error.invalidDateRange,
      });
    }
    const bookBy = date("book_by");
    if (bookBy) offer.book_by = bookBy;
    const bookAheadDays = num("book_ahead_days");
    if (
      bookAheadDays != null &&
      Number.isInteger(bookAheadDays) &&
      bookAheadDays > 0
    ) {
      offer.book_ahead_days = bookAheadDays;
    }
    const minNights = num("min_nights");
    if (minNights != null) offer.min_nights = minNights;
    const blackouts = cellStringList(values.blackout_dates);
    if (blackouts.length > 0) offer.blackout_dates = blackouts;
    const excluded = cellStringList(values.excluded_room_categories);
    if (excluded.length > 0) offer.excluded_room_categories = excluded;
    if (notes) offer.notes = notes;
    if (active != null) offer.active = active;

    return finish<ExtrasParsedRow>({ ...base, kind: "offer", offer });
  }

  const audience = cellText(values.audience)?.toLowerCase() ?? "client";

  if (kind === "rule") {
    const category = cellText(values.category)?.toLowerCase() ?? null;
    const text = cellText(values.text);
    if (!category || !text) return missing();
    if (!RULE_CATEGORIES.includes(category as RuleCategory)) {
      return fail({
        code: "invalid_rule_category",
        message: messages.error.invalidRuleCategory,
      });
    }
    const cancelDays = num("cancel_days");
    const chargePct = num("charge_pct");
    return finish<ExtrasParsedRow>({
      ...base,
      kind: "rule",
      category: category as RuleCategory,
      text,
      audience,
      cancel_days: cancelDays,
      charge_pct: chargePct,
      active: active ?? true,
    });
  }

  const text = cellText(values.benefit_text) ?? cellText(values.text);
  if (!text) return missing();
  const included = bool("included");
  if (included == null && cellText(values.included) == null) {
    issues.push(
      issue(
        sheetRow,
        "benefit_included_blank",
        messages.warn.benefitIncludedBlank,
        "warn",
        key,
      ),
    );
  }
  const minNights = num("min_nights");
  const requires = cellText(values.requires);
  return finish<ExtrasParsedRow>({
    ...base,
    kind: "benefit",
    benefit_key: cellText(values.benefit_key)?.toLowerCase() ?? "other",
    text,
    audience,
    included: included === true,
    min_nights: minNights != null && minNights > 0 ? minNights : null,
    requires,
    active: active ?? true,
  });
}

function rowLabel(parsed: ExtrasParsedRow): string {
  switch (parsed.kind) {
    case "addon":
      return parsed.addon.name;
    case "offer":
      return parsed.offer.name;
    case "rule":
      return `${parsed.category}: ${parsed.text.slice(0, 60)}`;
    case "benefit":
      return parsed.text.slice(0, 60);
  }
}

/** Plan Extras_And_Terms; skip quietly when sheet missing/empty. */
export async function planExtrasImport(
  workbook: ParsedWorkbook,
  opts?: {
    pendingContractKeys?: ReadonlySet<string>;
    pendingPropertyKeys?: ReadonlySet<string>;
    pendingContractPropertyByKey?: ReadonlyMap<string, string>;
  },
): Promise<ExtrasImportPlan> {
  const sheet = findWorkbookSheet(workbook, EXTRAS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.extrasHeadersMissing,
      code: "import.extras_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: ExtrasImportPlanRow[] = [];
  const counts = emptyCounts();
  const termsWarned = new Set<string>();
  const seenAddonKeys = new Set<string>();
  const seenOfferKeys = new Set<string>();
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
    row_kind: ExtrasRowKind | null,
    message: string,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      label,
      row_kind,
      property_id: null,
      contract_id: null,
      record_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseExtrasRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const kindText = cellText(row.values.row_kind)?.toLowerCase();
        failRow(
          row.sheet_row,
          normalizeExternalKey(row.values.contract_external_key),
          cellText(row.values.name),
          ROW_KINDS.find((k) => k === kindText) ?? null,
          newErrors[0]?.message ?? messages.error.extrasRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          row_kind: null,
          property_id: null,
          contract_id: null,
          record_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const label = rowLabel(parsed);

    if (parsed.kind === "addon") {
      const dupKey = [
        parsed.contract_external_key,
        parsed.addon.addon_type,
        parsed.addon.name.trim().toLowerCase(),
        parsed.addon.valid_from ?? "",
      ].join("\u0000");
      if (seenAddonKeys.has(dupKey)) {
        issues.push(
          issue(
            row.sheet_row,
            "duplicate_extras_addon",
            messages.error.duplicateExtrasAddon,
            "error",
            parsed.contract_external_key,
          ),
        );
        failRow(
          row.sheet_row,
          parsed.contract_external_key,
          label,
          parsed.kind,
          messages.error.duplicateExtrasAddon,
        );
        continue;
      }
      seenAddonKeys.add(dupKey);
    } else if (parsed.kind === "offer") {
      const dupKey = [
        parsed.contract_external_key,
        parsed.offer.offer_type,
        parsed.offer.name.trim().toLowerCase(),
        parsed.offer.valid_from ?? "",
      ].join("\u0000");
      if (seenOfferKeys.has(dupKey)) {
        issues.push(
          issue(
            row.sheet_row,
            "duplicate_extras_offer",
            messages.error.duplicateExtrasOffer,
            "error",
            parsed.contract_external_key,
          ),
        );
        failRow(
          row.sheet_row,
          parsed.contract_external_key,
          label,
          parsed.kind,
          messages.error.duplicateExtrasOffer,
        );
        continue;
      }
      seenOfferKeys.add(dupKey);
    }

    if (!contractByKey.has(parsed.contract_external_key)) {
      contractByKey.set(
        parsed.contract_external_key,
        await findContractByExternalKey(parsed.contract_external_key),
      );
    }
    const contract = contractByKey.get(parsed.contract_external_key) ?? null;
    if (!contract) {
      const pendingContract = opts?.pendingContractKeys?.has(
        parsed.contract_external_key,
      );
      if (pendingContract) {
        const mappedProperty =
          opts?.pendingContractPropertyByKey?.get(
            parsed.contract_external_key,
          ) ?? null;
        if (
          mappedProperty &&
          mappedProperty !== parsed.property_external_key
        ) {
          issues.push(
            issue(
              row.sheet_row,
              "parent_property_missing",
              messages.error.parentPropertyMissing,
              "error",
              parsed.contract_external_key,
            ),
          );
          failRow(
            row.sheet_row,
            parsed.contract_external_key,
            label,
            parsed.kind,
            messages.error.parentPropertyMissing,
          );
          continue;
        }
        if (!propertyByKey.has(parsed.property_external_key)) {
          propertyByKey.set(
            parsed.property_external_key,
            await findPropertyByExternalKey(parsed.property_external_key),
          );
        }
        const pendingProperty =
          opts?.pendingPropertyKeys?.has(parsed.property_external_key) ||
          propertyByKey.get(parsed.property_external_key) != null;
        if (!pendingProperty) {
          issues.push(
            issue(
              row.sheet_row,
              "parent_property_missing",
              messages.error.parentPropertyMissing,
              "error",
              parsed.contract_external_key,
            ),
          );
          failRow(
            row.sheet_row,
            parsed.contract_external_key,
            label,
            parsed.kind,
            messages.error.parentPropertyMissing,
          );
          continue;
        }
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.contract_external_key,
          label,
          row_kind: parsed.kind,
          property_id: null,
          contract_id: null,
          record_id: null,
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
          parsed.contract_external_key,
        ),
      );
      failRow(
        row.sheet_row,
        parsed.contract_external_key,
        label,
        parsed.kind,
        messages.error.parentContractMissing,
      );
      continue;
    }

    if (!propertyByKey.has(parsed.property_external_key)) {
      propertyByKey.set(
        parsed.property_external_key,
        await findPropertyByExternalKey(parsed.property_external_key),
      );
    }
    const property = propertyByKey.get(parsed.property_external_key) ?? null;
    if (!property || property.id !== contract.property_id) {
      issues.push(
        issue(
          row.sheet_row,
          "parent_property_missing",
          messages.error.parentPropertyMissing,
          "error",
          parsed.contract_external_key,
        ),
      );
      failRow(
        row.sheet_row,
        parsed.contract_external_key,
        label,
        parsed.kind,
        messages.error.parentPropertyMissing,
      );
      continue;
    }

    let record_id: string | null = null;
    let action: ImportRowAction = "update";

    if (parsed.kind === "addon") {
      const existing = await findRateAddonMatch({
        contract_id: contract.id,
        name: parsed.addon.name,
        addon_type: parsed.addon.addon_type,
        valid_from: parsed.addon.valid_from ?? null,
      });
      record_id = existing?.id ?? null;
      action = existing ? "update" : "create";
      if (
        !existing &&
        (await hasRateAddonOtherName(
          contract.id,
          parsed.addon.addon_type,
          parsed.addon.name,
        ))
      ) {
        issues.push(
          issue(
            row.sheet_row,
            "rate_addon_rename_orphan",
            messages.warn.rateAddonRenameOrphan,
            "warn",
            parsed.contract_external_key,
          ),
        );
      }
    } else if (parsed.kind === "offer") {
      const existing = await findContractOfferMatch({
        contract_id: contract.id,
        name: parsed.offer.name,
        offer_type: parsed.offer.offer_type,
        valid_from: parsed.offer.valid_from ?? null,
      });
      record_id = existing?.id ?? null;
      action = existing ? "update" : "create";
      if (
        !existing &&
        (await hasContractOfferOtherName(
          contract.id,
          parsed.offer.offer_type,
          parsed.offer.name,
        ))
      ) {
        issues.push(
          issue(
            row.sheet_row,
            "rate_offer_rename_orphan",
            messages.warn.rateOfferRenameOrphan,
            "warn",
            parsed.contract_external_key,
          ),
        );
      }
    } else if (!termsWarned.has(contract.id)) {
      termsWarned.add(contract.id);
      issues.push(
        issue(
          row.sheet_row,
          "extras_terms_replace",
          messages.warn.extrasTermsReplace,
          "warn",
          parsed.contract_external_key,
        ),
      );
    }

    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.contract_external_key,
      label,
      row_kind: parsed.kind,
      property_id: property.id,
      contract_id: contract.id,
      record_id,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > RATES_EXTRAS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    RATES_EXTRAS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Extras_And_Terms",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyAddonOrOffer(
  row: ExtrasImportPlanRow,
  parsed: ExtrasParsedRow,
  propertyId: string,
  contractId: string,
): Promise<{ record_id: string; action: "create" | "update" } | null> {
  if (parsed.kind === "addon") {
    if (row.record_id) {
      const updated = await updateRateAddon({
        id: row.record_id,
        ...parsed.addon,
      });
      return { record_id: updated?.id ?? row.record_id, action: "update" };
    }
    const created = await insertRateAddon({
      property_id: propertyId,
      contract_id: contractId,
      ...parsed.addon,
    });
    return { record_id: created.id, action: "create" };
  }

  if (parsed.kind === "offer") {
    if (row.record_id) {
      const updated = await updateContractOffer({
        id: row.record_id,
        ...parsed.offer,
      });
      return { record_id: updated?.id ?? row.record_id, action: "update" };
    }
    const created = await insertContractOffer({
      property_id: propertyId,
      contract_id: contractId,
      ...parsed.offer,
    });
    return { record_id: created.id, action: "create" };
  }

  return null;
}

type TermsGroup = {
  indexes: number[];
  policies: Record<string, unknown[]>;
  /** Categories present in the sheet (even if all rows inactive → clear that category). */
  ruleCategories: Set<string>;
  benefits: PropertyContractBenefit[];
  benefitTypes: Set<string>;
  hasRules: boolean;
  hasBenefits: boolean;
};

/** Apply Extras plan rows (Contracts must already be applied). */
export async function applyExtrasImport(
  plan: ExtrasImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: ExtrasImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: ExtrasImportPlanRow[] = [...plan.rows];
  const terms = new Map<string, TermsGroup>();

  const failAt = (index: number, cause: unknown): void => {
    const row = resultRows[index]!;
    const message =
      cause instanceof AppError ? cause.userMessage : messages.error.applyFailed;
    issues.push(
      issue(row.sheet_row, "apply_failed", message, "error", row.external_key),
    );
    resultRows[index] = { ...row, action: "fail", message };
  };

  for (let i = 0; i < plan.rows.length; i += 1) {
    const row = plan.rows[i]!;
    if (row.action === "skip" || row.action === "fail") continue;
    if (!row.parsed || !row.property_id || !row.contract_id) {
      resultRows[i] = { ...row, action: "fail" };
      continue;
    }

    const parsed = row.parsed;
    if (parsed.kind === "rule" || parsed.kind === "benefit") {
      let group = terms.get(row.contract_id);
      if (!group) {
        group = {
          indexes: [],
          policies: {},
          ruleCategories: new Set(),
          benefits: [],
          benefitTypes: new Set(),
          hasRules: false,
          hasBenefits: false,
        };
        terms.set(row.contract_id, group);
      }
      group.indexes.push(i);
      if (parsed.kind === "rule") {
        group.hasRules = true;
        group.ruleCategories.add(parsed.category);
        if (parsed.active) {
          const list = (group.policies[parsed.category] ??= []);
          list.push({
            text: parsed.text,
            audience: parsed.audience,
            ...(parsed.cancel_days != null
              ? { cancel_days: parsed.cancel_days }
              : {}),
            ...(parsed.charge_pct != null
              ? { charge_pct: parsed.charge_pct }
              : {}),
          });
        }
      } else {
        group.hasBenefits = true;
        group.benefitTypes.add(parsed.benefit_key.trim().toLowerCase());
        if (parsed.active) {
          const benefit: PropertyContractBenefit = {
            type: parsed.benefit_key,
            items: [parsed.text],
            audience: parsed.audience,
            included: parsed.included,
          };
          if (parsed.min_nights != null) benefit.min_nights = parsed.min_nights;
          if (parsed.requires) benefit.requires = parsed.requires;
          group.benefits.push(benefit);
        }
      }
      continue;
    }

    try {
      const result = await applyAddonOrOffer(
        row,
        parsed,
        row.property_id,
        row.contract_id,
      );
      if (result) {
        resultRows[i] = {
          ...row,
          action: result.action,
          record_id: result.record_id,
        };
      }
    } catch (cause) {
      failAt(i, cause);
    }
  }

  // Merge-by-category / by-type: only sheet categories/types overwrite; others keep.
  for (const [contractId, group] of terms) {
    try {
      const existing = await findContractById(contractId);
      const existingPolicies =
        (existing?.policies as PropertyContractPolicies | null) ?? {};
      const policies: PropertyContractPolicies = {
        ...existingPolicies,
        schema_version: POLICIES_SCHEMA_VERSION,
      };
      for (const category of group.ruleCategories) {
        policies[category] = group.policies[category] ?? [];
      }

      let benefits: PropertyContractBenefit[] | undefined;
      if (group.hasBenefits) {
        const kept = (
          (existing?.benefits as PropertyContractBenefit[]) ?? []
        ).filter((b) => {
          const type =
            typeof b.type === "string" ? b.type.trim().toLowerCase() : "";
          return !type || !group.benefitTypes.has(type);
        });
        benefits = [...kept, ...group.benefits];
      }

      await updatePropertyContract({
        id: contractId,
        ...(group.hasRules ? { policies } : {}),
        ...(benefits ? { benefits } : {}),
      });
    } catch (cause) {
      for (const index of group.indexes) failAt(index, cause);
    }
  }

  const counts = emptyCounts();
  for (const row of resultRows) bump(counts, row.action);

  return { counts, issues, rows: resultRows };
}

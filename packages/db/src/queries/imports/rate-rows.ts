/**
 * Rates tab — dry-run plan + apply (contracted rates under an existing contract).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  RATES_FORBIDDEN_CONTRACT_JOIN_COLUMNS,
  RATES_FORBIDDEN_ROOM_KEY_COLUMNS,
  RATES_RATES_IMPORT_SOFT_LIMIT,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import { findKbEntityByExternalKey } from "../kb/entities";
import { findKbHotelRoomCategoryByName } from "../kb/rooms";
import {
  findContractByExternalKey,
  findContractedRateMatch,
  insertContractedRate,
  updateContractedRate,
  type InsertContractedRateInput,
} from "../rates/contract-writes";
import { findPropertyByExternalKey } from "../rates/properties";
import type {
  PropertyContractedRate,
  PropertyRateBasis,
  PropertyRateSeasonCode,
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

const RATES_TAB = "Rates";
const REQUIRED_HEADERS = [
  "property_external_key",
  "contract_external_key",
  "room_category",
  "season_code",
  "valid_from",
  "valid_to",
  "cost_amount",
] as const;

const SEASON_CODES: readonly PropertyRateSeasonCode[] = [
  "peak",
  "high",
  "low",
  "shoulder",
  "other",
];
const RATE_BASES: readonly PropertyRateBasis[] = ["nightly", "package"];
const COST_UNITS: readonly PropertyContractedRate["cost_unit"][] = [
  "per_night",
  "per_stay",
  "per_person",
  "package",
];

const NUMBER_COLUMNS = [
  "package_nights",
  "base_adults",
  "base_children",
  "max_adults",
  "max_children",
  "max_occupancy",
  "min_nights",
] as const;

const BOOL_COLUMNS = [
  "includes_breakfast",
  "includes_lunch",
  "includes_dinner",
  "includes_transfer",
  "includes_green_tax",
  "active",
] as const;

type RateOptionalFields = Partial<
  Omit<
    InsertContractedRateInput,
    | "property_id"
    | "contract_id"
    | "room_category"
    | "room_category_external_key"
    | "season_code"
    | "valid_from"
    | "valid_to"
    | "cost_amount"
    | "rate_basis"
    | "cost_unit"
    | "sort_order"
  >
>;

export type RateRowsParsedRow = {
  sheet_row: number;
  property_external_key: string;
  contract_external_key: string;
  room_category: string;
  season_code: PropertyRateSeasonCode;
  valid_from: string;
  valid_to: string;
  rate_basis: PropertyRateBasis;
  cost_unit: PropertyContractedRate["cost_unit"];
  cost_amount: number;
  sort_order: number;
  /** Present-only optional columns (apply: insert + update). */
  fields: RateOptionalFields;
};

export type RateRowsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  property_id: string | null;
  contract_id: string | null;
  rate_id: string | null;
  room_category_external_key: string | null;
  message: string | null;
  parsed: RateRowsParsedRow | null;
};

export type RateRowsImportPlan = {
  tab_name: "Rates";
  counts: ImportPlanCounts;
  rows: RateRowsImportPlanRow[];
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
    sheet: RATES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): RateRowsImportPlan {
  return {
    tab_name: "Rates",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseRatesRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
  sortOrder: number,
): RateRowsParsedRow | null {
  const property_external_key = normalizeExternalKey(
    values.property_external_key,
  );
  const contract_external_key = normalizeExternalKey(
    values.contract_external_key,
  );
  const room_category = cellText(values.room_category);
  const seasonText = cellText(values.season_code)?.toLowerCase() ?? null;
  const validFrom = cellDateIso(values.valid_from);
  const validTo = cellDateIso(values.valid_to);
  const cost = cellNumber(values.cost_amount);
  const key = contract_external_key ?? property_external_key;

  const anyRequired =
    property_external_key ||
    contract_external_key ||
    room_category ||
    seasonText ||
    cellText(values.valid_from) ||
    cellText(values.valid_to) ||
    cellText(values.cost_amount);
  if (!anyRequired) return null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", key));
    return null;
  };

  if (!validFrom.ok || !validTo.ok) {
    return fail("invalid_date", messages.error.invalidDate);
  }
  if (!cost.ok) {
    return fail("invalid_number", messages.error.invalidNumber);
  }
  if (
    !property_external_key ||
    !contract_external_key ||
    !room_category ||
    !seasonText ||
    !validFrom.value ||
    !validTo.value ||
    cost.value == null
  ) {
    return fail("rates_row_required", messages.error.ratesRowRequiredMissing);
  }
  if (validFrom.value > validTo.value) {
    return fail("invalid_date_range", messages.error.invalidDateRange);
  }
  if (!SEASON_CODES.includes(seasonText as PropertyRateSeasonCode)) {
    return fail("invalid_season_code", messages.error.invalidSeasonCode);
  }

  for (const column of [
    ...RATES_FORBIDDEN_CONTRACT_JOIN_COLUMNS,
    ...RATES_FORBIDDEN_ROOM_KEY_COLUMNS,
  ]) {
    if (cellText(values[column]) != null) {
      issues.push(
        issue(
          sheetRow,
          "rates_forbidden_join_ignored",
          messages.warn.ratesForbiddenJoinIgnored,
          "warn",
          key,
        ),
      );
      break;
    }
  }

  const fields: RateOptionalFields = {};

  for (const column of NUMBER_COLUMNS) {
    const n = cellNumber(values[column]);
    if (!n.ok) return fail("invalid_number", messages.error.invalidNumber);
    if (n.value != null) fields[column] = n.value;
  }
  for (const column of BOOL_COLUMNS) {
    const b = cellBool(values[column]);
    if (!b.ok) return fail("invalid_boolean", messages.error.invalidBoolean);
    if (b.value != null) fields[column] = b.value;
  }

  const board = cellText(values.board);
  if (board) fields.board = board;
  const notes = cellText(values.notes);
  if (notes) fields.notes = notes;
  const inclusions = cellStringList(values.inclusions);
  if (inclusions.length > 0) fields.inclusions = inclusions;
  const currency = cellText(values.currency)?.toUpperCase();
  if (currency) fields.currency = currency;

  const basisText = cellText(values.rate_basis)?.toLowerCase() ?? null;
  if (basisText && !RATE_BASES.includes(basisText as PropertyRateBasis)) {
    return fail("invalid_rate_basis", messages.error.invalidRateBasis);
  }
  const rate_basis: PropertyRateBasis =
    (basisText as PropertyRateBasis | null) ??
    (fields.package_nights != null ? "package" : "nightly");
  if (rate_basis === "package" && fields.package_nights == null) {
    return fail("package_nights_required", messages.error.packageNightsRequired);
  }

  const unitText = cellText(values.cost_unit)?.toLowerCase() ?? null;
  if (
    unitText &&
    !COST_UNITS.includes(unitText as PropertyContractedRate["cost_unit"])
  ) {
    return fail("invalid_cost_unit", messages.error.invalidCostUnit);
  }
  const cost_unit: PropertyContractedRate["cost_unit"] =
    (unitText as PropertyContractedRate["cost_unit"] | null) ??
    (rate_basis === "package" ? "per_stay" : "per_night");

  return {
    sheet_row: sheetRow,
    property_external_key,
    contract_external_key,
    room_category,
    season_code: seasonText as PropertyRateSeasonCode,
    valid_from: validFrom.value,
    valid_to: validTo.value,
    rate_basis,
    cost_unit,
    cost_amount: cost.value,
    sort_order: sortOrder,
    fields,
  };
}

/** Plan Rates tab; skip quietly when sheet missing/empty. */
export async function planRateRowsImport(
  workbook: ParsedWorkbook,
  opts?: {
    pendingContractKeys?: ReadonlySet<string>;
    pendingPropertyKeys?: ReadonlySet<string>;
    pendingContractPropertyByKey?: ReadonlyMap<string, string>;
  },
): Promise<RateRowsImportPlan> {
  const sheet = findWorkbookSheet(workbook, RATES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.ratesHeadersMissing,
      code: "import.rates_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: RateRowsImportPlanRow[] = [];
  const counts = emptyCounts();
  const sortByContract = new Map<string, number>();
  const propertyByKey = new Map<
    string,
    Awaited<ReturnType<typeof findPropertyByExternalKey>>
  >();
  const contractByKey = new Map<
    string,
    Awaited<ReturnType<typeof findContractByExternalKey>>
  >();
  const entityByKey = new Map<
    string,
    Awaited<ReturnType<typeof findKbEntityByExternalKey>>
  >();
  const roomKeyByLookup = new Map<string, string | null>();
  const seenRateKeys = new Set<string>();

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
      rate_id: null,
      room_category_external_key: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const contractHint =
      normalizeExternalKey(row.values.contract_external_key) ?? "";
    const nextSort = sortByContract.get(contractHint) ?? 0;
    const beforeIssues = issues.length;
    const parsed = parseRatesRow(row.sheet_row, row.values, issues, nextSort);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        failRow(
          row.sheet_row,
          contractHint || null,
          cellText(row.values.room_category),
          newErrors[0]?.message ?? messages.error.ratesRowRequiredMissing,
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
          rate_id: null,
          room_category_external_key: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    sortByContract.set(parsed.contract_external_key, nextSort + 1);

    const rateDupKey = [
      parsed.contract_external_key,
      parsed.room_category.trim().toLowerCase(),
      parsed.season_code ?? "",
      parsed.valid_from,
      parsed.valid_to,
      parsed.rate_basis,
    ].join("\u0000");
    if (seenRateKeys.has(rateDupKey)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_rate_row",
          messages.error.duplicateRateRow,
          "error",
          parsed.contract_external_key,
        ),
      );
      failRow(
        row.sheet_row,
        parsed.contract_external_key,
        parsed.room_category,
        messages.error.duplicateRateRow,
      );
      continue;
    }
    seenRateKeys.add(rateDupKey);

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
            parsed.room_category,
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
            parsed.room_category,
            messages.error.parentPropertyMissing,
          );
          continue;
        }
        bump(counts, "create");
        rows.push({
          sheet_row: row.sheet_row,
          action: "create",
          external_key: parsed.contract_external_key,
          label: parsed.room_category,
          property_id: null,
          contract_id: null,
          rate_id: null,
          room_category_external_key: null,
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
        parsed.room_category,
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
        parsed.room_category,
        messages.error.parentPropertyMissing,
      );
      continue;
    }

    // Soft: exact room_category = Atlas room_name on the linked hotel
    const lookupKey = `${parsed.property_external_key}\u0000${parsed.room_category.toLowerCase()}`;
    if (!roomKeyByLookup.has(lookupKey)) {
      if (!entityByKey.has(parsed.property_external_key)) {
        entityByKey.set(
          parsed.property_external_key,
          await findKbEntityByExternalKey(parsed.property_external_key),
        );
      }
      const entity = entityByKey.get(parsed.property_external_key) ?? null;
      const room =
        entity && entity.entity_type === "hotel"
          ? await findKbHotelRoomCategoryByName({
              entity_id: entity.id,
              name: parsed.room_category,
            })
          : null;
      roomKeyByLookup.set(lookupKey, room?.external_key ?? null);
    }
    const roomKey = roomKeyByLookup.get(lookupKey) ?? null;
    if (!roomKey) {
      issues.push(
        issue(
          row.sheet_row,
          "rates_room_unmatched",
          messages.warn.ratesRoomUnmatched,
          "warn",
          parsed.contract_external_key,
        ),
      );
    }

    const existing = await findContractedRateMatch({
      contract_id: contract.id,
      room_category: parsed.room_category,
      season_code: parsed.season_code,
      valid_from: parsed.valid_from,
      valid_to: parsed.valid_to,
      rate_basis: parsed.rate_basis,
    });

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.contract_external_key,
      label: parsed.room_category,
      property_id: property.id,
      contract_id: contract.id,
      rate_id: existing?.id ?? null,
      room_category_external_key: roomKey,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > RATES_RATES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    RATES_RATES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Rates",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOneRate(
  row: RateRowsImportPlanRow,
  parsed: RateRowsParsedRow,
  propertyId: string,
  contractId: string,
): Promise<{ rate_id: string; action: "create" | "update" }> {
  const core = {
    room_category: parsed.room_category,
    season_code: parsed.season_code,
    rate_basis: parsed.rate_basis,
    valid_from: parsed.valid_from,
    valid_to: parsed.valid_to,
    cost_amount: parsed.cost_amount,
    cost_unit: parsed.cost_unit,
    sort_order: parsed.sort_order,
    ...parsed.fields,
  };

  if (row.rate_id) {
    const updated = await updateContractedRate({
      id: row.rate_id,
      ...core,
      ...(row.room_category_external_key
        ? { room_category_external_key: row.room_category_external_key }
        : {}),
    });
    return { rate_id: updated?.id ?? row.rate_id, action: "update" };
  }

  const created = await insertContractedRate({
    property_id: propertyId,
    contract_id: contractId,
    room_category_external_key: row.room_category_external_key,
    ...core,
  });
  return { rate_id: created.id, action: "create" };
}

/** Apply Rates plan rows (Contracts must already be applied). */
export async function applyRateRowsImport(
  plan: RateRowsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: RateRowsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: RateRowsImportPlanRow[] = [];

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (
      row.action === "fail" ||
      !row.parsed ||
      !row.property_id ||
      !row.contract_id
    ) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const result = await applyOneRate(
        row,
        row.parsed,
        row.property_id,
        row.contract_id,
      );
      bump(applied, result.action);
      resultRows.push({
        ...row,
        action: result.action,
        rate_id: result.rate_id,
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

/**
 * Rates Contracts tab — dry-run plan + apply (thin property + contract upsert).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  RATES_CONTRACTS_IMPORT_SOFT_LIMIT,
  RATES_FORBIDDEN_CONTRACT_JOIN_COLUMNS,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import { findKbEntityByExternalKey, updateKbEntity } from "../kb/entities";
import {
  findContractByExternalKey,
  insertPropertyContract,
  updatePropertyContract,
  type UpdatePropertyContractInput,
} from "../rates/contract-writes";
import {
  findPropertyByExternalKey,
  insertProperty,
  updateProperty,
  type UpdatePropertyInput,
} from "../rates/properties";
import type { PropertyContractType } from "../../schema";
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

const CONTRACTS_TAB = "Contracts";
const REQUIRED_HEADERS = [
  "property_external_key",
  "contract_external_key",
  "contract_name",
  "valid_from",
  "valid_to",
] as const;

const CONTRACT_TYPES: readonly PropertyContractType[] = [
  "wholesale",
  "package",
  "tactical",
];

/** Sheet column → contract column (numbers). */
const CONTRACT_NUMBER_COLUMNS = [
  ["tax_percent", "tax_pct"],
  ["service_charge_percent", "service_charge_pct"],
  ["min_markup_percent", "min_markup_percent"],
  ["commission_percent", "commission_percent"],
] as const;

export type ContractsParsedRow = {
  sheet_row: number;
  property_external_key: string;
  contract_external_key: string;
  contract_name: string;
  valid_from: string;
  valid_to: string;
  /** Present-only contract fields (apply: insert + update). */
  contract: Omit<
    UpdatePropertyContractInput,
    "id" | "name" | "valid_from" | "valid_to"
  >;
  /** Present-only property fields (apply: update after resolve/create). */
  property: Omit<UpdatePropertyInput, "id" | "name">;
  /** Used only when a thin property must be created. */
  currency: string | null;
};

export type ContractsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  label: string | null;
  property_id: string | null;
  contract_id: string | null;
  message: string | null;
  parsed: ContractsParsedRow | null;
};

export type ContractsImportPlan = {
  tab_name: "Contracts";
  counts: ImportPlanCounts;
  rows: ContractsImportPlanRow[];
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
    sheet: CONTRACTS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function emptySkippedPlan(): ContractsImportPlan {
  return {
    tab_name: "Contracts",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseContractsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): ContractsParsedRow | null {
  const property_external_key = normalizeExternalKey(
    values.property_external_key,
  );
  const contract_external_key = normalizeExternalKey(
    values.contract_external_key,
  );
  const contract_name = cellText(values.contract_name);
  const validFrom = cellDateIso(values.valid_from);
  const validTo = cellDateIso(values.valid_to);
  const key = contract_external_key ?? property_external_key;

  const anyRequired =
    property_external_key ||
    contract_external_key ||
    contract_name ||
    cellText(values.valid_from) ||
    cellText(values.valid_to);
  if (!anyRequired) return null;

  if (!validFrom.ok || !validTo.ok) {
    issues.push(
      issue(sheetRow, "invalid_date", messages.error.invalidDate, "error", key),
    );
    return null;
  }

  if (
    !property_external_key ||
    !contract_external_key ||
    !contract_name ||
    !validFrom.value ||
    !validTo.value
  ) {
    issues.push(
      issue(
        sheetRow,
        "contracts_row_required",
        messages.error.contractsRowRequiredMissing,
        "error",
        key,
      ),
    );
    return null;
  }

  if (validFrom.value > validTo.value) {
    issues.push(
      issue(
        sheetRow,
        "invalid_date_range",
        messages.error.invalidDateRange,
        "error",
        key,
      ),
    );
    return null;
  }

  for (const column of RATES_FORBIDDEN_CONTRACT_JOIN_COLUMNS) {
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

  const contract: ContractsParsedRow["contract"] = {};
  const property: ContractsParsedRow["property"] = {};

  const typeText = cellText(values.contract_type)?.toLowerCase() ?? null;
  if (typeText) {
    if (!CONTRACT_TYPES.includes(typeText as PropertyContractType)) {
      issues.push(
        issue(
          sheetRow,
          "invalid_contract_type",
          messages.error.invalidContractType,
          "error",
          key,
        ),
      );
      return null;
    }
    contract.contract_type = typeText as PropertyContractType;
  }

  const currency = cellText(values.currency)?.toUpperCase() ?? null;
  if (currency) contract.currency = currency;

  const markets = cellStringList(values.market_codes).map((c) =>
    c.toUpperCase(),
  );
  if (markets.length > 0) contract.market_codes = markets;

  const bookingCode = cellText(values.booking_code);
  if (bookingCode) contract.booking_code = bookingCode;
  const sourceDoc = cellText(values.source_document_name);
  if (sourceDoc) contract.source_document_name = sourceDoc;

  for (const [column, field] of CONTRACT_NUMBER_COLUMNS) {
    const n = cellNumber(values[column]);
    if (!n.ok) {
      issues.push(
        issue(
          sheetRow,
          "invalid_number",
          messages.error.invalidNumber,
          "error",
          key,
        ),
      );
      return null;
    }
    if (n.value != null) contract[field] = n.value;
  }

  const defaultCommission = cellNumber(values.default_commission);
  if (!defaultCommission.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_number",
        messages.error.invalidNumber,
        "error",
        key,
      ),
    );
    return null;
  }
  if (defaultCommission.value != null) {
    property.default_commission = defaultCommission.value;
  }

  const taxesIncluded = cellBool(values.taxes_included);
  const active = cellBool(values.active);
  const preferred = cellBool(values.preferred_partner);
  if (!taxesIncluded.ok || !active.ok || !preferred.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_boolean",
        messages.error.invalidBoolean,
        "error",
        key,
      ),
    );
    return null;
  }
  if (taxesIncluded.value != null) {
    contract.taxes_included = taxesIncluded.value;
  }
  if (active.value != null) contract.active = active.value;
  if (preferred.value != null) property.preferred_partner = preferred.value;

  const defaultCurrency = cellText(values.default_currency)?.toUpperCase();
  if (defaultCurrency) property.default_currency = defaultCurrency;
  const bookingNotes = cellText(values.booking_notes);
  if (bookingNotes) property.booking_notes = bookingNotes;

  return {
    sheet_row: sheetRow,
    property_external_key,
    contract_external_key,
    contract_name,
    valid_from: validFrom.value,
    valid_to: validTo.value,
    contract,
    property,
    currency,
  };
}

/** Plan Contracts tab; skip quietly when sheet missing/empty. */
export async function planContractsImport(
  workbook: ParsedWorkbook,
): Promise<ContractsImportPlan> {
  const sheet = findWorkbookSheet(workbook, CONTRACTS_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.contractsHeadersMissing,
      code: "import.contracts_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: ContractsImportPlanRow[] = [];
  const counts = emptyCounts();
  const seenContracts = new Set<string>();
  const propertyByKey = new Map<
    string,
    Awaited<ReturnType<typeof findPropertyByExternalKey>>
  >();

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseContractsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        bump(counts, "fail");
        rows.push({
          sheet_row: row.sheet_row,
          action: "fail",
          external_key: normalizeExternalKey(row.values.contract_external_key),
          label: cellText(row.values.contract_name),
          property_id: null,
          contract_id: null,
          message:
            newErrors[0]?.message ?? messages.error.contractsRowRequiredMissing,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          label: null,
          property_id: null,
          contract_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    if (seenContracts.has(parsed.contract_external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_contract_external_key",
          messages.error.duplicateContractExternalKey,
          "error",
          parsed.contract_external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.contract_external_key,
        label: parsed.contract_name,
        property_id: null,
        contract_id: null,
        message: messages.error.duplicateContractExternalKey,
        parsed: null,
      });
      continue;
    }
    seenContracts.add(parsed.contract_external_key);

    if (!propertyByKey.has(parsed.property_external_key)) {
      propertyByKey.set(
        parsed.property_external_key,
        await findPropertyByExternalKey(parsed.property_external_key),
      );
    }
    const property = propertyByKey.get(parsed.property_external_key) ?? null;
    if (!property) {
      issues.push(
        issue(
          row.sheet_row,
          "rates_thin_property_created",
          messages.warn.ratesThinPropertyCreated,
          "warn",
          parsed.property_external_key,
        ),
      );
    }

    const existing = await findContractByExternalKey(
      parsed.contract_external_key,
    );
    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.contract_external_key,
      label: parsed.contract_name,
      property_id: property?.id ?? null,
      contract_id: existing?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > RATES_CONTRACTS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    RATES_CONTRACTS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Contracts",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function applyOneContract(
  parsed: ContractsParsedRow,
): Promise<{
  property_id: string;
  contract_id: string;
  action: "create" | "update";
}> {
  let property = await findPropertyByExternalKey(parsed.property_external_key);
  if (!property) {
    const hotel = await findKbEntityByExternalKey(parsed.property_external_key);
    const thinName =
      hotel?.entity_type === "hotel" && hotel.name?.trim()
        ? hotel.name.trim()
        : parsed.contract_name || parsed.property_external_key;
    property = await insertProperty({
      name: thinName,
      external_key: parsed.property_external_key,
      default_currency: parsed.currency ?? undefined,
    });
  }

  if (Object.keys(parsed.property).length > 0) {
    await updateProperty({ id: property.id, ...parsed.property });
  }

  const existing = await findContractByExternalKey(
    parsed.contract_external_key,
  );
  let contractId: string;
  let action: "create" | "update";

  if (existing) {
    const updated = await updatePropertyContract({
      id: existing.id,
      name: parsed.contract_name,
      valid_from: parsed.valid_from,
      valid_to: parsed.valid_to,
      ...parsed.contract,
    });
    contractId = updated?.id ?? existing.id;
    action = "update";
  } else {
    const created = await insertPropertyContract({
      property_id: property.id,
      name: parsed.contract_name,
      external_key: parsed.contract_external_key,
      valid_from: parsed.valid_from,
      valid_to: parsed.valid_to,
      ...parsed.contract,
    });
    contractId = created.id;
    action = "create";
  }

  const entity = await findKbEntityByExternalKey(parsed.property_external_key);
  if (
    entity &&
    entity.entity_type === "hotel" &&
    entity.property_id !== property.id
  ) {
    await updateKbEntity({ id: entity.id, property_id: property.id });
  }

  return { property_id: property.id, contract_id: contractId, action };
}

/** Apply Contracts plan rows. */
export async function applyContractsImport(
  plan: ContractsImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: ContractsImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: ContractsImportPlanRow[] = [];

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
      const result = await applyOneContract(row.parsed);
      bump(applied, result.action);
      resultRows.push({
        ...row,
        action: result.action,
        property_id: result.property_id,
        contract_id: result.contract_id,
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

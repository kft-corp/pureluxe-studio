/**
 * Rates workbook orchestrator —
 * Contracts → Rates → Extras_And_Terms → Rate_Perks → Supplier_Codes (skip empty tabs).
 */
import {
  AppError,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
  type RatesImportPlanSummary,
  type RatesImportTabSummary,
} from "@pureluxe/shared";

import { createImportBatch, finishImportBatch } from "./batches";
import {
  parseWorkbookBuffer,
  type ParsedWorkbook,
} from "./parse-workbook";
import {
  applyContractsImport,
  planContractsImport,
  type ContractsImportPlan,
} from "./rate-contracts";
import {
  applyExtrasImport,
  planExtrasImport,
  type ExtrasImportPlan,
} from "./rate-extras";
import {
  applyRatePerksImport,
  planRatePerksImport,
  type RatePerksImportPlan,
} from "./rate-perks";
import {
  applyRateRowsImport,
  planRateRowsImport,
  type RateRowsImportPlan,
} from "./rate-rows";
import {
  applySupplierCodesImport,
  planSupplierCodesImport,
  type SupplierCodesImportPlan,
} from "./rate-supplier-codes";
import {
  pendingContractKeysFromPlan,
  pendingContractPropertyMapFromPlan,
  pendingPropertyKeysFromPlan,
} from "./pending-parents";

export type RatesImportPlan = {
  workbook_kind: "rates";
  contracts: ContractsImportPlan;
  rates: RateRowsImportPlan;
  extras: ExtrasImportPlan;
  perks: RatePerksImportPlan;
  supplier_codes: SupplierCodesImportPlan;
};

/** Fields every Rates tab plan exposes for the summary. */
type TabPlanLike = {
  tab_name: RatesImportTabSummary["tab_name"];
  counts: ImportPlanCounts;
  rows: Array<{
    sheet_row: number;
    action: ImportRowAction;
    external_key: string | null;
    label: string | null;
    property_id: string | null;
    message: string | null;
  }>;
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
};

function emptyCounts(): ImportPlanCounts {
  return { total: 0, create: 0, update: 0, skip: 0, fail: 0 };
}

function addCounts(a: ImportPlanCounts, b: ImportPlanCounts): ImportPlanCounts {
  return {
    total: a.total + b.total,
    create: a.create + b.create,
    update: a.update + b.update,
    skip: a.skip + b.skip,
    fail: a.fail + b.fail,
  };
}

function tabHasWork(counts: ImportPlanCounts): number {
  return counts.create + counts.update + counts.fail;
}

function tabPlans(plan: RatesImportPlan): TabPlanLike[] {
  return [
    plan.contracts,
    plan.rates,
    plan.extras,
    plan.perks,
    plan.supplier_codes,
  ];
}

function tabSummary(plan: TabPlanLike): RatesImportTabSummary {
  return {
    tab_name: plan.tab_name,
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      sheet_row: r.sheet_row,
      action: r.action,
      external_key: r.external_key,
      label: r.label,
      entity_id: r.property_id,
      message: r.message,
    })),
    soft_limit_exceeded: plan.soft_limit_exceeded,
    hard_warn_exceeded: plan.hard_warn_exceeded,
    skipped: plan.skipped,
  };
}

function toRatesSummary(plan: RatesImportPlan): RatesImportPlanSummary {
  const plans = tabPlans(plan);
  const tabs = plans.map(tabSummary);

  const counts = tabs.reduce(
    (acc, tab) => (tab.skipped ? acc : addCounts(acc, tab.counts)),
    emptyCounts(),
  );

  return {
    workbook_kind: "rates",
    tabs,
    counts,
    issues: plans.flatMap((p) => p.issues),
    soft_limit_exceeded: tabs.some((t) => t.soft_limit_exceeded),
    hard_warn_exceeded: tabs.some((t) => t.hard_warn_exceeded),
  };
}

function activeTabNames(summary: RatesImportPlanSummary): string | null {
  const names = summary.tabs
    .filter((t) => !t.skipped)
    .map((t) => t.tab_name)
    .join(", ");
  return names || null;
}

function batchMeta(summary: RatesImportPlanSummary) {
  return {
    soft_limit_exceeded: summary.soft_limit_exceeded,
    hard_warn_exceeded: summary.hard_warn_exceeded,
    tabs: summary.tabs.map((t) => ({
      tab_name: t.tab_name,
      counts: t.counts,
      skipped: t.skipped,
    })),
  };
}

/** Plan Rates workbook: Contracts → Rates → Extras_And_Terms → Rate_Perks → Supplier_Codes. */
export async function planRatesImport(
  workbook: ParsedWorkbook,
): Promise<RatesImportPlan> {
  const contracts = await planContractsImport(workbook);
  const ratesParentOpts = {
    pendingContractKeys: pendingContractKeysFromPlan(contracts),
    pendingPropertyKeys: pendingPropertyKeysFromPlan(contracts),
    pendingContractPropertyByKey: pendingContractPropertyMapFromPlan(contracts),
  };
  const rates = await planRateRowsImport(workbook, ratesParentOpts);
  const extras = await planExtrasImport(workbook, ratesParentOpts);
  const perks = await planRatePerksImport(workbook, ratesParentOpts);
  const supplier_codes = await planSupplierCodesImport(
    workbook,
    ratesParentOpts,
  );

  const hasWork =
    tabHasWork(contracts.counts) +
      tabHasWork(rates.counts) +
      tabHasWork(extras.counts) +
      tabHasWork(perks.counts) +
      tabHasWork(supplier_codes.counts) >
    0;

  if (!hasWork) {
    throw new AppError({
      userMessage: messages.error.ratesWorkbookEmpty,
      code: "import.rates_workbook_empty",
      status: 400,
    });
  }

  return {
    workbook_kind: "rates",
    contracts,
    rates,
    extras,
    perks,
    supplier_codes,
  };
}

export async function planRatesImportFromBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Promise<RatesImportPlan> {
  const workbook = await parseWorkbookBuffer(buffer);
  return planRatesImport(workbook);
}

export function ratesImportPlanToSummary(
  plan: RatesImportPlan,
): RatesImportPlanSummary {
  return toRatesSummary(plan);
}

export type DryRunRatesImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

async function saveRatesBatch(
  input: {
    source_path: string;
    started_by_id?: string | null;
    batch_id?: string | null;
  },
  dry_run: boolean,
  summary: RatesImportPlanSummary,
) {
  const finish = (id: string) =>
    finishImportBatch({
      id,
      dry_run,
      counts: summary.counts,
      issues: summary.issues,
      workbook_kind: "rates",
      tab_name: activeTabNames(summary),
      meta: batchMeta(summary),
    });

  if (input.batch_id != null) {
    return finish(input.batch_id);
  }

  const created = await createImportBatch({
    source_path: input.source_path,
    workbook_kind: "rates",
    tab_name: activeTabNames(summary),
    dry_run,
    started_by_id: input.started_by_id ?? null,
  });
  return finish(created.id);
}

export async function dryRunRatesImport(
  input: DryRunRatesImportInput,
): Promise<{
  plan: RatesImportPlanSummary;
  batch_id: string;
  full: RatesImportPlan;
}> {
  const full = await planRatesImportFromBuffer(input.buffer);
  const summary = toRatesSummary(full);

  const batch = await saveRatesBatch(input, true, summary);
  if (!batch) {
    throw new AppError({
      userMessage: messages.error.dryRunFailed,
      code: "import.dry_run_batch_missing",
      status: 500,
    });
  }

  return { plan: summary, batch_id: batch.id, full };
}

export type ApplyRatesImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

export async function applyRatesImport(
  input: ApplyRatesImportInput,
): Promise<{
  plan: RatesImportPlanSummary;
  batch_id: string;
  applied: ImportPlanCounts;
}> {
  // Plan once (also rejects empty workbooks), then apply Contracts first
  const full = await planRatesImportFromBuffer(input.buffer);
  const contractsResult = await applyContractsImport(full.contracts);

  // Re-plan child tabs after Contracts so new properties/contracts resolve
  const workbook = await parseWorkbookBuffer(input.buffer);

  const ratesPlan = await planRateRowsImport(workbook);
  const ratesResult = await applyRateRowsImport(ratesPlan);

  const extrasPlan = await planExtrasImport(workbook);
  const extrasResult = await applyExtrasImport(extrasPlan);

  const perksPlan = await planRatePerksImport(workbook);
  const perksResult = await applyRatePerksImport(perksPlan);

  const codesPlan = await planSupplierCodesImport(workbook);
  const codesResult = await applySupplierCodesImport(codesPlan);

  const resultPlan: RatesImportPlan = {
    workbook_kind: "rates",
    contracts: { ...full.contracts, ...contractsResult },
    rates: { ...ratesPlan, ...ratesResult },
    extras: { ...extrasPlan, ...extrasResult },
    perks: { ...perksPlan, ...perksResult },
    supplier_codes: { ...codesPlan, ...codesResult },
  };

  const summary = toRatesSummary(resultPlan);
  const applied = summary.counts;

  const batch = await saveRatesBatch(input, false, summary);
  if (!batch) {
    throw new AppError({
      userMessage: messages.error.applyFailed,
      code: "import.apply_batch_missing",
      status: 500,
    });
  }

  return { plan: summary, batch_id: batch.id, applied };
}

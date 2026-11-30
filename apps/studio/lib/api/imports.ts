import type { ImportBatch } from "@pureluxe/db";
import type { ImportPlanCounts, ImportPlanSummary } from "@pureluxe/shared";

import { apiRoutes } from "@/lib/routes";

import { fetchApi } from "./client";

export type ImportBatchPayload = {
  batch: ImportBatch;
};

export type ImportDryRunPayload = {
  batch: ImportBatch;
  plan: ImportPlanSummary;
};

export type ImportApplyPayload = {
  batch: ImportBatch;
  plan: ImportPlanSummary;
  applied: ImportPlanCounts;
};

/** Upload workbook (multipart field `file`). Kind is detected server-side. */
export async function uploadImportWorkbook(file: File) {
  const form = new FormData();
  form.set("file", file);
  const body = await fetchApi<ImportBatchPayload>(apiRoutes.imports.root, {
    method: "POST",
    body: form,
  });
  return body.data;
}

export async function listImportBatches(limit = 50) {
  const url = `${apiRoutes.imports.root}?limit=${limit}`;
  const body = await fetchApi<{ batches: ImportBatch[] }>(url, {
    method: "GET",
    cache: "no-store",
  });
  return body.data;
}

export async function getImportBatch(batchId: string) {
  const body = await fetchApi<ImportBatchPayload>(
    apiRoutes.imports.byId(batchId),
    { method: "GET", cache: "no-store" },
  );
  return body.data;
}

export async function dryRunImport(batchId: string) {
  const body = await fetchApi<ImportDryRunPayload>(
    apiRoutes.imports.dryRun(batchId),
    { method: "POST" },
  );
  return body.data;
}

export async function applyImport(batchId: string) {
  const body = await fetchApi<ImportApplyPayload>(
    apiRoutes.imports.apply(batchId),
    { method: "POST" },
  );
  return body.data;
}

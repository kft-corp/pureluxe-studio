"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { ImportBatch } from "@pureluxe/db";
import { importMessages, type ImportPlanSummary } from "@pureluxe/shared";

import {
  applyImport,
  dryRunImport,
  listImportBatches,
  uploadImportWorkbook,
} from "@/lib/api";
import {
  showApiError,
  showOptionalSuccessToast,
  showSuccessToast,
  showWarningToast,
} from "@/lib/feedback";
import { pageRoutes } from "@/lib/routes";

type UseImportsPageArgs = {
  initialBatches: ImportBatch[];
  canWrite: boolean;
  /** Override post-apply navigation (default: import batch detail). */
  afterApplyHref?: string | ((batchId: string) => string);
};

export function useImportsPage({
  initialBatches,
  canWrite,
  afterApplyHref,
}: UseImportsPageArgs) {
  const router = useRouter();
  const [batches, setBatches] = useState(initialBatches);
  const [file, setFile] = useState<File | null>(null);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [plan, setPlan] = useState<ImportPlanSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"idle" | "upload" | "dry_run" | "apply">(
    "idle",
  );

  async function refreshBatches() {
    const data = await listImportBatches(50);
    setBatches(data.batches);
  }

  function onFileChange(next: File | null) {
    setFile(next);
    setPlan(null);
    setActiveBatchId(null);
  }

  async function uploadThenDryRun() {
    if (!canWrite || !file || busy) return;

    setBusy(true);
    try {
      setPhase("upload");
      const uploaded = await uploadImportWorkbook(file);
      setActiveBatchId(uploaded.batch.id);
      showOptionalSuccessToast(importMessages.success.uploaded);

      setPhase("dry_run");
      const dry = await dryRunImport(uploaded.batch.id);
      setPlan(dry.plan);
      setActiveBatchId(dry.batch.id);
      await refreshBatches();

      if (dry.plan.soft_limit_exceeded) {
        showWarningToast(importMessages.warn.softLimitExceeded);
      }
      showSuccessToast(importMessages.success.dryRunReady);
    } catch (error) {
      showApiError(error);
    } finally {
      setPhase("idle");
      setBusy(false);
    }
  }

  async function runApply() {
    if (!canWrite || !activeBatchId || busy) return;

    setBusy(true);
    try {
      setPhase("apply");
      const result = await applyImport(activeBatchId);
      setPlan(result.plan);
      setActiveBatchId(result.batch.id);
      await refreshBatches();
      showSuccessToast(importMessages.success.applyComplete);
      const nextHref =
        typeof afterApplyHref === "function"
          ? afterApplyHref(result.batch.id)
          : afterApplyHref ?? pageRoutes.importBatch(result.batch.id);
      router.push(nextHref);
    } catch (error) {
      showApiError(error);
    } finally {
      setPhase("idle");
      setBusy(false);
    }
  }

  return {
    batches,
    file,
    plan,
    activeBatchId,
    pending: busy,
    phase,
    canWrite,
    onFileChange,
    uploadThenDryRun,
    runApply,
  };
}

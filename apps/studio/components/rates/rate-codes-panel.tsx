"use client";

import { useState, type FormEvent } from "react";
import { LuKeyRound } from "react-icons/lu";

import type { PropertySupplierCode } from "@pureluxe/db";
import {
  RATES_ADMIN_SUPPLIER_KEYS,
  ratesAdminMessages,
  upsertSupplierCodeBodySchema,
  type RatesAdminSupplierKey,
  type UpsertSupplierCodeBody,
} from "@pureluxe/shared";

import {
  ContentSection,
  CopyValueButton,
  EmptyState,
  studioButtonClass,
  studioControl,
  Switch,
} from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";
import { showErrorToast } from "@/lib/feedback/toast";
import { cn } from "@/lib/utils/cn";

type RateCodesPanelProps = {
  codes: PropertySupplierCode[];
  canWrite: boolean;
  pending: boolean;
  onSave: (body: UpsertSupplierCodeBody) => Promise<boolean>;
};

const COLUMNS = [
  ratesAdminMessages.ui.colSupplier,
  ratesAdminMessages.ui.colCode,
  ratesAdminMessages.ui.colNotes,
  ratesAdminMessages.ui.colActive,
];
const MIN_WIDTH = "min-w-[34rem]";

function supplierLabel(key: string): string {
  if (key === "sabre") return ratesAdminMessages.ui.supplierSabre;
  if (key === "hotelbeds") return ratesAdminMessages.ui.supplierHotelbeds;
  return key;
}

function codeNotes(code: PropertySupplierCode): string {
  const notes = code.meta?.notes;
  return typeof notes === "string" ? notes : "";
}

function isAdminSupplier(key: string): key is RatesAdminSupplierKey {
  return (RATES_ADMIN_SUPPLIER_KEYS as readonly string[]).includes(key);
}

export function RateCodesPanel({
  codes,
  canWrite,
  pending,
  onSave,
}: RateCodesPanelProps) {
  const [supplierKey, setSupplierKey] = useState<RatesAdminSupplierKey>("sabre");
  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");

  function selectSupplier(next: RatesAdminSupplierKey) {
    setSupplierKey(next);
    const existing = codes.find((row) => row.supplier_key === next);
    setCode(existing?.supplier_property_code ?? "");
    setNotes(existing ? codeNotes(existing) : "");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || pending) return;
    const parsed = upsertSupplierCodeBodySchema.safeParse({
      supplier_key: supplierKey,
      supplier_property_code: code,
      notes,
    });
    if (!parsed.success) {
      showErrorToast(
        parsed.error.issues[0]?.message ?? ratesAdminMessages.error.codeRequired,
      );
      return;
    }
    const saved = await onSave(parsed.data);
    if (saved) {
      setCode("");
      setNotes("");
    }
  }

  function toggleActive(row: PropertySupplierCode, active: boolean) {
    if (!isAdminSupplier(row.supplier_key)) return;
    void onSave({
      supplier_key: row.supplier_key,
      supplier_property_code: row.supplier_property_code,
      active,
    });
  }

  const mobileCards = codes.map((row) => (
    <MobileCard key={row.id}>
      <div
        className={cn(
          "flex items-start justify-between gap-3",
          !row.active && "opacity-60",
        )}
      >
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">
            {supplierLabel(row.supplier_key)}
          </p>
          <div className="mt-0.5 flex min-w-0 items-center gap-1">
            <p className="min-w-0 truncate font-mono text-[13px] text-ink-muted">
              {row.supplier_property_code}
            </p>
            <CopyValueButton
              value={row.supplier_property_code}
              label={ratesAdminMessages.ui.colCode}
            />
          </div>
          {codeNotes(row) ? (
            <p className="mt-1 text-[13px] text-ink-muted">{codeNotes(row)}</p>
          ) : null}
        </div>
        <Switch
          checked={row.active}
          disabled={!canWrite || pending || !isAdminSupplier(row.supplier_key)}
          label={`${ratesAdminMessages.ui.colActive}: ${supplierLabel(row.supplier_key)}`}
          onCheckedChange={(active) => toggleActive(row, active)}
        />
      </div>
    </MobileCard>
  ));

  return (
    <div className="space-y-4">
      <ContentSection
        title={ratesAdminMessages.ui.codesTitle}
        description={ratesAdminMessages.ui.codesDescription}
        count={codes.length || undefined}
      >
        {codes.length === 0 ? (
          <EmptyState
            icon={LuKeyRound}
            message={ratesAdminMessages.ui.codesEmpty}
          />
        ) : (
          <ResponsiveTable
            minWidthClassName={MIN_WIDTH}
            columns={COLUMNS}
            mobile={mobileCards}
          >
            {codes.map((row) => (
              <TableRow key={row.id} className={cn(!row.active && "opacity-60")}>
                <TableCell className="font-semibold text-ink">
                  {supplierLabel(row.supplier_key)}
                </TableCell>
                <TableCell className="text-ink-muted">
                  <div className="flex min-w-0 items-center gap-1 font-mono text-[14px]">
                    <span className="min-w-0 truncate">
                      {row.supplier_property_code}
                    </span>
                    <CopyValueButton
                      value={row.supplier_property_code}
                      label={ratesAdminMessages.ui.colCode}
                    />
                  </div>
                </TableCell>
                <TableCell className="text-ink-muted">
                  {codeNotes(row) || ratesAdminMessages.ui.noValue}
                </TableCell>
                <TableCell>
                  <Switch
                    checked={row.active}
                    disabled={
                      !canWrite || pending || !isAdminSupplier(row.supplier_key)
                    }
                    label={`${ratesAdminMessages.ui.colActive}: ${supplierLabel(row.supplier_key)}`}
                    onCheckedChange={(active) => toggleActive(row, active)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </ResponsiveTable>
        )}
      </ContentSection>

      {canWrite ? (
        <ContentSection title={ratesAdminMessages.ui.codeFormTitle}>
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="grid gap-4 px-5 py-4 sm:grid-cols-2 sm:px-6"
          >
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">
                {ratesAdminMessages.ui.supplierLabel}
              </span>
              <select
                className={cn(studioControl.field, "px-3")}
                value={supplierKey}
                disabled={pending}
                onChange={(event) =>
                  selectSupplier(event.target.value as RatesAdminSupplierKey)
                }
              >
                {RATES_ADMIN_SUPPLIER_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {supplierLabel(key)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">
                {ratesAdminMessages.ui.codeLabel}
              </span>
              <input
                className={cn(studioControl.field, "px-3 font-mono")}
                value={code}
                disabled={pending}
                maxLength={100}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>

            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-sm font-medium text-ink">
                {ratesAdminMessages.ui.codeNotesLabel}
              </span>
              <input
                className={cn(studioControl.field, "px-3")}
                value={notes}
                disabled={pending}
                maxLength={500}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={pending}
                className={studioButtonClass("primary", "md")}
              >
                {pending
                  ? ratesAdminMessages.ui.codeSaving
                  : ratesAdminMessages.ui.codeSave}
              </button>
            </div>
          </form>
        </ContentSection>
      ) : null}
    </div>
  );
}

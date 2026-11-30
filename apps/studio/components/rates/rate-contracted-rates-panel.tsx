"use client";

import { useMemo, useState } from "react";
import { LuTable2 } from "react-icons/lu";

import type { PropertyContractedRate } from "@pureluxe/db";
import {
  ratesAdminMessages,
  updateContractedRateBodySchema,
} from "@pureluxe/shared";

import {
  ContentSection,
  EmptyState,
  studioButtonClass,
  studioChipClass,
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

import { ratesDateRange, ratesMoney } from "./rates-format";

type ActiveFilter = "true" | "false" | "any";

type RateContractedRatesPanelProps = {
  rates: PropertyContractedRate[];
  canWrite: boolean;
  pending: boolean;
  onToggleActive: (rateId: string, active: boolean) => void;
  onSaveCost: (rateId: string, costAmount: number) => Promise<boolean>;
};

const COLUMNS = [
  ratesAdminMessages.ui.colRoom,
  ratesAdminMessages.ui.colSeason,
  ratesAdminMessages.ui.colDates,
  ratesAdminMessages.ui.colCost,
  ratesAdminMessages.ui.colBoard,
  ratesAdminMessages.ui.colActive,
];
const MIN_WIDTH = "min-w-[52rem]";

type CostCellProps = {
  rate: PropertyContractedRate;
  canWrite: boolean;
  pending: boolean;
  editing: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
};

function CostCell({
  rate,
  canWrite,
  pending,
  editing,
  draft,
  onDraftChange,
  onEdit,
  onCancel,
  onSave,
}: CostCellProps) {
  if (editing) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={draft}
          aria-label={ratesAdminMessages.ui.costAria}
          onChange={(event) => onDraftChange(event.target.value)}
          className={cn(studioControl.field, "w-28 px-2")}
        />
        <button
          type="button"
          disabled={pending}
          onClick={onSave}
          className={studioButtonClass("primary", "sm")}
        >
          {ratesAdminMessages.ui.costSave}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className={studioButtonClass("ghost", "sm")}
        >
          {ratesAdminMessages.ui.costCancel}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-medium tabular-nums text-ink">
        {ratesMoney(rate.cost_amount, rate.currency)}
      </span>
      {canWrite ? (
        <button
          type="button"
          disabled={pending}
          onClick={onEdit}
          className={studioButtonClass("ghost", "sm")}
        >
          {ratesAdminMessages.ui.costEdit}
        </button>
      ) : null}
    </div>
  );
}

export function RateContractedRatesPanel({
  rates,
  canWrite,
  pending,
  onToggleActive,
  onSaveCost,
}: RateContractedRatesPanelProps) {
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("any");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const filtered = useMemo(() => {
    if (activeFilter === "any") return rates;
    const wantActive = activeFilter === "true";
    return rates.filter((rate) => rate.active === wantActive);
  }, [activeFilter, rates]);

  function startEdit(rate: PropertyContractedRate) {
    setEditingId(rate.id);
    setDraft(String(rate.cost_amount));
  }

  async function saveCost(rateId: string) {
    const parsed = updateContractedRateBodySchema.safeParse({
      cost_amount: draft.trim() === "" ? Number.NaN : Number(draft),
    });
    if (!parsed.success || parsed.data.cost_amount === undefined) {
      showErrorToast(ratesAdminMessages.error.invalidCost);
      return;
    }
    const saved = await onSaveCost(rateId, parsed.data.cost_amount);
    if (saved) setEditingId(null);
  }

  function costCell(rate: PropertyContractedRate) {
    return (
      <CostCell
        rate={rate}
        canWrite={canWrite}
        pending={pending}
        editing={editingId === rate.id}
        draft={draft}
        onDraftChange={setDraft}
        onEdit={() => startEdit(rate)}
        onCancel={() => setEditingId(null)}
        onSave={() => void saveCost(rate.id)}
      />
    );
  }

  const roomLabel = (rate: PropertyContractedRate) =>
    rate.room_category?.trim() || ratesAdminMessages.ui.noValue;

  const mobileCards = filtered.map((rate) => (
    <MobileCard key={rate.id}>
      <div className={cn("space-y-2", !rate.active && "opacity-60")}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-ink">
              {roomLabel(rate)}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              {[rate.season_code, rate.board].filter(Boolean).join(" · ") ||
                ratesAdminMessages.ui.noValue}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              {ratesDateRange(rate.valid_from, rate.valid_to)}
            </p>
          </div>
          <Switch
            checked={rate.active}
            disabled={!canWrite || pending}
            label={`${ratesAdminMessages.ui.colActive}: ${roomLabel(rate)}`}
            onCheckedChange={(active) => onToggleActive(rate.id, active)}
          />
        </div>
        {costCell(rate)}
      </div>
    </MobileCard>
  ));

  return (
    <ContentSection
      title={ratesAdminMessages.ui.ratesTitle}
      count={filtered.length || undefined}
      action={
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["any", ratesAdminMessages.ui.filterAll],
              ["true", ratesAdminMessages.ui.filterActive],
              ["false", ratesAdminMessages.ui.filterInactive],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setActiveFilter(value)}
              className={studioChipClass(activeFilter === value)}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {filtered.length === 0 ? (
        <EmptyState icon={LuTable2} message={ratesAdminMessages.ui.ratesEmpty} />
      ) : (
        <ResponsiveTable
          minWidthClassName={MIN_WIDTH}
          columns={COLUMNS}
          mobile={mobileCards}
        >
          {filtered.map((rate) => (
            <TableRow key={rate.id} className={cn(!rate.active && "opacity-60")}>
              <TableCell>
                <p className="font-semibold text-ink">{roomLabel(rate)}</p>
              </TableCell>
              <TableCell className="text-ink-muted">
                {rate.season_code ?? ratesAdminMessages.ui.noValue}
              </TableCell>
              <TableCell className="whitespace-nowrap text-ink-muted">
                {ratesDateRange(rate.valid_from, rate.valid_to)}
              </TableCell>
              <TableCell>{costCell(rate)}</TableCell>
              <TableCell className="text-ink-muted">
                {rate.board ?? ratesAdminMessages.ui.noValue}
              </TableCell>
              <TableCell>
                <Switch
                  checked={rate.active}
                  disabled={!canWrite || pending}
                  label={`${ratesAdminMessages.ui.colActive}: ${roomLabel(rate)}`}
                  onCheckedChange={(active) => onToggleActive(rate.id, active)}
                />
              </TableCell>
            </TableRow>
          ))}
        </ResponsiveTable>
      )}
    </ContentSection>
  );
}

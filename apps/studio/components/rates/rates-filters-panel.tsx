"use client";

import { useState } from "react";
import { ratesAdminMessages } from "@pureluxe/shared";

import {
  EMPTY_RATES_ADVANCED_FILTERS,
  type RatesAdvancedFilters,
} from "@/lib/rates-admin/rates-filters";
import { Modal, ModalButton, modalFieldClassName } from "@/components/ui/modal";
import { cn } from "@/lib/utils/cn";

type RatesFiltersDialogProps = {
  open: boolean;
  value: RatesAdvancedFilters;
  onClose: () => void;
  onApply: (value: RatesAdvancedFilters) => void;
};

const ui = ratesAdminMessages.ui;

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
      {children}
    </label>
  );
}

function FiltersForm({
  value,
  onClose,
  onApply,
}: Omit<RatesFiltersDialogProps, "open">) {
  const [draft, setDraft] = useState(value);

  return (
    <Modal
      open
      onClose={onClose}
      title={ui.filtersTitle}
      description={ui.filtersDescription}
      footer={
        <>
          <ModalButton
            onClick={() => {
              setDraft(EMPTY_RATES_ADVANCED_FILTERS);
              onApply(EMPTY_RATES_ADVANCED_FILTERS);
              onClose();
            }}
            className="w-full sm:mr-auto sm:w-auto"
          >
            {ui.filtersClear}
          </ModalButton>
          <ModalButton onClick={onClose} className="w-full sm:w-auto">
            {ui.filtersCancel}
          </ModalButton>
          <ModalButton
            variant="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="w-full sm:w-auto"
          >
            {ui.filtersApply}
          </ModalButton>
        </>
      }
    >
      <div className="space-y-4 px-5 py-5">
        <div>
          <FieldLabel htmlFor="rates-filter-active">{ui.activeLabel}</FieldLabel>
          <select
            id="rates-filter-active"
            value={draft.active}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                active: event.target.value as RatesAdvancedFilters["active"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{ui.filterAny}</option>
            <option value="true">{ui.filterActive}</option>
            <option value="false">{ui.filterInactive}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="rates-filter-preferred">
            {ui.preferredLabel}
          </FieldLabel>
          <select
            id="rates-filter-preferred"
            value={draft.preferred}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                preferred: event.target
                  .value as RatesAdvancedFilters["preferred"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{ui.filterAny}</option>
            <option value="yes">{ui.filterPreferredYes}</option>
            <option value="no">{ui.filterPreferredNo}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="rates-filter-contracts">
            {ui.colContracts}
          </FieldLabel>
          <select
            id="rates-filter-contracts"
            value={draft.has_contracts}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                has_contracts: event.target
                  .value as RatesAdvancedFilters["has_contracts"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{ui.filterAny}</option>
            <option value="yes">{ui.filterHasContracts}</option>
            <option value="no">{ui.filterNoContracts}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="rates-filter-codes">{ui.tabCodes}</FieldLabel>
          <select
            id="rates-filter-codes"
            value={draft.has_supplier_code}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                has_supplier_code: event.target
                  .value as RatesAdvancedFilters["has_supplier_code"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{ui.filterAny}</option>
            <option value="yes">{ui.filterHasCode}</option>
            <option value="no">{ui.filterNoCode}</option>
          </select>
        </div>
      </div>
    </Modal>
  );
}

export function RatesFiltersDialog({
  open,
  value,
  onClose,
  onApply,
}: RatesFiltersDialogProps) {
  if (!open) return null;
  return (
    <FiltersForm
      key={JSON.stringify(value)}
      value={value}
      onClose={onClose}
      onApply={onApply}
    />
  );
}

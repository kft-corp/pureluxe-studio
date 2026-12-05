"use client";

import { useState } from "react";
import { hotelMessages } from "@pureluxe/shared";

import {
  EMPTY_HOTEL_ADVANCED_FILTERS,
  type HotelAdvancedFilters,
} from "@/lib/hotels/hotel-filters";
import { Modal, ModalButton, modalFieldClassName } from "@/components/ui/modal";
import { cn } from "@/lib/utils/cn";

type HotelFiltersDialogProps = {
  open: boolean;
  value: HotelAdvancedFilters;
  onClose: () => void;
  onApply: (value: HotelAdvancedFilters) => void;
};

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
}: Omit<HotelFiltersDialogProps, "open">) {
  const [draft, setDraft] = useState(value);

  return (
    <Modal
      open
      onClose={onClose}
      title={hotelMessages.ui.filtersTitle}
      description={hotelMessages.ui.filtersDescription}
      footer={
        <>
          <ModalButton
            onClick={() => {
              setDraft(EMPTY_HOTEL_ADVANCED_FILTERS);
              onApply(EMPTY_HOTEL_ADVANCED_FILTERS);
              onClose();
            }}
            className="w-full sm:mr-auto sm:w-auto"
          >
            {hotelMessages.ui.filtersClear}
          </ModalButton>
          <ModalButton onClick={onClose} className="w-full sm:w-auto">
            {hotelMessages.ui.filtersCancel}
          </ModalButton>
          <ModalButton
            variant="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="w-full sm:w-auto"
          >
            {hotelMessages.ui.filtersApply}
          </ModalButton>
        </>
      }
    >
      <div className="space-y-4 px-5 py-5">
        <div>
          <FieldLabel htmlFor="hotel-filter-active">
            {hotelMessages.ui.activeLabel}
          </FieldLabel>
          <select
            id="hotel-filter-active"
            value={draft.active}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                active: event.target.value as HotelAdvancedFilters["active"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{hotelMessages.ui.filterAny}</option>
            <option value="true">{hotelMessages.ui.filterActive}</option>
            <option value="false">{hotelMessages.ui.filterInactive}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="hotel-filter-linked">
            {hotelMessages.ui.colPricing}
          </FieldLabel>
          <select
            id="hotel-filter-linked"
            value={draft.linked}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                linked: event.target.value as HotelAdvancedFilters["linked"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{hotelMessages.ui.filterAny}</option>
            <option value="yes">{hotelMessages.ui.filterLinked}</option>
            <option value="no">{hotelMessages.ui.filterUnlinked}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="hotel-filter-contract">
            {hotelMessages.ui.contractStatusLabel}
          </FieldLabel>
          <select
            id="hotel-filter-contract"
            value={draft.contract_status}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                contract_status: event.target
                  .value as HotelAdvancedFilters["contract_status"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{hotelMessages.ui.filterAny}</option>
            <option value="contracted">
              {hotelMessages.ui.contractContracted}
            </option>
            <option value="not_yet_contracted">
              {hotelMessages.ui.contractNotYet}
            </option>
            <option value="unknown">{hotelMessages.ui.contractUnknown}</option>
          </select>
        </div>

        <div>
          <FieldLabel htmlFor="hotel-filter-ready">
            {hotelMessages.ui.clientReadyLabel}
          </FieldLabel>
          <select
            id="hotel-filter-ready"
            value={draft.client_ready}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                client_ready: event.target
                  .value as HotelAdvancedFilters["client_ready"],
              }))
            }
            className={cn(modalFieldClassName)}
          >
            <option value="any">{hotelMessages.ui.filterAny}</option>
            <option value="true">{hotelMessages.ui.yes}</option>
            <option value="false">{hotelMessages.ui.no}</option>
          </select>
        </div>
      </div>
    </Modal>
  );
}

export function HotelFiltersDialog({
  open,
  value,
  onClose,
  onApply,
}: HotelFiltersDialogProps) {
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

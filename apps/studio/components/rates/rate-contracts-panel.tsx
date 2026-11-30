"use client";

import { LuFileText } from "react-icons/lu";

import type { PropertyContract } from "@pureluxe/db";
import { ratesAdminMessages } from "@pureluxe/shared";

import { ContentSection, EmptyState, Switch } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";
import { cn } from "@/lib/utils/cn";

import { ratesDateRange } from "./rates-format";

type RateContractsPanelProps = {
  contracts: PropertyContract[];
  canWrite: boolean;
  pending: boolean;
  onToggleActive: (contractId: string, active: boolean) => void;
};

const COLUMNS = [
  ratesAdminMessages.ui.colContractName,
  ratesAdminMessages.ui.colContractType,
  ratesAdminMessages.ui.colValid,
  ratesAdminMessages.ui.colCurrency,
  ratesAdminMessages.ui.colBookingCode,
  ratesAdminMessages.ui.colActive,
];
const MIN_WIDTH = "min-w-[44rem]";

function typeLabel(value: string): string {
  return value.replace(/_/g, " ");
}

export function RateContractsPanel({
  contracts,
  canWrite,
  pending,
  onToggleActive,
}: RateContractsPanelProps) {
  const mobileCards = contracts.map((contract) => (
    <MobileCard key={contract.id}>
      <div
        className={cn(
          "flex items-start justify-between gap-3",
          !contract.active && "opacity-60",
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-ink">
            {contract.name}
          </p>
          <p className="mt-0.5 text-[13px] capitalize text-ink-muted">
            {typeLabel(contract.contract_type)} · {contract.currency}
          </p>
          <p className="mt-1 text-[13px] text-ink-muted">
            {ratesDateRange(contract.valid_from, contract.valid_to)}
          </p>
        </div>
        <Switch
          checked={contract.active}
          disabled={!canWrite || pending}
          label={`${ratesAdminMessages.ui.colActive}: ${contract.name}`}
          onCheckedChange={(active) => onToggleActive(contract.id, active)}
        />
      </div>
    </MobileCard>
  ));

  return (
    <ContentSection
      title={ratesAdminMessages.ui.contractsTitle}
      count={contracts.length || undefined}
    >
      {contracts.length === 0 ? (
        <EmptyState
          icon={LuFileText}
          message={ratesAdminMessages.ui.contractsEmpty}
        />
      ) : (
        <ResponsiveTable
          minWidthClassName={MIN_WIDTH}
          columns={COLUMNS}
          mobile={mobileCards}
        >
          {contracts.map((contract) => (
            <TableRow
              key={contract.id}
              className={cn(!contract.active && "opacity-60")}
            >
              <TableCell>
                <p className="font-semibold text-ink">{contract.name}</p>
                {contract.external_key ? (
                  <p className="mt-0.5 font-mono text-[13px] text-ink-subtle">
                    {contract.external_key}
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="capitalize text-ink-muted">
                {typeLabel(contract.contract_type)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-ink-muted">
                {ratesDateRange(contract.valid_from, contract.valid_to)}
              </TableCell>
              <TableCell className="text-ink-muted">
                {contract.currency}
              </TableCell>
              <TableCell className="text-ink-muted">
                {contract.booking_code ?? ratesAdminMessages.ui.noValue}
              </TableCell>
              <TableCell>
                <Switch
                  checked={contract.active}
                  disabled={!canWrite || pending}
                  label={`${ratesAdminMessages.ui.colActive}: ${contract.name}`}
                  onCheckedChange={(active) =>
                    onToggleActive(contract.id, active)
                  }
                />
              </TableCell>
            </TableRow>
          ))}
        </ResponsiveTable>
      )}
    </ContentSection>
  );
}

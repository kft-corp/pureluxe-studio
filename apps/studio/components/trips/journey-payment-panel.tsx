"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LuBanknote, LuWallet } from "react-icons/lu";
import {
  TRIP_PAYMENT_STATUSES,
  type TripPaymentStatus,
} from "@pureluxe/shared";

import {
  ContentSection,
  DetailField,
  studioButtonClass,
  studioControl,
} from "@/components/ui";
import { tripDetailCopy } from "@/config/page-copy";
import { updateJourneyPayment } from "@/lib/api/trips";
import { showApiError, showSuccessToast } from "@/lib/feedback";
import type { JourneyPageModel } from "@/lib/trips/get-journey";
import { cn } from "@/lib/utils/cn";

type JourneyPaymentPanelProps = {
  journey: JourneyPageModel;
  canWrite: boolean;
};

const copy = tripDetailCopy.payment;

function asPaymentStatus(value: string): TripPaymentStatus {
  return (TRIP_PAYMENT_STATUSES as readonly string[]).includes(value)
    ? (value as TripPaymentStatus)
    : "not_started";
}

/** Offline client payment tracking on the trip (record-only). */
export function JourneyPaymentPanel({
  journey,
  canWrite,
}: JourneyPaymentPanelProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(
    journey.amountReceived == null ? "" : String(journey.amountReceived),
  );
  const [status, setStatus] = useState<TripPaymentStatus>(
    asPaymentStatus(journey.paymentStatus),
  );
  const [amountError, setAmountError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function startEdit() {
    setAmount(journey.amountReceived == null ? "" : String(journey.amountReceived));
    setStatus(asPaymentStatus(journey.paymentStatus));
    setAmountError(null);
    setEditing(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    const trimmed = amount.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed != null && (!Number.isFinite(parsed) || parsed < 0)) {
      setAmountError(copy.amountInvalid);
      return;
    }
    setAmountError(null);
    setLoading(true);
    try {
      const response = await updateJourneyPayment(journey.id, {
        ...(parsed != null ? { amount_received: parsed } : {}),
        payment_status: status,
      });
      if (response.message) showSuccessToast(response.message);
      setEditing(false);
      router.refresh();
    } catch (error) {
      showApiError(error);
    } finally {
      setLoading(false);
    }
  }

  const amountLabel = journey.sellCurrency
    ? `${copy.received} (${journey.sellCurrency.trim().toUpperCase()})`
    : copy.received;

  return (
    <div id="client-payment" className="scroll-mt-24">
    <ContentSection
      title={copy.title}
      description={copy.description}
      className="min-w-0"
      action={
        canWrite && !editing ? (
          <button
            type="button"
            onClick={startEdit}
            className={cn(studioButtonClass("secondary", "sm"))}
          >
            {copy.edit}
          </button>
        ) : null
      }
    >
      {editing ? (
        <form onSubmit={handleSave} className="space-y-3 px-5 py-4 sm:px-6">
          <p className="text-sm text-ink">
            {copy.clientPrice}: {journey.clientPriceLabel}
          </p>
          <p className="text-sm text-ink-muted">
            {copy.currency}: {journey.paymentCurrencyLabel}
          </p>
          <label className="block text-sm font-medium text-ink" htmlFor="trip-payment-amount">
            {amountLabel}
            <input
              id="trip-payment-amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setAmountError(null);
              }}
              aria-invalid={amountError != null}
              aria-describedby={
                amountError ? "trip-payment-amount-error" : "trip-payment-amount-hint"
              }
              className={`mt-1 ${studioControl.field}`}
              placeholder={journey.sellCurrency ?? copy.received}
            />
          </label>
          <p id="trip-payment-amount-hint" className="text-sm text-ink-muted">
            {copy.amountBlankKeeps}
          </p>
          {amountError ? (
            <p id="trip-payment-amount-error" className="text-sm text-danger-ink" role="alert">
              {amountError}
            </p>
          ) : null}
          <label className="block text-sm font-medium text-ink" htmlFor="trip-payment-status">
            {copy.status}
            <select
              id="trip-payment-status"
              value={status}
              onChange={(event) => setStatus(asPaymentStatus(event.target.value))}
              className={`mt-1 ${studioControl.field}`}
            >
              <option value="not_started">{copy.notStarted}</option>
              <option value="partial">{copy.partial}</option>
              <option value="paid">{copy.paid}</option>
              <option value="overdue">{copy.overdue}</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setAmount(
                  journey.amountReceived == null
                    ? ""
                    : String(journey.amountReceived),
                );
                setStatus(asPaymentStatus(journey.paymentStatus));
                setAmountError(null);
                setEditing(false);
              }}
              className={cn(studioButtonClass("secondary", "sm"))}
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={loading}
              className={cn(studioButtonClass("primary", "sm"))}
            >
              {loading ? copy.saving : copy.save}
            </button>
          </div>
        </form>
      ) : (
        <div className="divide-y divide-border/70">
          <DetailField
            icon={LuBanknote}
            label={copy.clientPrice}
            value={journey.clientPriceLabel}
          />
          <DetailField
            icon={LuBanknote}
            label={copy.received}
            value={journey.receivedLabel}
          />
          <DetailField
            icon={LuBanknote}
            label={copy.due}
            value={journey.dueLabel}
          />
          <DetailField
            icon={LuWallet}
            label={copy.currency}
            value={journey.paymentCurrencyLabel}
          />
          <DetailField
            icon={LuWallet}
            label={copy.status}
            value={journey.paymentStatusLabel}
          />
          {journey.paymentTerms.length > 0 ? (
            <DetailField
              icon={LuWallet}
              label={copy.quoteTerms}
              value={journey.paymentTerms.join(" · ")}
            />
          ) : null}
        </div>
      )}
      {journey.paymentNotes.length > 0 ? (
        <ul className="space-y-1 px-5 py-4 sm:px-6">
          {journey.paymentNotes.map((note) => (
            <li key={note} className="text-sm text-ink-muted">
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </ContentSection>
    </div>
  );
}

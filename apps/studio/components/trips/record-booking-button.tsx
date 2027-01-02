"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Modal, ModalButton, modalFieldClassName, studioButtonClass } from "@/components/ui";
import { tripDetailCopy } from "@/config/page-copy";
import { recordQuoteBooking } from "@/lib/api/trips";
import { showApiError, showSuccessToast } from "@/lib/feedback/toast";
import type { JourneyPageModel } from "@/lib/trips/get-journey";

type RecordBookingButtonProps = {
  tripId: string;
  rateRef: string;
  /** Room and hotel, for the heading. */
  room: string;
  cost: number;
  currency: string;
  /** Last live check, when it found a different cost than the quote. */
  checkedCost: number | null;
  checkedCurrency: string | null;
  /** True while the quote is with the client, so saving also accepts it. */
  marksYes: boolean;
  stays: JourneyPageModel["stayOptions"];
  /** True when dates do not match exactly one stay. */
  stayNeeded: boolean;
  /** Empty when the dates do not decide the stay. */
  defaultStayId: string;
};

/** After the hotel is booked: save its confirmation number as a confirmed booking. */
export function RecordBookingButton(props: RecordBookingButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={studioButtonClass("primary", "sm")}
      >
        Record booking
      </button>
      {open ? <RecordBookingDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function RecordBookingDialog({
  tripId,
  rateRef,
  room,
  cost,
  currency,
  checkedCost,
  checkedCurrency,
  marksYes,
  stays,
  stayNeeded,
  defaultStayId,
  onClose,
}: RecordBookingButtonProps & { onClose: () => void }) {
  const router = useRouter();
  const formId = useId();
  const costMustBeEntered = checkedCost != null;
  const [reference, setReference] = useState("");
  const [booked, setBooked] = useState(costMustBeEntered ? "" : String(cost));
  const [deadline, setDeadline] = useState("");
  const [stayId, setStayId] = useState(defaultStayId);
  const [loading, setLoading] = useState(false);

  const amount = Number(booked);
  const ready =
    reference.trim() !== "" &&
    Number.isFinite(amount) &&
    amount > 0 &&
    (!stayNeeded || stayId !== "");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setLoading(true);
    try {
      const sendCost = costMustBeEntered || amount !== cost;
      const response = await recordQuoteBooking(tripId, {
        rate_ref: rateRef,
        confirmation_number: reference.trim(),
        ...(sendCost ? { cost: amount } : {}),
        ...(deadline ? { cancellation_deadline: deadline } : {}),
        ...(stayNeeded && stayId ? { leg_id: stayId } : {}),
      });
      showSuccessToast(response.message ?? "Booking recorded.");
      onClose();
      router.refresh();
    } catch (error) {
      showApiError(error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Record booking"
      description={`${room}. Book it with the hotel or in Sabre first. This only saves the record.${
        marksYes ? ` ${tripDetailCopy.recordMarksYes}` : ""
      }`}
      footer={
        <>
          <ModalButton onClick={onClose} disabled={loading}>
            Cancel
          </ModalButton>
          <ModalButton type="submit" form={formId} variant="primary" disabled={loading || !ready}>
            {loading ? "Saving…" : "Save booking"}
          </ModalButton>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
        <label className="block text-sm font-medium text-ink">
          Confirmation number
          <input
            autoFocus
            required
            maxLength={120}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            className={modalFieldClassName}
          />
        </label>
        <label className="block text-sm font-medium text-ink">
          Our booked cost, whole stay ({currency})
          <input
            inputMode="decimal"
            required
            value={booked}
            onChange={(event) => setBooked(event.target.value)}
            className={modalFieldClassName}
          />
        </label>
        {costMustBeEntered ? (
          <p className="text-xs text-warning-ink">
            The quote has {currency} {cost}. The last price check found {checkedCurrency ?? currency}{" "}
            {checkedCost}. Type the cost you booked.
          </p>
        ) : null}
        <label className="block text-sm font-medium text-ink">
          Free cancellation until (if different from the quote)
          <input
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
            className={modalFieldClassName}
          />
        </label>
        {stayNeeded ? (
          <label className="block text-sm font-medium text-ink">
            Stay
            <select
              required
              value={stayId}
              onChange={(event) => setStayId(event.target.value)}
              className={modalFieldClassName}
            >
              <option value="">Choose the stay</option>
              {stays.map((stay) => (
                <option key={stay.id} value={stay.id}>
                  {stay.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </form>
    </Modal>
  );
}

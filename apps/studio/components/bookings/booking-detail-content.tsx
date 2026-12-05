"use client";

import Link from "next/link";
import { createElement } from "react";
import {
  LuArrowLeft,
  LuCheck,
  LuEllipsis,
  LuPencil,
} from "react-icons/lu";

import {
  ConfirmDialog,
  DirectoryBackLink,
  PageStack,
  PageToolbar,
  SnapshotCard,
  studioButtonClass,
  ToolbarMenu,
} from "@/components/ui";
import { Modal, ModalButton, modalFieldClassName } from "@/components/ui/modal";
import type { BookingDetail } from "@/lib/bookings/booking-detail";
import {
  displayOrDash,
  formatBookingMoney,
  formatBookingStatus,
  resolveBookingDeadline,
} from "@/lib/bookings/booking-format";
import { tripBuilderOwnsStay } from "@/lib/bookings/trip-builder-booking";
import { getBookingConfirmConfig } from "@/lib/bookings/confirm-dialog-config";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { BookingActivityPanel } from "./booking-activity-panel";
import { BookingCommercialPanel } from "./booking-commercial-panel";
import { bookingServiceIcon } from "./booking-detail-icons";
import {
  clientTripLine,
  datesLine,
  deadlineHint,
  serviceSubtitle,
  truncateMiddle,
} from "./booking-detail-shared";
import { BookingDetailTabs } from "./booking-detail-tabs";
import {
  BookingEditSectionDialog,
  type BookingEditSection,
} from "./booking-edit-section-dialog";
import { BookingNotesPanel } from "./booking-notes-panel";
import { BookingOverviewPanel } from "./booking-overview-panel";
import { BookingPolicyPanel } from "./booking-policy-panel";
import { BookingStatusPill, BookingVipBadge } from "./booking-status-pill";
import { BookingTravellerDialog } from "./booking-traveller-dialog";
import { BookingTravellersPanel } from "./booking-travellers-panel";
import { useBookingDetail } from "./use-booking-detail";

type BookingDetailContentProps = {
  initialDetail: BookingDetail;
  canWrite: boolean;
  ownerOptions?: Array<{ id: string; name: string }>;
};

const EDIT_MENU_ITEMS: Array<{ section: BookingEditSection; label: string }> = [
  { section: "reservation", label: "Reservation" },
  { section: "service_details", label: "Stay / service details" },
  { section: "commercial", label: "Commercial" },
  { section: "policy", label: "Policy & status" },
  { section: "notes", label: "Internal notes" },
  { section: "context", label: "Context (trip & owner)" },
];

const LIFECYCLE_STATUSES = new Set(["pending", "on_hold", "confirmed"]);

/** Booking detail — hero, snapshot strip, tabbed sections, section edit. */
export function BookingDetailContent({
  initialDetail,
  canWrite,
  ownerOptions = [],
}: BookingDetailContentProps) {
  const state = useBookingDetail({ initialDetail });
  const {
    detail,
    setDetail,
    activeTab,
    setActiveTab,
    editSection,
    setEditSection,
    confirmAction,
    setConfirmAction,
    closeConfirm,
    cancelReason,
    setCancelReason,
    actionLoading,
    handleConfirmBooking,
    handleCancelBooking,
    handleAmendBooking,
    handleSoftDeleteBooking,
    handleAssignOwner,
    travellerDialogOpen,
    setTravellerDialogOpen,
    setEditingTravellerId,
    editingTraveller,
    travellerBusy,
    handleSaveTraveller,
    handleDeleteTraveller,
    requestDeleteTraveller,
    pendingDeleteTravellerName,
  } = state;

  const {
    booking,
    travellers,
    trip,
    recent_audit: recentAudit,
    recent_audit_total,
  } = detail;
  const canEdit = canWrite && booking.status !== "superseded";
  const needsConfirm =
    booking.status === "pending" || booking.status === "on_hold";
  const canLifecycle = canEdit && LIFECYCLE_STATUSES.has(booking.status);

  const deadline = resolveBookingDeadline(
    booking.cancellation_deadline,
    booking.ticket_time_limit,
  );
  const stay = datesLine(
    booking.start_date,
    booking.end_date,
    booking.nights,
    booking.service_type,
  );
  const stayPriceLabel = formatBookingMoney(booking.sell_amount, booking.currency);
  const tripPriceLabel = trip
    ? formatBookingMoney(trip.sell_total, trip.sell_currency)
    : null;
  const stayOwned = tripBuilderOwnsStay(booking);
  const refLabel = displayOrDash(booking.supplier_ref);
  const deadlineUrgent =
    deadline.kind === "cancel" || deadline.kind === "ticket";

  const confirmConfig = getBookingConfirmConfig({
    action:
      confirmAction === "cancel" || confirmAction == null
        ? null
        : confirmAction,
    hasSupplierRef: Boolean(booking.supplier_ref?.trim()),
    travellerName: pendingDeleteTravellerName,
  });

  return (
    <PageStack className="min-w-0">
      <div>
        <DirectoryBackLink
          href={pageRoutes.bookings}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition hover:text-ink"
        >
          <LuArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          All bookings
        </DirectoryBackLink>
      </div>

      {booking.status === "superseded" ? (
        <div className="rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-sm text-warning-ink">
          <p>
            This booking was superseded by an amend. Edits are locked on this
            version.
          </p>
          {booking.successor_booking_id ? (
            <Link
              href={pageRoutes.booking(booking.successor_booking_id)}
              className="mt-2 inline-flex font-semibold underline-offset-2 hover:underline"
            >
              Open current version
            </Link>
          ) : (
            <p className="mt-2 text-warning-ink">
              Find the current version in the bookings directory.
            </p>
          )}
        </div>
      ) : null}

      <PageToolbar className="min-w-0 overflow-hidden">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-avatar-hero text-avatar-hero-ink shadow-sm sm:h-16 sm:w-16">
              {createElement(bookingServiceIcon(booking.service_type), {
                className: "h-5 w-5 sm:h-7 sm:w-7",
                strokeWidth: 1.5,
                "aria-hidden": true,
              })}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="studio-type-entity max-w-full wrap-break-word text-ink">
                  {booking.title}
                </h2>
                <BookingStatusPill status={booking.status} />
                {booking.vip_flag ? <BookingVipBadge /> : null}
              </div>

              <p className="studio-type-meta mt-1 wrap-break-word text-ink-muted">
                {serviceSubtitle(booking)}
              </p>

              <p className="studio-type-meta mt-2 wrap-break-word text-ink-muted">
                {clientTripLine(booking)}
              </p>

              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold">
                {booking.client ? (
                  <Link
                    href={pageRoutes.client(booking.client.id)}
                    className="text-ink-muted underline-offset-2 transition hover:text-ink hover:underline"
                  >
                    Open client
                  </Link>
                ) : null}
                {booking.trip_id ? (
                  <Link
                    href={pageRoutes.trip(booking.trip_id)}
                    className="text-ink-muted underline-offset-2 transition hover:text-ink hover:underline"
                  >
                    Open trip
                  </Link>
                ) : null}
              </div>

              {refLabel !== "—" ? (
                <p className="mt-2 max-w-full text-xs text-ink-muted">
                  Confirmation ref{" "}
                  <span
                    className="inline-block max-w-full wrap-break-word font-mono font-medium text-ink"
                    title={refLabel}
                  >
                    {truncateMiddle(refLabel, 42)}
                  </span>
                </p>
              ) : canEdit ? (
                <button
                  type="button"
                  onClick={() => setEditSection("commercial")}
                  className="mt-2 text-pretty text-left text-xs font-medium text-warning-ink underline-offset-2 transition hover:underline"
                >
                  Missing supplier reference — add confirmation / PNR
                </button>
              ) : (
                <p className="mt-2 text-pretty text-xs font-medium text-warning-ink">
                  Missing supplier reference — add one when you confirm.
                </p>
              )}
            </div>
          </div>

          <div className="flex w-full flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end lg:w-auto lg:shrink-0">
            {canEdit && needsConfirm ? (
              <button
                type="button"
                onClick={() => {
                  if (!booking.supplier_ref?.trim()) {
                    setEditSection("commercial");
                    return;
                  }
                  setConfirmAction("confirm");
                }}
                className={cn(
                  studioButtonClass("success", "sm"),
                  "w-full justify-center sm:w-auto",
                )}
              >
                <LuCheck className="h-3.5 w-3.5" aria-hidden />
                Confirm hotel booking
              </button>
            ) : null}
            {canEdit ? (
              <ToolbarMenu
                menuClassName="min-w-[12rem]"
                items={EDIT_MENU_ITEMS.filter(
                  (item) => item.section !== "reservation" || !stayOwned,
                ).map((item) => ({
                  key: item.section,
                  label: item.label,
                  onClick: () => setEditSection(item.section),
                }))}
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    className={cn(
                      studioButtonClass("secondary", "sm"),
                      "w-full justify-center sm:w-auto",
                    )}
                    aria-expanded={open}
                  >
                    <LuPencil className="h-3.5 w-3.5" aria-hidden />
                    Edit
                  </button>
                )}
              />
            ) : null}
            {canEdit ? (
              <ToolbarMenu
                items={[
                  ...(canLifecycle
                    ? [
                        {
                          key: "amend",
                          label: "Amend booking",
                          onClick: () => setConfirmAction("amend" as const),
                        },
                        {
                          key: "cancel",
                          label: "Cancel booking",
                          onClick: () => setConfirmAction("cancel" as const),
                          danger: true,
                        },
                      ]
                    : []),
                  {
                    key: "delete",
                    label: "Remove from ledger",
                    onClick: () => setConfirmAction("delete"),
                    danger: true,
                  },
                ]}
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface-raised text-ink-muted transition hover:bg-surface-hover hover:text-ink"
                    aria-label="More actions"
                    aria-expanded={open}
                  >
                    <LuEllipsis className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              />
            ) : null}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SnapshotCard
            label="Travel dates"
            value={stay.value}
            hint={stay.hint}
          />
          <SnapshotCard
            label="Status"
            value={formatBookingStatus(booking.status)}
            hint={
              needsConfirm ? "Awaiting confirmation" : "Current lifecycle stage"
            }
          />
          <SnapshotCard
            label="Next deadline"
            value={deadline.label}
            hint={deadlineHint(deadline.kind)}
            className={
              deadlineUrgent
                ? "border-warning-line bg-warning-soft [&_*]:text-warning-ink"
                : undefined
            }
          />
          <SnapshotCard
            label="Stay client price"
            value={stayPriceLabel ?? "—"}
            hint={
              tripPriceLabel
                ? `Trip total ${tripPriceLabel}`
                : booking.currency?.trim().toUpperCase() || "Commercial snapshot"
            }
          />
        </div>
      </PageToolbar>

      <BookingDetailTabs
        activeTab={activeTab}
        onTabChange={setActiveTab}
        counts={{
          travellers: travellers.length,
          activity: recentAudit.length,
        }}
      />

      <div
        role="tabpanel"
        aria-label={`${activeTab} section`}
        className="min-w-0"
      >
        {activeTab === "overview" ? (
          <BookingOverviewPanel
            booking={booking}
            travellerCount={travellers.length}
            canWrite={canEdit}
            onOpenTab={setActiveTab}
            onEditSection={setEditSection}
          />
        ) : null}
        {activeTab === "travellers" ? (
          <BookingTravellersPanel
            travellers={travellers}
            canWrite={canEdit}
            busy={travellerBusy}
            onAdd={() => {
              setEditingTravellerId(null);
              setTravellerDialogOpen(true);
            }}
            onEdit={(travellerId) => {
              setEditingTravellerId(travellerId);
              setTravellerDialogOpen(true);
            }}
            onDelete={requestDeleteTraveller}
          />
        ) : null}
        {activeTab === "commercial" ? (
          <BookingCommercialPanel
            booking={booking}
            trip={trip}
            canWrite={canEdit}
            onEditSection={setEditSection}
          />
        ) : null}
        {activeTab === "policy" ? (
          <BookingPolicyPanel
            booking={booking}
            canWrite={canEdit}
            onEditSection={setEditSection}
          />
        ) : null}
        {activeTab === "notes" ? (
          <BookingNotesPanel
            booking={booking}
            canWrite={canEdit}
            onEditSection={setEditSection}
          />
        ) : null}
        {activeTab === "activity" ? (
          <BookingActivityPanel
            booking={booking}
            initialActivity={recentAudit}
            initialTotal={recent_audit_total}
          />
        ) : null}
      </div>

      {editSection ? (
        <BookingEditSectionDialog
          open
          section={editSection}
          detail={detail}
          ownerOptions={ownerOptions}
          actionLoading={actionLoading}
          onClose={() => setEditSection(null)}
          onSuccess={setDetail}
          onAssignOwner={async (ownerId) => {
            await handleAssignOwner({ relationship_owner_id: ownerId });
          }}
        />
      ) : null}

      {travellerDialogOpen ? (
        <BookingTravellerDialog
          traveller={editingTraveller}
          loading={travellerBusy}
          onClose={() => {
            setTravellerDialogOpen(false);
            setEditingTravellerId(null);
          }}
          onSave={handleSaveTraveller}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmConfig)}
        loading={
          confirmAction === "delete_traveller" ? travellerBusy : actionLoading
        }
        config={confirmConfig}
        onClose={closeConfirm}
        onConfirm={() => {
          if (confirmAction === "confirm") void handleConfirmBooking();
          else if (confirmAction === "amend") void handleAmendBooking();
          else if (confirmAction === "delete") void handleSoftDeleteBooking();
          else if (confirmAction === "delete_traveller")
            void handleDeleteTraveller();
        }}
      />

      {confirmAction === "cancel" ? (
        <Modal
          open
          onClose={closeConfirm}
          title="Cancel this booking?"
          description="This keeps the record for history. Add a short ops reason."
          footer={
            <>
              <ModalButton
                onClick={closeConfirm}
                disabled={actionLoading}
                className="w-full sm:w-auto"
              >
                Keep booking
              </ModalButton>
              <ModalButton
                variant="danger"
                disabled={actionLoading || !cancelReason.trim()}
                className="w-full sm:w-auto"
                onClick={() => handleCancelBooking()}
              >
                {actionLoading ? "Cancelling…" : "Cancel booking"}
              </ModalButton>
            </>
          }
        >
          <div className="px-5 py-5">
            <label htmlFor="cancel-reason" className="block">
              <span className="text-sm font-medium text-ink">
                Cancellation reason
              </span>
              <textarea
                id="cancel-reason"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                rows={3}
                className={cn(modalFieldClassName, "mt-1.5 resize-y")}
                placeholder="e.g. Guest cancelled — refund pending"
              />
            </label>
          </div>
        </Modal>
      ) : null}
    </PageStack>
  );
}

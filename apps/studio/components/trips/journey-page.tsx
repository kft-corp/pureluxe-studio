"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { IconType } from "react-icons";
import {
  LuArrowLeft,
  LuBanknote,
  LuCarFront,
  LuCoins,
  LuFileText,
  LuHotel,
  LuLuggage,
  LuMinus,
  LuPlane,
} from "react-icons/lu";

import { ClientVipBadge } from "@/components/clients/client-vip-badge";
import { JourneyAdvisorPath } from "@/components/trips/journey-advisor-path";
import { JourneyHeroActions, JourneyQuoteFileButtons } from "@/components/trips/journey-actions";
import {
  JourneyDetailTabs,
  parseJourneyDetailTab,
  type JourneyDetailTab,
} from "@/components/trips/journey-detail-tabs";
import { JourneyPaymentPanel } from "@/components/trips/journey-payment-panel";
import { JourneySavedQuote } from "@/components/trips/journey-saved-quote";
import { JourneyPhasePill } from "@/components/trips/journey-phase-pill";
import {
  ContentSection,
  DetailField,
  DirectoryBackLink,
  PageStack,
  PageToolbar,
  SnapshotCard,
  studioButtonClass,
} from "@/components/ui";
import type { JourneyPageModel, JourneyStop, JourneyStopKind } from "@/lib/trips/get-journey";
import { tripDetailCopy } from "@/config/page-copy";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

const STOP_ICONS: Record<JourneyStopKind, IconType> = {
  flight: LuPlane,
  stay: LuHotel,
  transfer: LuCarFront,
  gap: LuMinus,
};

const STOP_LABELS: Record<JourneyStopKind, string> = {
  flight: "Flight",
  stay: "Hotel",
  transfer: "Transfer",
  gap: "Between stays",
};

export function JourneyPage({
  journey,
  canWrite,
  canBook,
  canRestoreQuote,
}: {
  journey: JourneyPageModel;
  canWrite: boolean;
  /** May record a booking from the saved quote. */
  canBook: boolean;
  canRestoreQuote: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = parseJourneyDetailTab(searchParams.get("tab"));

  const meta = [
    journey.partyLabel,
    journey.ownerName ? `Owner ${journey.ownerName}` : "No owner",
  ];

  const setTab = useCallback(
    (next: JourneyDetailTab) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === "path") {
        params.delete("tab");
      } else {
        params.set("tab", next);
      }
      const search = params.toString();
      router.replace(search ? `${pathname}?${search}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    if (searchParams.get("tab")) return;
    const next = parseJourneyDetailTab(null, window.location.hash);
    if (next === "quote" || next === "payment") setTab(next);
  }, [searchParams, setTab]);

  return (
    <PageStack className="min-w-0">
      <div>
        <DirectoryBackLink
          href={pageRoutes.trips}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition hover:text-ink"
        >
          <LuArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          All trips
        </DirectoryBackLink>
      </div>

      <PageToolbar className="min-w-0 overflow-hidden">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-ink shadow-sm sm:h-16 sm:w-16">
              <LuLuggage className="h-5 w-5 sm:h-7 sm:w-7" strokeWidth={1.5} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="studio-type-entity max-w-full wrap-break-word text-ink">
                  {journey.title}
                </h2>
                <JourneyPhasePill journey={journey} />
                <ClientVipBadge tier={journey.tierSlug} />
              </div>
              <p className="studio-type-meta mt-1 wrap-break-word text-ink-muted">
                {journey.routeLabel ?? "Places not set yet"}
              </p>
              <p className="studio-type-meta mt-2 wrap-break-word text-ink-muted">
                {journey.clientId && journey.clientName ? (
                  <Link
                    href={pageRoutes.client(journey.clientId)}
                    className="font-medium text-ink underline-offset-2 transition hover:underline"
                  >
                    {journey.clientName}
                  </Link>
                ) : (
                  <span>{journey.clientName ?? "No client"}</span>
                )}
                {meta.map((item) => (
                  <span key={item}> · {item}</span>
                ))}
              </p>
            </div>
          </div>

          <JourneyHeroActions
            tripId={journey.id}
            status={journey.status}
            quoteReady={journey.quoteReady}
            quoteFile={journey.quoteFile || journey.quoteSaved}
            quoteSaved={journey.quoteSaved}
            quotePriceCheckNeeded={journey.quotePriceCheckNeeded}
            canWrite={canWrite}
            staysConfirmed={journey.advisorPath.staysConfirmed}
            paymentStatus={journey.paymentStatus}
          />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SnapshotCard
            label="Travel dates"
            value={journey.datesLabel ?? "Not set"}
            hint={journey.nightsLabel ?? tripDetailCopy.datesUnset}
          />
          <SnapshotCard label="Stage" value={journey.stageLabel} hint={journey.travelLabel} />
          <SnapshotCard
            label="Now"
            value={
              journey.advisorPath.progressLabel?.replace(/^Step \d+ of \d+ · /, "") ??
              journey.nextStep
            }
            hint={journey.advisorPath.progressLabel ?? "What to do next"}
            wrap
          />
          <SnapshotCard
            label={journey.clientPriceCardLabel}
            value={journey.sellLabel}
            hint={journey.priceHint}
          />
        </div>
      </PageToolbar>

      <JourneyDetailTabs
        activeTab={tab}
        onTabChange={setTab}
        travellerCount={journey.travellers.length}
      />

      <div
        role="tabpanel"
        id="journey-tab-panel"
        aria-labelledby={`journey-tab-${tab}`}
        className="min-w-0"
      >
        {tab === "path" ? <JourneyAdvisorPath journey={journey} /> : null}
        {tab === "quote" ? (
          <div className="grid min-w-0 gap-5">
            <JourneySavedQuote
              journey={journey}
              canBook={canBook}
              canRestore={canRestoreQuote}
            />
            {journey.documents.length > 0 || !journey.quoteSaved ? (
              <DocumentsSection journey={journey} />
            ) : null}
          </div>
        ) : null}
        {tab === "itinerary" ? (
          <ContentSection
            title={tripDetailCopy.itinerary.title}
            description={tripDetailCopy.itinerary.description}
            className="min-w-0"
          >
            {journey.stops.length === 0 ? (
              <p className="px-5 py-8 text-sm text-ink-muted sm:px-6">
                {tripDetailCopy.itinerary.empty}
              </p>
            ) : (
              <ol>
                {journey.stops.map((stop, index) => (
                  <JourneyStopRow
                    key={stop.id}
                    stop={stop}
                    last={index === journey.stops.length - 1}
                  />
                ))}
              </ol>
            )}
          </ContentSection>
        ) : null}
        {tab === "travellers" ? (
          <ContentSection
            title={tripDetailCopy.travellers.title}
            description={tripDetailCopy.travellers.description}
            count={journey.travellers.length || undefined}
          >
            {journey.travellers.length === 0 ? (
              <div className="px-5 py-8 sm:px-6">
                <p className="text-sm text-ink-muted">{tripDetailCopy.travellers.empty}</p>
              </div>
            ) : (
              <>
                {journey.partySummary || journey.stayPartyHint ? (
                  <div className="border-b border-border/70 px-5 py-3 sm:px-6">
                    {journey.partySummary ? (
                      <p className="text-sm text-ink-muted">{journey.partySummary}</p>
                    ) : null}
                    {journey.stayPartyHint ? (
                      <p className="mt-1 text-sm text-warning-ink">{journey.stayPartyHint}</p>
                    ) : null}
                  </div>
                ) : null}
                <ul className="divide-y divide-border/70">
                  {journey.travellers.map((person) => (
                    <li
                      key={person.id}
                      className="flex items-baseline justify-between gap-3 px-5 py-3.5 sm:px-6"
                    >
                      {person.id ? (
                        <Link
                          href={pageRoutes.client(person.id)}
                          className="min-w-0 wrap-break-word text-sm font-medium text-ink underline-offset-2 transition hover:underline"
                        >
                          {person.name}
                        </Link>
                      ) : (
                        <span className="min-w-0 wrap-break-word text-sm font-medium text-ink">
                          {person.name}
                        </span>
                      )}
                      <span className="shrink-0 text-xs text-ink-muted">
                        {[person.roleLabel, person.familyLabel, person.ageLabel]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </ContentSection>
        ) : null}
        {tab === "price" ? (
          <ContentSection
            title={tripDetailCopy.price.title}
            description={tripDetailCopy.price.description}
          >
            <div className="divide-y divide-border/70">
              <DetailField
                icon={LuBanknote}
                label={tripDetailCopy.price.clientPrice}
                value={journey.clientPriceLabel}
              />
              {journey.quoteTotalLabel ? (
                <DetailField
                  icon={LuBanknote}
                  label={tripDetailCopy.price.quoteTotal}
                  value={journey.quoteTotalLabel}
                />
              ) : null}
              <DetailField
                icon={LuCoins}
                label={tripDetailCopy.price.supplierCost}
                value={journey.costLabel ?? "—"}
              />
              <DetailField
                icon={LuBanknote}
                label={tripDetailCopy.price.tripMargin}
                value={journey.marginLabel ?? "—"}
              />
              <DetailField
                icon={LuCoins}
                label={tripDetailCopy.price.tax}
                value={journey.taxLabel ?? "—"}
              />
              <DetailField
                icon={LuBanknote}
                label={tripDetailCopy.price.currency}
                value={journey.currencyLabel ?? tripDetailCopy.price.notSet}
              />
              <DetailField
                icon={LuFileText}
                label={tripDetailCopy.price.pricing}
                value={journey.pricingLabel}
              />
            </div>
            {journey.priceNotes.length > 0 ? (
              <ul className="space-y-1 px-5 py-4 sm:px-6">
                {journey.priceNotes.map((note) => (
                  <li key={note} className="text-sm text-ink-muted">
                    {note}
                  </li>
                ))}
              </ul>
            ) : null}
          </ContentSection>
        ) : null}
        {tab === "payment" ? (
          <JourneyPaymentPanel journey={journey} canWrite={canWrite} />
        ) : null}
      </div>
    </PageStack>
  );
}

function DocumentsSection({ journey }: { journey: JourneyPageModel }) {
  return (
    <ContentSection
      title={tripDetailCopy.documentsTitle}
      description={tripDetailCopy.documentsDescription}
    >
      {journey.documents.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-muted sm:px-6">
          {tripDetailCopy.documentsEmpty}
        </p>
      ) : (
        <ul className="divide-y divide-border/70">
          {journey.documents.map((document) => (
            <li key={document.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted">
                <LuFileText className="h-3.5 w-3.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{document.label}</p>
                {document.stale && journey.status === "building" ? (
                  <p className="text-xs text-warning-ink">{tripDetailCopy.documentStale}</p>
                ) : (
                  <p className="text-xs text-ink-muted">
                    {journey.status === "building" || journey.status === "cancelled"
                      ? document.statusLabel
                      : "The copy the client has"}
                  </p>
                )}
              </div>
              {journey.quoteFile ? <JourneyQuoteFileButtons tripId={journey.id} /> : null}
            </li>
          ))}
        </ul>
      )}
    </ContentSection>
  );
}

function JourneyStopRow({ stop, last }: { stop: JourneyStop; last: boolean }) {
  const Icon = STOP_ICONS[stop.kind];
  const quiet = stop.kind === "gap";

  return (
    <li className="relative flex gap-4 px-5 py-4 sm:px-6">
      {last ? null : (
        <span
          className="absolute top-9 bottom-0 left-10 w-px -translate-x-1/2 bg-border sm:left-11"
          aria-hidden
        />
      )}
      <span
        className={cn(
          "relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
          quiet
            ? "border-border bg-surface text-ink-muted"
            : stop.complete
              ? "border-ink bg-ink text-surface"
              : "border-dashed border-border bg-surface text-ink-muted",
        )}
      >
        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 items-start justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
            {STOP_LABELS[stop.kind]}
          </p>
          <p className={cn("mt-1 wrap-break-word text-sm font-semibold leading-snug", quiet ? "text-ink-muted" : "text-ink")}>
            {stop.title}
          </p>
          {stop.detail ? (
            <p className="mt-0.5 wrap-break-word text-sm text-ink-muted">{stop.detail}</p>
          ) : null}
          {stop.rooms.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {stop.rooms.map((room, roomIndex) => (
                <li key={`${stop.id}-room-${roomIndex}`} className="wrap-break-word text-sm text-ink">
                  {room.bookingId ? (
                    <Link
                      href={pageRoutes.booking(room.bookingId)}
                      className="underline-offset-2 hover:underline"
                    >
                      {room.label}
                    </Link>
                  ) : (
                    room.label
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {stop.status || (stop.bookingId && stop.rooms.length === 0) ? (
          <div className="flex shrink-0 flex-col items-end gap-2">
            {stop.status ? <StopStatus status={stop.status} /> : null}
            {stop.bookingId && stop.rooms.length === 0 ? (
              <Link
                href={pageRoutes.booking(stop.bookingId)}
                className={studioButtonClass("secondary", "sm")}
              >
                {tripDetailCopy.itinerary.booking}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function StopStatus({ status }: { status: NonNullable<JourneyStop["status"]> }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
        status === "Confirmed" && "bg-success-soft text-success-ink ring-success-line",
        status === "Pending" && "bg-warning-soft text-warning-ink ring-warning-line",
        status !== "Confirmed" && status !== "Pending" && "bg-neutral-soft text-neutral-ink ring-neutral-line",
      )}
    >
      {status}
    </span>
  );
}


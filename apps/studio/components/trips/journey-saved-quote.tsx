import Link from "next/link";
import type { ReactNode } from "react";
import { LuChevronDown, LuLock, LuReceipt } from "react-icons/lu";

import { RecordBookingButton } from "@/components/trips/record-booking-button";
import { RestoreQuoteButton } from "@/components/trips/restore-quote-button";
import { ContentSection, EmptyState, studioButtonClass, studioFocusRing } from "@/components/ui";
import { tripDetailCopy } from "@/config/page-copy";
import { pageRoutes } from "@/lib/routes";
import type { JourneyPageModel } from "@/lib/trips/get-journey";
import type { SavedQuoteContentModel, SavedQuoteRoomModel } from "@/lib/trips/saved-quote-model";
import { cn } from "@/lib/utils/cn";

const copy = tripDetailCopy.savedQuote;

/** The saved quote: what the client reads, then our side, then earlier versions. */
export function JourneySavedQuote({
  journey,
  canBook,
  canRestore,
}: {
  journey: JourneyPageModel;
  canBook: boolean;
  canRestore: boolean;
}) {
  const quote = journey.savedQuote;
  if (!quote) {
    return (
      <ContentSection
        title={copy.title}
        description={copy.description}
        className="min-w-0"
      >
        <EmptyState icon={LuReceipt} message={tripDetailCopy.quoteEmpty} />
      </ContentSection>
    );
  }
  const canRecord = canBook && !["building", "cancelled"].includes(journey.status);
  const marksYes = journey.status === "quote_sent" || journey.status === "waiting_on_client";
  const priceCheckNeeded = quote.team.some((row) => row.priceCheckNeeded);
  const rooms = quote.hotels.flatMap((hotel) => hotel.rooms);
  const unbooked = rooms.some((room) => !quote.booked[room.rateRef]);
  const recordHint =
    unbooked && journey.status === "building"
      ? copy.recordNeedsSent
      : unbooked && !canBook && journey.status !== "cancelled"
        ? copy.recordOwnerOnly
        : null;

  function roomAction(room: SavedQuoteRoomModel, index: number) {
    const booked = quote!.booked[room.rateRef];
    if (booked) {
      return (
        <Link
          href={pageRoutes.booking(booked.bookingId)}
          className={studioButtonClass("secondary", "sm")}
        >
          {copy.booked}
          {booked.reference ? ` · ${booked.reference}` : ""}
        </Link>
      );
    }
    const team = quote!.team[index];
    if (!canRecord || !team) return null;
    return (
      <RecordBookingButton
        tripId={journey.id}
        rateRef={room.rateRef}
        room={`${room.name}, ${team.hotel}`}
        cost={team.cost}
        currency={team.currency}
        checkedCost={team.checkedCost}
        checkedCurrency={team.checkedCurrency}
        marksYes={marksYes}
        stays={journey.stayOptions}
        stayNeeded={
          journey.stayOptions.length > 0 &&
          onlyMatch(
            journey.stayOptions.filter(
              (stay) => stay.checkIn === room.checkIn && stay.checkOut === room.checkOut,
            ),
          ) === ""
        }
        defaultStayId=""
      />
    );
  }

  return (
    <div id="saved-quote" className="scroll-mt-24">
      <ContentSection
        title={copy.title}
        description={copy.description}
        className="min-w-0"
        action={
          <p className="wrap-break-word text-xs text-ink-muted">
            {copy.version} {quote.version} · {quote.sent ? quote.sentLabel : copy.notSent}
          </p>
        }
      >
        {quote.outOfDate ? (
          <p className="border-b border-border/70 px-5 py-3 text-sm text-warning-ink sm:px-6">
            {copy.outOfDateHint}
          </p>
        ) : priceCheckNeeded ? (
          <p className="border-b border-border/70 px-5 py-3 text-sm text-warning-ink sm:px-6">
            {tripDetailCopy.priceCheckNeeded}
          </p>
        ) : null}
        {recordHint ? (
          <p className="border-b border-border/70 px-5 py-3 text-sm text-ink-muted sm:px-6">
            {recordHint}
          </p>
        ) : null}
        <QuoteContent quote={quote} roomAction={roomAction} />

        <QuoteFold
          title={
            <span className="flex min-w-0 items-center gap-2">
              <LuLock className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0">
                <span className="block wrap-break-word text-sm font-semibold text-ink">
                  {copy.teamTitle}
                </span>
                <span className="mt-0.5 block wrap-break-word text-xs font-normal text-ink-muted">
                  {copy.teamHint}
                </span>
              </span>
            </span>
          }
        >
          <div className="overflow-x-auto px-5 pb-5 sm:px-6">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border/70 text-xs font-semibold tracking-wide text-ink-muted">
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamRoom}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamSource}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamCost}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamMarkup}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamSell}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamPlan}</th>
                  <th className="py-2.5 pr-4 font-semibold">{copy.teamCheck}</th>
                  <th className="py-2.5 font-semibold">{copy.teamBooked}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {quote.team.map((row) => {
                  const booked = quote.booked[row.rateRef];
                  return (
                    <tr key={row.rateRef} className="align-top">
                      <td className="py-3 pr-4">
                        <p className="wrap-break-word font-medium text-ink">{row.room}</p>
                        <p className="mt-0.5 wrap-break-word text-xs text-ink-muted">{row.hotel}</p>
                      </td>
                      <td className="py-3 pr-4 wrap-break-word text-ink-muted">{row.sourceLabel}</td>
                      <td className="py-3 pr-4 tabular-nums text-ink">{row.costLabel}</td>
                      <td className="py-3 pr-4 text-ink">{row.markupLabel}</td>
                      <td className="py-3 pr-4 tabular-nums font-medium text-ink">{row.sellLabel}</td>
                      <td className="py-3 pr-4 wrap-break-word text-ink-muted">
                        {row.ratePlan ?? "—"}
                      </td>
                      <td className="py-3 pr-4 wrap-break-word text-ink-muted">
                        {row.checkLabel}
                        {row.checkedCostLabel ? (
                          <span className="mt-0.5 block text-warning-ink">
                            {copy.checkedToday} {row.checkedCostLabel}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 wrap-break-word text-ink-muted">
                        {booked ? (
                          <Link
                            href={pageRoutes.booking(booked.bookingId)}
                            className="font-medium text-ink underline-offset-2 hover:underline"
                          >
                            {booked.reference ?? copy.booked}
                          </Link>
                        ) : (
                          copy.notBooked
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </QuoteFold>

        {quote.earlier.length > 0 ? (
          <div className="border-t border-border/70">
            <div className="px-5 py-4 sm:px-6">
              <p className="text-sm font-semibold text-ink">{copy.earlierTitle}</p>
              <p className="mt-0.5 wrap-break-word text-xs text-ink-muted">{copy.earlierHint}</p>
            </div>
            {quote.earlier.map((version) => (
              <QuoteFold
                key={version.version}
                title={
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">
                      {copy.version} {version.version}
                    </span>
                    <span className="wrap-break-word text-xs font-normal text-ink-muted">
                      {copy.saved} {version.savedLabel}
                    </span>
                    <QuotePill tone={version.sent ? "success" : "neutral"}>
                      {version.sent ? copy.sent : version.sentLabel}
                    </QuotePill>
                  </span>
                }
              >
                <QuoteContent
                  quote={version}
                  savedLabel={version.savedLabel}
                  sentLabel={version.sentLabel}
                  showStamp
                />
                {canRestore ? (
                  <div className="px-5 pb-4 sm:px-6">
                    <RestoreQuoteButton tripId={journey.id} version={version.version} />
                  </div>
                ) : null}
              </QuoteFold>
            ))}
          </div>
        ) : null}
      </ContentSection>
    </div>
  );
}

function onlyMatch(stays: JourneyPageModel["stayOptions"]): string {
  return stays.length === 1 ? stays[0]!.id : "";
}

function QuoteContent({
  quote,
  savedLabel,
  sentLabel,
  showStamp = false,
  roomAction,
}: {
  quote: SavedQuoteContentModel;
  savedLabel?: string;
  sentLabel?: string;
  showStamp?: boolean;
  /** Buttons for a room. index counts rooms across the whole quote. */
  roomAction?: (room: SavedQuoteRoomModel, index: number) => ReactNode;
}) {
  return (
    <div className="px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="studio-type-section wrap-break-word text-ink">{quote.title}</h3>
          {showStamp && savedLabel && sentLabel ? (
            <p className="studio-type-meta mt-2 wrap-break-word text-ink-muted">
              {copy.saved} {savedLabel} · {sentLabel}
            </p>
          ) : null}
          {quote.intro ? (
            <p className="mt-3 max-w-3xl whitespace-pre-line wrap-break-word text-sm leading-relaxed text-ink">
              {quote.intro}
            </p>
          ) : null}
        </div>
        {quote.totalLabel ? (
          <div className="min-w-[10rem] rounded-xl border border-border/80 bg-surface-subtle px-4 py-3">
            <p className="studio-type-eyebrow text-ink-subtle">{copy.quoteTotal}</p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-ink">{quote.totalLabel}</p>
          </div>
        ) : quote.mixedCurrency ? (
          <p className="max-w-xs text-xs leading-relaxed text-ink-muted">{copy.mixedCurrency}</p>
        ) : null}
      </div>

      <div className="mt-6 space-y-5">
        {quote.hotels.map((hotel, hotelIndex) => {
          const firstRoomIndex = quote.hotels
            .slice(0, hotelIndex)
            .reduce((count, row) => count + row.rooms.length, 0);
          return (
            <article
              key={hotelIndex}
              className="overflow-hidden rounded-xl border border-border/70 bg-surface-raised"
            >
              <header className="border-b border-border/60 bg-surface-subtle px-4 py-3.5 sm:px-5">
                <p className="wrap-break-word text-sm font-semibold text-ink">
                  {hotel.name}
                  {hotel.city ? (
                    <span className="font-normal text-ink-muted"> · {hotel.city}</span>
                  ) : null}
                </p>
                {hotel.about ? (
                  <p className="mt-1.5 whitespace-pre-line wrap-break-word text-sm leading-relaxed text-ink-muted">
                    {hotel.about}
                  </p>
                ) : null}
                {hotel.notes.map((line, lineIndex) => (
                  <p
                    key={lineIndex}
                    className="mt-1.5 whitespace-pre-line wrap-break-word text-sm leading-relaxed text-ink-muted"
                  >
                    {line}
                  </p>
                ))}
              </header>
              <ul className="divide-y divide-border/70">
                {hotel.rooms.map((room, roomIndex) => {
                  const index = firstRoomIndex + roomIndex;
                  return (
                    <li key={index} className="px-4 py-4 sm:px-5">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="wrap-break-word text-sm font-semibold text-ink">
                            {room.name}
                          </p>
                          <p className="mt-1 wrap-break-word text-xs text-ink-muted">{room.stay}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                          <p className="text-base font-semibold tabular-nums text-ink">{room.price}</p>
                          {roomAction?.(room, index)}
                        </div>
                      </div>
                      {room.terms.length > 0 ? (
                        <dl className="mt-4 space-y-3 border-t border-border/60 pt-3.5">
                          {room.terms.map((term) => (
                            <div
                              key={term.label}
                              className="grid gap-1 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-4"
                            >
                              <dt className="studio-type-eyebrow pt-0.5 text-ink-subtle">
                                {term.label}
                              </dt>
                              <dd className="min-w-0 text-sm leading-relaxed text-ink">
                                {term.lines.length > 1 ? (
                                  <ul className="space-y-1">
                                    {term.lines.map((line, lineIndex) => (
                                      <li
                                        key={lineIndex}
                                        className="whitespace-pre-line wrap-break-word"
                                      >
                                        {line}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  term.lines.map((line, lineIndex) => (
                                    <p
                                      key={lineIndex}
                                      className="whitespace-pre-line wrap-break-word"
                                    >
                                      {line}
                                    </p>
                                  ))
                                )}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>

      {quote.extras.length > 0 ? (
        <div className="mt-5 overflow-hidden rounded-xl border border-border/70">
          <div className="flex items-center gap-2 border-b border-border/60 bg-surface-subtle px-4 py-3 sm:px-5">
            <LuReceipt className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.75} aria-hidden />
            <h3 className="text-sm font-semibold text-ink">{copy.extras}</h3>
          </div>
          <ul className="divide-y divide-border/70">
            {quote.extras.map((extra, extraIndex) => (
              <li
                key={extraIndex}
                className="flex items-start justify-between gap-4 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="wrap-break-word text-sm font-medium text-ink">{extra.title}</p>
                  {extra.details ? (
                    <p className="mt-0.5 wrap-break-word text-sm text-ink-muted">{extra.details}</p>
                  ) : null}
                </div>
                {extra.price ? (
                  <p className="shrink-0 text-sm font-medium tabular-nums text-ink">{extra.price}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {quote.notes.length > 0 ? (
        <div className="mt-5 rounded-xl border border-border/70 bg-surface-subtle px-4 py-3.5 sm:px-5">
          <p className="studio-type-eyebrow text-ink-subtle">{copy.notes}</p>
          <div className="mt-2 space-y-2">
            {quote.notes.map((line, lineIndex) => (
              <p
                key={lineIndex}
                className="whitespace-pre-line wrap-break-word text-sm leading-relaxed text-ink-muted"
              >
                {line}
              </p>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function QuoteFold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group border-t border-border/70">
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-6",
          "[&::-webkit-details-marker]:hidden",
          studioFocusRing,
        )}
      >
        {title}
        <LuChevronDown
          className="h-4 w-4 shrink-0 text-ink-muted transition group-open:rotate-180"
          strokeWidth={1.75}
          aria-hidden
        />
      </summary>
      {children}
    </details>
  );
}

function QuotePill({
  tone,
  children,
}: {
  tone: "neutral" | "success" | "warning";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
        tone === "success" && "bg-success-soft text-success-ink ring-success-line",
        tone === "warning" && "bg-warning-soft text-warning-ink ring-warning-line",
        tone === "neutral" && "bg-neutral-soft text-neutral-ink ring-neutral-line",
      )}
    >
      {children}
    </span>
  );
}

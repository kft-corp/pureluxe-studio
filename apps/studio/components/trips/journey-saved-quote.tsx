import Link from "next/link";
import type { ReactNode } from "react";

import { RecordBookingButton } from "@/components/trips/record-booking-button";
import { RestoreQuoteButton } from "@/components/trips/restore-quote-button";
import { ContentSection, studioButtonClass } from "@/components/ui";
import { pageRoutes } from "@/lib/routes";
import type { JourneyPageModel } from "@/lib/trips/get-journey";
import type { SavedQuoteContentModel, SavedQuoteRoomModel } from "@/lib/trips/saved-quote-model";

/** The quote Claude saved: what the client reads, then our side, then earlier versions. */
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
  if (!quote) return null;
  const canRecord = canBook && !["building", "cancelled"].includes(journey.status);

  function roomAction(room: SavedQuoteRoomModel, index: number) {
    const booked = quote!.booked[room.rateRef];
    if (booked) {
      return (
        <Link
          href={pageRoutes.booking(booked.bookingId)}
          className={studioButtonClass("secondary", "sm")}
        >
          Booked{booked.reference ? ` · ${booked.reference}` : ""}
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
        stays={journey.stayOptions}
        defaultStayId={
          journey.stayOptions.length === 1
            ? journey.stayOptions[0]!.id
            : onlyMatch(
                journey.stayOptions.filter(
                  (stay) => stay.checkIn === room.checkIn && stay.checkOut === room.checkOut,
                ),
              )
        }
      />
    );
  }

  return (
    <div id="saved-quote" className="scroll-mt-24">
      <ContentSection
        title="Saved quote"
        description={`Version ${quote.version} · saved ${quote.savedLabel} · ${quote.sentLabel}`}
        className="min-w-0"
        action={
          quote.outOfDate ? (
            <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning-ink ring-1 ring-inset ring-warning-line">
              Out of date: trip has changed
            </span>
          ) : undefined
        }
      >
        {quote.outOfDate ? (
          <p className="border-b border-border/70 px-5 py-3 text-sm text-warning-ink sm:px-6">
            The dates, cities, or guests changed after this quote was saved. Ask Claude for new
            prices and a new version, then mark it as sent.
          </p>
        ) : null}
        <QuoteContent quote={quote} roomAction={roomAction} />

        <details className="border-t border-border/70 px-5 py-4 sm:px-6">
          <summary className="cursor-pointer text-sm font-semibold text-ink">
            Team only: cost and markup
          </summary>
          <ul className="mt-3 divide-y divide-border/70">
            {quote.team.map((row, index) => (
              <li key={index} className="py-2.5 text-sm">
                <p className="wrap-break-word font-medium text-ink">
                  {row.room}, {row.hotel}
                </p>
                <p className="mt-0.5 wrap-break-word text-ink-muted">
                  Cost {row.costLabel} · Markup {row.markupLabel}
                  {row.ratePlan ? ` · ${row.ratePlan}` : ""} · {row.checkLabel}
                </p>
              </li>
            ))}
          </ul>
        </details>

        {quote.earlier.map((version) => (
          <details key={version.version} className="border-t border-border/70">
            <summary className="cursor-pointer px-5 py-4 text-sm font-medium text-ink sm:px-6">
              Version {version.version}
              <span className="text-ink-muted">
                {" "}
                · saved {version.savedLabel} · {version.sentLabel}
              </span>
            </summary>
            <QuoteContent quote={version} />
            {canRestore ? (
              <div className="px-5 pb-4 sm:px-6">
                <RestoreQuoteButton tripId={journey.id} version={version.version} />
              </div>
            ) : null}
          </details>
        ))}
      </ContentSection>
    </div>
  );
}

function onlyMatch(stays: JourneyPageModel["stayOptions"]): string {
  return stays.length === 1 ? stays[0]!.id : "";
}

function QuoteContent({
  quote,
  roomAction,
}: {
  quote: SavedQuoteContentModel;
  /** Buttons for a room. index counts rooms across the whole quote. */
  roomAction?: (room: SavedQuoteRoomModel, index: number) => ReactNode;
}) {
  return (
    <div className="space-y-5 px-5 py-4 sm:px-6">
      <div>
        <p className="wrap-break-word text-sm font-semibold text-ink">{quote.title}</p>
        {quote.intro ? (
          <p className="mt-1 whitespace-pre-line wrap-break-word text-sm text-ink-muted">
            {quote.intro}
          </p>
        ) : null}
      </div>

      {quote.hotels.map((hotel, hotelIndex) => {
        const firstRoomIndex = quote.hotels
          .slice(0, hotelIndex)
          .reduce((count, row) => count + row.rooms.length, 0);
        return (
          <div key={hotelIndex}>
            <h3 className="wrap-break-word text-sm font-semibold text-ink">
              {hotel.name}
              {hotel.city ? <span className="font-normal text-ink-muted"> · {hotel.city}</span> : null}
            </h3>
            {[hotel.about, ...hotel.notes].filter(Boolean).map((line, lineIndex) => (
              <p key={lineIndex} className="mt-1 whitespace-pre-line wrap-break-word text-sm text-ink-muted">
                {line}
              </p>
            ))}
            <ul className="mt-2 divide-y divide-border/70 rounded-xl border border-border/70">
              {hotel.rooms.map((room, roomIndex) => {
                const index = firstRoomIndex + roomIndex;
                return (
                  <li key={index} className="px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="wrap-break-word text-sm font-medium text-ink">{room.name}</p>
                        <p className="mt-0.5 wrap-break-word text-xs text-ink-muted">{room.stay}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                        <p className="text-sm font-semibold tabular-nums text-ink">{room.price}</p>
                        {roomAction?.(room, index)}
                      </div>
                    </div>
                    {room.terms.length > 0 ? (
                      <dl className="mt-2 space-y-1.5 text-sm">
                        {room.terms.map((term) => (
                          <div key={term.label} className="sm:flex sm:gap-3">
                            <dt className="shrink-0 text-ink-muted sm:w-24">{term.label}</dt>
                            <dd className="min-w-0 text-ink">
                              {term.lines.map((line, lineIndex) => (
                                <p key={lineIndex} className="whitespace-pre-line wrap-break-word">
                                  {line}
                                </p>
                              ))}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      {quote.extras.length > 0 ? (
        <div>
          <h3 className="text-sm font-semibold text-ink">Extras</h3>
          <ul className="mt-1 space-y-1.5 text-sm">
            {quote.extras.map((extra, extraIndex) => (
              <li key={extraIndex} className="flex items-start justify-between gap-4">
                <span className="min-w-0 wrap-break-word text-ink">
                  {extra.title}
                  {extra.details ? <span className="text-ink-muted"> · {extra.details}</span> : null}
                </span>
                {extra.price ? (
                  <span className="shrink-0 font-medium tabular-nums text-ink">{extra.price}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {quote.notes.map((line, lineIndex) => (
        <p key={lineIndex} className="whitespace-pre-line wrap-break-word text-sm text-ink-muted">
          {line}
        </p>
      ))}
    </div>
  );
}

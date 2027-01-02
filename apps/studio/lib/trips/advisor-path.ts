import type { TripStatus } from "@pureluxe/db";

import { isQuoteAccepted, isQuoteWithClient } from "@pureluxe/domain/trip-status";
import { tripDetailCopy } from "@/config/page-copy";

export type AdvisorPathStepId =
  | "quote_sent"
  | "client_said_yes"
  | "their_room"
  | "confirm_hotel"
  | "payment"
  | "trip_ready";

export type AdvisorPathStep = {
  id: AdvisorPathStepId;
  label: string;
  done: boolean;
  current: boolean;
  hint: string;
  hrefKind: "trip_builder" | "bookings" | "saved_quote" | "trip_payment" | null;
};

export type AdvisorPath = {
  steps: AdvisorPathStep[];
  currentIndex: number | null;
  /** Short line for banners: "Step 3 of 6 · Record their room". */
  progressLabel: string | null;
  roomsChosen: boolean;
  staysConfirmed: boolean;
  travelPrepCount: number;
};

type PathInput = {
  status: TripStatus;
  quoteFile: boolean;
  quoteReady: boolean;
  roomsChosen: boolean;
  /** The quote was saved with the host: book first, then record it from the quote. */
  bookFromQuote?: boolean;
  /** The trip changed after that quote was saved. */
  quoteOutOfDate?: boolean;
  /** A live saved-quote rate was not price-checked recently enough to send. */
  quotePriceCheckNeeded?: boolean;
  /** Trip Builder PDF no longer matches the trip. */
  quoteStale?: boolean;
  /** Status is Building again after a version the client already had. */
  clientHasEarlierQuote?: boolean;
  /** Saved quote has at least one live GDS room. Null when that is not known. */
  hasLiveRates?: boolean | null;
  staysConfirmed: boolean;
  /** At least one hotel stay still has a confirmed booking. */
  someStayBooked?: boolean;
  paymentStatus: string;
  travelPrepCount: number;
};

/**
 * One ordered advisor path after the plan is in place.
 * Used on the trip page and (short form) in Trip Builder.
 */
export function buildAdvisorPath(input: PathInput): AdvisorPath {
  const {
    status,
    quoteFile,
    roomsChosen,
    staysConfirmed,
    paymentStatus,
    travelPrepCount,
  } = input;

  if (status === "cancelled") {
    return {
      steps: [],
      currentIndex: null,
      progressLabel: null,
      roomsChosen,
      staysConfirmed,
      travelPrepCount,
    };
  }

  const sent = isQuoteWithClient(status) || isQuoteAccepted(status);
  const accepted = isQuoteAccepted(status);
  const waiting = status === "waiting_on_client";
  const tripConfirmed = status === "confirmed" || status === "completed";
  // A later cancel in Bookings can leave the trip confirmed with a stay unbooked.
  const tripReady = tripConfirmed && staysConfirmed;
  const paymentDone = paymentStatus === "paid";
  const copy = tripDetailCopy.path;
  const prepSuffix =
    travelPrepCount > 0 ? ` ${copy.travelPrep(travelPrepCount)}` : "";
  const amendSuffix = input.someStayBooked === true ? ` ${copy.amendBooked}` : "";

  const prepHint =
    travelPrepCount > 0
      ? `For live GDS rooms, recheck today's price. Clear travel prep (${travelPrepCount} item${travelPrepCount === 1 ? "" : "s"}), book offline, then confirm each stay in Bookings with the PNR.`
      : "For live GDS rooms, recheck today's price. Contracted rates skip live recheck. Book offline, then confirm each stay in Bookings with the PNR.";

  const fromQuote = input.bookFromQuote === true;
  const priceCheckNeeded = input.quotePriceCheckNeeded === true;
  const roomStep: AdvisorPathStep = {
    id: "their_room",
    label: "Record their room",
    done: roomsChosen,
    current: false,
    hint: "Record the client's chosen room, then book.",
    hrefKind: null,
  };

  const quoteSentHint = input.quoteOutOfDate
    ? copy.quoteOutOfDate
    : priceCheckNeeded
      ? copy.quotePriceCheck
      : input.quoteStale
        ? copy.quoteStale
        : input.clientHasEarlierQuote
          ? copy.quoteResend
          : fromQuote
            ? copy.quoteSentSaved
            : copy.quoteSentPdf;

  const clientYesHint = waiting
    ? fromQuote
      ? copy.clientWaitingSaved
      : copy.clientWaitingPdf
    : fromQuote
      ? copy.clientYesSaved
      : copy.clientYesPdf;

  const bookFromQuoteHint =
    input.hasLiveRates === true
      ? copy.bookLive
      : input.hasLiveRates === false
        ? copy.bookContracted
        : copy.bookUnknown;

  const steps: AdvisorPathStep[] = [
    {
      id: "quote_sent",
      label: "Quote sent",
      done: sent,
      current: false,
      hint: quoteSentHint,
      hrefKind: null,
    },
    {
      id: "client_said_yes",
      label: "Client said yes",
      done: accepted,
      current: false,
      hint: clientYesHint,
      hrefKind: null,
    },
    ...(fromQuote ? [] : [roomStep]),
    {
      id: "confirm_hotel",
      label: fromQuote ? "Book hotel, then record it" : "Book offline & confirm hotel",
      done: staysConfirmed,
      current: false,
      hint: fromQuote
        ? `${bookFromQuoteHint}${prepSuffix}${amendSuffix}`
        : `${prepHint}${amendSuffix}`,
      hrefKind: fromQuote ? "saved_quote" : "bookings",
    },
    {
      id: "payment",
      label: "Record payment",
      done: paymentDone,
      current: false,
      hint: "Collection is offline. Enter what you took and what’s still due on this trip.",
      hrefKind: "trip_payment",
    },
    {
      id: "trip_ready",
      label: "Trip ready for travel",
      done: tripReady,
      current: false,
      hint: "Available when every hotel stay is confirmed in Bookings.",
      hrefKind: null,
    },
  ];

  // Confirmed/completed with every stay booked: payment stays current until it is paid.
  // A cancelled booking sends the path back to Book hotel, even if the trip was already confirmed.
  // While building, nothing is current until there is a quote to send.
  if (tripReady && !paymentDone) {
    steps.find((step) => step.id === "payment")!.current = true;
  } else if (!tripReady && (sent || quoteFile || input.quoteReady || tripConfirmed)) {
    const next = !sent
      ? "quote_sent"
      : !accepted
        ? "client_said_yes"
        : !fromQuote && !roomsChosen
          ? "their_room"
          : !staysConfirmed
            ? "confirm_hotel"
            : !paymentDone
              ? "payment"
              : "trip_ready";
    steps.find((step) => step.id === next)!.current = true;
  }

  const currentIndex = steps.findIndex((step) => step.current);
  const current = currentIndex >= 0 ? steps[currentIndex] : null;
  const currentAction =
    current?.id === "quote_sent" && !current.done
      ? input.quoteOutOfDate
        ? copy.updateQuote
        : priceCheckNeeded
          ? copy.checkPrices
          : input.quoteStale
            ? copy.regenerateQuote
            : input.clientHasEarlierQuote
              ? copy.sendThisVersion
              : current.label
      : current?.id === "client_said_yes" && waiting
        ? copy.followUp
        : current?.label ?? null;
  const progressLabel =
    currentIndex >= 0 && currentAction
      ? `Step ${currentIndex + 1} of ${steps.length} · ${currentAction}`
      : tripReady
        ? "Trip ready for travel"
        : null;

  return {
    steps,
    currentIndex: currentIndex >= 0 ? currentIndex : null,
    progressLabel,
    roomsChosen,
    staysConfirmed,
    travelPrepCount,
  };
}

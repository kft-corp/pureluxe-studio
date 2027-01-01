import type { TripStatus } from "@pureluxe/db";

import { isQuoteAccepted, isQuoteWithClient } from "@pureluxe/domain/trip-status";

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
  /** The quote was saved from Claude: book first, then record it from the quote. */
  bookFromQuote?: boolean;
  /** The trip changed after that quote was saved. */
  quoteOutOfDate?: boolean;
  staysConfirmed: boolean;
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
  const tripReady = status === "confirmed" || status === "completed";
  const paymentDone =
    paymentStatus === "paid" || paymentStatus === "partial";

  const prepHint =
    travelPrepCount > 0
      ? `For live GDS rooms, recheck today's price in Trip Builder (automatic after room choice, or ask anytime). Clear travel prep (${travelPrepCount} item${travelPrepCount === 1 ? "" : "s"}), book offline, then confirm each stay in Bookings with the PNR.`
      : "For live GDS rooms, recheck today's price in Trip Builder (automatic after room choice, or ask anytime). Contracted rates skip live recheck. Book offline, then confirm each stay in Bookings with the PNR.";

  const fromQuote = input.bookFromQuote === true;
  const roomStep: AdvisorPathStep = {
    id: "their_room",
    label: "Record their room",
    done: roomsChosen,
    current: false,
    hint: "In Trip Builder, tap This is their room for each stay.",
    hrefKind: "trip_builder",
  };

  const steps: AdvisorPathStep[] = [
    {
      id: "quote_sent",
      label: "Quote sent",
      done: sent,
      current: false,
      hint: input.quoteOutOfDate
        ? "The trip has changed. Ask Claude for new prices and a new version of the quote first."
        : fromQuote
          ? "Mark Quote sent on this page after the client has it."
          : "Mark Quote sent on this page after you deliver the PDF.",
      hrefKind: null,
    },
    {
      id: "client_said_yes",
      label: "Client said yes",
      done: accepted,
      current: false,
      hint: fromQuote
        ? "When they agree, mark Client said yes here, then book their hotel."
        : "When they agree, mark Client said yes here — then record their room.",
      hrefKind: null,
    },
    ...(fromQuote ? [] : [roomStep]),
    {
      id: "confirm_hotel",
      label: fromQuote ? "Book hotel, then record it" : "Book offline & confirm hotel",
      done: staysConfirmed,
      current: false,
      hint: fromQuote
        ? `Recheck the live price with Claude, then book with the hotel or in Sabre. Enter the confirmation number under Saved quote, or give it to Claude.${
            travelPrepCount > 0
              ? ` Clear travel prep first (${travelPrepCount} item${travelPrepCount === 1 ? "" : "s"}).`
              : ""
          }`
        : prepHint,
      hrefKind: fromQuote ? "saved_quote" : "bookings",
    },
    {
      id: "payment",
      label: "Record payment",
      done: paymentDone || tripReady,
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

  // Trip confirmed/completed: no step is "current"; progressLabel is "Trip ready for travel".
  // While building, nothing is current until there is a quote to send.
  if (!tripReady && (sent || quoteFile || input.quoteReady)) {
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
  const progressLabel =
    currentIndex >= 0
      ? `Step ${currentIndex + 1} of ${steps.length} · ${steps[currentIndex]!.label}`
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

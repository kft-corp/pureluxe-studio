import {
  findClientById,
  findClientFamily,
  findClientTierById,
  findTeamMemberNamesByIds,
  findTripById,
  listClientDocuments,
  listJourneyPieces,
  listPricedAccommodationLineItems,
  listQuoteBookings,
  listTripDocuments,
  listTripLegs,
  listTripTravellers,
  type JourneyBookingRow,
  type JourneyLineItemRow,
  type QuoteBooking,
  type Trip,
  type TripDocument,
  type TripLeg,
  type TripLineItem,
} from "@pureluxe/db";
import {
  AppError,
  classifyJourney,
  journeyToday,
  tripMessages,
  type JourneyPhase,
  type JourneyWorkStage,
} from "@pureluxe/shared";

import {
  bestPassportDob,
  getTripReadiness,
  isMinorPartyRole,
  loadTripStays,
  resolveChildAge,
} from "@pureluxe/domain";

import { tripDetailCopy } from "@/config/page-copy";

import { formatBookingDate, formatBookingMoney } from "@/lib/bookings";
import { formatFamilyRole } from "@/lib/clients/client-format";

import {
  buildAdvisorPath,
  type AdvisorPath,
} from "./advisor-path";
import { SAVED_QUOTE_PAYMENT_TERM } from "./saved-quote-model";

import {
  formatJourneyParty,
  formatJourneyPhase,
  formatJourneyRoute,
  formatTripStatus,
  journeyStage,
} from "./journey-format";
import { journeyNextStep, statusNextStep } from "./journey-next-step";
import { getSavedQuoteModel, type SavedQuoteModel } from "./saved-quote-model";

export type JourneyStopKind = "flight" | "stay" | "transfer" | "gap";

export type JourneyStopStatus =
  | "Confirmed"
  | "Pending"
  | "Not booked"
  | "Cancelled";

export type JourneyStopRoom = {
  label: string;
  bookingId: string | null;
};

export type JourneyStop = {
  id: string;
  kind: JourneyStopKind;
  title: string;
  detail: string | null;
  status: JourneyStopStatus | null;
  /** Linked inventory row, when this stop has been booked. */
  bookingId: string | null;
  /** Room lines for a stay, including confirmation when booked. */
  rooms: JourneyStopRoom[];
  /** Filled mark when the booking is confirmed. */
  complete: boolean;
};

export type JourneyPageModel = {
  id: string;
  title: string;
  clientId: string | null;
  clientName: string | null;
  tierSlug: string;
  ownerId: string | null;
  ownerName: string | null;
  routeLabel: string | null;
  partyLabel: string;
  datesLabel: string | null;
  nightsLabel: string | null;
  phase: JourneyPhase;
  work: JourneyWorkStage | null;
  phaseLabel: string;
  status: Trip["status"];
  statusLabel: string;
  /** Same label as the list pill. */
  stageLabel: string;
  /** Where the trip sits in time, e.g. "Starts in 12 days". */
  travelLabel: string;
  quoteReady: boolean;
  /** Live saved-quote rates that need a fresh price check before send. */
  quotePriceCheckNeeded: boolean;
  quoteFile: boolean;
  /** A quote saved from Claude. It is data only, with no file to open. */
  quoteSaved: boolean;
  savedQuote: SavedQuoteModel | null;
  /** The trip's stays, to say which one a booked room is for. */
  stayOptions: Array<{
    id: string;
    label: string;
    checkIn: string | null;
    checkOut: string | null;
  }>;
  visibilityLabel: string;
  nextStep: string;
  travellers: Array<{
    id: string;
    name: string;
    roleLabel: string;
    familyLabel: string | null;
    ageLabel: string | null;
  }>;
  partySummary: string | null;
  stayPartyHint: string | null;
  documents: Array<{
    id: string;
    type: TripDocument["type"];
    label: string;
    statusLabel: string;
    stale: boolean;
  }>;
  stops: JourneyStop[];
  /** Header amount: trip client price, or quote total when trip price is not set. */
  sellLabel: string;
  clientPriceCardLabel: string;
  clientPriceLabel: string;
  quoteTotalLabel: string | null;
  costLabel: string | null;
  marginLabel: string | null;
  taxLabel: string | null;
  currencyLabel: string | null;
  pricingLabel: string;
  priceHint: string;
  priceNotes: string[];
  sellTotal: number | null;
  sellCurrency: string | null;
  amountReceived: number | null;
  amountPending: number | null;
  receivedLabel: string;
  dueLabel: string;
  paymentCurrencyLabel: string;
  paymentTerms: string[];
  paymentNotes: string[];
  paymentStatus: string;
  paymentStatusLabel: string;
  /** Ordered advisor checklist after the quote leaves Building. */
  advisorPath: AdvisorPath;
};

const DOCUMENT_LABELS: Record<TripDocument["type"], string> = {
  itinerary: "Itinerary",
  rates: "Rates",
  options: "Quote",
};

const DOCUMENT_STATUS: Record<TripDocument["status"], string> = {
  ready: "Ready",
  stale: "Out of date",
  generating: "Generating",
};

const VISIBILITY_LABELS = {
  draft: "Draft",
  ready: "Ready to share",
  shared: "Shared with guest",
} as const;

/** Read-only journey for /trips/[id]. Does not change the plan. */
export async function getJourney(
  tripId: string,
  actor?: { memberId: string },
): Promise<JourneyPageModel> {
  const trip = await findTripById(tripId);
  if (!trip || trip.is_demo || trip.archived_at) {
    throw new AppError({
      userMessage: tripMessages.error.notFound,
      code: "trips.not_found",
      status: 404,
    });
  }

  const [legs, travellerRows, documents, pieces, client, savedQuote, family, stays, pricedLines, quoteBookings] =
    await Promise.all([
      listTripLegs(tripId),
      listTripTravellers(tripId),
      listTripDocuments(tripId),
      listJourneyPieces(tripId),
      trip.primary_client_id ? findClientById(trip.primary_client_id) : Promise.resolve(null),
      getSavedQuoteModel(tripId, trip.status),
      trip.primary_client_id ? findClientFamily(trip.primary_client_id) : Promise.resolve(null),
      loadTripStays(tripId),
      listPricedAccommodationLineItems(tripId),
      listQuoteBookings(tripId),
    ]);
  const travellers =
    travellerRows.length > 0
      ? travellerRows
      : client
        ? [
            {
              id: client.id,
              trip_id: tripId,
              client_id: client.id,
              role: "primary" as const,
              party_role: "adult" as const,
              stated_age: null,
              date_of_birth: client.date_of_birth,
              gender: client.gender,
              display_name: client.display_name,
            },
          ]
        : [];
  const quoteSaved = savedQuote != null;
  const quoteOutOfDate = savedQuote?.outOfDate ?? false;
  const quotePriceCheckNeeded =
    savedQuote?.team.some((room) => room.priceCheckNeeded) ?? false;

  const [owners, tier] = await Promise.all([
    trip.relationship_owner_id
      ? findTeamMemberNamesByIds([trip.relationship_owner_id])
      : Promise.resolve(new Map<string, string>()),
    client?.tier_id ? findClientTierById(client.tier_id) : Promise.resolve(null),
  ]);

  const startsOn = trip.starts_on ?? earliest(legs.map((leg) => leg.check_in));
  const endsOn = trip.ends_on ?? latest(legs.map((leg) => leg.check_out));
  const familyRoles = new Map(
    (family?.members ?? []).map((member) => [member.client_id, member.role]),
  );
  const passportDobs = new Map(
    await Promise.all(
      travellers.map(async (person) => {
        if (!isMinorPartyRole(person.party_role)) return [person.client_id, null] as const;
        const docs = await listClientDocuments(person.client_id);
        return [person.client_id, bestPassportDob(docs)] as const;
      }),
    ),
  );
  const travellerViews = travellers.map((person) => {
    const age = resolveChildAge({
      statedAge: person.stated_age,
      clientDob: person.date_of_birth,
      passportDob: passportDobs.get(person.client_id) ?? null,
      onDate: startsOn,
    });
    const years = typeof age === "number" ? age : null;
    const minor = isMinorPartyRole(person.party_role);
    const familyRole = familyRoles.get(person.client_id);
    return {
      id: person.client_id,
      name: person.display_name || tripDetailCopy.travellers.unnamed,
      roleLabel:
        person.role === "primary"
          ? tripDetailCopy.travellers.lead
          : person.party_role === "infant"
            ? tripDetailCopy.travellers.infant
            : person.party_role === "child"
              ? tripDetailCopy.travellers.child
              : tripDetailCopy.travellers.adult,
      familyLabel:
        familyRole && familyRole !== "member" && familyRole !== "primary"
          ? formatFamilyRole(familyRole)
          : null,
      ageLabel:
        years != null
          ? tripDetailCopy.travellers.age(years)
          : minor
            ? tripDetailCopy.travellers.ageMissing
            : null,
    };
  });
  const stage = classifyJourney({
    status: trip.status,
    startsOn,
    endsOn,
    today: journeyToday(),
  });
  const places = routePlaces(legs);
  const lead = travellers.find((person) => person.role === "primary");
  const clientName = client?.display_name ?? lead?.display_name ?? null;
  const pricingLocked = Boolean(trip.pricing_locked_at);
  const quote = documents.find((document) => document.type === "options") ?? null;
  const proposalStale = !quoteSaved && quote?.status === "stale";
  const quoteReady = quoteSaved
    ? !quoteOutOfDate
    : quote?.status === "ready" && Boolean(quote.file_path);
  const planDone = trip.status !== "building" || quoteReady || quoteOutOfDate || proposalStale;
  const travelPhase =
    stage.phase === "cancelled" || stage.phase === "on_trip" || stage.phase === "past";
  const roomsChosen =
    legs.length > 0 &&
    legs.every((leg) =>
      pieces.lineItems.some(
        (item) =>
          item.category === "accommodation" &&
          item.selected &&
          item.leg_id === leg.id &&
          !isStayShell(item),
      ),
    );
  const nextStep =
    travelPhase || !planDone
      ? journeyNextStep({
          status: trip.status,
          client: trip.primary_client_id && clientName,
          phase: stage.phase,
          starts_on: startsOn,
          ends_on: endsOn,
          destinations: places,
          proposal_stale: proposalStale,
        })
      : statusNextStep({
          status: trip.status,
          quoteReady,
          quoteStale: proposalStale,
          roomsChosen,
          bookFromQuote: quoteSaved,
          quoteOutOfDate,
          quotePriceCheckNeeded,
        });

  const stops = buildStops(trip, legs, pieces.lineItems, pieces.bookings, savedQuote);
  const staysConfirmed =
    legs.length > 0 &&
    legs.every((leg) =>
      pieces.bookings.some(
        (booking) =>
          booking.status === "confirmed" &&
          booking.service_type === "hotel" &&
          (booking.trip_leg_id === leg.id ||
            pieces.lineItems.some(
              (item) =>
                item.id === booking.trip_line_item_id &&
                item.leg_id === leg.id &&
                item.category === "accommodation",
            )),
      ),
    );
  const someStayBooked = pieces.bookings.some(
    (booking) => booking.status === "confirmed" && booking.service_type === "hotel",
  );
  const clientHasEarlierQuote =
    trip.status === "building" &&
    quoteSaved &&
    Boolean(savedQuote?.sent || savedQuote?.earlier.some((row) => row.sent));

  let travelPrepCount = 0;
  if (actor) {
    try {
      travelPrepCount = (await getTripReadiness(tripId, actor)).length;
    } catch {
      travelPrepCount = 0;
    }
  }

  const paymentStatus = trip.payment_status?.trim() || "not_started";
  const advisorPath = buildAdvisorPath({
    status: trip.status,
    quoteFile: quoteSaved || (Boolean(quote?.file_path) && quote?.status !== "generating"),
    quoteReady,
    roomsChosen,
    bookFromQuote: quoteSaved,
    quoteOutOfDate,
    quotePriceCheckNeeded,
    quoteStale: proposalStale,
    clientHasEarlierQuote,
    hasLiveRates: savedQuote?.team.some((room) => room.liveRate) ?? null,
    staysConfirmed,
    someStayBooked,
    paymentStatus,
    travelPrepCount,
  });

  return {
    id: trip.id,
    title: trip.title?.trim() || clientName || "Untitled trip",
    clientId: trip.primary_client_id,
    clientName,
    tierSlug: tier?.slug ?? "regular",
    ownerId: trip.relationship_owner_id,
    ownerName: trip.relationship_owner_id
      ? (owners.get(trip.relationship_owner_id) ?? null)
      : null,
    routeLabel: formatJourneyRoute(places),
    partyLabel: partySummary(travellers) ?? formatJourneyParty(travellers.length) ?? "No travellers",
    datesLabel: dateSpan(startsOn, endsOn),
    nightsLabel: nightsLabel(startsOn, endsOn),
    phase: stage.phase,
    work: stage.work,
    phaseLabel: formatJourneyPhase(stage),
    status: trip.status,
    statusLabel: formatTripStatus(trip.status),
    quoteReady,
    quotePriceCheckNeeded,
    quoteFile: Boolean(quote?.file_path) && quote?.status !== "generating",
    quoteSaved,
    savedQuote,
    stayOptions: [...legs].sort(byLegOrder).map((leg) => {
      const dates = dateSpan(leg.check_in, leg.check_out);
      const city = leg.destination.trim() || "Stay";
      return {
        id: leg.id,
        label: dates ? `${city} · ${dates}` : city,
        checkIn: leg.check_in,
        checkOut: leg.check_out,
      };
    }),
    visibilityLabel: VISIBILITY_LABELS[trip.client_visibility],
    stageLabel: journeyStage({ phase: stage.phase, status: trip.status }).label,
    travelLabel: travelLabel(stage.phase, startsOn, endsOn),
    nextStep,
    travellers: travellerViews,
    partySummary: [
      partySummary(travellers),
      travellers.length > 0
        ? trip.travellers_confirmed_at
          ? tripDetailCopy.travellers.confirmed
          : tripDetailCopy.travellers.unconfirmed
        : null,
    ]
      .filter(Boolean)
      .join(" · ") || null,
    stayPartyHint: stayPartyHint(stays, travellers),
    documents: documents
      .filter((document) => document.type === "options")
      .map((document) => ({
        id: document.id,
        type: document.type,
        label: DOCUMENT_LABELS[document.type],
        statusLabel: DOCUMENT_STATUS[document.status],
        stale: document.status === "stale",
      })),
    stops,
    ...teamPriceFields(trip, savedQuote, pricedLines, quoteBookings, pricingLocked),
    sellTotal:
      trip.sell_total == null || !Number.isFinite(Number(trip.sell_total))
        ? null
        : Number(trip.sell_total),
    sellCurrency: trip.sell_currency,
    amountReceived:
      trip.amount_received == null || !Number.isFinite(Number(trip.amount_received))
        ? null
        : Number(trip.amount_received),
    amountPending: pendingAmount(trip.sell_total, trip.amount_received),
    ...clientPaymentFields(trip, savedQuote, paymentStatus),
    paymentStatus,
    paymentStatusLabel: paymentStatusLabel(trip.payment_status),
    advisorPath,
  };
}

function pendingAmount(
  sellTotal: number | string | null | undefined,
  received: number | string | null | undefined,
): number | null {
  if (sellTotal == null || !Number.isFinite(Number(sellTotal))) return null;
  const taken =
    received == null || !Number.isFinite(Number(received)) ? 0 : Number(received);
  return Math.max(0, Number(sellTotal) - taken);
}

function paymentMoney(amount: number | null, currency: string | null): string | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  const code = currency?.trim().toUpperCase() || null;
  if (!code) return amount.toFixed(2);
  return formatBookingMoney(amount, code);
}

function quotePaymentTerms(
  savedQuote: { hotels: Array<{ rooms: Array<{ terms: Array<{ label: string; lines: string[] }> }> }> } | null,
): string[] {
  if (!savedQuote) return [];
  const lines: string[] = [];
  for (const hotel of savedQuote.hotels) {
    for (const room of hotel.rooms) {
      for (const term of room.terms) {
        if (term.label !== SAVED_QUOTE_PAYMENT_TERM) continue;
        for (const line of term.lines) {
          const text = line.trim();
          if (text && !lines.includes(text)) lines.push(text);
        }
      }
    }
  }
  return lines;
}

function clientPaymentFields(
  trip: Trip,
  savedQuote: { hotels: Array<{ rooms: Array<{ terms: Array<{ label: string; lines: string[] }> }> }> } | null,
  paymentStatus: string,
) {
  const copy = tripDetailCopy.payment;
  const currency = trip.sell_currency?.trim() || null;
  const sell = asNumber(trip.sell_total);
  const received = asNumber(trip.amount_received);
  const pending = pendingAmount(trip.sell_total, trip.amount_received);
  const overpaid =
    sell != null && received != null && received > sell ? received - sell : null;
  const notes: string[] = [];
  if (sell == null) notes.push(copy.pendingNeedsPrice);
  if (overpaid != null) {
    notes.push(copy.overpaid(paymentMoney(overpaid, currency) ?? overpaid.toFixed(2)));
  }
  if (paymentStatus === "paid" && (received == null || (pending != null && pending > 0) || sell == null)) {
    notes.push(copy.paidMismatch);
  }
  if (paymentStatus === "partial" && received == null) notes.push(copy.partialMismatch);
  if (paymentStatus === "not_started" && received != null && received > 0) {
    notes.push(copy.notStartedMismatch);
  }

  return {
    receivedLabel: paymentMoney(received, currency) ?? copy.notRecorded,
    dueLabel: paymentMoney(pending, currency) ?? "—",
    paymentCurrencyLabel: currency?.toUpperCase() ?? copy.currencyUnset,
    paymentTerms: quotePaymentTerms(savedQuote),
    paymentNotes: notes,
  };
}

function paymentStatusLabel(status: string | null | undefined): string {
  const copy = tripDetailCopy.payment;
  switch (status) {
    case "partial":
      return copy.partial;
    case "paid":
      return copy.paid;
    case "overdue":
      return copy.overdue;
    default:
      return copy.notStarted;
  }
}

type PlannedStop = JourneyStop & {
  sortDate: string;
  sortRank: number;
  endDate: string | null;
  place: string | null;
};

function buildStops(
  trip: Trip,
  legs: TripLeg[],
  lineItems: JourneyLineItemRow[],
  bookings: JourneyBookingRow[],
  savedQuote: SavedQuoteModel | null,
): JourneyStop[] {
  const usedBookingIds = new Set<string>();
  const stays = [...legs]
    .sort(byLegOrder)
    .map((leg) => stayStop(leg, lineItems, bookings, usedBookingIds, savedQuote));
  const moves = lineItems
    .filter((item) => item.category === "flight" || item.category === "transfer")
    .filter((item) => item.selected && item.status !== "rejected")
    .map((item) => moveStop(item, legs, bookings, usedBookingIds, trip.starts_on));

  const ordered = [...stays, ...moves].sort(byStop);
  return insertGaps(ordered);
}

function stayStop(
  leg: TripLeg,
  lineItems: JourneyLineItemRow[],
  bookings: JourneyBookingRow[],
  usedBookingIds: Set<string>,
  savedQuote: SavedQuoteModel | null,
): PlannedStop {
  const planRooms = lineItems.filter(
    (item) =>
      item.leg_id === leg.id &&
      item.category === "accommodation" &&
      item.status !== "rejected",
  );
  const chosen =
    planRooms.find((item) => item.selected && !isStayShell(item)) ??
    planRooms.find((item) => item.selected) ??
    planRooms.find((item) => isStayShell(item)) ??
    null;
  const stayBookings = takeStayBookings(bookings, usedBookingIds, leg);
  const quoteStay = quoteStayForLeg(savedQuote, leg);
  const liveBookings = stayBookings.filter((booking) => booking.status !== "cancelled");
  const hotel =
    liveBookings.find((booking) => booking.hotel_name?.trim())?.hotel_name?.trim() ||
    quoteStay?.hotel ||
    chosen?.property_name?.trim() ||
    (chosen && !isStayShell(chosen) ? chosen.title.trim() : "") ||
    "";
  const place = leg.destination.trim() || null;
  const dates = dateSpan(leg.check_in, leg.check_out);
  const nights = nightsLabel(leg.check_in, leg.check_out);
  const city = place ?? "Stay";
  const detail = [city, dates, nights].filter(Boolean).join(" · ");
  const rooms = stayRoomLines(quoteStay, stayBookings, chosen, savedQuote);
  const status = stayStatus(stayBookings, quoteStay?.rooms.length ?? 0);

  return {
    id: `stay-${leg.id}`,
    kind: "stay",
    title: hotel || tripDetailCopy.itinerary.hotelUnset,
    detail: detail || city,
    status,
    bookingId: liveBookings[0]?.id ?? stayBookings[0]?.id ?? null,
    rooms,
    complete: status === "Confirmed",
    sortDate: leg.check_in ?? "9999-99-99",
    sortRank: 2,
    endDate: leg.check_out,
    place,
  };
}

function moveStop(
  item: JourneyLineItemRow,
  legs: TripLeg[],
  bookings: JourneyBookingRow[],
  usedBookingIds: Set<string>,
  tripStart: string | null,
): PlannedStop {
  const leg = legs.find((row) => row.id === item.leg_id) ?? null;
  const booking = takeBooking(bookings, usedBookingIds, {
    lineItemId: item.id,
    legId: item.leg_id,
    serviceType: item.category === "flight" ? "flight" : "transfer",
  });
  const sortDate = booking?.start_date ?? leg?.check_in ?? tripStart ?? "9999-99-99";
  const title = item.title.trim() || (item.category === "flight" ? "Flight" : "Transfer");
  const status = stopStatus(booking?.status ?? null);
  const confirmation = booking?.supplier_ref?.trim() || null;
  const detail = [item.subtitle?.trim() || leg?.destination.trim() || null, confirmation]
    .filter(Boolean)
    .join(" · ");

  return {
    id: `${item.category}-${item.id}`,
    kind: item.category === "flight" ? "flight" : "transfer",
    title,
    detail: detail || null,
    status,
    bookingId: booking?.id ?? null,
    rooms: [],
    complete: status === "Confirmed",
    sortDate,
    sortRank: item.category === "flight" ? 0 : 1,
    endDate: null,
    place: leg?.destination.trim() || null,
  };
}

function quoteStayForLeg(
  savedQuote: SavedQuoteModel | null,
  leg: TripLeg,
): { hotel: string; rooms: Array<{ rateRef: string; name: string }> } | null {
  if (!savedQuote || !leg.check_in || !leg.check_out) return null;
  const city = leg.destination.trim().toLowerCase();
  const matches = savedQuote.hotels
    .map((hotel) => ({
      hotel: hotel.name,
      city: hotel.city?.trim().toLowerCase() ?? "",
      rooms: hotel.rooms
        .filter((room) => room.checkIn === leg.check_in && room.checkOut === leg.check_out)
        .map((room) => ({ rateRef: room.rateRef, name: room.name })),
    }))
    .filter((hotel) => hotel.rooms.length > 0);
  const preferred = city ? matches.find((hotel) => hotel.city === city) : null;
  const chosen = preferred ?? matches[0] ?? null;
  return chosen ? { hotel: chosen.hotel, rooms: chosen.rooms } : null;
}

function takeStayBookings(
  bookings: JourneyBookingRow[],
  usedBookingIds: Set<string>,
  leg: TripLeg,
): JourneyBookingRow[] {
  const open = bookings.filter(
    (booking) =>
      !usedBookingIds.has(booking.id) &&
      booking.service_type === "hotel" &&
      (booking.trip_leg_id === leg.id ||
        (booking.trip_leg_id == null &&
          booking.start_date === leg.check_in &&
          booking.end_date === leg.check_out)),
  );
  const live = open.filter((booking) => booking.status !== "cancelled");
  const pool = live.length > 0 ? live : open;
  for (const booking of pool) usedBookingIds.add(booking.id);
  return pool;
}

function stayRoomLines(
  quoteStay: { hotel: string; rooms: Array<{ rateRef: string; name: string }> } | null,
  stayBookings: JourneyBookingRow[],
  chosen: JourneyLineItemRow | null,
  savedQuote: SavedQuoteModel | null,
): JourneyStopRoom[] {
  if (quoteStay) {
    return quoteStay.rooms.map((room) => {
      const booked = savedQuote?.booked[room.rateRef];
      const booking =
        stayBookings.find((row) => row.id === booked?.bookingId) ??
        stayBookings.find((row) => quoteRateRef(row) === room.rateRef) ??
        null;
      const confirmation = booked?.reference ?? booking?.supplier_ref?.trim() ?? null;
      return {
        label: confirmation ? `${room.name} · ${confirmation}` : room.name,
        bookingId: booking?.id ?? booked?.bookingId ?? null,
      };
    });
  }
  if (stayBookings.length > 0) {
    return stayBookings.map((booking) => {
      const room = roomName(booking) || booking.title.trim() || "Room";
      const confirmation = booking.supplier_ref?.trim() || null;
      return {
        label: confirmation ? `${room} · ${confirmation}` : room,
        bookingId: booking.id,
      };
    });
  }
  const room = chosen && !isStayShell(chosen) ? chosen.title.trim() : "";
  return room ? [{ label: room, bookingId: null }] : [];
}

function stayStatus(
  stayBookings: JourneyBookingRow[],
  quoteRoomCount: number,
): JourneyStopStatus {
  const live = stayBookings.filter((booking) => booking.status !== "cancelled");
  if (live.length === 0) {
    return stayBookings.some((booking) => booking.status === "cancelled")
      ? "Cancelled"
      : "Not booked";
  }
  const confirmed = live.filter(
    (booking) => booking.status === "confirmed" || booking.status === "completed",
  );
  if (quoteRoomCount > 0 && confirmed.length < quoteRoomCount) {
    return live.some((booking) => booking.status === "pending" || booking.status === "on_hold")
      ? "Pending"
      : "Not booked";
  }
  if (confirmed.length === live.length) return "Confirmed";
  if (live.some((booking) => booking.status === "pending" || booking.status === "on_hold")) {
    return "Pending";
  }
  return "Not booked";
}

function quoteRateRef(booking: JourneyBookingRow): string | null {
  const value = booking.service_details?.quote_rate_ref;
  return typeof value === "string" && value.trim() ? value : null;
}

function roomName(booking: JourneyBookingRow): string | null {
  const value = booking.service_details?.room_type;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function partySummary(
  travellers: Array<{ party_role: string }>,
): string | null {
  if (travellers.length === 0) return null;
  const copy = tripDetailCopy.travellers;
  const adults = travellers.filter((person) => person.party_role === "adult").length;
  const children = travellers.filter((person) => person.party_role === "child").length;
  const infants = travellers.filter((person) => person.party_role === "infant").length;
  return [
    adults > 0 ? copy.adults(adults) : null,
    children > 0 ? copy.children(children) : null,
    infants > 0 ? copy.infants(infants) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function stayPartyHint(
  stays: Array<{ adults: number | null; children: number | null }>,
  travellers: Array<{ party_role: string }>,
): string | null {
  const named = partySummary(travellers);
  if (!named) return null;
  const adults = travellers.filter((person) => person.party_role === "adult").length;
  const children = travellers.filter(
    (person) => person.party_role === "child" || person.party_role === "infant",
  ).length;
  const stay = stays.find((row) => {
    if (row.adults == null && row.children == null) return false;
    const adultsMatch = row.adults == null || row.adults === adults;
    const childrenMatch = row.children == null || row.children === children;
    return !adultsMatch || !childrenMatch;
  });
  if (!stay) return null;
  const stayLabel = [
    stay.adults != null ? tripDetailCopy.travellers.adults(stay.adults) : null,
    stay.children != null && stay.children > 0
      ? tripDetailCopy.travellers.children(stay.children)
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return stayLabel ? tripDetailCopy.travellers.stayMismatch(stayLabel, named) : null;
}

function takeBooking(
  bookings: JourneyBookingRow[],
  usedBookingIds: Set<string>,
  match: {
    lineItemId?: string | null;
    legId?: string | null;
    serviceType: JourneyBookingRow["service_type"];
  },
): JourneyBookingRow | null {
  const open = bookings.filter((booking) => !usedBookingIds.has(booking.id));
  const live = open.filter((booking) => booking.status !== "cancelled");
  const pool = live.length > 0 ? live : open;
  const found =
    pool.find((booking) => match.lineItemId && booking.trip_line_item_id === match.lineItemId) ??
    pool.find(
      (booking) =>
        booking.service_type === match.serviceType &&
        match.legId != null &&
        booking.trip_leg_id === match.legId,
    ) ??
    null;
  if (found) usedBookingIds.add(found.id);
  return found;
}

function insertGaps(stops: PlannedStop[]): JourneyStop[] {
  const stays = stops.filter((stop) => stop.kind === "stay").sort(byStop);
  const gaps: PlannedStop[] = [];
  for (let index = 1; index < stays.length; index += 1) {
    const gap = gapBetween(stays[index - 1]!, stays[index]!);
    if (gap) gaps.push(gap);
  }

  return [...stops, ...gaps].sort(byStop).map((stop) => ({
    id: stop.id,
    kind: stop.kind,
    title: stop.title,
    detail: stop.detail,
    status: stop.status,
    bookingId: stop.bookingId,
    rooms: stop.rooms,
    complete: stop.complete,
  }));
}

function gapBetween(previous: PlannedStop, next: PlannedStop): PlannedStop | null {
  const from = previous.endDate;
  const to = next.sortDate;
  if (!from || to === "9999-99-99" || to <= from) return null;
  const nights = daySpan(from, to);
  if (nights <= 0) return null;
  const label = nights === 1 ? "1 night" : `${nights} nights`;
  const fromPlace = previous.place;
  const toPlace = next.place;
  const between =
    fromPlace && toPlace ? ` between ${fromPlace} and ${toPlace}` : " between stays";
  return {
    id: `gap-${previous.id}-${next.id}`,
    kind: "gap",
    title: `${label}${between}`,
    detail: null,
    status: null,
    bookingId: null,
    rooms: [],
    complete: false,
    sortDate: from,
    sortRank: 3,
    endDate: null,
    place: null,
  };
}

function byLegOrder(a: TripLeg, b: TripLeg): number {
  const aIn = a.check_in ?? "9999-99-99";
  const bIn = b.check_in ?? "9999-99-99";
  if (aIn !== bIn) return aIn < bIn ? -1 : 1;
  return a.sequence_order - b.sequence_order;
}

function byStop(
  a: { sortDate: string; sortRank: number },
  b: { sortDate: string; sortRank: number },
): number {
  if (a.sortDate !== b.sortDate) return a.sortDate < b.sortDate ? -1 : 1;
  return a.sortRank - b.sortRank;
}

function stopStatus(status: JourneyBookingRow["status"] | null): JourneyStopStatus {
  if (status === "confirmed" || status === "completed") return "Confirmed";
  if (status === "pending" || status === "on_hold") return "Pending";
  if (status === "cancelled") return "Cancelled";
  return "Not booked";
}

function isStayShell(row: JourneyLineItemRow): boolean {
  return row.extracted_json?.stay_shell === true;
}

function nightsLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const nights = daySpan(start, end);
  if (nights <= 0) return null;
  return nights === 1 ? "1 night" : `${nights} nights`;
}

function travelLabel(
  phase: JourneyPhase,
  start: string | null,
  end: string | null,
): string {
  if (phase === "cancelled") return "Trip cancelled";
  if (!start || !end) return "Dates not set";
  const today = journeyToday();
  if (today > end) return "Trip finished";
  if (today >= start) return "Guest is travelling";
  const days = daySpan(today, start);
  return days === 1 ? "Starts tomorrow" : `Starts in ${days} days`;
}

function routePlaces(legs: TripLeg[]): string[] {
  const places: string[] = [];
  for (const leg of [...legs].sort(byLegOrder)) {
    const place = leg.destination.trim();
    if (!place || places[places.length - 1] === place) continue;
    places.push(place);
  }
  return places;
}

function dateSpan(start: string | null, end: string | null): string | null {
  if (start && end) return `${formatBookingDate(start)} – ${formatBookingDate(end)}`;
  if (start || end) return formatBookingDate(start ?? end);
  return null;
}

function moneyLabel(amount: number | null, currency: string | null): string | null {
  const value = asNumber(amount);
  if (value == null) return null;
  const code = currency?.trim().toUpperCase() || null;
  if (!code) return value.toFixed(2);
  return formatBookingMoney(value, code);
}

type PricedStay = {
  cost: number;
  currency: string;
  tax: number | null;
};

/** Same stay set as trip commercial sync: booked quote rooms replace chosen rooms. */
function pricedStays(
  lines: TripLineItem[],
  booked: QuoteBooking[],
): PricedStay[] {
  const bookedStays = new Set(booked.map((row) => row.trip_leg_id));
  const rows: PricedStay[] = [];
  for (const row of lines) {
    if (!row.selected || bookedStays.has(row.leg_id)) continue;
    const cost = asNumber(row.cost_internal);
    if (cost == null) continue;
    rows.push({
      cost,
      currency: row.currency?.trim().toUpperCase() ?? "",
      tax: asNumber(row.tax_percentage),
    });
  }
  for (const row of booked) {
    const cost = asNumber(row.cost_amount);
    if (cost == null) continue;
    rows.push({
      cost,
      currency: row.currency?.trim().toUpperCase() ?? "",
      tax: null,
    });
  }
  return rows;
}

function teamPriceFields(
  trip: Trip,
  savedQuote: { totalLabel: string | null } | null,
  lines: TripLineItem[],
  booked: QuoteBooking[],
  pricingLocked: boolean,
) {
  const copy = tripDetailCopy.price;
  const stays = pricedStays(lines, booked);
  const currencies = new Set(stays.map((row) => row.currency));
  const mixedCost = stays.length > 0 && currencies.size > 1;
  const onlyCostCurrency =
    stays.length > 0 && currencies.size === 1 ? [...currencies][0]! : "";
  const costCurrency = onlyCostCurrency.trim() || null;
  const sellCurrency = trip.sell_currency?.trim().toUpperCase() || null;
  const sameCurrency =
    !mixedCost &&
    (stays.length === 0 ||
      (Boolean(costCurrency) && (!sellCurrency || sellCurrency === costCurrency)));
  const taxReady = stays.length > 0 && stays.every((row) => row.tax != null);
  const taxAmount = taxReady
    ? stays.reduce((sum, row) => sum + (row.cost * (row.tax ?? 0)) / 100, 0)
    : null;

  const clientPriceLabel =
    moneyLabel(trip.sell_total, trip.sell_currency) ?? copy.notSet;
  const tripPriceSet = asNumber(trip.sell_total) != null;
  const quoteTotal = savedQuote?.totalLabel ?? null;
  const quoteDiffers =
    Boolean(quoteTotal) &&
    (!tripPriceSet || quoteTotal !== moneyLabel(trip.sell_total, trip.sell_currency));
  const headerFromQuote = !tripPriceSet && Boolean(quoteTotal);

  const costLabel = mixedCost
    ? null
    : moneyLabel(trip.cost_total_internal, costCurrency);
  const marginLabel = sameCurrency
    ? moneyLabel(trip.margin_internal, trip.sell_currency)
    : null;

  const notes: string[] = [];
  if (mixedCost) notes.push(copy.costMixed);
  else if (trip.cost_total_internal == null) notes.push(copy.costMissing);
  if (marginLabel == null) {
    if (mixedCost || !sameCurrency) notes.push(copy.marginMixed);
    else if (!tripPriceSet) notes.push(copy.marginNoSell);
    else if (trip.cost_total_internal == null) notes.push(copy.marginNoCost);
  } else if (!taxReady) {
    notes.push(copy.marginBeforeTax);
  }
  if (quoteDiffers && tripPriceSet) notes.push(copy.quoteGap);
  if (headerFromQuote) notes.push(copy.fromQuote);

  return {
    sellLabel: headerFromQuote ? quoteTotal! : clientPriceLabel,
    clientPriceCardLabel: headerFromQuote ? copy.quoteTotal : copy.clientPrice,
    clientPriceLabel,
    quoteTotalLabel: quoteDiffers ? quoteTotal : null,
    costLabel,
    marginLabel,
    taxLabel: moneyLabel(taxAmount, costCurrency),
    currencyLabel: sellCurrency ?? costCurrency,
    pricingLabel: pricingLocked ? copy.pricingLocked : copy.pricingOpen,
    priceHint: pricingLocked
      ? copy.pricingLocked
      : headerFromQuote
        ? copy.fromQuoteHint
        : copy.pricingOpen,
    priceNotes: notes,
  };
}

function asNumber(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function earliest(values: Array<string | null>): string | null {
  return values.filter((value): value is string => Boolean(value)).sort()[0] ?? null;
}

function latest(values: Array<string | null>): string | null {
  const dates = values.filter((value): value is string => Boolean(value)).sort();
  return dates[dates.length - 1] ?? null;
}

function daySpan(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

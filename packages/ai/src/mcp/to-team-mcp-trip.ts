import {
  ageOnArrivalFromDob,
  savedCancelFacts,
  shopCityFromStay,
  type BookedQuoteRoom,
  type SavedQuoteBrief,
  type TeamClientBrief,
  type TripDetail,
  type TripPlanningStatus,
  type TripRateSnapshot,
  type TripStaySnapshot,
} from "@pureluxe/domain";
import type { OpenRateOffer } from "@pureluxe/domain/brain";
import { advisorCancelText } from "@pureluxe/shared";

export type TeamMcpTripNextAction =
  | "stale_pdf"
  | "reshop_stale"
  | "reshop_missing"
  | "review_pdf"
  | "review_quote"
  | "update_quote"
  | "continue_planning";

type QuoteLineEdits = Record<string, string>;

function stayNights(checkIn: string | null, checkOut: string | null): number | null {
  if (!checkIn || !checkOut) return null;
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.round((end - start) / 86_400_000);
}

function firstSubtitlePart(subtitle: string | null): string | null {
  const part = subtitle?.split("·")[0]?.trim() || "";
  return part || null;
}

function roomName(rate: TripRateSnapshot): string | null {
  const hotel = rate.property_name?.trim() || null;
  const title = rate.title?.trim() || null;
  if (title && hotel && title.toLowerCase() !== hotel.toLowerCase()) return title;
  return firstSubtitlePart(rate.subtitle) ?? title;
}

function quoteRoomFields(edits: QuoteLineEdits, roomId: string) {
  const prefix = `room:${roomId}:`;
  const inclusions: string[] = [];
  for (const [key, value] of Object.entries(edits)) {
    if (!key.startsWith(`${prefix}inclusion:`)) continue;
    if (value.trim()) inclusions.push(value);
  }
  return {
    name: edits[`${prefix}name`] ?? null,
    detail: edits[`${prefix}detail`] ?? null,
    terms: edits[`${prefix}terms`] ?? null,
    inclusions,
  };
}

function toRoomRow(rate: TripRateSnapshot, edits: QuoteLineEdits) {
  const quote = quoteRoomFields(edits, rate.id);
  return {
    option_id: rate.id,
    rate_ref: rate.rate_search_result_id,
    option_rank: rate.option_rank,
    hotel: rate.property_name,
    room: roomName(rate),
    saved_title: rate.title,
    saved_subtitle: rate.subtitle,
    quote_name: quote.name,
    quote_detail: quote.detail,
    quote_terms: quote.terms,
    quote_inclusions: quote.inclusions,
    currency: rate.currency,
    sell_amount: rate.sell_amount,
    cost_internal: rate.cost_internal,
    tax_percentage: rate.tax_percentage,
    rate_source_code: rate.rate_source_code,
    cancellation_policy: advisorCancelText(savedCancelFacts(rate)),
    payment_policy: rate.payment_policy,
    season_code: rate.season_code,
    property_id: rate.property_id,
    contract_id: rate.contract_id,
    rate_note: rate.rate_note,
    max_adults: rate.max_adults,
    max_children: rate.max_children,
    inclusions: rate.inclusions,
    status: rate.status,
    selected: rate.selected,
    has_sell: rate.sell_amount != null,
    has_cost: rate.cost_internal != null,
    has_inclusions: rate.inclusions.length > 0 || quote.inclusions.length > 0,
    occupancy_known: rate.max_adults != null || rate.max_children != null,
  };
}

function roomsForStay(detail: TripDetail, stay: TripStaySnapshot) {
  return detail.rates.candidates.filter((rate) => rate.leg_id === stay.leg_id);
}

function stayHotelName(
  stay: TripStaySnapshot,
  rooms: Array<{ hotel: string | null; property_id: string | null }>,
): { hotel: string | null; property_id: string | null } {
  const named = stay.property_name?.trim() || null;
  if (named || stay.property_id) {
    return { hotel: named, property_id: stay.property_id };
  }
  const hotels = [...new Set(rooms.map((room) => room.hotel?.trim() || "").filter(Boolean))];
  const propertyIds = [
    ...new Set(rooms.map((room) => room.property_id?.trim() || "").filter(Boolean)),
  ];
  return {
    hotel: hotels[0] ?? null,
    property_id: propertyIds.length === 1 ? propertyIds[0]! : stay.property_id,
  };
}

function shopForStay(
  planningStatus: TripPlanningStatus,
  stay: TripStaySnapshot,
) {
  return (
    planningStatus.shops.find((shop) => shop.leg_id && shop.leg_id === stay.leg_id) ??
    planningStatus.shops.find(
      (shop) => shop.check_in === stay.check_in && shop.check_out === stay.check_out,
    ) ??
    null
  );
}

function partyFromTravellers(detail: TripDetail) {
  const adults = detail.travellers.filter((person) => person.party_role === "adult").length;
  const children = detail.travellers.filter((person) => person.party_role === "child").length;
  const infants = detail.travellers.filter((person) => person.party_role === "infant").length;
  return { adults, children, infants };
}

function stayPartyMatches(
  stay: TripStaySnapshot,
  party: { adults: number; children: number; infants: number },
): boolean | null {
  if (stay.adults == null && stay.children == null) return null;
  const children = party.children + party.infants;
  const adultsMatch = stay.adults == null || stay.adults === party.adults;
  const childrenMatch = stay.children == null || stay.children === children;
  return adultsMatch && childrenMatch;
}

function nextAction(input: {
  pdfStale: boolean;
  anyShopStale: boolean;
  roomsOnAllStays: boolean;
  pdfReady: boolean;
  status: string;
  quoteSaved: boolean;
  quoteOutOfDate: boolean;
}): TeamMcpTripNextAction {
  if (input.quoteOutOfDate) return "update_quote";
  if (input.quoteSaved) {
    return input.status === "building" ? "review_quote" : "continue_planning";
  }
  if (input.pdfStale) return "stale_pdf";
  if (input.anyShopStale && !input.roomsOnAllStays) return "reshop_stale";
  const quoteOpen =
    input.status !== "quote_sent" &&
    input.status !== "waiting_on_client" &&
    input.status !== "booking" &&
    input.status !== "confirmed" &&
    input.status !== "completed";
  if (input.pdfReady && quoteOpen && input.roomsOnAllStays) return "review_pdf";
  return "continue_planning";
}

/** Host-facing trip read. Facts stay structured; the skill writes the advisor reply. */
export type TeamMcpTripRead = {
  trip_id: string;
  title: string | null;
  status: string;
  version: number;
  starts_on: string | null;
  ends_on: string | null;
  travellers_confirmed: boolean;
  legs_confirmed: boolean;
  sell_total: number | null;
  sell_currency: string | null;
  cost_total_internal: number | null;
  margin_internal: number | null;
  payment_status: string | null;
  pricing_locked: boolean;
  client: TripDetail["client"];
  travellers: Array<{
    client_id: string;
    display_name: string;
    role: string;
    party_role: string;
    stated_age: number | null;
    date_of_birth: string | null;
    age_on_arrival: number | null;
    family_role: string | null;
  }>;
  family_suggestions: TripDetail["family_suggestions"];
  party: {
    adults: number;
    children: number;
    infants: number;
    traveller_count: number;
  };
  stay_count: number;
  stays: Array<Record<string, unknown>>;
  quote: {
    title: string | null;
    intro: string | null;
    notes: string | null;
    highlights: string[];
    sell_total: number | null;
    sell_currency: string | null;
    document: TripDetail["quote"]["document"];
  };
  /** The newest quote saved from the connector, in brief. quote_get returns all of it. */
  saved_quote: SavedQuoteBrief | null;
  quote_status: TripPlanningStatus["quote"];
  pdf_status: TripPlanningStatus["pdf"];
  flags: Record<string, boolean | null>;
  stage: string | null;
  next_action: TeamMcpTripNextAction;
  readiness: string[];
  open_rate_offers: OpenRateOffer[];
};

export function toTeamMcpTripRead(input: {
  detail: TripDetail;
  planningStatus: TripPlanningStatus;
  planningPack: TeamClientBrief | null;
  stage: string | null;
  readiness: string[];
  openRateOffers: OpenRateOffer[];
  savedQuote?: SavedQuoteBrief | null;
  bookedRooms?: BookedQuoteRoom[];
}): TeamMcpTripRead {
  const { detail, planningStatus, planningPack } = input;
  const onDate = detail.trip.starts_on ?? detail.stays[0]?.check_in ?? null;
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const party = partyFromTravellers(detail);
  const edits = detail.options_quote.line_edits ?? {};
  const stayRows = stays.map((stay, index) => {
    const rooms = roomsForStay(detail, stay).map((rate) => toRoomRow(rate, edits));
    const shop = shopForStay(planningStatus, stay);
    const shopStatus = shop?.status ?? "none";
    const stayHotel = stayHotelName(stay, rooms);
    const booked = (input.bookedRooms ?? [])
      .filter((room) => room.leg_id === stay.leg_id)
      .map(({ leg_id: _leg, ...room }) => room);
    return {
      stay_index: index + 1,
      leg_id: stay.leg_id,
      city: stay.city,
      shop_city: shopCityFromStay(stay.city) || stay.city,
      check_in: stay.check_in,
      check_out: stay.check_out,
      nights: stayNights(stay.check_in, stay.check_out),
      adults: stay.adults,
      children: stay.children,
      rooms_count: stay.rooms,
      property_id: stayHotel.property_id,
      hotel: stayHotel.hotel,
      destination_profile_id: stay.destination_profile_id,
      hotel_chosen: booked.length > 0 || Boolean(stayHotel.property_id || stayHotel.hotel),
      booked,
      rooms_saved: rooms.length > 0,
      room_selected: rooms.some((room) => room.selected),
      party_matches_travellers: stayPartyMatches(stay, party),
      shop_status: shopStatus,
      shop_current: shopStatus === "open",
      searched_at: shop?.searched_at ?? null,
      room_count_saved: rooms.length,
      rooms,
    };
  });

  const roomsOnAllStays = stayRows.length > 0 && stayRows.every((stay) => stay.rooms_saved);
  const hotelOnAllStays = stayRows.length > 0 && stayRows.every((stay) => stay.hotel_chosen);
  const anyShopOpen = stayRows.some((stay) => stay.shop_status === "open");
  const anyShopStale = stayRows.some((stay) => stay.shop_status === "stale");
  const anyShopNone = stayRows.some((stay) => stay.shop_status === "none");
  const roomSelected = stayRows.some((stay) => stay.room_selected);
  const pdfReady =
    planningStatus.pdf.status === "ready" &&
    planningStatus.pdf.has_file === true &&
    planningStatus.pdf.stale !== true;
  const passportOnFile = planningPack
    ? planningPack.counts.documents_passport > 0
    : null;

  return {
    trip_id: detail.trip.id,
    title: detail.trip.title,
    status: detail.trip.status,
    version: detail.trip.version,
    starts_on: detail.trip.starts_on,
    ends_on: detail.trip.ends_on,
    travellers_confirmed: Boolean(detail.trip.travellers_confirmed_at),
    legs_confirmed: Boolean(detail.trip.legs_confirmed_at),
    sell_total: detail.trip.sell_total,
    sell_currency: detail.trip.sell_currency,
    cost_total_internal: detail.trip.cost_total_internal,
    margin_internal: detail.trip.margin_internal,
    payment_status: detail.trip.payment_status,
    pricing_locked: detail.pricing_locked,
    client: detail.client,
    travellers: detail.travellers.map((person) => ({
      client_id: person.client_id,
      display_name: person.display_name,
      role: person.role,
      party_role: person.party_role,
      stated_age: person.stated_age,
      date_of_birth: person.date_of_birth,
      age_on_arrival: person.stated_age ?? ageOnArrivalFromDob(person.date_of_birth, onDate),
      family_role: person.family_role,
    })),
    family_suggestions: detail.family_suggestions,
    party: {
      adults: party.adults,
      children: party.children,
      infants: party.infants,
      traveller_count: detail.travellers.length,
    },
    stay_count: stayRows.length,
    stays: stayRows,
    quote: {
      title: detail.options_quote.title ?? detail.quote.title,
      intro: detail.quote.intro,
      notes: detail.options_quote.notes ?? detail.quote.notes,
      highlights: detail.quote.highlights,
      sell_total: detail.quote.sell_total,
      sell_currency: detail.quote.sell_currency,
      document: detail.options_quote.document ?? detail.quote.document,
    },
    saved_quote: input.savedQuote ?? null,
    quote_status: planningStatus.quote,
    pdf_status: planningStatus.pdf,
    flags: {
      has_client: Boolean(detail.client),
      travellers_confirmed: Boolean(detail.trip.travellers_confirmed_at),
      legs_confirmed: Boolean(detail.trip.legs_confirmed_at),
      hotel_chosen_on_all_stays: hotelOnAllStays,
      rooms_on_all_stays: roomsOnAllStays,
      room_selected: roomSelected,
      any_shop_open: anyShopOpen,
      any_shop_stale: anyShopStale,
      any_shop_none: anyShopNone,
      party_matches_stays: stayRows.every((stay) => stay.party_matches_travellers !== false),
      quote_saved: Boolean(input.savedQuote),
      quote_out_of_date: input.savedQuote?.out_of_date ?? false,
      pdf_ready: pdfReady,
      pdf_stale: planningStatus.pdf.stale,
      quote_has_file: planningStatus.pdf.has_file,
      passport_on_file: passportOnFile,
      pricing_locked: detail.pricing_locked,
    },
    stage: input.stage,
    next_action: nextAction({
      pdfStale: planningStatus.pdf.stale,
      anyShopStale,
      roomsOnAllStays,
      pdfReady,
      status: detail.trip.status,
      quoteSaved: Boolean(input.savedQuote),
      quoteOutOfDate: input.savedQuote?.out_of_date ?? false,
    }),
    readiness: input.readiness,
    open_rate_offers: input.openRateOffers,
  };
}

/** @deprecated Use toTeamMcpTripRead for MCP trip payloads. */
export function toTeamMcpTripDetail(detail: TripDetail): TeamMcpTripRead {
  return toTeamMcpTripRead({
    detail,
    planningStatus: {
      shops: [],
      quote: {
        title: detail.options_quote.title,
        notes: detail.options_quote.notes,
        sell_total: detail.quote.sell_total,
        sell_currency: detail.quote.sell_currency,
        document_status: detail.options_quote.document?.status ?? null,
        has_file: detail.options_quote.document?.has_file ?? false,
      },
      pdf: {
        status: detail.options_quote.document?.status ?? null,
        has_file: detail.options_quote.document?.has_file ?? false,
        stale:
          detail.options_quote.document?.status === "stale" ||
          detail.options_quote.document?.status === "out_of_date",
      },
    },
    planningPack: null,
    stage: null,
    readiness: [],
    openRateOffers: [],
  });
}

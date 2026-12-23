import type { LegSplitCard } from "@pureluxe/shared";

/** One room still on the open shop — pass rate_ref into quote_add_options. */
export type OpenRateOffer = {
  hotel: string;
  room: string;
  rate_ref: string;
  cancellation: string | null;
  cost_internal: number;
  currency: string | null;
  /** Stay this shop belongs to. Pass with rate_ref on quote_add_options. */
  leg_id: string | null;
  check_in: string | null;
  check_out: string | null;
};

/** The last rate search on this trip, for follow-up questions. */
export type RateSnapshot =
  | { status: "none" }
  | {
      status: "expired";
      searched_at: string | null;
      message: string;
    }
  | {
      status: "found";
      searched_at: string;
      hotel: string | null;
      hotels: string[];
      check_in: string | null;
      check_out: string | null;
      adults: number | null;
      children: number | null;
      rooms: number | null;
      room_count: number;
      notes: string;
      offers: OpenRateOffer[];
    };

export type RatesSearchHotelInput = {
  name: string;
};

export type RatesRoomOccupancy = {
  adults: number;
  children?: number;
  childAges?: number[];
};

export type RatesSearchInput = {
  destination: string;
  hotels: string[];
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
  infants?: number;
  childAges?: number[];
  roomOccupancies?: RatesRoomOccupancy[];
  hotelCodes?: Record<string, string>;
  propertyIds?: Record<string, string>;
  currency?: string;
  ratePrograms?: string[];
  includeNegotiated?: boolean;
  compareGds?: boolean;
  compact?: boolean;
  refundableOnly?: boolean;
  /** Research mode: load planning pack without a trip. */
  clientId?: string;
  /** Named household travellers when the party is a subset of the family. */
  travellerIds?: string[];
};

export type QuoteOptionRequest = {
  hotel: string;
  room: string;
  markupPercent?: number;
  clientPrice?: number;
  currency?: string;
  rank?: number;
  rateRef?: string;
  /** Rate plan name from rates_search when two plans share a room name. */
  ratePlanName?: string;
  /** Stay this room belongs to. Required when two stays share a city. */
  legId?: string;
  /** 1-based stay order when leg_id is not passed. */
  stayIndex?: number;
};

export type QuoteAddOptionsInput = {
  options: QuoteOptionRequest[];
  title?: string;
  notes?: string;
};

export type QuoteRemoveTarget = {
  hotel?: string;
  room?: string;
  /** trip_line_items.id from trip facts. Preferred when two rooms share a name. */
  optionId?: string;
  /** rate_search_result_id from the rates table / trip facts. */
  rateRef?: string;
  optionRank?: number;
};

export type QuoteSetClientPriceInput = {
  prices: Array<{
    hotel: string;
    room: string;
    clientPrice: number;
    currency?: string;
    optionId?: string;
    rateRef?: string;
  }>;
  title?: string;
  notes?: string;
};

export type QuoteRemoveOptionInput = QuoteRemoveTarget & {
  options?: QuoteRemoveTarget[];
  clearAll?: boolean;
};

export type QuoteSetWordingInput = {
  title?: string;
  notes?: string;
};

export type QuoteEditLinesInput = {
  lines?: Array<{ id: string; text: string }>;
  delete_ids?: string[];
  find?: string;
  replace?: string;
};

export type QuoteAddLinesInput = {
  lines: Array<{
    section: "inclusions" | "extras" | "arrival" | "transfers" | "shared";
    text: string;
    hotel?: string;
    room?: string;
  }>;
};

export type QuoteClearSectionInput = {
  section:
    | "inclusions"
    | "extras"
    | "arrival"
    | "transfers"
    | "shared"
    | "notice"
    | "notes"
    | "board"
    | "terms";
  hotel?: string;
  room?: string;
};

export type QuoteRewriteSectionInput = {
  section:
    | "inclusions"
    | "board"
    | "transfers"
    | "arrival"
    | "shared"
    | "terms"
    | "notice"
    | "client_wording";
  hotel?: string;
  room?: string;
};

export type QuotePdfLine = {
  id: string;
  label: string;
  text: string;
};

export type QuoteListLinesResult = {
  lines: QuotePdfLine[];
};

export type QuotePreviewInput = {
  force?: boolean;
};

export type QuotePreviewResult = {
  ok: true;
  summary: string;
  url: string;
  expires_in: number;
  quote_review?: unknown;
};

export type QuoteSelectFinalInput = {
  hotel: string;
  room: string;
  optionId: string;
};

export type RatesUsePastedQuoteInput = {
  hotel: string;
  room: string;
  pasteText: string;
  clientPrice?: number;
  currency?: string;
  city?: string;
};

export type QuoteAddStatus =
  | "ok"
  | "need_markup"
  | "refreshed_and_added"
  | "not_found"
  | "stale_needs_refresh";

export type TripChange = {
  ok: true;
  summary: string;
  undo: boolean;
  unchanged?: true;
  url?: string;
  expires_in?: number;
  quote_review?: unknown;
  add_status?: QuoteAddStatus;
};

export type ToolCallRef = { id: string };

export type PartyRole = "adult" | "child" | "infant";

export type StayRequest = {
  city: string;
  checkIn?: string;
  checkOut?: string;
  hotel?: string | null;
  rooms?: number;
  /** Existing stay id from trip facts. Required when two stays share a city or a stay is renamed. */
  legId?: string;
};

export type TripProposeSplitInput = {
  stays: StayRequest[];
  start?: string;
  end?: string;
};

export type TripProposeSplitResult = {
  ok: true;
  summary: string;
  split: LegSplitCard;
};

export type LeadChoice = "named" | "household_primary";

export type TripCreateRequest = {
  clientId?: string;
  lead: LeadChoice;
  withHousehold: boolean;
  start?: string;
  end?: string;
  stays: StayRequest[];
  createAnyway: boolean;
};

export type UpcomingTripMatch = {
  trip_id: string;
  title: string | null;
  status: string;
  starts_on: string | null;
  ends_on: string | null;
  destinations: string[];
  owner_name: string | null;
  matches: "dates" | "destination" | null;
};

export type TripCreateResult =
  | { ok: true; status: "created"; trip_id: string; summary: string; unchanged?: true }
  | { ok: true; status: "existing"; upcoming_trips: UpcomingTripMatch[] };

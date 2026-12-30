import type {
  RecordQuoteBookingInput,
  RestoreQuoteInput,
  SavedQuoteInput,
  SavedQuoteReadInput,
} from "@pureluxe/shared";
import type { DeskToolHandlers } from "../tools";
import type { TripFacts } from "../types";
import type { TeamRateSnapshot } from "@pureluxe/domain";
import type {
  LeadChoice,
  PartyRole,
  QuoteAddLinesInput,
  QuoteAddOptionsInput,
  QuoteClearSectionInput,
  QuoteEditLinesInput,
  QuoteListLinesResult,
  QuotePreviewInput,
  QuotePreviewResult,
  QuoteRemoveOptionInput,
  QuoteRewriteSectionInput,
  QuoteSelectFinalInput,
  QuoteSetClientPriceInput,
  QuoteSetWordingInput,
  RateSnapshot,
  RatesSearchInput,
  RatesUsePastedQuoteInput,
  StayRequest,
  ToolCallRef,
  TripChange,
  TripCreateRequest,
  TripCreateResult,
  TripProposeSplitInput,
  TripProposeSplitResult,
} from "@pureluxe/domain/brain";

export type {
  LeadChoice,
  OpenRateOffer,
  PartyRole,
  QuoteAddLinesInput,
  QuoteAddOptionsInput,
  QuoteAddStatus,
  QuoteClearSectionInput,
  QuoteEditLinesInput,
  QuoteListLinesResult,
  QuoteOptionRequest,
  QuotePdfLine,
  QuotePreviewInput,
  QuotePreviewResult,
  QuoteRemoveOptionInput,
  QuoteRewriteSectionInput,
  QuoteSelectFinalInput,
  QuoteSetClientPriceInput,
  QuoteSetWordingInput,
  RateSnapshot,
  RatesRoomOccupancy,
  RatesSearchHotelInput,
  RatesSearchInput,
  RatesUsePastedQuoteInput,
  StayRequest,
  ToolCallRef,
  TripChange,
  TripCreateRequest,
  TripCreateResult,
  TripProposeSplitInput,
  TripProposeSplitResult,
  UpcomingTripMatch,
} from "@pureluxe/domain/brain";

/**
 * How risky a tool is.
 * read: looks things up · undo: changes the trip and shows Undo · approval: asks first.
 */
export type AgentToolRisk = "read" | "undo" | "approval";

/** Atlas notes for a country, city or hotel. */
export type PlaceNotes = {
  matched: boolean;
  /** Place or hotel label for the destination card header when known. */
  title?: string | null;
  topic?: string;
  place?: { city: string | null; country: string | null };
  stay?: {
    check_in: string | null;
    check_out: string | null;
    nights: number | null;
    dates_passed: boolean;
  };
  shortlist_basis?: "client" | "ask" | "dates" | "default";
  when?: unknown;
  where?: unknown;
  visa?: unknown;
  itineraries?: unknown[];
  logistics?: unknown;
  hotel?: unknown;
  /** Short talkable brief built from the structured fields. */
  notes: string | null;
  hotels: Array<{ name: string; city: string; contracted?: boolean | null }>;
  /** Structured activities and restaurants when the team connector loads them. */
  experiences?: Array<{
    kind: "activity" | "restaurant";
    name: string;
    city: string | null;
    guide_type: string | null;
    who_it_suits: string | null;
    lead_time: string | null;
    veg_jain: string | null;
    why: string | null;
    client_fit?: import("@pureluxe/domain").ClientFitResult;
    recommended_for_client?: boolean;
  }>;
  client_selected?: boolean;
  client_id?: string | null;
  client_name?: string | null;
  client_tier?: string | null;
  client_note?: string | null;
  party?: {
    adults: number | null;
    children: number | null;
    ages: number[];
  };
};

/**
 * Lookups both chats have: clients, history, hotels and place notes. All handlers are
 * host callbacks Studio injects, so @pureluxe/ai never touches the database; every
 * handler checks the advisor's access and the trip's rules.
 */
export type DeskAgentHandlers = DeskToolHandlers & {
  getPlaceNotes: (input: {
    topic: string;
    cityHint?: string;
    destination?: string;
    hotelName?: string;
    applyIn?: string;
    scope?: "city" | "country";
    earlier?: string;
    travelFrom?: string;
    travelTo?: string;
    adults?: number;
    children?: number;
    full?: boolean;
    clientId?: string;
    travellerIds?: string[];
    ask?: string;
  }) => Promise<PlaceNotes>;
};

/** The trip chat: lookups plus changes to the open trip. */
export type TripAgentHandlers = DeskAgentHandlers & {
  getTrip: () => Promise<TripFacts>;
  getRateSnapshot: () => Promise<
    TeamRateSnapshot & {
      client_selected?: boolean;
      client_id?: string | null;
      client_name?: string | null;
      client_tier?: string | null;
      client_note?: string | null;
      party?: {
        adults: number | null;
        children: number | null;
        ages: number[];
      };
    }
  >;
  /** Multi-hotel rate search; no saved stay required (Stage 3c). */
  searchRates: (input: RatesSearchInput) => Promise<unknown>;
  /** Today's price for a chosen / named room (GDS live; contracted skips). */
  priceCheckRate: (input: {
    hotel?: string;
    room?: string;
    lineItemId?: string;
    rateRef?: string;
    ratePlanName?: string;
    destination?: string;
    checkIn?: string;
    checkOut?: string;
    rooms?: number;
    adults?: number;
    children?: number;
    childAges?: number[];
    currency?: string;
  }) => Promise<unknown>;
  setClient: (
    input: { clientId: string; withHousehold: boolean; lead: LeadChoice },
    call: ToolCallRef,
  ) => Promise<TripChange>;
  setTravellers: (
    input: {
      /** partyRole null: nobody said, so keep it or read it from the client file. */
      add: Array<{ clientId: string; partyRole: PartyRole | null; age?: number }>;
      remove: string[];
    },
    call: ToolCallRef,
  ) => Promise<TripChange>;
  setDates: (input: { start: string; end: string }, call: ToolCallRef) => Promise<TripChange>;
  setStays: (input: { stays: StayRequest[]; start?: string; end?: string }, call: ToolCallRef) => Promise<TripChange>;
  removeStay: (input: { city: string }, call: ToolCallRef) => Promise<TripChange>;
  shiftDates: (input: { days: number }, call: ToolCallRef) => Promise<TripChange>;
  undo: (call: ToolCallRef) => Promise<TripChange>;
  addQuoteOptions: (input: QuoteAddOptionsInput, call: ToolCallRef) => Promise<TripChange>;
  setQuoteClientPrices: (input: QuoteSetClientPriceInput, call: ToolCallRef) => Promise<TripChange>;
  removeQuoteOption: (input: QuoteRemoveOptionInput, call: ToolCallRef) => Promise<TripChange>;
  setQuoteWording: (input: QuoteSetWordingInput, call: ToolCallRef) => Promise<TripChange>;
  editQuoteLines: (input: QuoteEditLinesInput, call: ToolCallRef) => Promise<TripChange>;
  addQuoteLines: (input: QuoteAddLinesInput, call: ToolCallRef) => Promise<TripChange>;
  clearQuoteSection: (input: QuoteClearSectionInput, call: ToolCallRef) => Promise<TripChange>;
  rewriteQuoteSection: (input: QuoteRewriteSectionInput, call: ToolCallRef) => Promise<TripChange>;
  listQuoteLines: () => Promise<QuoteListLinesResult>;
  previewQuote: (input: QuotePreviewInput) => Promise<QuotePreviewResult>;
  usePastedQuote: (input: RatesUsePastedQuoteInput, call: ToolCallRef) => Promise<TripChange>;
  sendQuote: (call: ToolCallRef) => Promise<TripChange>;
  selectFinal: (input: QuoteSelectFinalInput, call: ToolCallRef) => Promise<TripChange>;
  /** Accept (Client said yes) and record the room in one step. */
  acceptAndSelect: (input: QuoteSelectFinalInput, call: ToolCallRef) => Promise<TripChange>;
  /** Propose a multi-city date split once; does not apply until the advisor accepts. */
  proposeSplit: (input: TripProposeSplitInput) => Promise<TripProposeSplitResult>;
};

/** The home chat (no trip open): lookups, creating a trip, and opening one. */
export type HomeAgentHandlers = DeskAgentHandlers & {
  createTrip: (input: TripCreateRequest, call: ToolCallRef) => Promise<TripCreateResult>;
  openTrip: (input: { tripId: string }) => Promise<{ ok: true; trip_id: string; title: string | null }>;
};

/** A button tap: run this tool directly, without reading any text. */
export type AgentAction = {
  tool: string;
  args: Record<string, unknown>;
  /** What the button said. Kept in agent memory as the advisor's turn. */
  label: string;
};

/** How an approval card was answered. `expired`: it timed out or the trip changed. */
export type ApprovalDecision = "approve" | "cancel" | "expired";

/** What started this turn. */
export type AgentTurnRequest =
  | { kind: "message"; text: string }
  | { kind: "action"; action: AgentAction }
  | { kind: "resume"; decision: ApprovalDecision };

/** Connector-only quote actions. The quote is saved as data; Claude makes the document. */
export type TeamQuoteHandlers = {
  saveQuote(input: SavedQuoteInput): Promise<unknown>;
  getQuote(input: SavedQuoteReadInput): Promise<unknown>;
  /** Saves a copy of an earlier version as the newest. */
  restoreQuote(input: RestoreQuoteInput): Promise<unknown>;
  /** Records a booking made outside Studio. Books nothing. */
  recordBooking(input: RecordQuoteBookingInput): Promise<unknown>;
};

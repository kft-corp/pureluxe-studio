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
  /** Plain-language notes. Null when PureLuxe has none for that name. */
  notes: string | null;
  hotels: Array<{ name: string; city: string; contracted: boolean | null }>;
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
    client_fit?: string;
    recommended_for_client?: boolean;
  }>;
  client_selected?: boolean;
  client_name?: string | null;
  client_note?: string | null;
};

/**
 * Lookups both chats have: clients, history, hotels and place notes. All handlers are
 * host callbacks Studio injects, so @pureluxe/ai never touches the database; every
 * handler checks the advisor's access and the trip's rules.
 */
export type DeskAgentHandlers = DeskToolHandlers & {
  getPlaceNotes: (input: {
    query: string;
    cityHint?: string;
    /** LLM-extracted travel destination (country or city). */
    destination?: string;
    /** LLM-extracted place they apply from (e.g. India for VFS). */
    applyIn?: string;
    /** Recent place context when the question omits the destination. */
    earlier?: string;
    /** Trip stay start YYYY-MM-DD for season Heads-up. */
    travelFrom?: string;
    /** Trip stay end YYYY-MM-DD. */
    travelTo?: string;
    /** Adults on the open trip (from travellers) — personalises place briefs. */
    adults?: number;
    /** Children + infants on the open trip. */
    children?: number;
    /** Research mode: plan for this client without a trip. */
    clientId?: string;
  }) => Promise<PlaceNotes>;
};

/** The trip chat: lookups plus changes to the open trip. */
export type TripAgentHandlers = DeskAgentHandlers & {
  getTrip: () => Promise<TripFacts>;
  getRateSnapshot: () => Promise<
    TeamRateSnapshot & {
      client_selected?: boolean;
      client_name?: string | null;
      client_note?: string | null;
    }
  >;
  /** Multi-hotel rate search; no saved stay required (Stage 3c). */
  searchRates: (input: RatesSearchInput) => Promise<unknown>;
  /** Today's price for a chosen / named room (GDS live; contracted skips). */
  priceCheckRate: (input: {
    hotel?: string;
    room?: string;
    lineItemId?: string;
  }) => Promise<unknown>;
  setClient: (
    input: { clientId: string; withHousehold: boolean; lead: LeadChoice },
    call: ToolCallRef,
  ) => Promise<TripChange>;
  setTravellers: (
    input: {
      add: Array<{ clientId: string; partyRole: PartyRole; age?: number }>;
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

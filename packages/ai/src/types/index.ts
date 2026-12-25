/** Phase 1 Trip Builder stages (matches Studio status strip). */
export const TRIP_BUILDER_STAGES = [
  "client",
  "stay",
  "rates",
  "quote",
  "booking",
] as const;

export type TripBuilderStage = (typeof TRIP_BUILDER_STAGES)[number];

export const TRIP_BUILDER_STAGE_LABELS: Record<TripBuilderStage, string> = {
  client: "Client",
  stay: "Stay",
  rates: "Rates",
  quote: "Quote",
  booking: "Booking",
};

/** One saved / selected accommodation rate (lean model fact). */
export type TripRateFact = {
  /** trip_line_items.id — pass as option_id when two rooms share a name. */
  id?: string;
  title: string;
  subtitle: string | null;
  cost_internal: number | null;
  currency: string | null;
  rate_source_code: string | null;
  selected: boolean;
  /** Client price for an options room. Null when not set. */
  sell_amount?: number | null;
  /** What this room includes. Empty when nothing is on file. */
  inclusions?: string[];
  /** Cancel rules stored on this rate. Null when none are on file. */
  cancellation_policy?: string | null;
  /** Payment rules stored on this rate. Null when none are on file. */
  payment_policy?: string | null;
  /** rate_search_result_id — pass as rate_ref when selecting a same-named Twin. */
  rate_ref?: string | null;
  /** Option order on the quote at that hotel (1, 2, …). */
  option_rank?: number | null;
};

/**
 * Lean trip facts for the model.
 * Studio maps TripDetail → this; @pureluxe/ai never imports Studio types.
 */
export type TripFacts = {
  trip_id: string;
  /** Bumped on every agent change; an approval shown for an older version is refused. */
  version?: number;
  title: string | null;
  status: string;
  pricing_locked: boolean;
  /** What the agent assumed rather than asked, e.g. ["year"]. Shown as editable. */
  assumptions?: string[];
  /** Stage shown in the Studio header. When set, the model uses it as is. */
  stage?: TripBuilderStage;
  /** Next step shown in the Studio header. When set, the model uses it as is. */
  next_step?: string;
  client: {
    id: string;
    display_name: string;
    email?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
  } | null;
  travellers_confirmed?: boolean;
  travellers?: Array<{
    client_id?: string;
    display_name: string;
    role: string;
    party_role: string;
    /** Full YYYY-MM-DD when known. Team door only. */
    date_of_birth?: string | null;
    /** Age on trip start / first check-in (stated age → client DOB → passport). */
    age_on_arrival?: number;
    /** True when travelling as a child/infant with no age or DOB on file. */
    dob_missing?: boolean;
  }>;
  family_suggestions?: Array<{
    client_id?: string;
    display_name: string;
    party_role: string;
    family_role: string;
  }>;
  starts_on?: string | null;
  ends_on?: string | null;
  legs_confirmed?: boolean;
  stay: {
    city: string;
    /** City to pass on rates_search / hotel_find. Stay labels stay on city. */
    shop_city?: string;
    check_in: string | null;
    check_out: string | null;
    property_name: string | null;
    adults?: number | null;
    children?: number | null;
    rooms?: number | null;
    leg_id?: string | null;
  } | null;
  /** Every hotel stay. Empty when the trip has none yet. */
  stays?: Array<{
    /** Pass this on quote_add_options when two stays share a city. */
    leg_id?: string | null;
    /** 1-based stay order. Fallback when leg_id is not used. */
    stay_index?: number;
    city: string;
    /** City to pass on rates_search / hotel_find. Stay labels stay on city. */
    shop_city?: string;
    check_in: string | null;
    check_out: string | null;
    property_name: string | null;
    rate_selected: boolean;
    /**
     * True when this stay has at least one options-quote room with a client sell.
     * False = pending pricing (paste or shoppable hotel still needed).
     */
    options_priced: boolean;
    /** priced = sell on quote; pending = stay exists but no priced room yet. */
    pricing_status: "priced" | "pending";
    adults?: number | null;
    children?: number | null;
    rooms?: number | null;
  }>;
  rates: {
    selected: TripRateFact | null;
    /** Saved priced candidates (may be empty). */
    candidates: TripRateFact[];
  };
  /**
   * Rooms on the open rate shop (not yet on the quote).
   * Pass rate_ref into quote_add_options — prefer over hotel+room name alone.
   */
  open_rate_offers?: Array<{
    hotel: string;
    room: string;
    rate_ref: string;
    cancellation?: string | null;
    cost_internal?: number | null;
    currency?: string | null;
    leg_id?: string | null;
    check_in?: string | null;
    check_out?: string | null;
  }>;
  quote: {
    /** Options quote PDF title. */
    title: string | null;
    /** Closing note on the options quote PDF. */
    notes: string | null;
    sell_total: number | null;
    sell_currency: string | null;
    /** Options quote PDF document status. */
    document_status: string | null;
    has_file: boolean;
    /** How many printable lines the advisor has rewritten. */
    line_edit_count: number;
  };
  /** Advisor money view, already calculated. Strings are formatted with the currency. */
  price?: {
    hotel_net: string | null;
    tax: string | null;
    margin: string | null;
    /** Margin as a share of sell. */
    margin_percent: string | null;
    /** Markup as a share of cost. */
    markup_percent: string | null;
    client_price: string | null;
    /** Why a figure is missing, or how margin was worked out. */
    note: string | null;
  };
  /** Problems to fix before booking, already worked out (passport, visa, preferences, diet). */
  readiness?: string[];
};

/** Prior chat turns for the model (Studio maps DB rows → this). */
export type ChatHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};


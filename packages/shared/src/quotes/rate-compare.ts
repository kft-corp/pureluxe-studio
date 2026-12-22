/**
 * Hotel rate table built by the server from rates_search (Stage 3c).
 * Shown under the agent reply; never parsed from model text.
 */

/**
 * One physical room inside a dual-shop combo (uneven occupancy merge).
 * Shown stacked when meal/cancel/payment differ across rooms.
 */
export type RateCompareRoomSegment = {
  /** e.g. "Room 1 · 2 adults" */
  label: string;
  room_name: string;
  adults: number;
  children: number;
  guests: number;
  board: string | null;
  /** Occupancy / cancel / payment chips for this room only. */
  detail: string | null;
  /** Stay cost for this segment only. */
  team_cost: number | null;
  /** Per-night cost for this segment when nights known. */
  team_per_night: number | null;
};

export type RateCompareRoom = {
  /** Stored rate_search_results.id — used when adding to the quote. */
  rate_ref: string;
  room_name: string;
  /**
   * All-in team cost for the stay (package + extra nights when used).
   * Quote sell / markup applies to this figure.
   */
  team_cost: number;
  /** Client stay total after advisor markup; null until a markup is chosen. */
  client_total: number | null;
  /** Client cost per night; null until a markup is chosen. */
  client_per_night: number | null;
  /** Team cost per night (team_cost / nights). Nightly rates only in the UI. */
  team_per_night: number;
  currency: string;
  /** "per_room" or "total" for how many rooms were searched. */
  pricing_scope: "per_room" | "total";
  rooms: number;
  /** Short board / meal-plan label, e.g. "Half board" / "AI". */
  board: string | null;
  /**
   * Compact room facts under the name, e.g. "Occupancy 3 · Non-refund · Prepaid".
   * Max ~3 chips (occupancy / cancel / payment timing) — same for contracted + GDS.
   */
  detail: string | null;
  /** Short payment / deposit line when known. */
  payment: string | null;
  /** Advisor-facing source, e.g. "Contracted" / "Public GDS". */
  source: string;
  /**
   * nightly = villa/night contract; package = fixed 3N/4N (or similar) product.
   * Null when the source did not say.
   */
  rate_basis: "nightly" | "package" | null;
  /** Package length from the contract (e.g. 3). Null when not a package. */
  package_nights: number | null;
  /**
   * Team package-sheet amount (before extra nights). Shown in the Package total
   * column; null when not a package. Stay sell still uses team_cost.
   */
  package_team: number | null;
  /** Extra nights beyond package_nights for this stay (0 when exact package). */
  extra_nights_count: number | null;
  /** Team extra-night amount when the stay is longer than the package. */
  extra_night_team: number | null;
  /** Client extra-night after advisor markup; null until a markup is chosen. */
  extra_night_client: number | null;
  /** Short advisor label, e.g. "3N package" or "3N + 1 extra". */
  package_label: string | null;
  /** One-line cancel summary when known. */
  cancel: string | null;
  /** Absolute cancel-by date (YYYY-MM-DD) from check-in minus cancel days. */
  cancel_by: string | null;
  /** Days before check-in used for cancel_by, when parsed. */
  cancel_days: number | null;
  /** Inclusions / amenities for this rate (short list). */
  inclusions: string[];
  /** Markup % used for client columns; null until the advisor picks one. */
  markup_percent: number | null;
  /** Best room for this search (at most one across the card). */
  recommended: boolean;
  /** Suggested markup buttons, e.g. 25 / 30. */
  markup_buttons: number[];
  /**
   * Dual-shop segments (Room 1 / Room 2). Null/omit for single-room or even multi-room shops.
   */
  segments?: RateCompareRoomSegment[] | null;
  /**
   * True when segments disagree on meal, cancel family, or payment timing —
   * UI stacks Room 1 / Room 2 instead of a flat chip line.
   */
  terms_differ?: boolean;
}

export type RateCompareHotelStatus =
  | "ok"
  | "no_rates"
  | "not_on_sabre"
  | "not_in_pureluxe"
  | "several_matches"
  | "offline"
  | "timeout";

/** Notes shown once under each hotel's room table. */
export type RateCompareHotelNotes = {
  /** Cancel policy with cancel-by date when known. */
  cancellation: string | null;
  /** Deposit / guarantee line when known (once per hotel). */
  payment: string | null;
  /** Applied markup line when the advisor has chosen one; otherwise null. */
  markup: string | null;
  /** Combined inclusions across rooms (deduped, short). */
  inclusions: string[];
  /**
   * Hotel-level highlights (check-in/out, rating, city).
   * Lean compare card — no amenity dump.
   */
  highlights: string[];
  /**
   * Short rate policy blurbs when present (e.g. min nights / sqm) — under the table only.
   */
  rate_terms: string[];
  /**
   * Short tax / service-charge already inside stay cost, when present.
   */
  in_stay: string | null;
  /**
   * Required stay extras (festive, green tax) and/or room extras (crib / rollaway).
   */
  extras: string | null;
  /**
   * How Cost / night vs Stay cost relate (contracted sheet vs all-in). Null/omit when N/A.
   */
  pricing?: string | null;
};

export type RateCompareHotel = {
  hotel: string;
  status: RateCompareHotelStatus;
  /** Lowest all-in team cost among rooms when status is ok. */
  from_cost: number | null;
  currency: string | null;
  /** Primary source for the hotel header (best/common among rooms). */
  source: string | null;
  /** Best hotel for this search (at most one). */
  recommended: boolean;
  rooms: RateCompareRoom[];
  notes: RateCompareHotelNotes;
  /**
   * Short line: which room(s) to put in front of the client at this hotel.
   * e.g. "Ocean Pool Villa (primary) · Beach Villa (value)"
   */
  suggest_to_client: string | null;
  /** One line when status is not ok (alternatives or paste a quote). */
  note: string | null;
  alternatives: string[];
  /**
   * Why this hotel has no rooms — sold-out vs timeout vs unmapped, etc.
   * Speak in plain advisor language; never invent prices or name suppliers.
   */
  empty_reason?:
    | "no_inventory"
    | "timeout"
    | "auth"
    | "unavailable"
    | "bad_hotel"
    | "unmapped"
    | "occupancy"
    | "restricted"
    | "negotiated_empty"
    | "preferred_no_rates"
    | "not_on_sabre"
    | "contract_season"
    | "other"
    | null;
  /**
   * Verified nearby stay windows (same night count) after sold-out.
   * Suggestion only — trip stay dates are unchanged until the advisor asks.
   */
  nearby_dates?: Array<{
    check_in: string;
    check_out: string;
    nights?: number | null;
    from_cost: number | null;
    currency: string | null;
  }>;
  /** Contracted dates/nights miss keys for the advisor brief. */
  contract_miss?: {
    kind: "dates" | "nights";
    stay_nights: number;
    min_nights?: number;
    live_rates: "shown" | "none" | "skipped";
    nearby_source: "contract";
  };
};

export type RateCompareCard = {
  destination: string;
  check_in: string;
  check_out: string;
  adults: number;
  children: number;
  rooms: number;
  /** Stay length when dates parse. */
  nights: number | null;
  /** When this search was run (ISO). */
  searched_at?: string | null;
  /** Shared terms kept for older clients; prefer hotel notes. */
  shared_terms: string[];
  /** A client preference that matters for the choice, when known. */
  preference: string | null;
  /**
   * Overall short pick across hotels for the advisor.
   * e.g. "Six Senses Kanuhura · Ocean Pool Villa"
   */
  suggest_to_client: string | null;
  hotels: RateCompareHotel[];
};

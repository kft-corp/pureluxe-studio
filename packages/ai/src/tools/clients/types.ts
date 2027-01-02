/** One row from client_search. */
export type ClientSearchHit = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  tier: { slug: string; label: string };
  review_status: string;
  /** The same id means the same household. Null: not in a household. */
  household_id: string | null;
  company: string | null;
  city_of_residence: string | null;
  agency_client_code: string | null;
};

/** Preference type for planning / hotel-fit filters. */
export type ClientPreferenceType = "hotel" | "room" | "food" | "flight" | "other";

/** One household traveller on the team planning pack. */
export type ClientPlanningTraveller = {
  client_id: string;
  name: string;
  role: string;
  party_role: "adult" | "child" | "infant";
  is_primary: boolean;
  date_of_birth: string | null;
  age_on_arrival: number | null;
  tier: { slug: string; label: string };
  language: string | null;
  nationality: string | null;
  residence: string | null;
  preferences: Array<{
    category: string;
    label: string;
    sentiment: string;
    type: ClientPreferenceType;
    is_confirmed: boolean;
  }>;
  dietary_restrictions: string[];
  mobility_notes: string | null;
  medication_notes: string | null;
  share_with_hotels: boolean;
  documents: Array<{
    document_type: string;
    status: string;
    expiry_date: string | null;
    issuing_country: string | null;
  }>;
  guest_notes: string | null;
  /** Advisor-only. Team chat planning — never client quote / PDF. */
  internal_notes: string | null;
  birthday_during_stay: boolean;
  birthday_on: string | null;
  /** Present when a trip is open. True when this person is on that trip. */
  on_trip?: boolean;
};

/**
 * Team planning pack for client_get.
 * Includes DOB, ages, medication, share_with_hotels, internal staff notes, and
 * household travellers. Passport numbers, emergency contact details, and payment
 * data stay out. Internal notes are for trip planning in chat only — never PDF.
 * Use `counts.*` for “how many …” answers.
 */
export type ClientBrief = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  preferred_contact_method: string | null;
  preferred_language: string | null;
  nationality: string | null;
  city_of_residence: string | null;
  company: string | null;
  review_status: string;
  client_since: string | null;
  date_of_birth: string | null;
  age_on_arrival: number | null;
  tier: { slug: string; label: string };
  relationship_owner: { id: string; name: string } | null;
  counts: {
    preferences: number;
    preferences_prefer: number;
    preferences_avoid: number;
    preferences_require: number;
    documents: number;
    documents_passport: number;
    documents_visa: number;
    documents_insurance: number;
    documents_other: number;
    family_members: number;
    relationships: number;
    bookings: number;
    open_trips: number;
  };
  family: {
    name: string;
    role: string;
    is_primary: boolean;
    members: Array<{
      display_name: string;
      role: string;
      is_primary: boolean;
    }>;
  } | null;
  preferences: Array<{
    category: string;
    label: string;
    sentiment: string;
    type: ClientPreferenceType;
    is_confirmed: boolean;
  }>;
  health: {
    dietary_restrictions: string[];
    mobility_notes: string | null;
    medication_notes: string | null;
    share_with_hotels: boolean;
    has_emergency_contact: boolean;
  } | null;
  documents: Array<{
    document_type: string;
    status: string;
    expiry_date: string | null;
    issuing_country: string | null;
  }>;
  guest_notes: string | null;
  /**
   * Advisor-only staff notes for team chat planning.
   * Never print on a client quote or PDF.
   */
  internal_notes: string | null;
  birthday_during_stay: boolean;
  birthday_on: string | null;
  /** Anniversaries and other labelled dates; during_stay uses check_in / check_out. */
  important_dates: Array<{
    label: string;
    date: string;
    recurring: boolean;
    during_stay: boolean;
    falls_on: string | null;
  }>;
  heads_up: string[];
  missing_for_planning: string[];
  planning_ready_note: string | null;
  /** Start date of the latest live booking. Null when there is none. */
  last_booking_date: string | null;
  /** Other household travellers with a short planning brief each. */
  travellers: ClientPlanningTraveller[];
  /** Present when a trip is open. True when the lead is on that trip. */
  on_trip?: boolean;
  note: string | null;
};

/** Filters for client_list: questions about the whole client base, not one person. */
export type ClientListInput = {
  tier?: "regular" | "vip" | "vvip";
  reviewStatus?: "pending" | "approved";
  /** Added on or after, YYYY-MM-DD. */
  addedFrom?: string;
  /** Added on or before, YYYY-MM-DD. */
  addedTo?: string;
  owner?: "mine" | "unassigned";
  missingContact?: boolean;
  inHousehold?: boolean;
  /** newest (default) or name. */
  sort?: "newest" | "name";
  limit?: number;
};

/** One row from client_list. */
export type ClientListRow = {
  id: string;
  display_name: string;
  tier: { slug: string; label: string };
  review_status: string;
  /** YYYY-MM-DD the client was added. */
  added_on: string;
  client_since: string | null;
  /** Household name. Null: not in a household. */
  household: string | null;
};

/**
 * Host callbacks for client tools.
 * Studio injects these — @pureluxe/ai never hits DB.
 */
export type ClientToolHandlers = {
  searchClients: (input: {
    query?: string;
    tier?: "regular" | "vip" | "vvip";
    householdId?: string;
    householdName?: string;
    owner?: "mine";
    city?: string;
    company?: string;
    nationality?: string;
  }) => Promise<{
    clients: ClientSearchHit[];
    total: number;
    shown: number;
    truncated: boolean;
  }>;
  getClient: (input: {
    clientId?: string;
    onDate?: string;
    checkIn?: string;
    checkOut?: string;
  }) => Promise<ClientBrief>;
  /** `total` counts every client matching the filters; `clients` is the first page. */
  listClients: (input: ClientListInput) => Promise<{ clients: ClientListRow[]; total: number }>;
};

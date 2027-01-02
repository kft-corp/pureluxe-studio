import {
  CACHE_TTL_HOTEL_MS,
  CACHE_TTL_PLACE_NOTES_MS,
  readAtlasPlaceStamp,
  readHotelFactsStamp,
  readStampedCache,
  findBookingById,
  findClientFamily,
  findClientHealth,
  findClientTierById,
  findTeamMemberById,
  getClientActivityStats,
  listBookingTravellers,
  listBookings,
  listClientDocuments,
  listClientPreferences,
  listClientRelationships,
  listClients,
  listJourneys,
  findActiveKbCityById,
  findActiveKbCountryById,
  findActiveKbEntityById,
  findActivePropertyById,
  hotelPlaceKey,
  hotelPlaceMatches,
  isAdvisorSmokeHotel,
  listActiveSabreCodesForPropertyIds,
  normalizeHotelPlace,
  searchActivePropertiesByName,
  searchClients,
  searchKbHotelsByName,
  searchPropertiesRanked,
  type Booking,
  type JourneyCard,
} from "@pureluxe/db";
import {
  AppError,
  bookingMessages,
  hotelMessages,
  journeyToday,
  listBookingsQuerySchema,
  listClientsQuerySchema,
  listJourneysQuerySchema,
  type PlaceNoteScope,
  type PlaceNoteTopic,
} from "@pureluxe/shared";
import {
  loadHotelGetContentByEntityId,
  loadHotelGetStartingPrice,
  loadHotelGetStoredContent,
  loadSabreHotelContent,
  mergeHotelGetLines,
} from "./hotel-get-detail";
import { findNamedOpenHotel } from "../rate-helpers/find-named-open-hotel";

import { requireActiveClient } from "../clients/require-active-client";
import {
  ageOnArrivalFromDob,
  birthdayDuringStay,
  buildPlanningPackSignals,
  loadHouseholdTravellers,
  mapImportantDatesForStay,
  mapPlanningDocuments,
  mapPlanningPreferences,
  meaningfulMobilityNotes,
  resolvePlanningDob,
  type PlanningImportantDate,
  type PlanningDocument,
  type PlanningHealth,
  type PlanningPreference,
  type PlanningTraveller,
} from "./planning-pack";
import { loadHotelStayFacts } from "../stays/hotel-contract-facts";
import {
  loadStructuredPlaceNotes,
  type PlaceExperience,
  type StructuredPlaceNotes,
} from "../stays/place-notes";

const CLIENT_MATCHES = 10;
const HOTEL_MATCHES = 3;
/** Live Sabre content for non-contracted hotel_get. Cap keeps a fuzzy name match from opening many shops. */
const LIVE_HOTEL_TIME_LOOKUPS = 3;
const PROFILE_LIMITS = {
  preferences: 100,
  documents: 50,
  relationships: 50,
} as const;

export type TeamClientSearchHit = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  tier: { slug: string; label: string };
  review_status: string;
  household_id: string | null;
  company: string | null;
  city_of_residence: string | null;
  agency_client_code: string | null;
};

export type TeamClientListRow = {
  id: string;
  display_name: string;
  tier: { slug: string; label: string };
  review_status: string;
  added_on: string;
  client_since: string | null;
  household: string | null;
};

export type TeamClientBrief = {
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
  /** Full YYYY-MM-DD when known. Team door only. */
  date_of_birth: string | null;
  /** Server-computed from DOB against stay arrival or today. */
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
  /** Lead preferences with planning type (hotel / room / food / flight / other). */
  preferences: PlanningPreference[];
  health: PlanningHealth | null;
  /** Document type / status / expiry / country only — never document numbers. */
  documents: PlanningDocument[];
  guest_notes: string | null;
  /**
   * Advisor-only staff notes for team chat planning.
   * Never print on a client quote or PDF.
   */
  internal_notes: string | null;
  birthday_during_stay: boolean;
  birthday_on: string | null;
  /** Anniversaries and other labelled dates; during_stay uses check_in / check_out. */
  important_dates: PlanningImportantDate[];
  /** Server Heads-up lines for the advisor chat. */
  heads_up: string[];
  /** Soft gaps before quoting. */
  missing_for_planning: string[];
  planning_ready_note: string | null;
  last_booking_date: string | null;
  /** Other household travellers with a short planning brief each. */
  travellers: PlanningTraveller[];
  /** Present on client_get when a trip is open. True when the lead is on that trip. */
  on_trip?: boolean;
  note: string | null;
};

export type TeamTripHistoryRow = {
  trip_id: string;
  title: string | null;
  status: string;
  client: string | null;
  owner: string | null;
  starts_on: string | null;
  ends_on: string | null;
  destinations: string[];
  traveller_count: number;
  sell_total: number | null;
  sell_currency: string | null;
  margin: number | null;
  pricing_locked: boolean;
  quote_out_of_date: boolean;
};

export type TeamBookingHistoryRow = {
  booking_id: string;
  title: string;
  service_type: string;
  status: string;
  client: string | null;
  hotel_name: string | null;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  nights: number | null;
  confirmation_ref: string | null;
  cancellation_deadline: string | null;
  on_a_trip: boolean;
};

export type TeamBookingBrief = {
  booking_id: string;
  title: string;
  service_type: string;
  status: string;
  client: string | null;
  hotel_name: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  nights: number | null;
  rooms: number | null;
  adults: number | null;
  children: number | null;
  room_type: string | null;
  board: string | null;
  supplier: string | null;
  confirmation_ref: string | null;
  booking_channel: string | null;
  currency: string | null;
  team_cost: number | null;
  client_price: number | null;
  margin: number | null;
  commission_expected: number | null;
  cancellation_policy: string | null;
  cancellation_deadline: string | null;
  free_cancellation: "open" | "passed" | "unknown";
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  amended_from_earlier: boolean;
  travellers: Array<{
    name: string;
    role: string;
    passport_expiry: string | null;
  }>;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function countSentiment(
  prefs: Array<{ sentiment: string }>,
  sentiment: string,
): number {
  return prefs.filter((row) => row.sentiment === sentiment).length;
}

function countDocType(
  docs: Array<{ document_type: string }>,
  documentType: string,
): number {
  return docs.filter((row) => row.document_type === documentType).length;
}

function toTripHistoryRow(card: JourneyCard): TeamTripHistoryRow {
  return {
    trip_id: card.id,
    title: card.title,
    status: card.status,
    client: card.client?.display_name ?? null,
    owner: card.owner?.name ?? null,
    starts_on: card.starts_on,
    ends_on: card.ends_on,
    destinations: card.destinations,
    traveller_count: card.traveller_count,
    sell_total: card.sell_total,
    sell_currency: card.sell_currency,
    margin: card.margin_internal,
    pricing_locked: card.pricing_locked,
    quote_out_of_date: card.proposal_stale,
  };
}

async function requireActiveBooking(bookingId: string): Promise<Booking> {
  const booking = await findBookingById(bookingId);
  if (!booking || booking.is_demo || booking.deleted_at) {
    throw new AppError({
      userMessage: bookingMessages.error.notFound,
      code: "bookings.not_found",
      status: 404,
    });
  }
  return booking;
}

/** Client autocomplete for team doors. Always 10; the tool does not choose the cap. */
export async function searchTeamClients(input: {
  query?: string;
  tier?: "regular" | "vip" | "vvip";
  householdId?: string;
  householdName?: string;
  owner?: "mine";
  actorMemberId?: string | null;
  city?: string;
  company?: string;
  nationality?: string;
}): Promise<{
  clients: TeamClientSearchHit[];
  total: number;
  shown: number;
  truncated: boolean;
}> {
  const { clients, total } = await searchClients({
    q: input.query,
    limit: CLIENT_MATCHES,
    tier: input.tier,
    householdId: input.householdId,
    householdName: input.householdName,
    owner: input.owner,
    actorMemberId: input.actorMemberId,
    city: input.city,
    company: input.company,
    nationality: input.nationality,
  });
  const hits = clients.map((client) => ({
    id: client.id,
    display_name: client.display_name,
    email: client.email,
    phone: client.phone,
    tier: { slug: client.tier.slug, label: client.tier.label },
    review_status: client.review_status,
    household_id: client.family_id,
    company: client.company,
    city_of_residence: client.city_of_residence,
    agency_client_code: client.agency_client_code,
  }));
  return {
    clients: hits,
    total,
    shown: hits.length,
    truncated: total > hits.length,
  };
}

/** Client directory list for team doors. */
export async function listTeamClients(
  input: {
    tier?: "regular" | "vip" | "vvip";
    reviewStatus?: "pending" | "approved";
    addedFrom?: string;
    addedTo?: string;
    owner?: "mine" | "unassigned";
    missingContact?: boolean;
    inHousehold?: boolean;
    sort?: "newest" | "name";
    limit?: number;
  },
  actorMemberId: string,
): Promise<{ clients: TeamClientListRow[]; total: number }> {
  const result = await listClients({
    ...listClientsQuerySchema.parse({
      tier: input.tier ?? "any",
      review_status: input.reviewStatus ?? "any",
      created_from: input.addedFrom ?? "",
      created_to: input.addedTo ?? "",
      owner: input.owner === "mine" ? "me" : (input.owner ?? "any"),
      missing_contact: input.missingContact ?? false,
      has_family: input.inHousehold ?? false,
      sort: input.sort === "name" ? "name_asc" : "created_desc",
      limit: input.limit ?? 10,
    }),
    actorMemberId,
  });

  return {
    total: result.total,
    clients: result.clients.map((client) => ({
      id: client.id,
      display_name: client.display_name,
      tier: { slug: client.tier.slug, label: client.tier.label },
      review_status: client.review_status,
      added_on: client.created_at.slice(0, 10),
      client_since: client.client_since,
      household: client.family_name,
    })),
  };
}

/**
 * Full team planning pack for client_get.
 * Includes DOB, ages, medication, share_with_hotels, internal staff notes, and
 * household travellers. Passport / visa numbers, emergency contact details, and
 * payment data stay out. Internal notes are for team chat planning only — never
 * for a client quote or PDF.
 */
export async function getTeamClientBrief(
  clientId: string,
  options?: {
    onDate?: string | null;
    checkIn?: string | null;
    checkOut?: string | null;
  },
): Promise<TeamClientBrief> {
  const client = await requireActiveClient(clientId);
  const checkIn = options?.checkIn?.trim() || options?.onDate?.trim() || null;
  const checkOut = options?.checkOut?.trim() || null;
  const onDate = checkIn || journeyToday();
  const [
    owner,
    tierRow,
    family,
    preferences,
    healthProfile,
    documents,
    relationships,
    activity,
  ] = await Promise.all([
    client.relationship_owner_id
      ? findTeamMemberById(client.relationship_owner_id)
      : Promise.resolve(null),
    findClientTierById(client.tier_id),
    findClientFamily(clientId),
    listClientPreferences(clientId, { limit: PROFILE_LIMITS.preferences }),
    findClientHealth(clientId),
    listClientDocuments(clientId, { limit: PROFILE_LIMITS.documents }),
    listClientRelationships(clientId, { limit: PROFILE_LIMITS.relationships }),
    getClientActivityStats(clientId),
  ]);

  const familyMembers = family?.members ?? [];
  const dateOfBirth = resolvePlanningDob(client.date_of_birth, documents);
  const mappedPrefs = mapPlanningPreferences(preferences);
  const mappedDocs = mapPlanningDocuments(documents);
  const travellers = await loadHouseholdTravellers({
    leadClientId: clientId,
    members: familyMembers,
    onDate,
    checkIn,
    checkOut,
  });
  const birthday = birthdayDuringStay(dateOfBirth, checkIn ?? onDate, checkOut);
  const ageOnArrival = ageOnArrivalFromDob(dateOfBirth, onDate);
  const importantDates = mapImportantDatesForStay(
    client.important_dates,
    checkIn,
    checkOut,
  );
  const dietary = healthProfile?.dietary_restrictions ?? [];
  const mobility = healthProfile
    ? meaningfulMobilityNotes(healthProfile.mobility_notes)
    : null;
  const medication = healthProfile?.medication_notes?.trim() || null;
  const shareWithHotels = Boolean(healthProfile?.share_with_hotels);
  const signals = buildPlanningPackSignals({
    leadName: client.display_name,
    leadDob: dateOfBirth,
    leadAge: ageOnArrival,
    preferences: mappedPrefs,
    dietary,
    mobility,
    medication,
    shareWithHotels,
    documents: mappedDocs,
    travellers,
    onDate,
    checkIn,
    checkOut,
    birthdayDuringStay: birthday.during,
    birthdayOn: birthday.birthdayOn,
    importantDates,
  });

  return {
    id: client.id,
    display_name: client.display_name,
    email: client.email,
    phone: client.phone,
    whatsapp: client.whatsapp,
    preferred_contact_method: client.preferred_contact_method,
    preferred_language: client.preferred_language,
    nationality: client.nationality,
    city_of_residence: client.city_of_residence,
    company: client.company,
    review_status: client.review_status,
    client_since: client.client_since,
    date_of_birth: dateOfBirth,
    age_on_arrival: ageOnArrival,
    tier: {
      slug: tierRow?.slug ?? "regular",
      label: tierRow?.label ?? "Standard",
    },
    relationship_owner: owner ? { id: owner.id, name: owner.name } : null,
    counts: {
      preferences: preferences.length,
      preferences_prefer: countSentiment(preferences, "prefer"),
      preferences_avoid: countSentiment(preferences, "avoid"),
      preferences_require: countSentiment(preferences, "require"),
      documents: documents.length,
      documents_passport: countDocType(documents, "passport"),
      documents_visa: countDocType(documents, "visa"),
      documents_insurance: countDocType(documents, "insurance"),
      documents_other: countDocType(documents, "other"),
      family_members: familyMembers.length,
      relationships: relationships.length,
      bookings: activity.booking_count,
      open_trips: activity.open_trip_count,
    },
    family: family
      ? {
          name: family.family_name,
          role: family.role,
          is_primary: family.is_primary,
          members: familyMembers.map((member) => ({
            display_name: member.display_name,
            role: member.role,
            is_primary: member.is_primary,
          })),
        }
      : null,
    preferences: mappedPrefs,
    health: healthProfile
      ? {
          dietary_restrictions: dietary,
          mobility_notes: mobility,
          medication_notes: medication,
          share_with_hotels: shareWithHotels,
          has_emergency_contact: Boolean(
            healthProfile.emergency_contact_name ||
              healthProfile.emergency_contact_phone,
          ),
        }
      : null,
    documents: mappedDocs,
    guest_notes: client.guest_notes,
    internal_notes: client.internal_notes?.trim() || null,
    birthday_during_stay: birthday.during,
    birthday_on: birthday.birthdayOn,
    important_dates: importantDates,
    heads_up: signals.heads_up,
    missing_for_planning: signals.missing_for_planning,
    planning_ready_note: signals.planning_ready_note,
    last_booking_date: activity.last_booking_date,
    travellers,
    note: "For the trips or bookings themselves (hotels, dates, prices, status), call history_search_trips or history_search_bookings with this client_id. Later hotel / place / rates tools return a short fit slice only — do not expect the full planning pack again. internal_notes are advisor-only for trip planning in chat — never put them on a client quote or PDF. Use heads_up and planning_ready_note for advisor chat; never put them on a client PDF. important_dates with during_stay true (anniversary, etc.) are for amenity planning — not for the client PDF unless the advisor asks.",
  };
}

/** Trip history for team doors. */
export async function searchTeamTrips(
  input: {
    clientId?: string;
    query?: string;
    stage?: string;
    mine?: boolean;
    limit?: number;
  },
  actorMemberId: string,
): Promise<{ trips: TeamTripHistoryRow[]; total: number }> {
  const result = await listJourneys({
    ...listJourneysQuerySchema.parse({
      q: input.query ?? "",
      scope: (input.mine ?? !input.clientId) ? "mine" : "all",
      stage: input.stage ?? "any",
      limit: input.limit ?? 10,
    }),
    actorMemberId,
    clientId: input.clientId ?? null,
  });
  return { trips: result.journeys.map(toTripHistoryRow), total: result.total };
}

/** Booking history for team doors. */
export async function searchTeamBookings(
  input: {
    clientId?: string;
    query?: string;
    work?: string;
    status?: string;
    mine?: boolean;
    limit?: number;
  },
  actorMemberId: string,
): Promise<{ bookings: TeamBookingHistoryRow[]; total: number }> {
  const result = await listBookings({
    ...listBookingsQuerySchema.parse({
      q: input.query ?? "",
      scope: (input.mine ?? !input.clientId) ? "mine" : "all",
      work: input.work ?? "any",
      status: input.status ?? "any",
      limit: input.limit ?? 10,
    }),
    actorMemberId,
    clientId: input.clientId ?? null,
  });
  return {
    total: result.total,
    bookings: result.bookings.map((row) => ({
      booking_id: row.id,
      title: row.title,
      service_type: row.service_type,
      status: row.status,
      client: row.client_name,
      hotel_name: row.hotel_name,
      city: row.city,
      start_date: row.start_date,
      end_date: row.end_date,
      nights: row.nights,
      confirmation_ref: text(row.supplier_ref),
      cancellation_deadline: row.cancellation_deadline,
      on_a_trip: Boolean(row.trip_id),
    })),
  };
}

/** One booking brief. Passport numbers are never returned. */
export async function getTeamBookingBrief(
  bookingId: string,
): Promise<TeamBookingBrief> {
  const booking = await requireActiveBooking(bookingId);
  const [travellers, client] = await Promise.all([
    listBookingTravellers(bookingId),
    booking.client_id
      ? requireActiveClient(booking.client_id).catch(() => null)
      : Promise.resolve(null),
  ]);
  const details = booking.service_details ?? {};
  const today = journeyToday();
  const deadline = booking.cancellation_deadline;
  const margin =
    booking.sell_amount != null && booking.cost_amount != null
      ? Math.round((booking.sell_amount - booking.cost_amount) * 100) / 100
      : null;

  return {
    booking_id: booking.id,
    title: booking.title,
    service_type: booking.service_type,
    status: booking.status,
    client: client?.display_name ?? null,
    hotel_name: booking.hotel_name,
    city: booking.city,
    country: booking.country,
    start_date: booking.start_date,
    end_date: booking.end_date,
    nights: booking.nights,
    rooms: booking.num_rooms,
    adults: booking.num_adults,
    children: booking.num_children,
    room_type: text(details.room_type),
    board: text(details.board_basis_label) ?? text(details.board_basis),
    supplier: booking.supplier_name,
    confirmation_ref: text(booking.supplier_ref),
    booking_channel: booking.booking_channel,
    currency: booking.currency,
    team_cost: booking.cost_amount,
    client_price: booking.sell_amount,
    margin,
    commission_expected: booking.commission_expected,
    cancellation_policy: booking.cancellation_policy,
    cancellation_deadline: booking.cancellation_deadline,
    free_cancellation: !deadline
      ? "unknown"
      : deadline.slice(0, 10) >= today
        ? "open"
        : "passed",
    confirmed_at: booking.confirmed_at,
    cancelled_at: booking.cancelled_at,
    cancellation_reason: booking.cancellation_reason,
    amended_from_earlier: Boolean(booking.amended_from_id),
    travellers: travellers.map((person) => ({
      name: person.full_name,
      role: person.role,
      passport_expiry: person.passport_expiry,
    })),
  };
}

type TeamHotelFactsResult = {
  hotels: Array<{
    name: string;
    city: string | null;
    country: string | null;
    property_id?: string | null;
    entity_id?: string | null;
    contracted: boolean;
    facts: string | null;
    check_in_time?: string | null;
    check_out_time?: string | null;
    payment?: string[];
    cancellation?: string[];
    offers?: string[];
    required_charges?: string[];
    stay_rules?: string[];
    transfers?: string[];
    markets?: string[];
    benefits?: string[];
    extras?: string[];
    contract_terms?: string[];
    blackouts?: string[];
    address?: string | null;
    phone?: string | null;
    area?: string | null;
    brand?: string | null;
    about?: string | null;
    amenities?: string[];
    dining_notes?: string | null;
    wellness_notes?: string | null;
    rating?: string | null;
    starting_price?: number | null;
    starting_currency?: string | null;
    starting_price_note?: string | null;
  }>;
  did_you_mean: string[];
  note: string | null;
};

const HOTEL_GET_LINKED_SCORE = 0.7;
const HOTEL_GET_UNSURE_SCORE = 0.35;
const HOTEL_GET_SCORE_GAP = 0.15;
const INTERNAL_HOTEL_FACT =
  /\b(?:sabre cert smoke|property_supplier_codes|auto-discovered via sabre|named live lookup found no sabre|contracted seasons optional|japan priority seed|link atlas preferred|internal score|clients never see scores)\b/i;
const STAY_FACT_LISTS = [
  "payment",
  "cancellation",
  "offers",
  "required_charges",
  "stay_rules",
  "transfers",
  "markets",
  "benefits",
  "extras",
  "contract_terms",
  "blackouts",
] as const;

type HotelGetMatch = {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
  destination?: string | null;
  score?: number;
  aliases?: string[];
  atlasOnly?: boolean;
  entityId?: string | null;
};

function foldHotelGetName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function exactHotelGetHit(query: string, hit: HotelGetMatch): boolean {
  const needle = foldHotelGetName(query);
  if (!needle) return false;
  if (foldHotelGetName(hit.name) === needle) return true;
  return (hit.aliases ?? []).some((alias) => foldHotelGetName(alias) === needle);
}

function placeMatchesHotelGet(
  hit: HotelGetMatch,
  destination: string | null,
): boolean {
  return hotelPlaceMatches(hit, destination);
}

function hotelGetCitiesDiffer(hits: HotelGetMatch[]): boolean {
  const cities = new Set(
    hits
      .map((hit) => hotelPlaceKey(hit.city ?? hit.destination))
      .filter(Boolean),
  );
  return cities.size > 1;
}

/** Keep one clear hotel. Several close names become did-you-mean. */
function pickHotelGetMatches(
  query: string,
  hits: HotelGetMatch[],
): { hits: HotelGetMatch[]; didYouMean: string[] } {
  if (hits.length === 0) return { hits: [], didYouMean: [] };

  const exact = hits.filter((hit) => exactHotelGetHit(query, hit));
  if (exact.length === 1) return { hits: exact, didYouMean: [] };
  if (exact.length > 1) {
    return { hits: [], didYouMean: exact.map((hit) => hit.name) };
  }

  const ranked = [...hits].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const top = ranked[0]!;
  const second = ranked[1];
  const topScore = top.score ?? 0;
  const clearWinner =
    topScore >= HOTEL_GET_LINKED_SCORE &&
    (!second ||
      topScore - (second.score ?? 0) >= HOTEL_GET_SCORE_GAP ||
      topScore >= 0.95);
  if (clearWinner) return { hits: [top], didYouMean: [] };

  const close = ranked.filter(
    (hit) => (hit.score ?? 0) >= HOTEL_GET_UNSURE_SCORE,
  );
  if (close.length === 1 && (close[0]?.score ?? 0) >= HOTEL_GET_UNSURE_SCORE) {
    return { hits: close, didYouMean: [] };
  }
  if (close.length > 1) {
    return { hits: [], didYouMean: close.map((hit) => hit.name) };
  }
  if (hits.length === 1 && exactHotelGetHit(query, hits[0]!)) {
    return { hits, didYouMean: [] };
  }
  return { hits: [], didYouMean: hits.map((hit) => hit.name) };
}

/** Drop ops / smoke booking notes from advisor-facing hotel facts. */
function publicHotelFacts(brief: string | null | undefined): string | null {
  const text = brief?.trim() || null;
  if (!text) return null;
  const kept = text.split(/\r?\n/).filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return true;
    return !INTERNAL_HOTEL_FACT.test(trimmed);
  });
  const joined = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const withoutHeadings = joined.replace(/^\*\*[^*]+\*\*$/gm, "").trim();
  return withoutHeadings ? joined : null;
}

function stayRulesMissing(hotel: TeamHotelFactsResult["hotels"][number]): boolean {
  return STAY_FACT_LISTS.every((key) => (hotel[key] ?? []).length === 0);
}

async function resolveHotelGetById(input: {
  propertyId?: string | null;
  entityId?: string | null;
}): Promise<HotelGetMatch | null> {
  const propertyId = input.propertyId?.trim() || null;
  const entityId = input.entityId?.trim() || null;
  if (propertyId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(propertyId)) {
      return null;
    }
    const property = await findActivePropertyById(propertyId);
    if (!property) return null;
    if (isAdvisorSmokeHotel({ name: property.name, externalKey: property.external_key })) {
      return null;
    }
    return {
      id: property.id,
      name: property.name,
      city: property.city,
      country: property.country,
      destination: property.destination,
    };
  }
  if (!entityId) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entityId)) {
    return null;
  }
  const entity = await findActiveKbEntityById(entityId);
  if (!entity || entity.entity_type !== "hotel") return null;
  if (isAdvisorSmokeHotel({ name: entity.name, externalKey: entity.external_key })) {
    return null;
  }
  if (!entity.property_id) {
    const city = entity.city_id ? await findActiveKbCityById(entity.city_id) : null;
    const country = entity.country_id
      ? await findActiveKbCountryById(entity.country_id)
      : null;
    return {
      id: entity.id,
      name: entity.name,
      city: city?.name ?? null,
      country: country?.name ?? null,
      destination: city?.name ?? null,
      atlasOnly: true,
      entityId: entity.id,
    };
  }
  const property = await findActivePropertyById(entity.property_id);
  if (!property) return null;
  if (isAdvisorSmokeHotel({ name: property.name, externalKey: property.external_key })) {
    return null;
  }
  return {
    id: property.id,
    name: property.name,
    city: property.city,
    country: property.country,
    destination: property.destination,
    entityId: entity.id,
  };
}

async function loadAtlasOnlyHotelGet(
  hit: HotelGetMatch,
  input: {
    checkIn?: string;
    checkOut?: string;
    full?: boolean;
  },
): Promise<TeamHotelFactsResult> {
  const stored = await loadHotelGetContentByEntityId(hit.entityId ?? hit.id);
  const hotel = {
    name: hit.name,
    city: hit.city,
    country: hit.country,
    property_id: null,
    entity_id: stored.entity_id ?? hit.entityId ?? hit.id,
    contracted: false,
    facts: null as string | null,
  };
  if (!input.full) {
    return { hotels: [hotel], did_you_mean: [], note: hotelMessages.note.hotelGetAtlasOnly };
  }
  return {
    hotels: [
      {
        ...hotel,
        check_in_time: stored.checkIn,
        check_out_time: stored.checkOut,
        payment: [],
        cancellation: [],
        offers: [],
        required_charges: [],
        stay_rules: stored.stayRules,
        transfers: [],
        markets: [],
        benefits: [],
        extras: [],
        contract_terms: [],
        blackouts: [],
        address: stored.address,
        phone: stored.phone,
        area: stored.area,
        brand: stored.brand,
        about: stored.about,
        amenities: stored.amenities,
        dining_notes: stored.dining_notes,
        wellness_notes: stored.wellness_notes,
        rating: null,
        starting_price: null,
        starting_currency: null,
        starting_price_note: null,
      },
    ],
    did_you_mean: [],
    note: hotelMessages.note.hotelGetAtlasOnly,
  };
}

async function atlasHotelGetFallback(
  name: string,
  destination: string | null,
  input: { checkIn?: string; checkOut?: string; full?: boolean },
): Promise<TeamHotelFactsResult | null> {
  const hits = await searchKbHotelsByName({
    query: name,
    place: destination,
    limit: 5,
  });
  if (hits.length === 0) return null;
  if (!destination && hotelGetCitiesDiffer(hits)) {
    return {
      hotels: [],
      did_you_mean: hits.map((hit) =>
        hit.city ? `${hit.name} (${hit.city})` : hit.name,
      ),
      note: hotelMessages.note.hotelGetNeedCity,
    };
  }
  const top = hits[0]!;
  const second = hits[1];
  const clear =
    top.score >= HOTEL_GET_LINKED_SCORE &&
    (!second || top.score - second.score >= HOTEL_GET_SCORE_GAP || top.score >= 0.95);
  if (!clear) {
    return {
      hotels: [],
      did_you_mean: hits.map((hit) =>
        hit.city ? `${hit.name} (${hit.city})` : hit.name,
      ),
      note: hotelMessages.note.hotelGetDidYouMean,
    };
  }
  if (top.property_id) {
    return loadTeamHotelFacts({
      propertyId: top.property_id,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      full: input.full,
    });
  }
  return loadAtlasOnlyHotelGet(
    {
      id: top.id,
      name: top.name,
      city: top.city,
      country: top.country,
      atlasOnly: true,
      entityId: top.id,
    },
    input,
  );
}

async function liveHotelGetFallback(
  name: string,
  destination: string | null,
  input: { checkIn?: string; checkOut?: string; full?: boolean },
): Promise<TeamHotelFactsResult | null> {
  if (!destination) return null;
  const live = await findNamedOpenHotel({
    name,
    destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  if (!live) return null;
  if (live.did_you_mean.length > 0) {
    return {
      hotels: [],
      did_you_mean: live.did_you_mean,
      note: hotelMessages.note.hotelGetDidYouMean,
    };
  }
  const hotel = live.hotels[0];
  if (!hotel) {
    return live.note
      ? { hotels: [], did_you_mean: [], note: live.note }
      : null;
  }
  if (hotel.property_id) {
    return loadTeamHotelFacts({
      propertyId: hotel.property_id,
      destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      full: input.full,
    });
  }
  const content = hotel.sabre_hotel_code
    ? await loadSabreHotelContent({
        hotelCode: hotel.sabre_hotel_code,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      })
    : null;
  return {
    hotels: [
      {
        name: hotel.name,
        city: hotel.city,
        country: hotel.country,
        property_id: hotel.property_id,
        contracted: false,
        facts: null,
        ...(input.full
          ? {
              check_in_time: content?.checkIn ?? null,
              check_out_time: content?.checkOut ?? null,
              payment: content?.payment ?? [],
              cancellation: content?.cancellation ?? [],
              offers: [],
              required_charges: [],
              stay_rules: [],
              transfers: [],
              markets: [],
              benefits: [],
              extras: [],
              contract_terms: [],
              blackouts: [],
              address: content?.address ?? null,
              phone: content?.phone ?? null,
              area: hotel.area,
              brand: content?.brand ?? hotel.partner,
              about: hotel.why,
              amenities: content?.amenities ?? [],
              dining_notes: null,
              wellness_notes: null,
              rating: content?.rating ?? hotel.sabre_rating ?? null,
              starting_price: null,
              starting_currency: null,
              starting_price_note: null,
            }
          : {}),
      },
    ],
    did_you_mean: [],
    note: hotelMessages.note.hotelGetLiveSuggestion,
  };
}

async function loadTeamHotelFacts(input: {
  name?: string | null;
  propertyId?: string | null;
  entityId?: string | null;
  destination?: string | null;
  checkIn?: string;
  checkOut?: string;
  full?: boolean;
}): Promise<TeamHotelFactsResult> {
  const propertyId = input.propertyId?.trim() || null;
  const entityId = input.entityId?.trim() || null;
  const name = input.name?.trim() || "";
  const destination = normalizeHotelPlace(input.destination) || null;
  let pickedHits: HotelGetMatch[] = [];

  if (propertyId || entityId) {
    const byId = await resolveHotelGetById({ propertyId, entityId });
    if (!byId) {
      return {
        hotels: [],
        did_you_mean: [],
        note: hotelMessages.note.hotelGetIdNotFound,
      };
    }
    const hotelHasPlace = Boolean(
      hotelPlaceKey(byId.city) ||
        hotelPlaceKey(byId.destination) ||
        (byId.country ?? "").trim(),
    );
    if (destination && hotelHasPlace && !placeMatchesHotelGet(byId, destination)) {
      return {
        hotels: [],
        did_you_mean: [
          byId.city ? `${byId.name} (${byId.city})` : byId.name,
        ],
        note: hotelMessages.note.hotelGetIdWrongCity,
      };
    }
    if (byId.atlasOnly) {
      return loadAtlasOnlyHotelGet(byId, input);
    }
    pickedHits = [byId];
  } else {
    if (name.length < 2) {
      return {
        hotels: [],
        did_you_mean: [],
        note: hotelMessages.note.hotelGetNeedLookup,
      };
    }
    const matchLimit = input.full ? 10 : HOTEL_MATCHES;
    let ranked: HotelGetMatch[] = [];
    try {
      const hits = await searchPropertiesRanked({
        query: name,
        destination,
        limit: matchLimit,
      });
      ranked = hits
        .filter((hit) => !isAdvisorSmokeHotel({ name: hit.name }))
        .filter((hit) => placeMatchesHotelGet(hit, destination))
        .map((hit) => ({
          id: hit.id,
          name: hit.name,
          city: hit.city,
          country: hit.country,
          destination: hit.destination,
          score: hit.score,
          aliases: hit.aliases,
        }));
    } catch {
      const fallback = await searchActivePropertiesByName(name, matchLimit);
      ranked = fallback
        .map((hit) => ({
          id: hit.id,
          name: hit.name,
          city: hit.city,
          country: hit.country,
          destination: hit.destination,
        }))
        .filter((hit) => placeMatchesHotelGet(hit, destination));
    }

    if (!destination && hotelGetCitiesDiffer(ranked)) {
      return {
        hotels: [],
        did_you_mean: ranked.map((hit) =>
          hit.city ? `${hit.name} (${hit.city})` : hit.name,
        ),
        note: hotelMessages.note.hotelGetNeedCity,
      };
    }

    const picked = pickHotelGetMatches(name, ranked);
    if (picked.hits.length === 0) {
      if (picked.didYouMean.length > 0) {
        return {
          hotels: [],
          did_you_mean: picked.didYouMean,
          note: hotelMessages.note.hotelGetDidYouMean,
        };
      }
      const atlas = await atlasHotelGetFallback(name, destination, input);
      if (atlas) return atlas;
      const live = await liveHotelGetFallback(name, destination, input);
      if (live) return live;
      return {
        hotels: [],
        did_you_mean: [],
        note: destination
          ? hotelMessages.note.hotelGetNotFound
          : hotelMessages.note.hotelGetNeedCity,
      };
    }
    pickedHits = picked.hits;
  }

  const properties = pickedHits;
  let sabreCodes = new Map<string, string>();
  if (input.full) {
    try {
      sabreCodes = await listActiveSabreCodesForPropertyIds(
        properties.map((row) => row.id),
      );
    } catch {
      sabreCodes = new Map();
    }
  }

  const hotels = await Promise.all(
    properties.map(async (property, index) => {
      const facts = await loadHotelStayFacts({
        propertyId: property.id,
        checkIn: input.checkIn ?? null,
        checkOut: input.checkOut ?? null,
        contractId: null,
      });
      const contracted = (facts?.contractCount ?? 0) > 0;
      const row = {
        name: property.name,
        city: property.city ?? null,
        country: property.country ?? null,
        property_id: property.id,
        contracted,
        facts: publicHotelFacts(facts?.chatBrief),
      };
      if (!input.full) return row;

      const stored = await loadHotelGetStoredContent(property.id);
      const starting = await loadHotelGetStartingPrice(
        property.id,
        stored.currency,
      );
      let checkInTime = facts?.checkInTime ?? stored.checkIn;
      let checkOutTime = facts?.checkOutTime ?? stored.checkOut;
      let address = stored.address;
      let phone = stored.phone;
      let brand = stored.brand;
      let amenities = stored.amenities;
      let cancellation = facts?.cancellationLines ?? [];
      let payment = facts?.paymentLines ?? [];
      let rating: string | null = null;

      // Contracted hotels keep stored rates and policies. Do not mix Sabre.
      if (!contracted && index < LIVE_HOTEL_TIME_LOOKUPS) {
        const hotelCode = sabreCodes.get(property.id)?.trim() ?? "";
        if (hotelCode) {
          const live = await loadSabreHotelContent({
            hotelCode,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
          });
          if (live) {
            checkInTime = checkInTime ?? live.checkIn;
            checkOutTime = checkOutTime ?? live.checkOut;
            address = address ?? live.address;
            phone = phone ?? live.phone;
            brand = brand ?? live.brand;
            amenities = mergeHotelGetLines(amenities, live.amenities);
            if (cancellation.length === 0) cancellation = live.cancellation;
            if (payment.length === 0) payment = live.payment;
            rating = live.rating;
          }
        }
      }

      return {
        ...row,
        check_in_time: checkInTime,
        check_out_time: checkOutTime,
        payment,
        cancellation,
        offers: facts?.offers ?? [],
        required_charges: facts?.requiredCharges ?? [],
        stay_rules: mergeHotelGetLines(facts?.stayRules, stored.stayRules),
        transfers: facts?.transferLines ?? [],
        markets: facts?.marketLines ?? [],
        benefits: facts?.benefitLines ?? [],
        extras: facts?.extraLines ?? [],
        contract_terms: facts?.contractTerms ?? [],
        blackouts: facts?.blackoutLines ?? [],
        address,
        phone,
        entity_id: stored.entity_id,
        area: stored.area,
        brand,
        about: stored.about,
        amenities,
        dining_notes: stored.dining_notes,
        wellness_notes: stored.wellness_notes,
        rating,
        starting_price: starting?.amount ?? null,
        starting_currency: starting?.currency ?? null,
        starting_price_note: starting?.note ?? null,
      };
    }),
  );
  const missingStayRules = input.full === true && hotels.some(stayRulesMissing);
  return {
    hotels,
    did_you_mean: [],
    note: missingStayRules ? hotelMessages.note.hotelGetStayRulesMissing : null,
  };
}

/** Hotel facts for team doors. MCP passes full true for structured facts. */
export async function getTeamHotelFacts(input: {
  name?: string | null;
  propertyId?: string | null;
  entityId?: string | null;
  destination?: string | null;
  checkIn?: string;
  checkOut?: string;
  full?: boolean;
}): Promise<TeamHotelFactsResult> {
  return readStampedCache({
    key: [
      "hotel-get-v9",
      input.name?.trim().toLowerCase() ?? "",
      input.propertyId?.trim().toLowerCase() ?? "",
      input.entityId?.trim().toLowerCase() ?? "",
      input.destination?.trim().toLowerCase() ?? "",
      input.checkIn?.trim() ?? "",
      input.checkOut?.trim() ?? "",
      input.full === true ? "1" : "0",
    ].join("|"),
    stamp: readHotelFactsStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => loadTeamHotelFacts(input),
  });
}

export type TeamPlaceExperience = PlaceExperience;

export type TeamPlaceNotes = StructuredPlaceNotes;

type TeamPlaceNotesInput = {
  topic: PlaceNoteTopic;
  cityHint?: string;
  destination?: string;
  hotelName?: string;
  applyIn?: string;
  scope?: PlaceNoteScope;
  travelFrom?: string;
  travelTo?: string;
  adults?: number;
  children?: number;
  full?: boolean;
  passportCountryCode?: string | null;
  clientSelected?: boolean;
  ask?: string | null;
  preferFamily?: boolean;
  preferCouples?: boolean;
  preferVeg?: boolean;
  preferMobility?: boolean;
  prefHints?: string[] | null;
};

/** Place notes for team doors. */
export async function getTeamPlaceNotes(
  input: TeamPlaceNotesInput,
): Promise<TeamPlaceNotes> {
  return readStampedCache({
    key: [
      "place-notes-v9",
      input.topic,
      input.cityHint?.trim().toLowerCase() ?? "",
      input.destination?.trim().toLowerCase() ?? "",
      input.hotelName?.trim().toLowerCase() ?? "",
      input.applyIn?.trim() ?? "",
      input.scope ?? "",
      input.travelFrom?.trim() ?? "",
      input.travelTo?.trim() ?? "",
      String(input.adults ?? ""),
      String(input.children ?? ""),
      input.full === true ? "1" : "0",
      input.passportCountryCode?.trim().toUpperCase() ?? "",
      input.clientSelected === true ? "1" : "0",
      input.ask?.trim().toLowerCase() ?? "",
      input.preferFamily === true ? "1" : "0",
      input.preferCouples === true ? "1" : "0",
      input.preferVeg === true ? "1" : "0",
      input.preferMobility === true ? "1" : "0",
      (input.prefHints ?? []).map((hint) => hint.trim().toLowerCase()).filter(Boolean).sort().join(","),
    ].join("|"),
    stamp: readAtlasPlaceStamp,
    maxAgeMs: CACHE_TTL_PLACE_NOTES_MS,
    load: () => loadStructuredPlaceNotes(input),
  });
}

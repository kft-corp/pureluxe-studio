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
  findActiveKbEntityByPropertyId,
  findKbHotelStayInfo,
  listActiveSabreCodesForPropertyIds,
  searchActivePropertiesByName,
  listKbExperiencesForPlaceSuggest,
  searchClients,
  searchPropertiesRanked,
  type Booking,
  type JourneyCard,
  type KbExperienceSuggestHit,
} from "@pureluxe/db";
import {
  AppError,
  bookingMessages,
  journeyToday,
  listBookingsQuerySchema,
  listClientsQuerySchema,
  listJourneysQuerySchema,
} from "@pureluxe/shared";
import {
  defaultDiscoverStayDates,
  extractHotelAdvisorFacts,
  isSabreConfigured,
  searchHotelDetailsByCode,
} from "@pureluxe/rates";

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
import { answerAtlasStay } from "../stays/atlas-stay";

const CLIENT_MATCHES = 8;
const HOTEL_MATCHES = 3;
/** Live Sabre details for missing hotel_get times. Cap keeps a fuzzy name match from opening many shops. */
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

/** Client autocomplete for team doors. */
export async function searchTeamClients(input: {
  query?: string;
  limit?: number;
  tier?: "regular" | "vip" | "vvip";
  householdId?: string;
  householdName?: string;
  owner?: "mine";
  actorMemberId?: string | null;
  city?: string;
  company?: string;
  nationality?: string;
}): Promise<{ clients: TeamClientSearchHit[] }> {
  const clients = await searchClients({
    q: input.query,
    limit: input.limit ?? CLIENT_MATCHES,
    tier: input.tier,
    householdId: input.householdId,
    householdName: input.householdName,
    owner: input.owner,
    actorMemberId: input.actorMemberId,
    city: input.city,
    company: input.company,
    nationality: input.nationality,
  });
  return {
    clients: clients.map((client) => ({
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
    })),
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
  }>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stayDatesForHotelTimes(
  checkIn?: string,
  checkOut?: string,
): { checkIn: string; checkOut: string } {
  const start = checkIn?.trim() ?? "";
  const end = checkOut?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end > start) {
    return { checkIn: start, checkOut: end };
  }
  return defaultDiscoverStayDates();
}

function textTime(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function atlasStayTimes(propertyId: string): Promise<{
  checkIn: string | null;
  checkOut: string | null;
}> {
  try {
    const entity = await findActiveKbEntityByPropertyId(propertyId);
    if (!entity) return { checkIn: null, checkOut: null };
    const stay = await findKbHotelStayInfo(entity.id);
    return {
      checkIn: textTime(stay?.check_in_time),
      checkOut: textTime(stay?.check_out_time),
    };
  } catch {
    return { checkIn: null, checkOut: null };
  }
}

async function sabreStayTimes(input: {
  hotelCode: string;
  checkIn?: string;
  checkOut?: string;
}): Promise<{ checkIn: string | null; checkOut: string | null }> {
  if (!isSabreConfigured()) return { checkIn: null, checkOut: null };
  try {
    const stay = stayDatesForHotelTimes(input.checkIn, input.checkOut);
    const response = await searchHotelDetailsByCode({
      hotelCode: input.hotelCode,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      adults: 2,
      children: 0,
      rooms: 1,
    });
    const root = asRecord(response);
    const rs = asRecord(root?.GetHotelDetailsRS) ?? root;
    const details = asRecord(rs?.HotelDetailsInfo) ?? rs;
    const facts = extractHotelAdvisorFacts(
      asRecord(details?.HotelInfo),
      asRecord(details?.HotelDescriptiveInfo),
    );
    return {
      checkIn: textTime(facts.check_in_time),
      checkOut: textTime(facts.check_out_time),
    };
  } catch {
    return { checkIn: null, checkOut: null };
  }
}

async function loadTeamHotelFacts(input: {
  name: string;
  checkIn?: string;
  checkOut?: string;
  full?: boolean;
}): Promise<TeamHotelFactsResult> {
  const matchLimit = input.full ? 10 : HOTEL_MATCHES;
  let properties: Array<{
    id: string;
    name: string;
    city: string | null;
    country: string | null;
  }> = [];
  try {
    const ranked = await searchPropertiesRanked({
      query: input.name,
      limit: matchLimit,
    });
    properties = ranked.map((hit) => ({
      id: hit.id,
      name: hit.name,
      city: hit.city,
      country: hit.country,
    }));
  } catch {
    properties = await searchActivePropertiesByName(input.name, matchLimit);
  }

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
      const row = {
        name: property.name,
        city: property.city ?? null,
        country: property.country ?? null,
        contracted: (facts?.contractCount ?? 0) > 0,
        facts: facts?.chatBrief ?? null,
      };
      if (!input.full) return row;
      let checkInTime = facts?.checkInTime ?? null;
      let checkOutTime = facts?.checkOutTime ?? null;
      if (!checkInTime || !checkOutTime) {
        const atlas = await atlasStayTimes(property.id);
        checkInTime = checkInTime ?? atlas.checkIn;
        checkOutTime = checkOutTime ?? atlas.checkOut;
      }
      if (
        (!checkInTime || !checkOutTime) &&
        index < LIVE_HOTEL_TIME_LOOKUPS
      ) {
        const hotelCode = sabreCodes.get(property.id)?.trim() ?? "";
        if (hotelCode) {
          const live = await sabreStayTimes({
            hotelCode,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
          });
          checkInTime = checkInTime ?? live.checkIn;
          checkOutTime = checkOutTime ?? live.checkOut;
        }
      }
      return {
        ...row,
        check_in_time: checkInTime,
        check_out_time: checkOutTime,
        payment: facts?.paymentLines ?? [],
        cancellation: facts?.cancellationLines ?? [],
        offers: facts?.offers ?? [],
        required_charges: facts?.requiredCharges ?? [],
        stay_rules: facts?.stayRules ?? [],
        transfers: facts?.transferLines ?? [],
        markets: facts?.marketLines ?? [],
        benefits: facts?.benefitLines ?? [],
        extras: facts?.extraLines ?? [],
        contract_terms: facts?.contractTerms ?? [],
        blackouts: facts?.blackoutLines ?? [],
      };
    }),
  );
  return { hotels };
}

/** Hotel facts for team doors. MCP passes full true for structured facts. */
export async function getTeamHotelFacts(input: {
  name: string;
  checkIn?: string;
  checkOut?: string;
  full?: boolean;
}): Promise<TeamHotelFactsResult> {
  return readStampedCache({
    key: [
      "hotel-get",
      input.name.trim().toLowerCase(),
      input.checkIn?.trim() ?? "",
      input.checkOut?.trim() ?? "",
      input.full === true ? "1" : "0",
    ].join("|"),
    stamp: readHotelFactsStamp,
    maxAgeMs: CACHE_TTL_HOTEL_MS,
    load: () => loadTeamHotelFacts(input),
  });
}

export type TeamPlaceExperience = {
  kind: "activity" | "restaurant";
  name: string;
  city: string | null;
  guide_type: string | null;
  who_it_suits: string | null;
  lead_time: string | null;
  veg_jain: string | null;
  why: string | null;
};

export type TeamPlaceNotes = {
  matched: boolean;
  title: string | null;
  notes: string | null;
  hotels: Array<{ name: string; city: string; contracted: boolean | null }>;
  experiences: TeamPlaceExperience[];
};

function wantsStructuredExperiences(query: string): boolean {
  return /\b(things to do|what to do|experiences?|activit\w*|restaurants?|where to eat|dining|vegetarian|jain|omakase|food|eat|tea ceremony|sumo|teamlab|book ahead)\b/i.test(
    query,
  );
}

function experienceLimits(
  query: string,
  full: boolean,
): { activityLimit: number; restaurantLimit: number } {
  const restaurantsOnly =
    /\brestaurants?|where to eat|dining|omakase|vegetarian|jain\b/i.test(query) &&
    !/\bthings to do|experiences?|activit\w*\b/i.test(query);
  const activitiesOnly =
    /\bthings to do|experiences?|activit\w*\b/i.test(query) &&
    !/\brestaurants?|where to eat|dining|omakase\b/i.test(query);
  if (restaurantsOnly) return { activityLimit: 0, restaurantLimit: full ? 6 : 3 };
  if (activitiesOnly) return { activityLimit: full ? 8 : 4, restaurantLimit: 0 };
  return { activityLimit: full ? 6 : 3, restaurantLimit: full ? 4 : 2 };
}

function toTeamPlaceExperience(hit: KbExperienceSuggestHit): TeamPlaceExperience {
  return {
    kind: hit.kind,
    name: hit.name,
    city: hit.city,
    guide_type: hit.guide_type,
    who_it_suits: hit.who_it_suits,
    lead_time: hit.lead_time,
    veg_jain: hit.veg_jain,
    why: hit.why,
  };
}

type TeamPlaceNotesInput = {
  query: string;
  /** Original advisor ask. Used to choose experience limits without client-hint words. */
  ask?: string;
  cityHint?: string;
  destination?: string;
  applyIn?: string;
  earlier?: string;
  travelFrom?: string;
  travelTo?: string;
  adults?: number;
  children?: number;
  full?: boolean;
  preferFamily?: boolean;
  preferCouples?: boolean;
  preferVeg?: boolean;
  preferMobility?: boolean;
  prefHints?: string[] | null;
};

async function loadTeamPlaceNotes(input: TeamPlaceNotesInput): Promise<TeamPlaceNotes> {
  const advisorAsk = input.ask?.trim() || input.query;
  const question =
    input.full && !/\b(full|detailed|details|everything|complete)\b/i.test(advisorAsk)
      ? `${advisorAsk} full detailed`
      : advisorAsk;
  const atlas = await answerAtlasStay({
    question,
    cityHint: input.cityHint ?? null,
    destination: input.destination ?? null,
    applyIn: input.applyIn ?? null,
    earlier: input.earlier ?? null,
    travelFrom: input.travelFrom ?? null,
    travelTo: input.travelTo ?? null,
    adults: input.adults ?? null,
    children: input.children ?? null,
  });
  const contracted: Record<string, boolean | null> = {
    contracted: true,
    not_yet_contracted: false,
    unknown: null,
  };
  const hotels = atlas.hotels.map((hotel) => ({
    name: hotel.name,
    city: hotel.city,
    contracted: contracted[hotel.contractStatus] ?? null,
  }));
  let experiences: TeamPlaceExperience[] = [];
  const place =
    atlas.place.city?.trim() ||
    atlas.place.country?.trim() ||
    input.destination?.trim() ||
    input.cityHint?.trim() ||
    null;
  if (atlas.matched && place && wantsStructuredExperiences(advisorAsk)) {
    try {
      const limits = experienceLimits(advisorAsk, input.full === true);
      const rows = await listKbExperiencesForPlaceSuggest({
        place,
        ...limits,
        preferFamily: input.preferFamily,
        preferCouples: input.preferCouples,
        preferVeg: input.preferVeg,
        preferMobility: input.preferMobility,
        prefHints: input.prefHints,
      });
      experiences = rows.map(toTeamPlaceExperience);
    } catch {
      experiences = [];
    }
  }
  return {
    matched: atlas.matched,
    title: atlas.place.city?.trim() || atlas.place.country?.trim() || null,
    notes: atlas.matched ? atlas.answer : null,
    hotels,
    experiences,
  };
}

/** Place notes for team doors. */
export async function getTeamPlaceNotes(
  input: TeamPlaceNotesInput,
): Promise<TeamPlaceNotes> {
  return readStampedCache({
    key: [
      "place-notes",
      input.query.trim().toLowerCase(),
      input.ask?.trim().toLowerCase() ?? "",
      input.cityHint?.trim().toLowerCase() ?? "",
      input.destination?.trim().toLowerCase() ?? "",
      input.applyIn?.trim() ?? "",
      input.earlier?.trim() ?? "",
      input.travelFrom?.trim() ?? "",
      input.travelTo?.trim() ?? "",
      String(input.adults ?? ""),
      String(input.children ?? ""),
      input.full === true ? "1" : "0",
      input.preferFamily === true ? "1" : "0",
      input.preferCouples === true ? "1" : "0",
      input.preferVeg === true ? "1" : "0",
      input.preferMobility === true ? "1" : "0",
      (input.prefHints ?? []).map((hint) => hint.trim().toLowerCase()).filter(Boolean).sort().join(","),
    ].join("|"),
    stamp: readAtlasPlaceStamp,
    maxAgeMs: CACHE_TTL_PLACE_NOTES_MS,
    load: () => loadTeamPlaceNotes(input),
  });
}

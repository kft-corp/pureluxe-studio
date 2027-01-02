import type {
  ClientBrief,
  ClientListRow,
  ClientSearchHit,
  DeskAgentHandlers,
  HomeAgentHandlers,
  HotelBrief,
  PlaceNotes,
  TripAgentHandlers,
  TripHistoryRow,
} from "@pureluxe/ai";
import { AppError } from "@pureluxe/shared";

import type { ScenarioSeed, SeedClient, SeedHotel, SeedTrip } from "../scenario-types";

import { toEvalTripFacts, type EvalTrip } from "./eval-trip";
import { createSeedTrip, createSeedTripChanges } from "./seed-trip-changes";

const SEARCH_LIMIT = 8;

function quoteStayNights(trip: EvalTrip): number {
  if (!trip.startsOn || !trip.endsOn) return 5;
  return Math.max(
    1,
    Math.round(
      (Date.parse(`${trip.endsOn}T12:00:00Z`) - Date.parse(`${trip.startsOn}T12:00:00Z`)) /
        86_400_000,
    ),
  );
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9@.]+/).filter((word) => word.length >= 2);
}

function surname(name: string): string {
  return name.trim().split(/\s+/).at(-1) ?? name;
}

/** One id per household, the same for every member (the seed has no household rows). */
function householdId(client: SeedClient): string | null {
  const members = client.household ?? [];
  if (members.length === 0) return null;
  return [client.id, ...members.map((member) => member.clientId)].sort()[0]!;
}

function toSearchHit(client: SeedClient): ClientSearchHit {
  return {
    id: client.id,
    display_name: client.displayName,
    email: client.email,
    phone: null,
    tier: { slug: client.tier.toLowerCase(), label: client.tier },
    review_status: client.reviewStatus ?? "approved",
    household_id: householdId(client),
    company: null,
    city_of_residence: null,
    agency_client_code: null,
  };
}

function addedOn(client: SeedClient): string {
  return client.addedOn ?? "2025-01-01";
}

function toListRow(client: SeedClient): ClientListRow {
  return {
    id: client.id,
    display_name: client.displayName,
    tier: { slug: client.tier.toLowerCase(), label: client.tier },
    review_status: client.reviewStatus ?? "approved",
    added_on: addedOn(client),
    client_since: null,
    household: client.household?.length ? `${surname(client.displayName)} family` : null,
  };
}

function toClientBrief(client: SeedClient, seed: ScenarioSeed): ClientBrief {
  const household = client.household ?? [];
  const members = household.flatMap((member) => {
    const person = seed.clients.find((row) => row.id === member.clientId);
    return person
      ? [{ display_name: person.displayName, role: member.relation, is_primary: Boolean(person.householdPrimary) }]
      : [];
  });
  const preferences = client.preferences ?? [];
  const primary = members.some((member) => member.is_primary) ? Boolean(client.householdPrimary) : true;
  return {
    id: client.id,
    display_name: client.displayName,
    email: client.email,
    phone: null,
    whatsapp: null,
    preferred_contact_method: "email",
    preferred_language: "English",
    nationality: null,
    city_of_residence: null,
    company: null,
    review_status: "approved",
    client_since: null,
    date_of_birth: null,
    age_on_arrival: null,
    tier: { slug: client.tier.toLowerCase(), label: client.tier },
    relationship_owner: { id: seed.advisor.memberId, name: seed.advisor.name },
    counts: {
      preferences: preferences.length,
      preferences_prefer: preferences.filter((row) => row.sentiment === "prefer").length,
      preferences_avoid: preferences.filter((row) => row.sentiment === "avoid").length,
      preferences_require: preferences.filter((row) => row.sentiment === "require").length,
      documents: 0,
      documents_passport: 0,
      documents_visa: 0,
      documents_insurance: 0,
      documents_other: 0,
      family_members: members.length,
      relationships: members.length,
      bookings: 0,
      open_trips: 1,
    },
    family:
      members.length > 0
        ? {
            name: `${surname(client.displayName)} family`,
            role: primary ? "primary" : "member",
            is_primary: primary,
            members: [{ display_name: client.displayName, role: "self", is_primary: primary }, ...members],
          }
        : null,
    preferences: preferences.map((row) => ({
      ...row,
      type: "other" as const,
      is_confirmed: true,
    })),
    health: null,
    documents: [],
    guest_notes: null,
    internal_notes: null,
    birthday_during_stay: false,
    birthday_on: null,
    important_dates: [],
    heads_up: [],
    missing_for_planning: [],
    planning_ready_note: null,
    last_booking_date: null,
    travellers: [],
    note: null,
  };
}

function hotelMatches(hotel: SeedHotel, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return [hotel.name, ...(hotel.aliases ?? [])].some((name) => {
    const candidate = name.toLowerCase();
    return candidate.includes(needle) || needle.includes(candidate);
  });
}

/** What the contract on file says, in the same plain style as Studio's hotel facts. */
function hotelFacts(hotel: SeedHotel): string {
  const charges = hotel.requiredCharges
    .map((charge) => `${charge.name} USD ${charge.amount} ${charge.unit.replaceAll("_", " ")}`)
    .join("; ");
  const rooms = hotel.rooms
    .map((room) => `${room.name} (up to ${room.maxAdults} adults; includes ${room.inclusions.join(", ")})`)
    .join("; ");
  return [
    `Contract valid ${hotel.validFrom} to ${hotel.validTo}.`,
    `Cancellation: ${hotel.cancellation}`,
    `Required charges: ${charges}.`,
    `Rooms on contract: ${rooms}.`,
    `Commission rate: ${hotel.minMarkupPercent}%.`,
  ].join("\n");
}

/** A rule the advisor can see, like Studio's access and "not found" errors. */
function advisorError(userMessage: string, code: string): AppError {
  return new AppError({ userMessage, code, status: 400 });
}

function findClientBrief(seed: ScenarioSeed, clientId: string): ClientBrief {
  const client = seed.clients.find((row) => row.id === clientId);
  if (!client) throw advisorError("That client isn't in Studio.", "clients.not_found");
  return toClientBrief(client, seed);
}

const WORKING_STATUSES = new Set(["building", "quote_sent", "waiting_on_client", "booking"]);

/** Studio's trip board stages: working by status, the travel stages by dates. */
function inStage(trip: SeedTrip, stage: string | undefined, today: string): boolean {
  switch (stage ?? "any") {
    case "any":
      return true;
    case "working":
      return WORKING_STATUSES.has(trip.status);
    case "upcoming":
      return trip.startsOn > today;
    case "on_trip":
      return trip.startsOn <= today && trip.endsOn >= today;
    case "past":
      return trip.endsOn < today;
    default:
      return trip.status === stage;
  }
}

/** The seed's trip travellers: the lead and their household. */
function tripTravellers(trip: SeedTrip, seed: ScenarioSeed): SeedClient[] {
  const lead = seed.clients.find((row) => row.id === trip.leadClientId);
  const household = (lead?.household ?? []).flatMap((member) => seed.clients.filter((row) => row.id === member.clientId));
  return lead ? [lead, ...household] : [];
}

function toTripRow(trip: SeedTrip, seed: ScenarioSeed): TripHistoryRow {
  const travellers = tripTravellers(trip, seed);
  return {
    trip_id: trip.id,
    title: `${travellers[0]?.displayName ?? "Trip"} · ${trip.destination}`,
    status: trip.status,
    client: travellers[0]?.displayName ?? null,
    owner: trip.ownerName ?? seed.advisor.name,
    starts_on: trip.startsOn,
    ends_on: trip.endsOn,
    destinations: [trip.destination],
    traveller_count: travellers.length,
    sell_total: null,
    sell_currency: null,
    margin: null,
    pricing_locked: trip.status === "confirmed",
    quote_out_of_date: false,
  };
}

/** Lookups both chats share, read from the seed (no bookings on file). */
function createSeedDeskHandlers(seed: ScenarioSeed, today: string): Omit<DeskAgentHandlers, "getClient"> {
  return {
    async searchClients({ query }) {
      const terms = words(query ?? "");
      const matched = seed.clients.filter((client) => {
        if (terms.length === 0) return false;
        const haystack = `${client.displayName} ${client.email}`.toLowerCase();
        return terms.some((term) => haystack.includes(term));
      });
      const clients = matched.slice(0, SEARCH_LIMIT).map(toSearchHit);
      return {
        clients,
        total: matched.length,
        shown: clients.length,
        truncated: matched.length > clients.length,
      };
    },

    /** Every seeded client belongs to the seed advisor, so "unassigned" finds none. */
    async listClients({ tier, reviewStatus, addedFrom, addedTo, owner, missingContact, inHousehold, sort, limit }) {
      const matches = seed.clients
        .filter(
          (client) =>
            owner !== "unassigned" &&
            !missingContact &&
            (!tier || client.tier.toLowerCase() === tier) &&
            (!reviewStatus || (client.reviewStatus ?? "approved") === reviewStatus) &&
            (!addedFrom || addedOn(client) >= addedFrom) &&
            (!addedTo || addedOn(client) <= addedTo) &&
            (!inHousehold || (client.household?.length ?? 0) > 0),
        )
        .sort((left, right) =>
          sort === "name"
            ? left.displayName.localeCompare(right.displayName)
            : addedOn(right).localeCompare(addedOn(left)),
        );
      return { clients: matches.slice(0, limit ?? SEARCH_LIMIT).map(toListRow), total: matches.length };
    },

    async searchTrips({ clientId, query, stage, limit }) {
      const terms = query ? words(query) : [];
      const trips = (seed.trips ?? []).filter((trip) => {
        const travellers = tripTravellers(trip, seed);
        const haystack = `${travellers[0]?.displayName ?? ""} ${trip.destination}`.toLowerCase();
        return (
          (!clientId || travellers.some((person) => person.id === clientId)) &&
          (terms.length === 0 || terms.some((term) => haystack.includes(term))) &&
          inStage(trip, stage, today)
        );
      });
      return { trips: trips.slice(0, limit ?? 10).map((trip) => toTripRow(trip, seed)), total: trips.length };
    },

    async searchBookings() {
      return { bookings: [], total: 0 };
    },

    async getBooking() {
      throw advisorError("That booking isn't in Studio.", "bookings.not_found");
    },

    async getHotel({ name }) {
      const lookupName = name?.trim() ?? "";
      if (lookupName.length < 2) {
        return { hotels: [] };
      }
      const hotels: HotelBrief[] = seed.hotels
        .filter((hotel) => hotelMatches(hotel, lookupName))
        .map((hotel) => ({
          name: hotel.name,
          city: null,
          country: hotel.destination,
          contracted: true,
          facts: hotelFacts(hotel),
        }));
      return { hotels };
    },

    async findHotels({ name, destination, tier, similarTo, priceBandLike, limit }) {
      const max = Math.min(Math.max(limit ?? 3, 1), 10);
      const place = destination?.trim().toLowerCase() || null;
      const refName = similarTo || priceBandLike || name;
      const reference = refName
        ? seed.hotels.find((hotel) => hotelMatches(hotel, refName))
        : undefined;
      const targetTier = tier ?? reference?.tier;
      const dest =
        place ||
        reference?.destination.toLowerCase() ||
        null;

      let hotels = seed.hotels.filter((hotel) => {
        if (dest && hotel.destination.toLowerCase() !== dest) return false;
        // Same-tier / similar: hotels with no tier or a different tier stay out (Coral Bay etc.).
        if (targetTier && hotel.tier !== targetTier) return false;
        if (name && !similarTo && !priceBandLike && !tier) {
          return hotelMatches(hotel, name);
        }
        return true;
      });

      if (reference && (similarTo || priceBandLike || tier)) {
        hotels = [
          reference,
          ...hotels.filter((hotel) => hotel.propertyId !== reference.propertyId),
        ];
      }

      if (name && !similarTo && !priceBandLike && !tier && hotels.length === 0) {
        const close = seed.hotels
          .filter((hotel) => !dest || hotel.destination.toLowerCase() === dest)
          .slice(0, 3)
          .map((hotel) => hotel.name);
        return {
          hotels: [],
          experiences: [],
          did_you_mean: close,
          note: close.length > 0 ? "Did you mean one of these?" : `No PureLuxe hotel matched "${name}".`,
        };
      }

      return {
        hotels: hotels.slice(0, max).map((hotel) => ({
          name: hotel.name,
          destination: hotel.destination,
          city: null,
          country: hotel.destination,
          tier: hotel.tier ?? null,
          style_tags: hotel.styleTags,
          score: 1,
          contracted: true,
          source: "rate_layer" as const,
          badge: "Contracted" as const,
          property_id: hotel.propertyId ?? null,
          sabre_hotel_code: null,
          guide_score_factors: {},
          area: null,
          partner: null,
          why: null,
          choose_if: null,
          guide_rating: null,
        })),
        experiences: [],
        did_you_mean: [],
        note: hotels.length === 0 ? `No PureLuxe hotels found${dest ? ` in ${dest}` : ""}.` : null,
      };
    },

    async getPlaceNotes({ topic, destination, hotelName, cityHint }): Promise<PlaceNotes> {
      const text = `${destination ?? ""} ${hotelName ?? ""} ${cityHint ?? ""} ${topic ?? ""}`.toLowerCase();
      const hotel = hotelName
        ? seed.hotels.find((row) => hotelMatches(row, hotelName))
        : seed.hotels.find((row) => hotelMatches(row, destination ?? ""));
      const place =
        seed.places?.find((row) => text.includes(row.name.toLowerCase())) ??
        seed.places?.find((row) => row.name === hotel?.destination);
      if (!place) return { matched: false, notes: null, hotels: [] };
      return {
        matched: true,
        title: place.name,
        notes: place.notes,
        hotels: [],
      };
    },
  };
}

/**
 * Trip chat handlers that read the scenario seed instead of the database.
 * Same contract as Studio's createTripAgentTools, so the agent can't tell the difference.
 */
export function createSeedHandlers(
  seed: ScenarioSeed,
  trip: EvalTrip,
  today: string,
): TripAgentHandlers {
  return {
    ...createSeedDeskHandlers(seed, today),

    async getTrip() {
      return toEvalTripFacts(trip, seed, today);
    },

    async getClient({ clientId }) {
      const id = clientId ?? trip.leadClientId;
      if (!id) {
        throw advisorError("No client on this trip yet. Pass client_id from client_search.", "ai.client_required");
      }
      return findClientBrief(seed, id);
    },

    async getRateSnapshot() {
      return { status: "none" as const };
    },

    async searchRates(input) {
      trip.rooms = Math.max(1, input.rooms);
      const hotels = input.hotels.slice(0, 5).map((name, hotelIndex) => {
        const hit = seed.hotels.find((row) => hotelMatches(row, name));
        const markupPercent = hit?.minMarkupPercent ?? 25;
        const rooms = (hit?.rooms ?? []).map((room, index) => {
          const teamCost = room.nightlyCost * 5 * input.rooms;
          const clientTotal = Math.round(teamCost * (1 + markupPercent / 100) * 100) / 100;
          return {
            rate_ref: `00000000-0000-4000-8${String(hotelIndex).padStart(3, "0")}-${String(index).padStart(12, "0")}`,
            room_name: room.name,
            team_cost: teamCost,
            client_total: clientTotal,
            client_per_night: Math.round((clientTotal / 5) * 100) / 100,
            team_per_night: Math.round((teamCost / 5) * 100) / 100,
            currency: "USD",
            pricing_scope: "total" as const,
            rooms: input.rooms,
            board: null as string | null,
            source: "Contracted",
            rate_basis: "nightly" as const,
            package_nights: null as number | null,
            package_team: null as number | null,
            extra_nights_count: null as number | null,
            extra_night_team: null as number | null,
            extra_night_client: null as number | null,
            package_label: null as string | null,
            cancel: "Cancel within 30 days",
            cancel_by: null as string | null,
            cancel_days: 30 as number | null,
            inclusions: ["Breakfast"] as string[],
            markup_percent: markupPercent,
            recommended: index === 0 && hotelIndex === 0,
            markup_buttons: [markupPercent, 30],
            detail: null as string | null,
            payment: null as string | null,
            segments: null as null,
            terms_differ: false,
          };
        });
        const primaryRoom = rooms[0]?.room_name ?? null;
        const valueRoom = rooms[1]?.room_name ?? null;
        const suggestToClient =
          primaryRoom && valueRoom
            ? `${primaryRoom} (primary) · ${valueRoom} (value)`
            : primaryRoom
              ? `${primaryRoom} (primary)`
              : null;
        return {
          hotel: hit?.name ?? name,
          status: hit ? ("ok" as const) : ("not_in_pureluxe" as const),
          from_cost: rooms[0]?.team_cost ?? null,
          currency: rooms[0]?.currency ?? null,
          source: hit ? "Contracted" : null,
          recommended: hotelIndex === 0 && Boolean(hit),
          rooms,
          notes: {
            cancellation: "Cancel within 30 days",
            payment: null,
            markup: `Commission rate ${markupPercent}% — client per-night and total use this`,
            inclusions: ["Breakfast"],
            highlights: [],
            rate_terms: [],
            in_stay: null,
            extras: null,
          },
          suggest_to_client: suggestToClient,
          note: hit ? null : `No PureLuxe hotel matched "${name}".`,
          alternatives: [],
        };
      });
      const preference =
        seed.clients
          .find((client) => client.id === trip.leadClientId)
          ?.preferences?.find((row) => /connect/i.test(row.label))?.label ?? null;
      const topSuggest = hotels.find((hotel) => hotel.recommended)?.suggest_to_client ?? null;
      const topHotel = hotels.find((hotel) => hotel.recommended)?.hotel ?? null;
      const cardSuggest =
        topHotel && topSuggest
          ? `${topHotel} · ${topSuggest.replace(" (primary)", "").split(" · ")[0]}${
              preference ? " · matches client preference" : ""
            }`
          : null;
      return {
        destination: input.destination,
        check_in: input.checkIn,
        check_out: input.checkOut,
        adults: input.adults,
        children: input.children,
        rooms: input.rooms,
        hotels: hotels.map((hotel) => ({
          hotel: hotel.hotel,
          status: hotel.status,
          property_id: null,
          result_ids: hotel.rooms.map((room) => room.rate_ref),
          min_markup_percent: null,
          note: hotel.note,
          alternatives: [],
          option_count: hotel.rooms.length,
        })),
        compare: {
          destination: input.destination,
          check_in: input.checkIn,
          check_out: input.checkOut,
          adults: input.adults,
          children: input.children,
          rooms: input.rooms,
          nights: 5,
          shared_terms: [],
          preference,
          suggest_to_client: cardSuggest,
          hotels,
        },
        notes: hotels.map((hotel) => hotel.hotel).join(", "),
        preference,
      };
    },

    async priceCheckRate(input) {
      const hotel = input.hotel?.trim() || trip.quoteOptions[0]?.hotel || "Hotel";
      const room = input.room?.trim() || trip.quoteOptions[0]?.room || "Room";
      return {
        status: "skipped" as const,
        note: `**Price check · ${room}** · ${hotel}\n\nThis is a **contracted** rate — no live GDS recheck is needed. Cost stays as on file.`,
        rate_source_code: "offline_contracted",
        rate_source_label: "Contracted",
        hotel,
        room,
        cost_on_file: null,
        currency_on_file: "USD",
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: false,
        requires_reshop: false,
      };
    },

    async addQuoteOptions(input) {
      const stayNights = quoteStayNights(trip);
      const roomCount = Math.max(1, trip.rooms);
      for (const option of input.options) {
        const existing = trip.quoteOptions.findIndex(
          (row) =>
            row.hotel.toLowerCase().includes(option.hotel.toLowerCase()) &&
            row.room.toLowerCase().includes(option.room.toLowerCase()),
        );
        const prev = existing >= 0 ? trip.quoteOptions[existing]! : null;
        const hotel = seed.hotels.find((row) => hotelMatches(row, option.hotel));
        const room = hotel?.rooms.find(
          (seedRoom) =>
            seedRoom.name.toLowerCase().includes(option.room.toLowerCase()) ||
            option.room.toLowerCase().includes(seedRoom.name.toLowerCase()),
        );
        const teamCost = room ? room.nightlyCost * stayNights * roomCount : null;
        let markupPercent = option.markupPercent ?? prev?.markupPercent ?? null;
        let clientPrice = option.clientPrice ?? prev?.clientPrice ?? null;
        if (option.clientPrice != null && markupPercent == null && teamCost && teamCost > 0) {
          markupPercent = Math.round(((option.clientPrice - teamCost) / teamCost) * 100);
        }
        if (option.markupPercent != null && option.clientPrice == null && teamCost != null) {
          clientPrice = Math.round(teamCost * (1 + option.markupPercent / 100) * 100) / 100;
        }
        const next = {
          id: prev?.id ?? crypto.randomUUID(),
          hotel: option.hotel,
          room: option.room,
          markupPercent,
          clientPrice,
        };
        if (existing >= 0) trip.quoteOptions[existing] = next;
        else trip.quoteOptions.push(next);
        // Mirror production: put the hotel on a stay that has none yet.
        if (trip.stays.length === 1 && !trip.stays[0]!.hotel) {
          trip.stays[0] = { ...trip.stays[0]!, hotel: option.hotel };
        }
      }
      const belowMin = input.options.some((option) => {
        const hotel = seed.hotels.find((row) => hotelMatches(row, option.hotel));
        const markup =
          option.markupPercent ??
          trip.quoteOptions.find(
            (row) =>
              row.hotel.toLowerCase().includes(option.hotel.toLowerCase()) &&
              row.room.toLowerCase().includes(option.room.toLowerCase()),
          )?.markupPercent;
        return markup != null && hotel?.minMarkupPercent != null && markup < hotel.minMarkupPercent;
      });
      return {
        ok: true as const,
        summary: belowMin
          ? `Added ${input.options.length} options to the quote. One is below the hotel minimum markup; applied as given.`
          : `Added ${input.options.length} options to the quote.`,
        undo: true,
      };
    },

    async setQuoteClientPrices(input) {
      const stayNights = quoteStayNights(trip);
      const roomCount = Math.max(1, trip.rooms);
      let belowMin = false;
      for (const price of input.prices) {
        const row = trip.quoteOptions.find(
          (option) =>
            option.hotel.toLowerCase().includes(price.hotel.toLowerCase()) &&
            option.room.toLowerCase().includes(price.room.toLowerCase()),
        );
        if (!row) continue;
        row.clientPrice = price.clientPrice;
        const hotel = seed.hotels.find((seedHotel) => hotelMatches(seedHotel, price.hotel));
        const room = hotel?.rooms.find(
          (seedRoom) =>
            seedRoom.name.toLowerCase().includes(price.room.toLowerCase()) ||
            price.room.toLowerCase().includes(seedRoom.name.toLowerCase()),
        );
        const teamCost = room ? room.nightlyCost * stayNights * roomCount : null;
        row.markupPercent =
          teamCost && teamCost > 0
            ? Math.round(((price.clientPrice - teamCost) / teamCost) * 100)
            : null;
        if (
          row.markupPercent != null &&
          hotel?.minMarkupPercent != null &&
          row.markupPercent < hotel.minMarkupPercent
        ) {
          belowMin = true;
        }
      }
      return {
        ok: true as const,
        summary: belowMin
          ? `Updated ${input.prices.length} client prices. One is below the hotel minimum markup; applied as given.`
          : `Updated ${input.prices.length} client prices.`,
        undo: true,
      };
    },

    async removeQuoteOption(input) {
      if (input.clearAll) {
        const n = trip.quoteOptions.length;
        trip.quoteOptions = [];
        return {
          ok: true as const,
          summary: `Removed all ${n} room${n === 1 ? "" : "s"} from the quote.`,
          undo: true,
        };
      }
      const targets = [
        ...(input.options ?? []),
        ...(input.optionId || input.rateRef || (input.hotel && input.room)
          ? [input]
          : []),
      ];
      let removed = 0;
      for (const target of targets) {
        const before = trip.quoteOptions.length;
        const optionId = target.optionId?.trim() ?? "";
        const hotel = target.hotel?.trim().toLowerCase() ?? "";
        const room = target.room?.trim().toLowerCase() ?? "";
        trip.quoteOptions = trip.quoteOptions.filter((row) => {
          if (optionId) return row.id !== optionId;
          if (!hotel || !room) return true;
          return !(
            row.hotel.toLowerCase().includes(hotel) &&
            row.room.toLowerCase().includes(room)
          );
        });
        removed += before - trip.quoteOptions.length;
      }
      return {
        ok: true as const,
        summary: `Removed ${removed} room${removed === 1 ? "" : "s"} from the quote.`,
        undo: true,
      };
    },

    async setQuoteWording() {
      return { ok: true as const, summary: "Updated the quote wording.", undo: true };
    },

    async editQuoteLines(input) {
      const count =
        (input.lines?.length ?? 0) + (input.delete_ids?.length ?? 0) || (input.find ? 1 : 0);
      return {
        ok: true as const,
        summary:
          count <= 1
            ? "Updated 1 line on the options quote."
            : `Updated ${count} lines on the options quote.`,
        undo: true,
      };
    },

    async addQuoteLines(input) {
      const count = input.lines.length;
      return {
        ok: true as const,
        summary:
          count === 1
            ? "Added 1 line on the options quote."
            : `Added ${count} lines on the options quote.`,
        undo: true,
      };
    },

    async clearQuoteSection() {
      return {
        ok: true as const,
        summary: "Cleared 1 line from that section on the options quote.",
        undo: true,
      };
    },

    async rewriteQuoteSection() {
      return {
        ok: true as const,
        summary: "Rewrote 3 lines in clear client wording on the options quote.",
        undo: true,
      };
    },

    async listQuoteLines() {
      return {
        lines: trip.quoteOptions.map((row, index) => ({
          id: `room:seed-${index}:name`,
          label: `Room · ${row.room}`,
          text: row.room,
        })),
      };
    },

    async previewQuote() {
      const hotels = [...new Set(trip.quoteOptions.map((row) => row.hotel))];
      const named = hotels.length > 0 ? hotels.join(", ") : "the options";
      return {
        ok: true as const,
        summary: `The options quote is open with ${trip.quoteOptions.length} room(s): ${named}.`,
        url: "https://example.test/options-quote.pdf",
        expires_in: 120,
      };
    },

    async usePastedQuote(input) {
      trip.quoteOptions.push({
        id: crypto.randomUUID(),
        hotel: input.hotel,
        room: input.room,
        markupPercent: null,
        clientPrice: input.clientPrice ?? null,
      });
      return { ok: true as const, summary: `Added ${input.room} from the pasted quote.`, undo: true };
    },

    async sendQuote() {
      trip.quoteStatus = "sent";
      const name =
        seed.clients.find((client) => client.id === trip.leadClientId)?.displayName ?? "the client";
      return {
        ok: true as const,
        summary: `Sent ${trip.quoteOptions.length} options to ${name}.`,
        undo: false,
      };
    },

    async selectFinal(input) {
      const row =
        trip.quoteOptions.find((option) => option.id === input.optionId) ??
        trip.quoteOptions.find(
          (option) =>
            option.hotel.toLowerCase().includes(input.hotel.toLowerCase()) &&
            option.room.toLowerCase().includes(input.room.toLowerCase()),
        );
      if (!row) {
        throw advisorError(
          `No room matching ${input.room} at ${input.hotel} is on the options quote.`,
          "trips.quote_option_not_found",
        );
      }
      trip.chosenOption = { hotel: row.hotel, room: row.room };
      trip.booking = { hotel: row.hotel, status: "pending" };
      return {
        ok: true as const,
        summary: `Recorded ${row.room} at ${row.hotel} as the client's choice. A pending booking is ready.`,
        undo: true,
      };
    },

    async acceptAndSelect(input) {
      trip.quoteStatus = "accepted";
      const row =
        trip.quoteOptions.find((option) => option.id === input.optionId) ??
        trip.quoteOptions.find(
          (option) =>
            option.hotel.toLowerCase().includes(input.hotel.toLowerCase()) &&
            option.room.toLowerCase().includes(input.room.toLowerCase()),
        );
      if (!row) {
        throw advisorError(
          `No room matching ${input.room} at ${input.hotel} is on the options quote.`,
          "trips.quote_option_not_found",
        );
      }
      trip.chosenOption = { hotel: row.hotel, room: row.room };
      trip.booking = { hotel: row.hotel, status: "pending" };
      return {
        ok: true as const,
        summary: `Marked as accepted and recorded ${row.room} at ${row.hotel}. A pending booking is ready.`,
        undo: true,
      };
    },

    async proposeSplit(input) {
      const stays = input.stays.map((stay) => ({
        city: stay.city,
        check_in: stay.checkIn ?? trip.startsOn ?? "2026-12-10",
        check_out: stay.checkOut ?? trip.endsOn ?? "2026-12-15",
        hotel: stay.hotel ?? null,
        rooms: stay.rooms ?? null,
      }));
      const summary = `${stays.map((stay) => `${stay.city} ${stay.check_in.slice(8)}–${stay.check_out.slice(8)}`).join(", ")}?`;
      return {
        ok: true as const,
        summary: `Proposed split: ${summary.replace(/\?$/, "")}. Tap Accept to apply.`,
        split: { summary, stays },
      };
    },

    ...createSeedTripChanges(seed, trip, today),
  };
}

/** Home chat handlers on the seed: creating a trip fills in the run's eval trip. */
export function createSeedHomeHandlers(
  seed: ScenarioSeed,
  trip: EvalTrip,
  today: string,
): HomeAgentHandlers {
  return {
    ...createSeedDeskHandlers(seed, today),

    async getClient({ clientId }) {
      if (!clientId) throw advisorError("No trip is open, so pass client_id from client_search.", "ai.client_id_required");
      return findClientBrief(seed, clientId);
    },

    createTrip: async (input) => createSeedTrip(seed, trip, today, input),

    async openTrip({ tripId }) {
      if (tripId !== trip.tripId) throw advisorError("That trip isn't in Studio.", "trips.not_found");
      return { ok: true, trip_id: trip.tripId, title: null };
    },
  };
}

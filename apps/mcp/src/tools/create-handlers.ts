import type {
  HomeAgentHandlers,
  TripAgentHandlers,
  TripChange,
  TripFacts,
} from "@pureluxe/ai";
import { toTeamTripFacts } from "@pureluxe/ai";
import {
  addQuoteLines,
  addQuoteOptions,
  clearQuoteSection,
  createTripFromChat,
  editQuoteLines,
  findHotels,
  getTeamBookingBrief,
  getTeamClientBrief,
  getTeamHotelFacts,
  getTeamPlaceNotes,
  getTripDetail,
  getTripReadiness,
  listOpenRateOffers,
  listQuoteLinesForAgent,
  listTeamClients,
  loadChildAgeFacts,
  previewQuote,
  proposeTripSplit,
  readTeamRateSnapshot,
  recheckChosenRate,
  removeQuoteOption,
  removeTripStay,
  requireAssignedTrip,
  rewriteQuoteSection,
  searchRatesForHotels,
  searchTeamBookings,
  searchTeamClients,
  searchTeamTrips,
  sendQuote,
  setQuoteClientPrices,
  setQuoteWording,
  setTripClient,
  setTripDates,
  setTripStays,
  setTripTravellers,
  shiftTrip,
  undoTripChange,
  usePastedQuote,
  type TripChangeContext,
  type TripDetail,
} from "@pureluxe/domain";
import { AppError, mcpMessages } from "@pureluxe/shared";

export type TeamMcpHandlers = TripAgentHandlers & HomeAgentHandlers;

type HandlerOptions = {
  memberId: string;
  tripId: string | null;
  idempotencyKey: string;
};

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function partyFromDetail(detail: TripDetail | null) {
  const travellers = detail?.travellers ?? [];
  if (travellers.length === 0) return { adults: undefined, children: undefined };
  return {
    adults: travellers.filter((row) => row.party_role === "adult").length,
    children: travellers.filter(
      (row) => row.party_role === "child" || row.party_role === "infant",
    ).length,
  };
}

function tripCityHint(detail: TripDetail | null): string | null {
  if (!detail) return null;
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const cities = [...new Set(stays.map((stay) => stay.city?.trim()).filter(Boolean))];
  return cities[0] ?? null;
}

function stayDatesForPlace(
  detail: TripDetail | null,
  place: string | null | undefined,
): { checkIn: string; checkOut: string } | null {
  if (!detail) return null;
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const needle = place?.trim().toLowerCase() || null;
  const matched = needle
    ? stays.find((stay) => {
        const city = stay.city?.trim().toLowerCase() ?? "";
        if (!city) return false;
        return city === needle || city.includes(needle) || needle.includes(city);
      })
    : null;
  const pick =
    matched ??
    stays.find(
      (stay) =>
        stay.check_in &&
        stay.check_out &&
        isIsoDate(stay.check_in) &&
        isIsoDate(stay.check_out) &&
        stay.check_out > stay.check_in,
    ) ??
    detail.stay;
  const checkIn = pick?.check_in?.trim() ?? "";
  const checkOut = pick?.check_out?.trim() ?? "";
  if (isIsoDate(checkIn) && isIsoDate(checkOut) && checkOut > checkIn) {
    return { checkIn, checkOut };
  }
  const start = detail.trip.starts_on?.trim() ?? "";
  const end = detail.trip.ends_on?.trim() ?? "";
  if (isIsoDate(start) && isIsoDate(end) && end > start) {
    return { checkIn: start, checkOut: end };
  }
  return null;
}

async function withQuotePdfPreview(
  tripId: string,
  actor: { memberId: string },
  change: TripChange,
): Promise<TripChange> {
  if (change.unchanged) return change;
  try {
    await previewQuote(tripId, { force: true }, actor);
    return {
      ...change,
      summary: `${change.summary} The options quote is rebuilt.`,
    };
  } catch {
    return change;
  }
}

function requireTripId(tripId: string | null): string {
  if (tripId) return tripId;
  throw new AppError({
    userMessage: mcpMessages.error.tripIdRequired,
    code: "mcp.trip_id_required",
    status: 400,
  });
}

/** Bind domain actions for one signed-in team member and optional trip. */
export function createTeamMcpHandlers(options: HandlerOptions): TeamMcpHandlers {
  const actor = { memberId: options.memberId };
  let latest: TripDetail | null = null;

  async function loadDetail(): Promise<TripDetail | null> {
    if (!options.tripId) return null;
    if (latest) return latest;
    try {
      latest = await getTripDetail(options.tripId, actor);
      return latest;
    } catch {
      return null;
    }
  }

  async function prefHintsFromLead(detail: TripDetail | null): Promise<string[] | undefined> {
    const clientId = detail?.trip.primary_client_id?.trim();
    if (!clientId) return undefined;
    try {
      const brief = await getTeamClientBrief(clientId);
      const hints: string[] = [];
      for (const pref of brief.preferences) {
        const label = pref.label?.trim();
        if (!label) continue;
        hints.push(pref.sentiment === "avoid" ? `avoid:${label}` : label);
      }
      for (const diet of brief.health?.dietary_restrictions ?? []) {
        const line = diet?.trim();
        if (line) hints.push(line);
      }
      return hints.length > 0 ? hints : undefined;
    } catch {
      return undefined;
    }
  }

  const change = (tool: string, args: Record<string, unknown>): TripChangeContext => ({
    tripId: requireTripId(options.tripId),
    actor,
    tool,
    args,
    idempotencyKey: options.idempotencyKey,
    loaded: latest,
    onChanged: (after) => {
      latest = after;
    },
  });

  return {
    searchClients: (input) => searchTeamClients(input),
    listClients: (input) => listTeamClients(input, actor.memberId),
    searchTrips: (input) => searchTeamTrips(input, actor.memberId),
    searchBookings: (input) => searchTeamBookings(input, actor.memberId),
    getBooking: ({ bookingId }) => getTeamBookingBrief(bookingId),
    async getHotel(input) {
      const detail = await loadDetail();
      const stayDates = stayDatesForPlace(detail, null);
      return getTeamHotelFacts({
        name: input.name,
        checkIn: input.checkIn ?? stayDates?.checkIn,
        checkOut: input.checkOut ?? stayDates?.checkOut,
        full: true,
      });
    },

    async getClient({ clientId }) {
      const id =
        clientId ??
        (options.tripId ? (await getTripDetail(options.tripId, actor)).client?.id : undefined);
      if (!id) {
        throw new AppError({
          userMessage: mcpMessages.error.clientIdRequired,
          code: "mcp.client_id_required",
          status: 400,
        });
      }
      return getTeamClientBrief(id);
    },

    async findHotels(input) {
      const detail = await loadDetail();
      const party = partyFromDetail(detail);
      const prefHints = await prefHintsFromLead(detail);
      const ask =
        [input.destination, input.name, input.similarTo, input.priceBandLike]
          .filter(Boolean)
          .join(" ") || undefined;
      const stayDates = stayDatesForPlace(detail, input.destination ?? null);
      const result = await findHotels({
        ...input,
        limit: input.limit ?? 10,
        adults: party.adults,
        children: party.children,
        ask: input.ask ?? ask,
        prefHints: input.prefHints ?? prefHints,
        checkIn: input.checkIn ?? stayDates?.checkIn ?? null,
        checkOut: input.checkOut ?? stayDates?.checkOut ?? null,
      });
      return {
        ...result,
        hotels: result.hotels.map((hotel) => ({
          ...hotel,
          provenance:
            hotel.source === "rate_layer"
              ? "kb_verified"
              : hotel.source === "atlas"
                ? "kb_scraped"
                : "llm_general",
        })),
      } as typeof result;
    },

    async getPlaceNotes(input) {
      const detail = await loadDetail();
      const party = partyFromDetail(detail);
      const stay = detail?.stays.find((row) => row.check_in) ?? detail?.stay ?? null;
      return getTeamPlaceNotes({
        ...input,
        cityHint: input.cityHint?.trim() || tripCityHint(detail) || undefined,
        travelFrom: input.travelFrom ?? stay?.check_in ?? undefined,
        travelTo: input.travelTo ?? stay?.check_out ?? undefined,
        adults: input.adults ?? party.adults,
        children: input.children ?? party.children,
        full: true,
      });
    },

    createTrip: (input) =>
      createTripFromChat(
        { actor, idempotencyKey: options.idempotencyKey },
        input,
      ),

    async openTrip({ tripId }) {
      const trip = await requireAssignedTrip(tripId, actor.memberId);
      return { ok: true, trip_id: trip.id, title: trip.title };
    },

    async getTrip(): Promise<TripFacts> {
      const tripId = requireTripId(options.tripId);
      const detail = latest ?? (await getTripDetail(tripId, actor));
      latest = detail;
      const [readiness, childAges, openRateOffers] = await Promise.all([
        getTripReadiness(tripId, actor, detail),
        loadChildAgeFacts(detail),
        listOpenRateOffers(tripId),
      ]);
      return toTeamTripFacts(detail, readiness, childAges, openRateOffers);
    },

    getRateSnapshot: () => readTeamRateSnapshot(requireTripId(options.tripId)),

    searchRates: (input) =>
      searchRatesForHotels(
        {
          tripId: requireTripId(options.tripId),
          destination: input.destination,
          hotels: input.hotels,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          rooms: input.rooms,
          adults: input.adults,
          children: input.children,
          infants: input.infants,
          childAges: input.childAges,
          roomOccupancies: input.roomOccupancies,
          hotelCodes: input.hotelCodes,
          includeOptions: true,
        },
        actor,
      ),

    priceCheckRate: (input) =>
      recheckChosenRate(
        {
          tripId: requireTripId(options.tripId),
          lineItemId: input.lineItemId,
          hotel: input.hotel,
          room: input.room,
        },
        actor,
      ),

    setClient: (input) => setTripClient(change("trip_set_client", input), input),
    setTravellers: (input) =>
      setTripTravellers(change("trip_set_travellers", input), input),
    setDates: (input) => setTripDates(change("trip_set_dates", input), input),
    setStays: (input) => setTripStays(change("trip_set_stays", input), input),
    removeStay: (input) => removeTripStay(change("trip_remove_stay", input), input),
    shiftDates: (input) => shiftTrip(change("trip_shift_dates", input), input),
    undo: () => undoTripChange(change("trip_undo", {})),

    addQuoteOptions: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await addQuoteOptions(change("quote_add_options", input), input),
      ),
    setQuoteClientPrices: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await setQuoteClientPrices(change("quote_set_client_price", input), input),
      ),
    removeQuoteOption: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await removeQuoteOption(change("quote_remove_option", input), input),
      ),
    setQuoteWording: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await setQuoteWording(change("quote_set_wording", input), input),
      ),
    editQuoteLines: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await editQuoteLines(change("quote_edit_lines", input), input),
      ),
    addQuoteLines: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await addQuoteLines(change("quote_add_lines", input), input),
      ),
    clearQuoteSection: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await clearQuoteSection(change("quote_clear_section", input), input),
      ),
    rewriteQuoteSection: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await rewriteQuoteSection(change("quote_rewrite_section", input), input),
      ),
    listQuoteLines: () =>
      listQuoteLinesForAgent(requireTripId(options.tripId), actor),
    previewQuote: (input) =>
      previewQuote(requireTripId(options.tripId), input, actor),
    usePastedQuote: async (input) =>
      withQuotePdfPreview(
        requireTripId(options.tripId),
        actor,
        await usePastedQuote(change("rates_use_pasted_quote", input), input),
      ),
    sendQuote: () => sendQuote(change("quote_send", {})),
    selectFinal: async () => {
      throw new AppError({
        userMessage: mcpMessages.error.unknownTool,
        code: "mcp.tool_forbidden",
        status: 403,
      });
    },
    acceptAndSelect: async () => {
      throw new AppError({
        userMessage: mcpMessages.error.unknownTool,
        code: "mcp.tool_forbidden",
        status: 403,
      });
    },
    proposeSplit: (input) =>
      proposeTripSplit(requireTripId(options.tripId), input, actor, latest),
  };
}

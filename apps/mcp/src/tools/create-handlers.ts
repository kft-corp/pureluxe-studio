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
  buildTeamQuoteReview,
  clearQuoteSection,
  clientFitForExperience,
  clientFitForHotel,
  clientFitForPlace,
  usefulPlaceFit,
  clientFitForRoom,
  clientFitSlice,
  experienceRankFromClient,
  marketCodesFromClientBrief,
  resolveResearchChildAges,
  createTripFromChat,
  editQuoteLines,
  findHotels,
  getTeamBookingBrief,
  getTeamClientBrief,
  getTeamHotelFacts,
  getTeamPlaceNotes,
  hotelTierFromClientTier,
  prefHintsFromClientBrief,
  getTripDetail,
  getTripReadiness,
  listOpenRateOffers,
  listQuoteLinesForAgent,
  listTeamClients,
  loadChildAgeFacts,
  previewQuote,
  proposeTripSplit,
  isTeamRateSnapshotDetail,
  readTeamRateSnapshot,
  readRateShopStatus,
  explainRateRef,
  recheckChosenRate,
  removeQuoteOption,
  removeTripStay,
  requireAssignedTrip,
  resolvePlanningClientBrief,
  resolveTravellingPartyContext,
  markClientBriefOnTrip,
  rewriteQuoteSection,
  searchRatesForHotels,
  slimMcpHotelFacts,
  slimMcpPriceCheckResult,
  slimMcpRateSearchContext,
  slimTeamMcpRateGroups,
  slimTeamMcpRateSearchHotels,
  shownTeamMcpRate,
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
  type TeamClientBrief,
  type TeamRateHotelFacts,
  type TeamRateOption,
  type TeamRateRoomGroup,
  type TripChangeContext,
  type TripDetail,
  hotelPlaceKey,
  hotelPlaceMatches,
  shopCityFromStay,
} from "@pureluxe/domain";
import { AppError, hotelMessages, mcpMessages, mcpRateSourceLabel, placeMessages, rateMessages, type PlaceNoteTopic } from "@pureluxe/shared";

export type TeamMcpHandlers = TripAgentHandlers &
  HomeAgentHandlers & {
    getShopStatus: () => Promise<unknown>;
    explainRateRef: (input: { rateRef: string }) => Promise<unknown>;
  };

type HandlerOptions = {
  memberId: string;
  tripId: string | null;
  idempotencyKey: string;
  /** Trip already loaded for this request. Writes replace it via onChanged. */
  preloadedDetail?: TripDetail | null;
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

/** Child ages for hotel_find from-prices. Does not change party counts. */
async function tripChildAges(detail: TripDetail | null): Promise<number[] | undefined> {
  if (!detail) return undefined;
  const facts = await loadChildAgeFacts(detail);
  const ages = detail.travellers
    .filter((row) => row.party_role === "child" || row.party_role === "infant")
    .map((row) => facts[row.client_id]?.age_on_arrival)
    .filter((age): age is number => typeof age === "number" && Number.isFinite(age));
  return ages.length > 0 ? ages : undefined;
}

function tripCityHint(detail: TripDetail | null): string | null {
  if (!detail) return null;
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const cities = [
    ...new Set(
      stays
        .map((stay) => shopCityFromStay(stay.city) || stay.city?.trim())
        .filter(Boolean),
    ),
  ];
  return cities[0] ?? null;
}

function stayDatesForPlace(
  detail: TripDetail | null,
  place: string | null | undefined,
): { checkIn: string; checkOut: string } | null {
  if (!detail) return null;
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const needle = place?.trim() || null;
  const matched = needle
    ? stays.find((stay) => hotelPlaceMatches({ city: stay.city, destination: stay.city }, needle))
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

/** One stay city can narrow hotel_get. Several cities stay unnamed. */
function tripStayCity(detail: TripDetail | null): string | null {
  if (!detail) return null;
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const cities = [
    ...new Set(
      stays
        .map((stay) => hotelPlaceKey(stay.city))
        .filter((city) => city.length > 0),
    ),
  ];
  if (cities.length !== 1) return null;
  const labelled =
    stays.find((stay) => hotelPlaceKey(stay.city) === cities[0])?.city?.trim() ||
    cities[0]!;
  return shopCityFromStay(labelled) || labelled;
}

function tripStayCount(detail: TripDetail | null): number {
  if (!detail) return 0;
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const cities = new Set(
    stays.map((stay) => hotelPlaceKey(stay.city)).filter((city) => city.length > 0),
  );
  return cities.size;
}

function tripStayRooms(
  detail: TripDetail | null,
  destination: string | null,
): number | undefined {
  if (!detail) return undefined;
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const needle = destination?.trim() || null;
  const matched = needle
    ? stays.find((stay) => hotelPlaceMatches({ city: stay.city, destination: stay.city }, needle))
    : stays.length === 1
      ? stays[0]
      : null;
  const rooms = matched?.rooms;
  return rooms != null && Number.isInteger(rooms) && rooms >= 1 ? rooms : undefined;
}

async function withQuotePdfPreview(
  tripId: string,
  actor: { memberId: string },
  change: TripChange,
  brief: TeamClientBrief | null,
  force: boolean,
): Promise<TripChange> {
  if (change.unchanged) return change;
  try {
    const preview = await previewQuote(tripId, { force }, actor);
    const detail = await getTripDetail(tripId, actor);
    return {
      ...change,
      summary: force
        ? `${change.summary} The options quote is rebuilt.`
        : change.summary,
      url: preview.url,
      expires_in: preview.expires_in,
      quote_review: await buildTeamQuoteReview(detail, brief),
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
  let latest: TripDetail | null = options.preloadedDetail ?? null;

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

  function planningOnDate(detail: TripDetail | null): string | null {
    const stayDates = stayDatesForPlace(detail, null);
    return stayDates?.checkIn ?? detail?.trip.starts_on?.trim() ?? null;
  }

  async function leadBrief(
    detail: TripDetail | null,
    researchClientId?: string | null,
    stay?: { checkIn?: string | null; checkOut?: string | null },
  ): Promise<TeamClientBrief | null> {
    const tripLead =
      detail?.trip.primary_client_id?.trim() || detail?.client?.id?.trim() || null;
    return resolvePlanningClientBrief({
      tripLeadClientId: tripLead,
      researchClientId,
      onDate: stay?.checkIn ?? planningOnDate(detail),
      checkIn: stay?.checkIn ?? planningOnDate(detail),
      checkOut: stay?.checkOut ?? detail?.trip.ends_on ?? null,
    });
  }

  function travellingFit(
    brief: TeamClientBrief | null,
    detail: TripDetail | null,
    stated?: { adults?: number; children?: number; ages?: number[] } | null,
    travellerIds?: string[] | null,
  ) {
    return resolveTravellingPartyContext({
      brief,
      tripTravellers: detail?.travellers ?? null,
      stated,
      travellerIds,
      tripParty: detail ? partyFromDetail(detail) : null,
    });
  }

  function fitSlice(context: ReturnType<typeof travellingFit>) {
    const slice = clientFitSlice(context.brief, context.party);
    return {
      ...slice,
      client_note: context.note ?? slice.client_note,
    };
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

  async function withPdfIfQuoteChanged(changeResult: TripChange, force: boolean) {
    const tripId = options.tripId;
    if (!tripId) return changeResult;
    const detail = latest ?? (await loadDetail());
    const brief = await leadBrief(detail);
    return withQuotePdfPreview(tripId, actor, changeResult, brief, force);
  }

  return {
    searchClients: (input) =>
      searchTeamClients({
        query: input.query,
        limit: input.limit,
        tier: input.tier,
        householdId: input.householdId,
        householdName: input.householdName,
        owner: input.owner,
        actorMemberId: actor.memberId,
        city: input.city,
        company: input.company,
        nationality: input.nationality,
      }),
    listClients: (input) => listTeamClients(input, actor.memberId),
    searchTrips: (input) => searchTeamTrips(input, actor.memberId),
    searchBookings: (input) => searchTeamBookings(input, actor.memberId),
    getBooking: ({ bookingId }) => getTeamBookingBrief(bookingId),
    async getHotel(input) {
      const detail = await loadDetail();
      const statedDestination = input.destination?.trim() ?? "";
      const destination =
        (statedDestination
          ? shopCityFromStay(statedDestination) || statedDestination
          : "") ||
        tripStayCity(detail) ||
        null;
      const stayDates = stayDatesForPlace(detail, destination);
      const checkIn = input.checkIn ?? stayDates?.checkIn;
      const checkOut = input.checkOut ?? stayDates?.checkOut;
      const pack = await leadBrief(detail, input.clientId, { checkIn, checkOut });
      const fit = travellingFit(pack, detail, null, input.travellerIds);
      const brief = fit.brief;
      const party = fit.party;
      const slice = fitSlice(fit);
      const result = await getTeamHotelFacts({
        name: input.name,
        propertyId: input.propertyId,
        entityId: input.entityId,
        destination,
        checkIn,
        checkOut,
        full: true,
      });
      return {
        ...result,
        ...slice,
        hotels: result.hotels.map((hotel) => {
          const client_fit = clientFitForHotel(
            {
              name: hotel.name,
              city: hotel.city,
              area: hotel.area,
              facts: hotel.facts,
              amenities: hotel.amenities,
              dining_notes: hotel.dining_notes,
              wellness_notes: hotel.wellness_notes,
              markets: hotel.markets,
              stay_rules: hotel.stay_rules,
              benefits: hotel.benefits,
              transfers: hotel.transfers,
            },
            brief,
          );
          return {
            ...hotel,
            ...(client_fit ? { client_fit } : {}),
          };
        }),
      };
    },

    async getClient({ clientId, onDate, checkIn, checkOut }) {
      const detail = options.tripId ? await loadDetail() : null;
      const id = clientId ?? detail?.client?.id;
      if (!id) {
        throw new AppError({
          userMessage: mcpMessages.error.clientIdRequired,
          code: "mcp.client_id_required",
          status: 400,
        });
      }
      const brief = await getTeamClientBrief(id, {
        onDate: checkIn ?? onDate ?? planningOnDate(detail),
        checkIn: checkIn ?? onDate ?? planningOnDate(detail),
        checkOut: checkOut ?? detail?.trip.ends_on ?? null,
      });
      if (!detail?.travellers.length) return brief;
      return markClientBriefOnTrip(
        brief,
        detail.travellers.map((row) => row.client_id),
      );
    },

    async findHotels(input) {
      const detail = await loadDetail();
      const namedHotel = Boolean(input.name);
      const statedDestination = input.destination?.trim() ?? "";
      const destination =
        (statedDestination
          ? shopCityFromStay(statedDestination) || statedDestination
          : "") ||
        tripStayCity(detail) ||
        null;
      const stayDates = stayDatesForPlace(detail, destination);
      const pack = await leadBrief(detail, input.clientId, {
        checkIn: input.checkIn ?? stayDates?.checkIn,
        checkOut: input.checkOut ?? stayDates?.checkOut,
      });
      const tripAges = await tripChildAges(detail);
      const fit = travellingFit(
        pack,
        detail,
        {
          adults: input.adults,
          children: input.children,
          ages: input.childAges ?? tripAges,
        },
        input.travellerIds,
      );
      const brief = fit.brief;
      const party = fit.party;
      const prefHints = prefHintsFromClientBrief(brief);
      const slice = fitSlice(fit);
      if (!destination && !namedHotel && tripStayCount(detail) > 1) {
        return {
          hotels: [],
          experiences: [],
          did_you_mean: [],
          also_matched: [],
          from_price_unconfirmed: [],
          note: hotelMessages.note.hotelFindNeedCity,
          ...slice,
        };
      }
      const advisorNamedHotel = Boolean(input.name || input.similarTo || input.priceBandLike);
      const defaultTier =
        !input.tier && !advisorNamedHotel && input.skipOpenGds !== true
          ? hotelTierFromClientTier(brief?.tier.slug)
          : null;
      const ask =
        [input.ask, destination, input.name, input.similarTo, input.priceBandLike]
          .filter(Boolean)
          .join(" ") || undefined;
      const search = {
        ...input,
        destination,
        limit: input.limit ?? 5,
        adults: party.adults,
        children: party.children,
        childAges: input.childAges ?? party.ages,
        rooms: input.rooms ?? tripStayRooms(detail, destination),
        ask: input.ask ?? ask,
        prefHints: input.prefHints ?? (prefHints.length > 0 ? prefHints : undefined),
        checkIn: input.checkIn ?? stayDates?.checkIn ?? null,
        checkOut: input.checkOut ?? stayDates?.checkOut ?? null,
        tier: input.tier ?? defaultTier,
        includeExperiences: false,
      };
      let result = await findHotels(search);
      let tierNote: string | null = null;
      if (defaultTier && result.hotels.length === 0) {
        result = await findHotels({ ...search, tier: input.tier ?? null });
        tierNote = hotelMessages.note.tierFallback(
          defaultTier,
          brief?.display_name ?? "this client",
        );
      }
      const askOnly =
        !brief && result.hotels.some((hotel) => hotel.stay_match != null);
      return {
        ...result,
        ...slice,
        client_note:
          [askOnly ? hotelMessages.note.askShortlist : slice.client_note, tierNote]
            .filter(Boolean)
            .join(" ") || null,
        hotels: result.hotels.map((hotel) => {
          const {
            score: _score,
            guide_rating: _guideRating,
            guide_score_factors: _guideScoreFactors,
            badge: _badge,
            amenities: _amenities,
            dining_notes: _diningNotes,
            wellness_notes: _wellnessNotes,
            best_for: _bestFor,
            not_ideal_for: _notIdealFor,
            ...row
          } = hotel;
          const client_fit = clientFitForHotel(hotel, brief);
          return {
            ...row,
            provenance:
              hotel.source === "rate_layer"
                ? "kb_verified"
                : hotel.source === "atlas"
                  ? "kb_scraped"
                  : "llm_general",
            ...(client_fit ? { client_fit } : {}),
          };
        }),
        experiences: result.experiences.map((item) => ({
          ...item,
          ...clientFitForExperience(item, brief),
        })),
      };
    },

    async getPlaceNotes(input) {
      const detail = await loadDetail();
      const stay = detail?.stays.find((row) => row.check_in) ?? detail?.stay ?? null;
      const pack = await leadBrief(detail, input.clientId, {
        checkIn: input.travelFrom ?? stay?.check_in,
        checkOut: input.travelTo ?? stay?.check_out,
      });
      const fit = travellingFit(
        pack,
        detail,
        { adults: input.adults, children: input.children },
        input.travellerIds,
      );
      const brief = fit.brief;
      const party = fit.party;
      const rank = experienceRankFromClient(brief, party, input.ask ?? "");
      const notes = await getTeamPlaceNotes({
        topic: input.topic as PlaceNoteTopic,
        destination: input.destination,
        hotelName: input.hotelName,
        applyIn: input.applyIn,
        scope: input.scope,
        cityHint: input.cityHint?.trim() || tripCityHint(detail) || undefined,
        travelFrom: input.travelFrom ?? stay?.check_in ?? undefined,
        travelTo: input.travelTo ?? stay?.check_out ?? undefined,
        adults: input.adults ?? party.adults,
        children: input.children ?? party.children,
        full: input.full === true,
        passportCountryCode: brief?.nationality ?? null,
        clientSelected: Boolean(brief),
        ask: input.ask,
        preferFamily: rank.preferFamily,
        preferCouples: rank.preferCouples,
        preferVeg: rank.preferVeg,
        preferMobility: rank.preferMobility,
        prefHints: rank.prefHints.length > 0 ? rank.prefHints : undefined,
      });
      const slice = fitSlice(fit);
      const askOnly = !brief && notes.shortlist_basis === "ask";
      const where = notes.where
        ? {
            ...notes.where,
            neighbourhoods: notes.where.neighbourhoods.map((row) => {
              const client_fit = usefulPlaceFit(
                clientFitForPlace(
                  [row.name, row.why, row.choose_if].filter(Boolean).join(" "),
                  brief,
                  { includeDiet: false },
                ),
              );
              return client_fit ? { ...row, client_fit } : row;
            }),
            cities: notes.where.cities.map((row) => {
              const client_fit = usefulPlaceFit(
                clientFitForPlace(
                  [row.name, row.why, row.choose_if].filter(Boolean).join(" "),
                  brief,
                  { includeDiet: false },
                ),
              );
              return client_fit ? { ...row, client_fit } : row;
            }),
            ...(() => {
              const client_fit = usefulPlaceFit(
                clientFitForPlace(
                  [
                    notes.where.vibe,
                    notes.where.best_for,
                    notes.where.family_note,
                    notes.title,
                  ]
                    .filter(Boolean)
                    .join(" "),
                  brief,
                ),
              );
              return client_fit ? { client_fit } : {};
            })(),
          }
        : null;
      return {
        ...notes,
        where,
        ...slice,
        client_note:
          [askOnly ? placeMessages.note.askShortlist : slice.client_note]
            .filter(Boolean)
            .join(" ") || null,
        experiences: notes.experiences.map((item) => ({
          ...item,
          ...clientFitForExperience(item, brief),
        })),
      };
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

    getRateSnapshot: async () => {
      const tripId = requireTripId(options.tripId);
      const snapshot = await readTeamRateSnapshot(tripId);
      const detail = await loadDetail();
      const pack = await leadBrief(detail);
      const fit = travellingFit(pack, detail);
      const brief = fit.brief;
      const party = fit.party;
      const slice = fitSlice(fit);
      if (!isTeamRateSnapshotDetail(snapshot)) {
        return {
          ...snapshot,
          ...slice,
        };
      }
      const { compare_planning: _comparePlanning, ...snapshotShown } = snapshot;
      return {
        ...snapshotShown,
        ...slice,
        hotel_facts: snapshot.hotel_facts
          .map((facts) => slimMcpHotelFacts(facts))
          .filter((facts): facts is Record<string, unknown> => Boolean(facts)) as TeamRateHotelFacts[],
        rooms_detail: snapshot.rooms_detail.map((room) => ({
          ...shownTeamMcpRate(room as unknown as Record<string, unknown>),
          ...clientFitForRoom(room, brief, party),
        })) as unknown as TeamRateOption[],
        rooms: (() => {
          const fitted = snapshot.rooms.map((group) => ({
            ...group,
            ...clientFitForRoom(
              {
                room_name: group.room_name ?? group.room_type,
                room_label: group.room_label,
                board: group.default_meal,
                view: group.view,
                bed: group.bed,
                room_amenities: group.room_amenities,
              },
              brief,
              party,
            ),
          }));
          const slimmed = slimTeamMcpRateGroups(fitted);
          return (Array.isArray(slimmed) ? slimmed : fitted) as TeamRateRoomGroup[];
        })(),
      };
    },

    searchRates: async (input) => {
      const tripId = options.tripId?.trim() || null;
      const detail = tripId ? await loadDetail() : null;
      const statedDestination = input.destination?.trim() ?? "";
      const destination =
        (statedDestination
          ? shopCityFromStay(statedDestination) || statedDestination
          : "") ||
        tripStayCity(detail) ||
        "";
      if (destination.length < 2) {
        return {
          error:
            tripStayCount(detail) > 1
              ? rateMessages.error.rateSearchNeedStayCity
              : tripId
                ? rateMessages.error.rateSearchNeedTripDestination
                : rateMessages.error.rateSearchNeedDestination,
          missing: [tripStayCount(detail) > 1 ? "stay city" : "destination"],
          code: tripId ? "mcp.trip_rate_search_input" : "mcp.rate_search_input",
        };
      }
      const pack = await leadBrief(detail, input.clientId, {
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
      const shopChildren = (input.children ?? 0) + (input.infants ?? 0);
      const statedAges =
        input.childAges && input.childAges.length > 0
          ? input.childAges
          : (input.roomOccupancies ?? []).flatMap((row) => row.childAges ?? []);
      const tripAges = tripId ? await tripChildAges(detail) : undefined;
      const agesForShop =
        statedAges.length > 0 ? statedAges : (tripAges ?? []);
      const fitPreview = travellingFit(
        pack,
        detail,
        {
          adults: input.adults,
          children: shopChildren,
          ages: agesForShop,
        },
        input.travellerIds,
      );
      const researchAges =
        shopChildren > 0
          ? resolveResearchChildAges({
              children: shopChildren,
              stated: agesForShop,
              brief: fitPreview.brief,
            })
          : { ages: [] as number[], source: "none" as const };
      if (researchAges.source === "missing") {
        return {
          error: mcpMessages.error.childAgesRequired,
          code: "mcp.child_ages_required",
          missing: ["child ages"],
        };
      }
      const childAges = researchAges.ages;
      const result = await searchRatesForHotels(
        {
          tripId,
          destination,
          hotels: input.hotels,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          rooms: input.rooms,
          adults: input.adults,
          children: input.children,
          infants: input.infants,
          childAges,
          marketCodes: tripId ? undefined : marketCodesFromClientBrief(fitPreview.brief),
          roomOccupancies: input.roomOccupancies,
          hotelCodes: input.hotelCodes,
          propertyIds: input.propertyIds,
          currency: input.currency,
          ratePrograms: input.ratePrograms,
          includeNegotiated: input.includeNegotiated,
          compareGds: input.compareGds,
          // Old get_hotel_details returns every room and plan. Host filters.
          compact: false,
          refundableOnly: false,
          includeOptions: true,
        },
        actor,
      );
      if (tripId) latest = null;
      const {
        compare: _compare,
        compare_planning: _comparePlanning,
        show_compare_card: _showCompareCard,
        ...mcpResult
      } = result;
      const packedHotels = mcpResult.hotels ?? [];
      const fit = travellingFit(
        pack,
        detail,
        {
          adults: input.adults,
          children: shopChildren,
          ages: childAges,
        },
        input.travellerIds,
      );
      const brief = fit.brief;
      const party = fit.party;
      const slice = fitSlice(fit);
      if (!tripId && !brief) {
        return slimMcpRateSearchContext({
          ...mcpResult,
          hotels: slimTeamMcpRateSearchHotels(packedHotels),
          ...slice,
          client_context: null,
        });
      }
      const fittedHotels = packedHotels.map((hotel) => {
        if (!("options" in hotel) || !Array.isArray(hotel.options)) return hotel;
        return {
          ...hotel,
          options: hotel.options.map((option) => ({
            ...option,
            ...clientFitForRoom(option, brief, party),
          })),
          rooms: Array.isArray(hotel.rooms)
            ? hotel.rooms.map((group) => ({
                ...group,
                ...clientFitForRoom(
                  {
                    room_name: group.room_name ?? group.room_type,
                    room_label: group.room_label,
                    board: group.default_meal,
                    view: group.view,
                    bed: group.bed,
                    room_amenities: group.room_amenities,
                  },
                  brief,
                  party,
                ),
              }))
            : hotel.rooms,
        };
      });
      return slimMcpRateSearchContext({
        ...mcpResult,
        ...slice,
        ...(researchAges.source === "client_file"
          ? { child_ages_source: "client_file" }
          : {}),
        hotels: slimTeamMcpRateSearchHotels(fittedHotels),
      });
    },

    getShopStatus: async () => {
      const tripId = requireTripId(options.tripId);
      return readRateShopStatus(tripId, actor);
    },

    explainRateRef: async (input) => {
      const tripId = requireTripId(options.tripId);
      const explained = await explainRateRef(tripId, input.rateRef, actor);
      const detail = await loadDetail();
      const pack = await leadBrief(detail);
      const fit = travellingFit(pack, detail);
      const brief = fit.brief;
      const party = fit.party;
      const room = shownTeamMcpRate(explained.room);
      return {
        ...explained,
        room: {
          ...room,
          ...clientFitForRoom(
            {
              room_name:
                typeof room.room_name === "string" ? room.room_name : null,
              board: typeof room.meal === "string" ? room.meal : null,
              view: typeof room.view === "string" ? room.view : null,
              bed: typeof room.bed === "string" ? room.bed : null,
            },
            brief,
            party,
          ),
        },
        ...fitSlice(fit),
      };
    },

    priceCheckRate: async (input) => {
      const result = await recheckChosenRate(
        {
          tripId: options.tripId?.trim() || null,
          lineItemId: input.lineItemId,
          hotel: input.hotel,
          room: input.room,
          rateRef: input.rateRef,
          ratePlanName: input.ratePlanName,
          destination:
            shopCityFromStay(input.destination) || input.destination,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          rooms: input.rooms,
          adults: input.adults,
          children: input.children,
          childAges: input.childAges,
          currency: input.currency,
        },
        actor,
      );
      if ("results" in result) {
        return slimMcpPriceCheckResult({
          ...result,
          results: result.results.map((row) => ({
            ...row,
            rate_source_label: mcpRateSourceLabel(row.rate_source_code),
          })),
        });
      }
      return slimMcpPriceCheckResult({
        ...result,
        rate_source_label: mcpRateSourceLabel(result.rate_source_code),
      });
    },

    setClient: async (input) => setTripClient(change("trip_set_client", input), input),
    setTravellers: async (input) =>
      setTripTravellers(change("trip_set_travellers", input), input),
    setDates: async (input) => setTripDates(change("trip_set_dates", input), input),
    setStays: async (input) => setTripStays(change("trip_set_stays", input), input),
    removeStay: async (input) => removeTripStay(change("trip_remove_stay", input), input),
    shiftDates: async (input) =>
      withPdfIfQuoteChanged(await shiftTrip(change("trip_shift_dates", input), input), false),
    undo: async () => withPdfIfQuoteChanged(await undoTripChange(change("trip_undo", {})), false),

    addQuoteOptions: async (input) =>
      withPdfIfQuoteChanged(
        await addQuoteOptions(change("quote_add_options", input), input),
        true,
      ),
    setQuoteClientPrices: async (input) =>
      withPdfIfQuoteChanged(
        await setQuoteClientPrices(change("quote_set_client_price", input), input),
        true,
      ),
    removeQuoteOption: async (input) =>
      withPdfIfQuoteChanged(
        await removeQuoteOption(change("quote_remove_option", input), input),
        true,
      ),
    setQuoteWording: async (input) =>
      withPdfIfQuoteChanged(
        await setQuoteWording(change("quote_set_wording", input), input),
        true,
      ),
    editQuoteLines: async (input) =>
      withPdfIfQuoteChanged(
        await editQuoteLines(change("quote_edit_lines", input), input),
        true,
      ),
    addQuoteLines: async (input) =>
      withPdfIfQuoteChanged(
        await addQuoteLines(change("quote_add_lines", input), input),
        true,
      ),
    clearQuoteSection: async (input) =>
      withPdfIfQuoteChanged(
        await clearQuoteSection(change("quote_clear_section", input), input),
        true,
      ),
    rewriteQuoteSection: async (input) =>
      withPdfIfQuoteChanged(
        await rewriteQuoteSection(change("quote_rewrite_section", input), input),
        true,
      ),
    listQuoteLines: () =>
      listQuoteLinesForAgent(requireTripId(options.tripId), actor),
    previewQuote: async (input) => {
      const tripId = requireTripId(options.tripId);
      const preview = await previewQuote(tripId, input, actor);
      const detail = await getTripDetail(tripId, actor);
      latest = detail;
      const brief = await leadBrief(detail);
      return {
        ...preview,
        quote_review: await buildTeamQuoteReview(detail, brief),
      };
    },
    usePastedQuote: async (input) =>
      withPdfIfQuoteChanged(
        await usePastedQuote(change("rates_use_pasted_quote", input), input),
        true,
      ),
    sendQuote: async () =>
      withPdfIfQuoteChanged(await sendQuote(change("quote_send", {})), false),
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

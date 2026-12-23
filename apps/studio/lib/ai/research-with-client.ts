import {
  clientFitForExperience,
  clientFitForHotel,
  clientFitForPlace,
  usefulPlaceFit,
  clientFitForRoom,
  clientPlanningContext,
  experienceRankFromClient,
  findHotels,
  getTeamHotelFacts,
  getTeamPlaceNotes,
  hotelTierFromClientTier,
  prefHintsFromClientBrief,
  resolvePlanningClientBrief,
  resolvePlanningParty,
  resolveResearchChildAges,
  resolveTravellingPartyContext,
  searchRatesForHotels,
  type FindHotelsInput,
  type TeamClientBrief,
  type TripTravellerRef,
} from "@pureluxe/domain";
import { placeMessages, type PlaceNoteScope, type PlaceNoteTopic } from "@pureluxe/shared";
type Party = { adults: number; children: number };
type RatesActor = { memberId: string };
type FitOptions = {
  tripLeadClientId?: string | null;
  party?: Party;
  tripTravellers?: TripTravellerRef[] | null;
};

async function resolveBrief(input: {
  tripLeadClientId?: string | null;
  researchClientId?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<TeamClientBrief | null> {
  return resolvePlanningClientBrief({
    tripLeadClientId: input.tripLeadClientId,
    researchClientId: input.researchClientId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    onDate: input.checkIn,
  });
}

function travellingFit(
  brief: TeamClientBrief | null,
  options: FitOptions | undefined,
  stated?: { adults?: number; children?: number; ages?: number[] } | null,
  travellerIds?: string[] | null,
) {
  return resolveTravellingPartyContext({
    brief,
    tripTravellers: options?.tripTravellers ?? null,
    stated,
    travellerIds,
    tripParty: options?.party
      ? { adults: options.party.adults, children: options.party.children }
      : null,
  });
}

/** Studio hotel_find with MCP-style client fit (research or trip lead). */
export async function findHotelsWithClientFit(
  input: FindHotelsInput & { clientId?: string | null; travellerIds?: string[] | null },
  options?: FitOptions,
) {
  const party = options?.party ?? { adults: 2, children: 0 };
  const pack = await resolveBrief({
    tripLeadClientId: options?.tripLeadClientId,
    researchClientId: input.clientId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  const fit = travellingFit(
    pack,
    options,
    {
      adults: input.adults ?? undefined,
      children: input.children ?? undefined,
      ages: input.childAges ?? undefined,
    },
    input.travellerIds,
  );
  const brief = fit.brief;
  const prefHints = prefHintsFromClientBrief(brief);
  const planning = clientPlanningContext(brief);
  const planningParty = resolvePlanningParty({
    stated: {
      adults: input.adults ?? undefined,
      children: input.children ?? undefined,
      ages: input.childAges ?? undefined,
    },
    tripParty: {
      adults: options?.party?.adults,
      children: options?.party?.children,
    },
    brief,
  });
  const adults = planningParty.adults ?? party.adults;
  const children = planningParty.children ?? party.children;
  const ages = resolveResearchChildAges({
    children: children ?? 0,
    stated: planningParty.ages,
    brief,
  });
  const advisorNamedHotel = Boolean(
    input.name || input.similarTo || input.priceBandLike,
  );
  const defaultTier =
    !input.tier && !advisorNamedHotel && input.skipOpenGds !== true
      ? hotelTierFromClientTier(brief?.tier.slug)
      : null;
  const ask =
    [input.ask, input.destination, input.name, input.similarTo, input.priceBandLike]
      .filter(Boolean)
      .join(" ") || undefined;
  const search = {
    ...input,
    adults,
    children,
    childAges: ages.ages.length > 0 ? ages.ages : input.childAges,
    rooms: input.rooms,
    ask: input.ask ?? ask,
    prefHints:
      input.prefHints ?? (prefHints.length > 0 ? prefHints : undefined),
    tier: input.tier ?? defaultTier,
    includeExperiences: input.includeExperiences ?? false,
  };
  let result = await findHotels(search);
  let tierNote: string | null = null;
  if (defaultTier && result.hotels.length === 0) {
    result = await findHotels({ ...search, tier: input.tier ?? null });
    tierNote = `No ${defaultTier} hotels matched ${brief?.display_name ?? "this client"}'s default tier. Showing the destination shortlist.`;
  }
  return {
    ...result,
    client_selected: planning.selected,
    client_name: planning.client_name,
    client_tier: planning.tier,
    client_note:
      [fit.note ?? planning.note, tierNote, result.note].filter(Boolean).join(" ") || null,
    hotels: result.hotels.map((hotel) => {
      const client_fit = clientFitForHotel(hotel, brief);
      return {
        ...hotel,
        ...(client_fit ? { client_fit } : {}),
      };
    }),
    experiences: result.experiences.map((item) => ({
      ...item,
      ...clientFitForExperience(item, brief),
    })),
  };
}

/** Studio place_get_notes with MCP-style client ranking / fit. */
export async function getPlaceNotesWithClientFit(
  input: {
    topic: string;
    cityHint?: string;
    destination?: string;
    hotelName?: string;
    applyIn?: string;
    scope?: PlaceNoteScope;
    earlier?: string;
    travelFrom?: string;
    travelTo?: string;
    adults?: number;
    children?: number;
    full?: boolean;
    clientId?: string | null;
    travellerIds?: string[] | null;
    ask?: string;
  },
  options?: FitOptions,
) {
  const pack = await resolveBrief({
    tripLeadClientId: options?.tripLeadClientId,
    researchClientId: input.clientId,
    checkIn: input.travelFrom,
    checkOut: input.travelTo,
  });
  const fit = travellingFit(
    pack,
    options,
    { adults: input.adults, children: input.children },
    input.travellerIds,
  );
  const brief = fit.brief;
  const party = {
    adults: input.adults ?? fit.party.adults ?? options?.party?.adults,
    children: input.children ?? fit.party.children ?? options?.party?.children,
  };
  const rank = experienceRankFromClient(brief, party, input.ask ?? "");
  const notes = await getTeamPlaceNotes({
    topic: input.topic as PlaceNoteTopic,
    cityHint: input.cityHint,
    destination: input.destination,
    hotelName: input.hotelName,
    applyIn: input.applyIn,
    scope: input.scope,
    travelFrom: input.travelFrom,
    travelTo: input.travelTo,
    adults: party.adults,
    children: party.children,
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
  const planning = clientPlanningContext(brief);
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
              [notes.where.vibe, notes.where.best_for, notes.where.family_note, notes.title]
                .filter(Boolean)
                .join(" "),
              brief,
            ),
          );
          return client_fit ? { client_fit } : {};
        })(),
      }
    : null;
  const askOnly = !brief && notes.shortlist_basis === "ask";
  return {
    ...notes,
    where,
    client_selected: planning.selected,
    client_name: planning.client_name,
    client_note: askOnly ? placeMessages.note.askShortlist : (fit.note ?? planning.note),
    experiences: notes.experiences.map((item) => ({
      ...item,
      ...clientFitForExperience(item, brief),
    })),
  };
}

/** Studio hotel_get with optional client stay-rule fit. */
export async function getHotelWithClientFit(
  input: {
    name?: string;
    propertyId?: string;
    entityId?: string;
    destination?: string;
    checkIn?: string;
    checkOut?: string;
    clientId?: string | null;
    travellerIds?: string[] | null;
  },
  options?: FitOptions,
) {
  const pack = await resolveBrief({
    tripLeadClientId: options?.tripLeadClientId,
    researchClientId: input.clientId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  const fit = travellingFit(pack, options, null, input.travellerIds);
  const brief = fit.brief;
  const planning = clientPlanningContext(brief);
  const result = await getTeamHotelFacts({
    name: input.name,
    propertyId: input.propertyId,
    entityId: input.entityId,
    destination: input.destination,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    full: true,
  });
  return {
    ...result,
    client_selected: planning.selected,
    client_name: planning.client_name,
    client_note: fit.note ?? planning.note,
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
}

/** Studio rates_search with room-fit when a client is resolved. */
export async function searchRatesWithClientFit(
  input: Parameters<typeof searchRatesForHotels>[0] & {
    clientId?: string | null;
    travellerIds?: string[] | null;
  },
  actor: RatesActor,
  options?: FitOptions,
) {
  const result = await searchRatesForHotels(
    {
      tripId: input.tripId,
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
      propertyIds: input.propertyIds,
      currency: input.currency,
      ratePrograms: input.ratePrograms,
      includeNegotiated: input.includeNegotiated,
      compareGds: input.compareGds,
      compact: input.compact,
      refundableOnly: input.refundableOnly,
      includeOptions: input.includeOptions,
    },
    actor,
  );
  const pack = await resolveBrief({
    tripLeadClientId: options?.tripLeadClientId,
    researchClientId: input.clientId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  const fit = travellingFit(
    pack,
    options,
    {
      adults: input.adults,
      children: (input.children ?? 0) + (input.infants ?? 0),
      ages: input.childAges,
    },
    input.travellerIds,
  );
  const brief = fit.brief;
  const planning = clientPlanningContext(brief);
  if (!brief) {
    return {
      ...result,
      client_selected: false,
      client_name: null,
      client_note: fit.note ?? planning.note,
    };
  }
  const hotels = Array.isArray(result.hotels) ? result.hotels : [];
  return {
    ...result,
    client_selected: planning.selected,
    client_name: planning.client_name,
    client_note: fit.note ?? planning.note,
    hotels: hotels.map((hotel) => {
      if (!hotel || typeof hotel !== "object") return hotel;
      const row = hotel as {
        options?: Array<Record<string, unknown>>;
        rooms?: Array<Record<string, unknown>>;
      };
      return {
        ...row,
        options: Array.isArray(row.options)
          ? row.options.map((option) => ({
              ...option,
              ...clientFitForRoom(option, brief, fit.party),
            }))
          : row.options,
        rooms: Array.isArray(row.rooms)
          ? row.rooms.map((group) => ({
              ...group,
              ...clientFitForRoom(
                {
                  room_name:
                    (group.room_name as string | undefined) ??
                    (group.room_type as string | undefined),
                  room_label: group.room_label as string | undefined,
                  board: group.default_meal as string | undefined,
                  view: group.view as string | undefined,
                  bed: group.bed as string | undefined,
                  room_amenities: group.room_amenities as string[] | undefined,
                },
                brief,
                fit.party,
              ),
            }))
          : row.rooms,
      };
    }),
  };
}

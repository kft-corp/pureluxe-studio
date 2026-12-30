import {
  isWaldorfAstoriaMaldives,
  priceCheckSabreRate,
  type NormalizedRateOption,
  type PriceCheckSabreResult,
  type SabrePriceCheckMapped,
} from "@pureluxe/rates";
import { shopCityFromStay } from "@pureluxe/db";
import { AppError, rateMessages } from "@pureluxe/shared";

import {
  hotelNameMatch,
  roomTitleScore,
} from "../rate-helpers/room-match";
import {
  loadStoredRateOption,
  saveSelectedQuoteOption,
} from "../rate-helpers/rate-search-store";
import type { TripDetail } from "../trip/trip-detail";

import { comboOccupancySegmentsFromRaw } from "./combo-occupancy-segments";
import {
  applyConfirmedRate,
  keepRequestedRoomStayTotal,
} from "./confirm-shown-rates";
import { loadPartyPricingContext } from "./party-pricing-context";
import { resolveShopParamsForAdd } from "./recover-quote-add";
import {
  searchRatesForHotels,
  type HotelRateSearchOutcome,
} from "./search-rates-for-hotels";

export type SelectedQuoteShopCache = Map<string, HotelRateSearchOutcome[]>;

export type ResolveSelectedQuoteRateInput = {
  tripId: string;
  detail: TripDetail;
  actor: { memberId: string };
  hotel: string;
  room: string;
  ratePlanName?: string | null;
  destination?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  adults?: number | null;
  children?: number | null;
  rooms?: number | null;
  shopCache?: SelectedQuoteShopCache;
};

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function planNameOf(option: NormalizedRateOption): string {
  const raw = option.raw && typeof option.raw === "object" ? option.raw : {};
  return typeof raw.rate_plan_name === "string" ? raw.rate_plan_name.trim() : "";
}

function planLabels(options: NormalizedRateOption[]): string {
  return options
    .slice(0, 12)
    .map((option) => {
      const room = option.room_name?.trim() || "Room";
      const plan = planNameOf(option);
      return plan ? `${room} · ${plan}` : room;
    })
    .join("; ");
}

export function isGds(option: NormalizedRateOption): boolean {
  return (
    option.rate_source_code === "gds_public" ||
    option.rate_source_code === "gds_negotiated"
  );
}

function rawHotelOutcomes(
  hotels: Awaited<ReturnType<typeof searchRatesForHotels>>["hotels"],
): HotelRateSearchOutcome[] {
  return hotels.filter((hotel): hotel is HotelRateSearchOutcome => {
    if (!hotel || typeof hotel !== "object" || !("options" in hotel)) return false;
    const first = Array.isArray(hotel.options) ? hotel.options[0] : null;
    if (!first) return Array.isArray(hotel.options);
    return "cost_internal" in first && !("stay_total" in first);
  });
}

function matchHotelOutcome(
  hotels: HotelRateSearchOutcome[],
  hotel: string,
): HotelRateSearchOutcome | null {
  const hits = hotels.filter((row) => hotelNameMatch(row.hotel, hotel));
  if (hits.length > 1) {
    throw new AppError({
      userMessage: rateMessages.error.severalHotelsMatch(
        hotel,
        hits.map((row) => row.hotel),
      ),
      code: "rates.several_matches",
      status: 409,
    });
  }
  return hits[0] ?? null;
}

function matchSelectedOption(
  hotel: string,
  options: NormalizedRateOption[],
  room: string,
  ratePlanName?: string | null,
): NormalizedRateOption {
  const roomHits = options.filter((option) => {
    const title = option.room_name?.trim() || "";
    return roomTitleScore(title, room) > 0 || norm(title) === norm(room);
  });
  const wantPlan = ratePlanName?.trim() ? norm(ratePlanName) : "";
  if (!wantPlan) {
    if (roomHits.length === 1) return roomHits[0]!;
    if (roomHits.length === 0) {
      throw new AppError({
        userMessage: rateMessages.error.quotePlanMissing(hotel, room, planLabels(options)),
        code: "trips.quote_plan_missing",
        status: 409,
      });
    }
    throw new AppError({
      userMessage: rateMessages.error.quotePlanRequired(hotel, room, planLabels(roomHits)),
      code: "trips.quote_plan_required",
      status: 409,
    });
  }

  const exact = roomHits.filter((option) => norm(planNameOf(option)) === wantPlan);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) {
    throw new AppError({
      userMessage: rateMessages.error.quotePlanRequired(hotel, room, planLabels(exact)),
      code: "trips.quote_plan_required",
      status: 409,
    });
  }
  const close = roomHits.filter((option) => {
    const plan = norm(planNameOf(option));
    return Boolean(plan) && (plan.includes(wantPlan) || wantPlan.includes(plan));
  });
  if (close.length === 1) return close[0]!;
  throw new AppError({
    userMessage: rateMessages.error.quotePlanMissing(
      hotel,
      room,
      roomHits.length > 0 ? planLabels(roomHits) : planLabels(options),
    ),
    code: "trips.quote_plan_missing",
    status: 409,
  });
}

/** Rate gone asks for a new search. A timeout or Sabre fault says that instead. */
function priceCheckFailed(
  result: Extract<PriceCheckSabreResult, { message: string }>,
): AppError {
  const gone = result.requiresReshop || result.reason === "rate_gone";
  return new AppError({
    userMessage: gone ? rateMessages.error.sabrePriceCheckRateGone : result.message,
    code: gone ? "rates.price_check_plan_missing" : "rates.price_check_failed",
    status: 409,
  });
}

/**
 * Price-check one chosen live rate before it goes on a quote.
 * byKey: the rate came from a saved rate_ref, so its Sabre key already says which
 * plan it is. Plan names are not compared, because Sabre words them differently
 * between search and price check.
 */
export async function confirmSelectedGdsRate(
  option: NormalizedRateOption,
  rooms: number,
  { byKey = false }: { byKey?: boolean } = {},
): Promise<NormalizedRateOption> {
  const combo = comboOccupancySegmentsFromRaw(option.raw);
  if (combo) {
    let total = 0;
    let firstCheck: SabrePriceCheckMapped | null = null;
    for (const segment of combo) {
      const rateKey = segment.rate_key?.trim() || "";
      if (!rateKey) {
        throw new AppError({
          userMessage: rateMessages.error.sabrePriceCheckRateGone,
          code: "rates.price_check_plan_missing",
          status: 409,
        });
      }
      const result = await priceCheckSabreRate({
        rateKey,
        currency: option.currency,
        checkIn: option.check_in,
      });
      if (result.status !== "ok") throw priceCheckFailed(result);
      if (result.check.costInternal == null) {
        throw new AppError({
          userMessage: rateMessages.error.sabrePriceCheckRateGone,
          code: "rates.price_check_plan_missing",
          status: 409,
        });
      }
      total += result.check.costInternal;
      firstCheck = firstCheck ?? result.check;
    }
    if (!firstCheck) {
      throw new AppError({
        userMessage: rateMessages.error.priceCheckGdsFirst,
        code: "trips.price_check_required",
        status: 409,
      });
    }
    const confirmed = applyConfirmedRate(
      { ...option, cost_internal: total },
      firstCheck,
      false,
      byKey,
    );
    if (!confirmed || confirmed.raw?.price_checked !== true) {
      throw new AppError({
        userMessage: rateMessages.error.priceCheckGdsFirst,
        code: "trips.price_check_required",
        status: 409,
      });
    }
    return {
      ...confirmed,
      cost_internal: total,
      raw: {
        ...confirmed.raw,
        price_checked: true,
        price_checked_at: new Date().toISOString(),
      },
    };
  }

  const rateKey =
    typeof option.raw?.rate_key === "string" ? option.raw.rate_key.trim() : "";
  if (!rateKey) {
    throw new AppError({
      userMessage: rateMessages.error.sabrePriceCheckRateGone,
      code: "rates.price_check_plan_missing",
      status: 409,
    });
  }
  const result = await priceCheckSabreRate({
    rateKey,
    currency: option.currency,
    checkIn: option.check_in,
  });
  if (result.status !== "ok") throw priceCheckFailed(result);
  const confirmed = applyConfirmedRate(option, result.check, false, byKey);
  if (!confirmed || confirmed.raw?.price_checked !== true) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckGdsFirst,
      code: "trips.price_check_required",
      status: 409,
    });
  }
  const kept = keepRequestedRoomStayTotal(option, confirmed, rooms);
  return {
    ...kept,
    raw: { ...(kept.raw ?? {}), price_checked_at: new Date().toISOString() },
  };
}

async function shopHotelOutcomes(input: {
  tripId: string;
  actor: { memberId: string };
  hotel: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  childAges: number[];
  compareGds: boolean;
  cache?: SelectedQuoteShopCache;
}): Promise<HotelRateSearchOutcome[]> {
  const cacheKey = [
    input.hotel.trim().toLowerCase(),
    input.checkIn,
    input.checkOut,
    input.compareGds ? "compare" : "source",
  ].join("|");
  const cached = input.cache?.get(cacheKey);
  if (cached) return cached;

  const result = await searchRatesForHotels(
    {
      tripId: input.tripId,
      destination: input.destination,
      hotels: [input.hotel],
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      adults: input.adults,
      children: input.children,
      rooms: input.rooms,
      childAges: input.childAges,
      compareGds: input.compareGds,
      compact: false,
      refundableOnly: false,
      forceFresh: true,
      silent: true,
      skipNearbyProbe: true,
      skipStore: true,
    },
    input.actor,
  );
  const outcomes = rawHotelOutcomes(result.hotels);
  input.cache?.set(cacheKey, outcomes);
  return outcomes;
}

/**
 * Re-shop one named room for quote_add. Saves only that selected client-option
 * row. Search JSON is not stored.
 */
export async function resolveSelectedQuoteRate(
  input: ResolveSelectedQuoteRateInput,
): Promise<{
  option: NormalizedRateOption;
  resultId: string;
  legId: string | null;
  destinationText: string | null;
}> {
  const hotel = input.hotel.trim();
  const room = input.room.trim();
  if (!hotel || !room) {
    throw new AppError({
      userMessage: rateMessages.error.shopAddNotFound,
      code: "trips.quote_add_not_found",
      status: 409,
    });
  }

  const params = await resolveShopParamsForAdd(
    input.tripId,
    input.detail,
    [hotel],
    {
      destination: input.destination,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    },
  );
  const checkIn = input.checkIn?.trim() || params?.checkIn || "";
  const checkOut = input.checkOut?.trim() || params?.checkOut || "";
  if ((!checkIn || !checkOut) && input.detail.stays.length > 1) {
    throw new AppError({
      userMessage: rateMessages.error.quoteStayAmbiguous(hotel),
      code: "trips.quote_stay_ambiguous",
      status: 409,
    });
  }
  if (!checkIn || !checkOut) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckNeedStay,
      code: "rates.price_check_need_stay",
      status: 400,
    });
  }
  const adults =
    input.adults != null && input.adults > 0
      ? input.adults
      : params?.adults && params.adults > 0
        ? params.adults
        : 2;
  const children =
    input.children != null && input.children >= 0
      ? input.children
      : params?.children != null && params.children >= 0
        ? params.children
        : 0;
  const rooms =
    input.rooms != null && input.rooms > 0
      ? input.rooms
      : params?.rooms && params.rooms > 0
        ? params.rooms
        : 1;
  const destination =
    shopCityFromStay(input.destination) ||
    input.destination?.trim() ||
    params?.destination ||
    hotel;
  const party = await loadPartyPricingContext({
    tripId: input.tripId,
    checkIn,
  });

  const shopOnce = (compareGds: boolean) =>
    shopHotelOutcomes({
      tripId: input.tripId,
      actor: input.actor,
      hotel,
      destination,
      checkIn,
      checkOut,
      adults,
      children,
      rooms,
      childAges: party.child_ages,
      compareGds,
      cache: input.shopCache,
    });

  let outcomes = await shopOnce(false);
  let hotelOutcome = matchHotelOutcome(outcomes, hotel);
  let matched: NormalizedRateOption | null = null;
  try {
    matched = hotelOutcome
      ? matchSelectedOption(
          hotel,
          hotelOutcome.options,
          room,
          input.ratePlanName,
        )
      : null;
  } catch (cause) {
    if (
      !(cause instanceof AppError) ||
      cause.code !== "trips.quote_plan_missing" ||
      isWaldorfAstoriaMaldives(hotel)
    ) {
      throw cause;
    }
  }

  if (!matched && !isWaldorfAstoriaMaldives(hotel)) {
    outcomes = await shopOnce(true);
    hotelOutcome = matchHotelOutcome(outcomes, hotel);
    if (!hotelOutcome) {
      throw new AppError({
        userMessage: rateMessages.error.noRatesFound,
        code: "trips.quote_plan_missing",
        status: 409,
      });
    }
    matched = matchSelectedOption(
      hotel,
      hotelOutcome.options,
      room,
      input.ratePlanName,
    );
  }

  if (!matched || !hotelOutcome) {
    throw new AppError({
      userMessage:
        hotelOutcome?.note?.trim() ||
        rateMessages.error.quotePlanMissing(hotel, room, null),
      code: "trips.quote_plan_missing",
      status: 409,
    });
  }

  const confirmed = isGds(matched)
    ? await confirmSelectedGdsRate(matched, rooms)
    : {
        ...matched,
        raw: {
          ...(matched.raw ?? {}),
          price_checked_at: new Date().toISOString(),
        },
      };

  const saved = await saveSelectedQuoteOption({
    tripId: input.tripId,
    memberId: input.actor.memberId,
    destination,
    checkIn,
    checkOut,
    adults,
    children,
    rooms,
    hotel: hotelOutcome,
    option: confirmed,
    childAges: party.child_ages,
  });
  const resultId = saved.resultId.trim();
  if (!resultId) {
    throw new AppError({
      userMessage: rateMessages.error.searchFailed,
      code: "rates.search_save_failed",
      status: 500,
    });
  }
  const stored = await loadStoredRateOption(resultId);
  if (!stored) {
    throw new AppError({
      userMessage: rateMessages.error.searchFailed,
      code: "rates.search_save_failed",
      status: 500,
    });
  }
  return {
    option: stored.option,
    resultId,
    legId: stored.legId,
    destinationText: stored.destinationText,
  };
}

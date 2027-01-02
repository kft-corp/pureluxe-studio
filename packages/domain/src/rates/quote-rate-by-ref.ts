import type { RatePriceCheck } from "@pureluxe/db";
import {
  liveRatesOff,
  normalizeRate,
  occupancyRoomStayFromRaw,
  type OccupancyRoomStay,
  type NormalizedRateOption,
  type RawRateInput,
} from "@pureluxe/rates";
import { AppError, isRateShopOpenForDraft, rateMessages } from "@pureluxe/shared";

import {
  loadStoredRateOption,
  saveSelectedQuoteOption,
} from "../rate-helpers/rate-search-store";
import type { TripDetail } from "../trip/trip-detail";

import { confirmSelectedGdsRate, isGds } from "./save-selected-quote-rate";

type Stay = TripDetail["stays"][number];

/** Nested supplier raw on a saved rate, or the object itself. */
export function rateOptionRaw(
  rateOption: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!rateOption || typeof rateOption !== "object") return {};
  const raw = rateOption.raw;
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : rateOption;
}

export function occupancyStayOfRateOption(
  rateOption: Record<string, unknown> | null | undefined,
): OccupancyRoomStay | null {
  return occupancyRoomStayFromRaw(rateOptionRaw(rateOption));
}

/** The rate exactly as rates_search saved it. Null on tickets saved before migration 060. */
function savedOption(ticket: RatePriceCheck): NormalizedRateOption | null {
  const saved = ticket.rate_option;
  if (!saved || typeof saved.rate_source_code !== "string") return null;
  return normalizeRate(saved as RawRateInput, {
    check_in: ticket.check_in,
    check_out: ticket.check_out,
    currency: ticket.currency,
  });
}

/**
 * The stay this rate was searched for: the named stay, else the only stay with
 * these dates. Fails when the dates or guests no longer match, so a room is never
 * quoted at a price for a different stay.
 */
export function stayForTicket(
  ticket: Pick<
    RatePriceCheck,
    "hotel_name" | "check_in" | "check_out" | "rooms" | "adults" | "children"
  > & { rate_option?: Record<string, unknown> | null },
  stays: Stay[],
  named: Stay | null,
): Stay | null {
  if (stays.length === 0) return null;
  const sameDates = (stay: Stay) =>
    (!stay.check_in || stay.check_in === ticket.check_in) &&
    (!stay.check_out || stay.check_out === ticket.check_out);
  const hits = (named ? [named] : stays).filter(sameDates);
  if (hits.length > 1) {
    throw new AppError({
      userMessage: rateMessages.error.quoteStayAmbiguous(ticket.hotel_name),
      code: "trips.quote_stay_ambiguous",
      status: 409,
    });
  }
  const stay = hits[0];
  if (!stay) {
    throw new AppError({
      userMessage: rateMessages.error.quoteRateOtherDates(
        ticket.hotel_name,
        ticket.check_in,
        ticket.check_out,
      ),
      code: "trips.quote_stay_mismatch",
      status: 409,
    });
  }
  const differs = (saved: number | null | undefined, searched: number) =>
    saved != null && saved !== searched;
  const occupancy = occupancyStayOfRateOption(ticket.rate_option);
  const party = occupancy
    ? { rooms: occupancy.stayRooms, adults: occupancy.stayAdults, children: occupancy.stayChildren }
    : { rooms: ticket.rooms, adults: ticket.adults, children: ticket.children };
  if (
    differs(stay.rooms, party.rooms) ||
    differs(stay.adults, party.adults) ||
    differs(stay.children, party.children)
  ) {
    throw new AppError({
      userMessage: rateMessages.error.quoteRateOtherParty(ticket.hotel_name, party),
      code: "trips.quote_party_mismatch",
      status: 409,
    });
  }
  return stay;
}

/**
 * Add-to-quote from one saved rates_search row. The rate_ref alone decides the
 * hotel, room, and plan: there is no second search and no name matching. A live
 * rate is price-checked on its own key, and fails when the supplier withdrew it.
 */
export async function resolveQuoteRateByRef(input: {
  ticket: RatePriceCheck;
  tripId: string;
  actor: { memberId: string };
  stays: Stay[];
  namedStay: Stay | null;
}): Promise<{
  rateOption: NormalizedRateOption;
  resultId: string;
  legId: string | null;
  destinationText: string | null;
  /** Stay total when the advisor searched, live rates only, to say so when the price moved. */
  searchedCost?: number;
}> {
  const { ticket, tripId, actor } = input;
  if (
    (ticket.requested_by_id && ticket.requested_by_id !== actor.memberId) ||
    (ticket.trip_id && ticket.trip_id !== tripId)
  ) {
    throw new AppError({
      userMessage: rateMessages.error.unknownRateRef,
      code: "trips.unknown_rate_ref",
      status: 409,
    });
  }
  if (!ticket.trip_id) {
    throw new AppError({
      userMessage: rateMessages.error.researchRateRef,
      code: "trips.research_rate_ref",
      status: 409,
    });
  }
  // Age only: a later search on the same stay does not close an earlier one.
  const saved = savedOption(ticket);
  if (!saved || !isRateShopOpenForDraft(ticket.created_at)) {
    throw new AppError({
      userMessage: rateMessages.error.shopExpired,
      code: "trips.shop_expired",
      status: 409,
    });
  }
  const live = isGds(saved);
  if (live && (await liveRatesOff({ propertyId: saved.property_id, name: ticket.hotel_name }))) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckLiveRatesOff,
      code: "rates.price_check_plan_missing",
      status: 409,
    });
  }

  const stay = stayForTicket(
    { ...ticket, rate_option: ticket.rate_option },
    input.stays,
    input.namedStay,
  );
  const option: NormalizedRateOption = {
    ...saved,
    raw: {
      ...saved.raw,
      source_rate_ref: ticket.id,
      // As searched. The price check may reword the shown room and meal.
      source_room_name: saved.room_name,
      source_board: saved.board,
    },
  };
  const confirmed = live
    ? await confirmSelectedGdsRate(option, ticket.rooms, { byKey: true })
    : { ...option, raw: { ...option.raw, price_checked_at: new Date().toISOString() } };

  const stored = await saveSelectedQuoteOption({
    tripId,
    memberId: actor.memberId,
    destination: ticket.destination_text ?? ticket.hotel_name,
    checkIn: ticket.check_in,
    checkOut: ticket.check_out,
    adults: ticket.adults,
    children: ticket.children,
    rooms: ticket.rooms,
    hotel: {
      hotel: ticket.hotel_name,
      status: "ok",
      property_id: saved.property_id,
      options: [],
      result_ids: [],
      min_markup_percent: null,
      note: null,
      alternatives: [],
    },
    option: confirmed,
    childAges: ticket.child_ages,
  });
  const row = await loadStoredRateOption(stored.resultId);
  if (!row) {
    throw new AppError({
      userMessage: rateMessages.error.searchFailed,
      code: "rates.search_save_failed",
      status: 500,
    });
  }
  return {
    rateOption: row.option,
    resultId: stored.resultId,
    legId: stay?.leg_id ?? row.legId,
    destinationText: row.destinationText,
    ...(live ? { searchedCost: saved.cost_internal } : {}),
  };
}

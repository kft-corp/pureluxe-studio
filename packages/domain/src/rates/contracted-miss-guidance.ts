import {
  inspectContractedStayMiss,
  liveRatesOff,
  suggestContractedStayAlternatives,
  type SearchRatesRequest,
} from "@pureluxe/rates";
import { rateMessages } from "@pureluxe/shared";

import type {
  ContractMissGuidance,
  HotelRateSearchOutcome,
} from "./search-rates-for-hotels";

function joinNotes(
  ...parts: Array<string | null | undefined>
): string | null {
  const text = parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(" ");
  return text || null;
}

function missNote(input: {
  kind: "dates" | "nights";
  stayNights: number;
  minNights: number;
  liveRates: boolean;
}): string {
  if (input.kind === "dates") {
    return input.liveRates
      ? rateMessages.warn.contractedDatesMissLive
      : rateMessages.warn.contractedDatesMissNoLive;
  }
  return input.liveRates
    ? rateMessages.warn.contractedNightsMissLive(
        input.stayNights,
        input.minNights,
      )
    : rateMessages.warn.contractedNightsMissNoLive(
        input.stayNights,
        input.minNights,
      );
}

function contractMissKeys(input: {
  kind: "dates" | "nights";
  stayNights: number;
  minNights: number;
  liveRates: ContractMissGuidance["live_rates"];
}): ContractMissGuidance {
  return {
    kind: input.kind,
    stay_nights: input.stayNights,
    ...(input.kind === "nights" ? { min_nights: input.minNights } : {}),
    live_rates: input.liveRates,
    nearby_source: "contract",
  };
}

/**
 * After a contracted dates/nights miss, attach priced contract windows
 * and structured miss keys. Live fallback rows stay on the asked stay.
 */
export async function withContractedMissGuidance(
  outcome: HotelRateSearchOutcome,
  input: {
    tripId?: string | null;
    destination: string;
    checkIn: string;
    checkOut: string;
    rooms: number;
    adults: number;
    children: number;
    infants?: number;
    childAges: number[];
    roomOccupanciesPayload: Array<{
      adults: number;
      children?: number;
      child_ages?: number[];
    }>;
    marketCodes: string[];
    skipNearbyProbe?: boolean;
  },
): Promise<HotelRateSearchOutcome> {
  if (input.skipNearbyProbe) return outcome;
  const propertyId = outcome.property_id?.trim();
  if (!propertyId) return outcome;
  if (
    outcome.options.some(
      (option) => option.rate_source_code === "offline_contracted",
    )
  ) {
    return outcome;
  }
  if (outcome.status === "timeout" || outcome.status === "offline") {
    return outcome;
  }

  const miss = await inspectContractedStayMiss({
    propertyId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
  });
  if (!miss) return outcome;

  const request: SearchRatesRequest = {
    ...(input.tripId ? { trip_id: input.tripId } : {}),
    destination_text: input.destination,
    property_id: propertyId,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: input.adults,
    children: input.children,
    infants: input.infants ?? 0,
    rooms: input.rooms,
    child_ages: input.childAges,
    ...(input.roomOccupanciesPayload.length > 0
      ? { room_occupancies: input.roomOccupanciesPayload }
      : {}),
    client_market_codes: input.marketCodes,
    channel: "studio",
  };

  const nearby = await suggestContractedStayAlternatives({ request, miss });
  const contractOnly = await liveRatesOff({ propertyId });
  const liveShown =
    !contractOnly && outcome.status === "ok" && outcome.options.length > 0;
  const liveRates: ContractMissGuidance["live_rates"] = contractOnly
    ? "skipped"
    : liveShown
      ? "shown"
      : "none";
  const existingNote = liveShown ? outcome.note : null;
  const liveRatesOffNote =
    contractOnly &&
    !(existingNote ?? "").includes(rateMessages.warn.liveRatesOff)
      ? rateMessages.warn.liveRatesOff
      : null;
  const note = joinNotes(
    missNote({
      kind: miss.kind,
      stayNights: miss.stay_nights,
      minNights: miss.min_nights,
      liveRates: liveShown,
    }),
    existingNote,
    liveRatesOffNote,
  );
  const contract_miss = contractMissKeys({
    kind: miss.kind,
    stayNights: miss.stay_nights,
    minNights: miss.min_nights,
    liveRates,
  });
  const nearby_dates = nearby.length > 0 ? nearby : outcome.nearby_dates;

  if (liveShown) {
    return {
      ...outcome,
      note,
      contract_miss,
      nearby_dates,
    };
  }

  return {
    ...outcome,
    status: "no_rates",
    note,
    contract_miss,
    nearby_dates,
    empty_reason:
      outcome.empty_reason === "timeout" ||
      outcome.empty_reason === "auth" ||
      outcome.empty_reason === "unavailable"
        ? outcome.empty_reason
        : "contract_season",
  };
}

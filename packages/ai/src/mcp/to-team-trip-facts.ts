import {
  savedCancelFacts,
  shopCityFromStay,
  type ChildAgeFact,
  type TripDetail,
  type TripPlanningStatus,
  type TripRateSnapshot,
} from "@pureluxe/domain";
import type { OpenRateOffer } from "@pureluxe/domain/brain";

import { advisorCancelText, mcpMessages, mcpRateSourceLabel } from "@pureluxe/shared";

import { resolveNextStep, resolveTripStage } from "../context";
import type { TripFacts } from "../types";

function toRateFact(rate: TripRateSnapshot) {
  return {
    id: rate.id,
    title: rate.title,
    subtitle: rate.subtitle,
    cost_internal: rate.cost_internal,
    currency: rate.currency,
    rate_source_code: rate.rate_source_code,
    rate_source_label: mcpRateSourceLabel(rate.rate_source_code),
    selected: rate.selected,
    sell_amount: rate.sell_amount,
    inclusions: rate.inclusions,
    cancellation_policy: advisorCancelText(savedCancelFacts(rate)),
    payment_policy: rate.payment_policy,
    rate_ref: rate.rate_search_result_id,
    option_rank: rate.option_rank,
  };
}

function stayFact(
  stay: TripDetail["stays"][number],
  rates: TripDetail["rates"],
) {
  const optionsPriced = rates.candidates.some(
    (rate) => rate.leg_id === stay.leg_id && rate.sell_amount != null,
  );
  return {
    leg_id: stay.leg_id,
    city: stay.city,
    shop_city: shopCityFromStay(stay.city) || stay.city,
    check_in: stay.check_in,
    check_out: stay.check_out,
    property_name: stay.property_name,
    rate_selected: rates.candidates.some(
      (rate) => rate.selected && rate.leg_id === stay.leg_id,
    ),
    options_priced: optionsPriced,
    pricing_status: optionsPriced ? ("priced" as const) : ("pending" as const),
    adults: stay.adults,
    children: stay.children,
    rooms: stay.rooms,
  };
}

function stayHasPricedRooms(
  stay: TripDetail["stays"][number],
  detail: TripDetail,
): boolean {
  return detail.rates.candidates.some(
    (rate) => rate.leg_id === stay.leg_id && rate.sell_amount != null,
  );
}

function teamNextStep(
  facts: TripFacts,
  detail: TripDetail,
  planningStatus?: TripPlanningStatus,
): string {
  if (planningStatus?.pdf.stale) return mcpMessages.nextStep.stalePdf;
  const shops = planningStatus?.shops ?? [];
  const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const unfinished = stays.filter((stay) => !stayHasPricedRooms(stay, detail));
  if (unfinished.length > 0 && shops.some((shop) => shop.status === "stale")) {
    return mcpMessages.nextStep.reshopStale;
  }

  const quoteReady =
    facts.quote.document_status === "ready" && facts.quote.has_file === true;
  const quoteOpen =
    facts.status !== "quote_sent" &&
    facts.status !== "waiting_on_client" &&
    facts.status !== "booking" &&
    facts.status !== "confirmed" &&
    facts.status !== "completed";

  if (quoteReady && quoteOpen && unfinished.length === 0) {
    return mcpMessages.quoteReview.reviewPdf;
  }
  return resolveNextStep(facts);
}

/** Map trip aggregate to lean facts for team doors. Passport numbers stay out. */
export function toTeamTripFacts(
  detail: TripDetail,
  readiness?: string[],
  childAges?: Record<string, ChildAgeFact>,
  openRateOffers?: OpenRateOffer[],
  planningStatus?: TripPlanningStatus,
): TripFacts {
  const selected = detail.rates.selected;
  const stays = (detail.stays.length > 0
    ? detail.stays
    : detail.stay
      ? [detail.stay]
      : []
  ).map((stay, index) => ({
    ...stayFact(stay, detail.rates),
    stay_index: index + 1,
  }));
  const open =
    stays.find((stay) => !stay.property_name || !stay.rate_selected) ??
    stays[0] ??
    null;

  const facts: TripFacts = {
    trip_id: detail.trip.id,
    version: detail.trip.version,
    title: detail.trip.title,
    status: detail.trip.status,
    pricing_locked: detail.pricing_locked,
    assumptions: Object.entries(detail.trip.assumptions ?? {})
      .filter(([, assumed]) => assumed)
      .map(([key]) => key),
    client: detail.client
      ? {
          id: detail.client.id,
          display_name: detail.client.display_name,
          email: detail.client.email,
          phone: detail.client.phone,
          whatsapp: detail.client.whatsapp,
        }
      : null,
    travellers_confirmed: Boolean(detail.trip.travellers_confirmed_at),
    travellers: detail.travellers.map((person) => {
      const ages = childAges?.[person.client_id];
      return {
        client_id: person.client_id,
        display_name: person.display_name,
        role: person.role,
        party_role: person.party_role,
        date_of_birth: person.date_of_birth,
        ...(ages?.age_on_arrival != null ? { age_on_arrival: ages.age_on_arrival } : {}),
        ...(ages?.dob_missing ? { dob_missing: true } : {}),
      };
    }),
    family_suggestions: detail.family_suggestions.map((person) => ({
      client_id: person.client_id,
      display_name: person.display_name,
      party_role: person.party_role,
      family_role: person.family_role,
    })),
    starts_on: detail.trip.starts_on,
    ends_on: detail.trip.ends_on,
    legs_confirmed: Boolean(detail.trip.legs_confirmed_at),
    stay: open
      ? {
          city: open.city,
          shop_city: open.shop_city,
          check_in: open.check_in,
          check_out: open.check_out,
          property_name: open.property_name,
          adults: open.adults,
          children: open.children,
          rooms: open.rooms,
          leg_id: open.leg_id,
        }
      : null,
    stays,
    rates: {
      selected: selected ? toRateFact(selected) : null,
      candidates: detail.rates.candidates.map(toRateFact),
    },
    ...(openRateOffers && openRateOffers.length > 0
      ? {
          open_rate_offers: openRateOffers.map((row) => ({
            hotel: row.hotel,
            room: row.room,
            rate_ref: row.rate_ref,
            cancellation: row.cancellation,
            cost_internal: row.cost_internal,
            currency: row.currency,
            leg_id: row.leg_id,
            check_in: row.check_in,
            check_out: row.check_out,
          })),
        }
      : {}),
    quote: {
      title: detail.options_quote.title,
      notes: detail.options_quote.notes,
      sell_total: detail.quote.sell_total,
      sell_currency: detail.quote.sell_currency,
      document_status: detail.options_quote.document?.status ?? null,
      has_file: detail.options_quote.document?.has_file ?? false,
      line_edit_count: Object.keys(detail.options_quote.line_edits ?? {}).length,
    },
    readiness,
  };

  return {
    ...facts,
    stage: resolveTripStage(facts),
    next_step: teamNextStep(facts, detail, planningStatus),
  };
}

import type { OpenRateOffer, TripFacts } from "@pureluxe/ai";

import { buildQuoteBreakup } from "@/components/trip-builder/quote-price";
import { resolveNextStep, resolveTripStage, tripStays } from "@/components/trip-builder/stages";
import {
  shopCityFromStay,
  type ChildAgeFact,
  type TripDetail,
  type TripRateSnapshot,
} from "@pureluxe/domain";

function toRateFact(rate: TripRateSnapshot) {
  return {
    id: rate.id,
    title: rate.title,
    subtitle: rate.subtitle,
    cost_internal: rate.cost_internal,
    currency: rate.currency,
    rate_source_code: rate.rate_source_code,
    selected: rate.selected,
    sell_amount: rate.sell_amount,
    inclusions: rate.inclusions,
    cancellation_policy: rate.cancellation_policy,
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

/** Map Studio trip aggregate → lean AI trip facts. */
export function toTripFacts(
  detail: TripDetail,
  readiness?: string[],
  childAges?: Record<string, ChildAgeFact>,
  openRateOffers?: OpenRateOffer[],
): TripFacts {
  const selected = detail.rates.selected;
  const price = buildQuoteBreakup({
    stays: tripStays(detail),
    rates: detail.rates.candidates,
    sellTotal: detail.quote.sell_total,
    sellCurrency: detail.quote.sell_currency,
  });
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

  return {
    trip_id: detail.trip.id,
    version: detail.trip.version,
    title: detail.trip.title,
    status: detail.trip.status,
    pricing_locked: detail.pricing_locked,
    assumptions: Object.entries(detail.trip.assumptions ?? {})
      .filter(([, assumed]) => assumed)
      .map(([key]) => key),
    stage: resolveTripStage(detail),
    next_step: resolveNextStep(detail),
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
    price: {
      hotel_net: price.hotelNet,
      tax: price.tax,
      margin: price.margin,
      margin_percent: price.marginPercent,
      markup_percent: price.markupPercent,
      client_price: price.clientPrice,
      note: price.pricedLabel ?? price.note,
    },
    readiness,
  };
}

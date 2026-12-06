import type { TripDetail, TripRateSnapshot } from "@pureluxe/domain";

function toRateRow(rate: TripRateSnapshot) {
  const { extracted_raw: _extractedRaw, ...rest } = rate;
  return rest;
}

/** Commercial trip payload for MCP. Passport DOB and supplier raw stay out. */
export function toTeamMcpTripDetail(detail: TripDetail) {
  return {
    trip: {
      id: detail.trip.id,
      title: detail.trip.title,
      status: detail.trip.status,
      starts_on: detail.trip.starts_on,
      ends_on: detail.trip.ends_on,
      version: detail.trip.version,
      travellers_confirmed: Boolean(detail.trip.travellers_confirmed_at),
      legs_confirmed: Boolean(detail.trip.legs_confirmed_at),
      sell_total: detail.trip.sell_total,
      sell_currency: detail.trip.sell_currency,
      cost_total_internal: detail.trip.cost_total_internal,
      margin_internal: detail.trip.margin_internal,
      payment_status: detail.trip.payment_status,
      pricing_locked: detail.pricing_locked,
    },
    client: detail.client,
    travellers: detail.travellers.map((person) => ({
      client_id: person.client_id,
      display_name: person.display_name,
      role: person.role,
      party_role: person.party_role,
      stated_age: person.stated_age,
      family_role: person.family_role,
    })),
    family_suggestions: detail.family_suggestions,
    stay: detail.stay,
    stays: detail.stays,
    rates: {
      selected: detail.rates.selected ? toRateRow(detail.rates.selected) : null,
      candidates: detail.rates.candidates.map(toRateRow),
    },
    quote: {
      title: detail.quote.title,
      intro: detail.quote.intro,
      notes: detail.quote.notes,
      highlights: detail.quote.highlights,
      sell_total: detail.quote.sell_total,
      sell_currency: detail.quote.sell_currency,
      document: detail.quote.document,
    },
    options_quote: {
      title: detail.options_quote.title,
      notes: detail.options_quote.notes,
      line_edits: detail.options_quote.line_edits,
      document: detail.options_quote.document,
    },
    pricing_locked: detail.pricing_locked,
  };
}

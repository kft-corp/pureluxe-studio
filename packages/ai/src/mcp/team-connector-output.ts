import {
  mcpConnectorMetricsResultSchema,
  mcpListMyAccessResultSchema,
  mcpPingResultSchema,
} from "@pureluxe/shared";
import { z, type ZodTypeAny } from "zod";

const tripAttach = {
  trip_id: z.string().uuid().optional(),
  trip: z.unknown().optional(),
  stage: z.string().optional(),
  next_step: z.string().optional(),
  readiness: z.array(z.string()).optional(),
  error: z.string().optional(),
  missing: z.array(z.string()).optional(),
  status: z.string().optional(),
};

/** Shared MCP result envelope. Extra fields stay allowed. */
export const TEAM_MCP_RESULT_SCHEMA = z
  .object({
    ...tripAttach,
    ok: z.boolean().optional(),
    summary: z.string().optional(),
  })
  .passthrough();

const clientFitItemSchema = z
  .object({
    kind: z.enum([
      "prefer",
      "avoid",
      "require",
      "diet",
      "mobility",
      "occupancy",
      "medication",
    ]),
    label: z.string(),
  })
  .strict();

const clientFitSchema = z
  .object({
    status: z.enum(["fits", "watch", "unconfirmed", "none"]),
    fits: z.array(clientFitItemSchema),
    watch: z.array(clientFitItemSchema),
    unconfirmed: z.array(clientFitItemSchema),
  })
  .strict();

const stayMatchSchema = z
  .object({
    percent: z.number().nullable(),
    scored_needs: z.number(),
    known_needs: z.number(),
    hard_fail: z.boolean(),
    parts: z.array(
      z
        .object({
          need: z.string(),
          kind: z.enum(["party", "prefer", "avoid", "require", "diet", "mobility", "ask"]),
          match: z.number().nullable(),
          evidence: z.enum(["matrix", "notes", "unknown", "clash"]),
        })
        .strict(),
    ),
  })
  .strict();

const hotelFindOutputSchema = z
  .object({
    ...tripAttach,
    hotels: z
      .array(
        z
          .object({
            name: z.string(),
            city: z.string().nullable().optional(),
            country: z.string().nullable().optional(),
            property_id: z.string().uuid().nullable().optional(),
            provenance: z.string().optional(),
            shoppable: z.boolean().nullable().optional(),
            contracted: z.boolean().nullable().optional(),
            sabre_status: z.enum(["unchecked", "mapped", "not_on_sabre"]).nullable().optional(),
            why: z.string().nullable().optional(),
            choose_if: z.string().nullable().optional(),
            starting_price: z.number().nullable().optional(),
            starting_currency: z.string().nullable().optional(),
            starting_price_note: z.string().nullable().optional(),
            starting_price_source: z.enum(["contracted", "sabre"]).nullable().optional(),
            client_fit: clientFitSchema.optional(),
            stay_match: stayMatchSchema.nullable().optional(),
            sabre_hotel_code: z.string().nullable().optional(),
            sabre_rating: z.string().nullable().optional(),
            partner: z.string().nullable().optional(),
          })
          .passthrough(),
      )
      .optional(),
    experiences: z
      .array(
        z
          .object({
            kind: z.string().optional(),
            name: z.string(),
            city: z.string().nullable().optional(),
            who_it_suits: z.string().nullable().optional(),
            lead_time: z.string().nullable().optional(),
            veg_jain: z.string().nullable().optional(),
            why: z.string().nullable().optional(),
            client_fit: clientFitSchema.optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    did_you_mean: z.array(z.string()).optional(),
    also_matched: z.array(z.string()).optional(),
    from_price_unconfirmed: z.array(z.string()).optional(),
    starting_price_basis: z
      .object({
        check_in: z.string(),
        check_out: z.string(),
        nights: z.number(),
        adults: z.number(),
        children: z.number(),
        child_ages: z.array(z.number()),
        rooms: z.number(),
        dates_defaulted: z.boolean(),
        party_defaulted: z.boolean(),
        child_ages_missing: z.boolean(),
        from_price_timed_out: z.boolean().optional(),
      })
      .nullable()
      .optional(),
    note: z.string().nullable().optional(),
    client_selected: z.boolean().optional(),
    client_id: z.string().uuid().nullable().optional(),
    client_name: z.string().nullable().optional(),
    client_tier: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
    party: z
      .object({
        adults: z.number().nullable().optional(),
        children: z.number().nullable().optional(),
        ages: z.array(z.number()).optional(),
      })
      .optional(),
  })
  .passthrough();

const clientSlice = {
  client_selected: z.boolean().optional(),
  client_id: z.string().uuid().nullable().optional(),
  client_name: z.string().nullable().optional(),
  client_tier: z.string().nullable().optional(),
  client_note: z.string().nullable().optional(),
  party: z
    .object({
      adults: z.number().nullable().optional(),
      children: z.number().nullable().optional(),
      ages: z.array(z.number()).optional(),
    })
    .optional(),
};

const hotelGetOutputSchema = z
  .object({
    ...tripAttach,
    ...clientSlice,
    hotels: z
      .array(
        z
          .object({
            name: z.string(),
            property_id: z.string().uuid().nullable().optional(),
            entity_id: z.string().uuid().nullable().optional(),
            facts: z.string().nullable().optional(),
            check_in_time: z.string().nullable().optional(),
            check_out_time: z.string().nullable().optional(),
            stay_rules: z.array(z.string()).optional(),
            payment: z.array(z.string()).optional(),
            cancellation: z.array(z.string()).optional(),
            transfers: z.array(z.string()).optional(),
            markets: z.array(z.string()).optional(),
            benefits: z.array(z.string()).optional(),
            required_charges: z.array(z.string()).optional(),
            extras: z.array(z.string()).optional(),
            offers: z.array(z.string()).optional(),
            blackouts: z.array(z.string()).optional(),
            address: z.string().nullable().optional(),
            phone: z.string().nullable().optional(),
            area: z.string().nullable().optional(),
            brand: z.string().nullable().optional(),
            about: z.string().nullable().optional(),
            amenities: z.array(z.string()).optional(),
            dining_notes: z.string().nullable().optional(),
            wellness_notes: z.string().nullable().optional(),
            rating: z.string().nullable().optional(),
            starting_price: z.number().nullable().optional(),
            starting_currency: z.string().nullable().optional(),
            starting_price_note: z.string().nullable().optional(),
          })
          .passthrough(),
      )
      .optional(),
    did_you_mean: z.array(z.string()).optional(),
    note: z.string().nullable().optional(),
  })
  .passthrough();

const ratesSearchOutputSchema = z
  .object({
    ...tripAttach,
    destination: z.string().optional(),
    check_in: z.string().optional(),
    check_out: z.string().optional(),
    adults: z.number().optional(),
    children: z.number().optional(),
    rooms: z.number().optional(),
    hotels: z
      .array(
        z
          .object({
            hotel: z.string(),
            status: z.string(),
            note: z.string().nullable().optional(),
            alternatives: z.array(z.string()).optional(),
            nearby_dates: z.array(z.unknown()).optional(),
            contract_miss: z
              .object({
                kind: z.string().optional(),
                stay_nights: z.number().optional(),
                min_nights: z.number().optional(),
                live_rates: z.string().optional(),
                nearby_source: z.string().optional(),
              })
              .optional(),
            result_ids: z.array(z.string()).optional(),
            options: z
              .array(
                z
                  .object({
                    room_name: z.string().nullable().optional(),
                    room_type: z.string().nullable().optional(),
                    bed: z.string().nullable().optional(),
                    view: z.string().nullable().optional(),
                    room_size: z.string().nullable().optional(),
                    meal: z.string().nullable().optional(),
                    stay_total: z.number().optional(),
                    currency: z.string().optional(),
                    cancellation_summary: z.string().nullable().optional(),
                    payment: z.string().nullable().optional(),
                    inclusions: z.array(z.string()).optional(),
                    benefits: z.array(z.string()).optional(),
                    conditional_offers: z.array(z.string()).optional(),
                    offers_not_applied: z.array(z.string()).optional(),
                    extras: z.array(z.string()).optional(),
                    rate_ref: z.string().nullable().optional(),
                    rate_source_label: z.string().optional(),
                    rate_kind: z.string().optional(),
                    rate_label: z.string().optional(),
                    average_nightly: z.number().nullable().optional(),
                    programme: z.string().nullable().optional(),
                    refundable: z.boolean().nullable().optional(),
                    upgrade_from: z.string().nullable().optional(),
                    upgrade_delta: z.number().nullable().optional(),
                    client_fit: clientFitSchema.optional(),
                    recommended_for_client: z.boolean().optional(),
                  })
                  .passthrough(),
              )
              .optional(),
            every_rate: z.record(z.string(), z.unknown()).optional(),
            plans: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
            rooms: z
              .array(
                z
                  .object({
                    room_name: z.string().nullable().optional(),
                    room_type: z.string().nullable().optional(),
                    bed: z.string().nullable().optional(),
                    view: z.string().nullable().optional(),
                    room_size: z.string().nullable().optional(),
                    client_fit: clientFitSchema.optional(),
                    recommended_for_client: z.boolean().optional(),
                    rates: z
                      .array(
                        z
                          .object({
                            room_name: z.string().nullable().optional(),
                            rate_ref: z.string().nullable().optional(),
                            stay_leg_id: z.string().nullable().optional(),
                            stay_total: z.number().optional(),
                            average_nightly: z.number().nullable().optional(),
                            currency: z.string().nullable().optional(),
                            meal: z.string().nullable().optional(),
                            meal_plan_description: z.string().nullable().optional(),
                            refundable: z.boolean().nullable().optional(),
                            cancel_deadline: z.string().nullable().optional(),
                            cancellation_summary: z.string().nullable().optional(),
                            payment: z.string().nullable().optional(),
                            tax_amount: z.number().nullable().optional(),
                            tax_amount_note: z.string().nullable().optional(),
                            fee_amount: z.number().nullable().optional(),
                            fee_lines: z.array(z.string()).optional(),
                            amount_before_tax: z.number().nullable().optional(),
                            amount_after_tax: z.number().nullable().optional(),
                            tax_inclusive: z.boolean().nullable().optional(),
                            benefits: z.array(z.string()).optional(),
                            conditional_offers: z.array(z.string()).optional(),
                            offers_not_applied: z.array(z.string()).optional(),
                            benefits_confirmed: z.boolean().optional(),
                            price_checked: z.boolean().nullable().optional(),
                            room_description: z.string().nullable().optional(),
                            rate_plan_description: z.string().nullable().optional(),
                            rate_terms: z.string().nullable().optional(),
                            rate_label: z.string().optional(),
                            commission: z.unknown().optional(),
                            client_fit: clientFitSchema.optional(),
                          })
                          .passthrough(),
                      )
                      .optional(),
                  })
                  .passthrough(),
              )
              .optional(),
            hotel_facts: z.unknown().optional(),
          })
          .passthrough(),
      )
      .optional(),
    compare: z.unknown().optional(),
    client_selected: z.boolean().optional(),
    client_id: z.string().uuid().nullable().optional(),
    client_name: z.string().nullable().optional(),
    client_tier: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
    party: z
      .object({
        adults: z.number().nullable().optional(),
        children: z.number().nullable().optional(),
        ages: z.array(z.number()).optional(),
      })
      .optional(),
    child_ages_source: z.string().optional(),
  })
  .passthrough();

const tripGetOutputSchema = z
  .object({
    ok: z.literal(true).optional(),
    trip_id: z.string().uuid().optional(),
    title: z.string().nullable().optional(),
    stay_count: z.number().optional(),
    stays: z.array(z.unknown()).optional(),
    flags: z.unknown().optional(),
    next_action: z.string().nullable().optional(),
    stage: z.string().nullable().optional(),
    readiness: z.array(z.string()).optional(),
    open_rate_offers: z.array(z.unknown()).optional(),
    planning_pack: z.unknown().optional(),
    quote_status: z.unknown().optional(),
    saved_quote: z.unknown().optional(),
    pdf_status: z.unknown().optional(),
    error: z.string().optional(),
  })
  .passthrough();

const placeRankedRowSchema = z
  .object({
    name: z.string(),
    why: z.string().nullable().optional(),
    choose_if: z.string().nullable().optional(),
    nights: z.string().nullable().optional(),
    client_fit: clientFitSchema.optional(),
  })
  .passthrough();

const placeNotesOutputSchema = z
  .object({
    ...tripAttach,
    matched: z.boolean().optional(),
    title: z.string().nullable().optional(),
    topic: z.string().optional(),
    place: z
      .object({
        city: z.string().nullable().optional(),
        country: z.string().nullable().optional(),
      })
      .optional(),
    stay: z
      .object({
        check_in: z.string().nullable().optional(),
        check_out: z.string().nullable().optional(),
        nights: z.number().nullable().optional(),
        dates_passed: z.boolean().optional(),
      })
      .optional(),
    shortlist_basis: z.enum(["client", "ask", "dates", "default"]).optional(),
    when: z.unknown().nullable().optional(),
    where: z
      .object({
        ideal_nights: z.string().nullable().optional(),
        vibe: z.string().nullable().optional(),
        best_for: z.string().nullable().optional(),
        family_note: z.string().nullable().optional(),
        neighbourhoods: z.array(placeRankedRowSchema).optional(),
        cities: z.array(placeRankedRowSchema).optional(),
        getting_there: z.string().nullable().optional(),
        getting_around: z.string().nullable().optional(),
        first_trip_shape: z.string().nullable().optional(),
        client_fit: clientFitSchema.optional(),
      })
      .nullable()
      .optional(),
    visa: z.unknown().nullable().optional(),
    itineraries: z.array(z.unknown()).optional(),
    logistics: z.unknown().nullable().optional(),
    hotel: z.unknown().nullable().optional(),
    notes: z.string().nullable().optional(),
    hotels: z.array(z.unknown()).optional(),
    experiences: z
      .array(
        z
          .object({
            kind: z.string().optional(),
            name: z.string(),
            city: z.string().nullable().optional(),
            guide_type: z.string().nullable().optional(),
            who_it_suits: z.string().nullable().optional(),
            lead_time: z.string().nullable().optional(),
            veg_jain: z.string().nullable().optional(),
            why: z.string().nullable().optional(),
            client_fit: clientFitSchema.optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    client_selected: z.boolean().optional(),
    client_id: z.string().uuid().nullable().optional(),
    client_name: z.string().nullable().optional(),
    client_tier: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
    party: z
      .object({
        adults: z.number().nullable().optional(),
        children: z.number().nullable().optional(),
        ages: z.array(z.number()).optional(),
      })
      .optional(),
  })
  .passthrough();

/** quote_save, quote_restore, and quote_get. quote is client-facing; advisor_only never is. */
const savedQuoteOutputSchema = z
  .object({
    ...tripAttach,
    ok: z.boolean().optional(),
    summary: z.string().optional(),
    version: z.number().optional(),
    saved_at: z.string().optional(),
    sent_at: z.string().nullable().optional(),
    out_of_date: z.boolean().optional(),
    quote: z.unknown().optional(),
    advisor_only: z.unknown().optional(),
    versions: z.array(z.unknown()).optional(),
  })
  .passthrough();

const bookingRecordOutputSchema = z
  .object({
    ...tripAttach,
    ok: z.boolean().optional(),
    summary: z.string().optional(),
    advisor_only: z.unknown().optional(),
    stays_not_booked: z.array(z.unknown()).optional(),
  })
  .passthrough();

const ratesGetSnapshotOutputSchema = z
  .object({
    ...tripAttach,
    status: z.string().optional(),
    rooms_detail: z
      .array(
        z
          .object({
            room_name: z.string().nullable().optional(),
            rate_kind: z.string().optional(),
            rate_label: z.string().optional(),
            rate_source_label: z.string().optional(),
            programme: z.string().nullable().optional(),
            stay_total: z.number().optional(),
            average_nightly: z.number().nullable().optional(),
            rate_ref: z.string().nullable().optional(),
            client_fit: clientFitSchema.optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    rooms: z.array(z.unknown()).optional(),
    hotel_facts: z.array(z.unknown()).optional(),
    ...clientSlice,
  })
  .passthrough();

const ratesPriceCheckOutputSchema = TEAM_MCP_RESULT_SCHEMA;

const ratesShopStatusOutputSchema = z
  .object({
    ...tripAttach,
    status: z.enum(["open", "stale", "expired", "none"]).optional(),
    stays: z.array(z.unknown()).optional(),
    message: z.string().nullable().optional(),
  })
  .passthrough();

const ratesExplainRefOutputSchema = z
  .object({
    ...tripAttach,
    status: z.string().optional(),
    rate_ref: z.string().optional(),
    stay_leg_id: z.string().nullable().optional(),
    hotel: z.string().nullable().optional(),
    room: z.unknown().optional(),
    ...clientSlice,
  })
  .passthrough();

const OUTPUT_BY_TOOL: Record<string, ZodTypeAny> = {
  ping: mcpPingResultSchema,
  list_my_access: mcpListMyAccessResultSchema,
  connector_metrics: mcpConnectorMetricsResultSchema,
  hotel_find: hotelFindOutputSchema,
  hotel_get: hotelGetOutputSchema,
  place_get_notes: placeNotesOutputSchema,
  rates_search: ratesSearchOutputSchema,
  rates_get_snapshot: ratesGetSnapshotOutputSchema,
  rates_shop_status: ratesShopStatusOutputSchema,
  rates_explain_ref: ratesExplainRefOutputSchema,
  rates_price_check: ratesPriceCheckOutputSchema,
  trip_open: tripGetOutputSchema,
  trip_get: tripGetOutputSchema,
  quote_save: savedQuoteOutputSchema,
  quote_get: savedQuoteOutputSchema,
  quote_restore: savedQuoteOutputSchema,
  booking_record: bookingRecordOutputSchema,
};

/** MCP output schema for one team connector tool. */
export function teamMcpOutputSchema(name: string): ZodTypeAny {
  return OUTPUT_BY_TOOL[name] ?? TEAM_MCP_RESULT_SCHEMA;
}

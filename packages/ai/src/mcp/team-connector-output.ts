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
            provenance: z.string().optional(),
            shoppable: z.boolean().nullable().optional(),
            contracted: z.boolean().nullable().optional(),
            sabre_status: z.enum(["unchecked", "mapped", "not_on_sabre"]).nullable().optional(),
            why: z.string().nullable().optional(),
            choose_if: z.string().nullable().optional(),
            client_fit: z.string().optional(),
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
            client_fit: z.string().optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    did_you_mean: z.array(z.string()).optional(),
    note: z.string().nullable().optional(),
    client_selected: z.boolean().optional(),
    client_name: z.string().nullable().optional(),
    client_tier: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
  })
  .passthrough();

const hotelGetOutputSchema = z
  .object({
    ...tripAttach,
    hotels: z
      .array(
        z
          .object({
            name: z.string(),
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
          })
          .passthrough(),
      )
      .optional(),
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
            result_ids: z.array(z.string()).optional(),
            options: z
              .array(
                z
                  .object({
                    room_name: z.string().nullable().optional(),
                    room_label: z.string().nullable().optional(),
                    room_type: z.string().nullable().optional(),
                    bed: z.string().nullable().optional(),
                    view: z.string().nullable().optional(),
                    board: z.string().nullable().optional(),
                    cost_internal: z.number().optional(),
                    currency: z.string().optional(),
                    cancellation_summary: z.string().nullable().optional(),
                    payment_summary: z.string().nullable().optional(),
                    inclusions: z.array(z.string()).optional(),
                    benefits: z.array(z.string()).optional(),
                    extras: z.array(z.string()).optional(),
                    rate_ref: z.string().nullable().optional(),
                    rate_source_label: z.string().optional(),
                    rate_kind: z.string().optional(),
                    rate_label: z.string().optional(),
                    average_nightly_rate: z.number().nullable().optional(),
                    programme: z.string().nullable().optional(),
                    refundable: z.boolean().nullable().optional(),
                    upgrade_from: z.string().nullable().optional(),
                    upgrade_delta: z.number().nullable().optional(),
                    client_fit: z.string().optional(),
                    recommended_for_client: z.boolean().optional(),
                  })
                  .passthrough(),
              )
              .optional(),
            rooms: z.array(z.unknown()).optional(),
            shown_rate: z.unknown().optional(),
            benefit_sets: z.record(z.array(z.string())).optional(),
            rate_plan_description: z.string().nullable().optional(),
            hotel_facts: z.unknown().optional(),
          })
          .passthrough(),
      )
      .optional(),
    compare: z.unknown().optional(),
    compare_planning: z.array(z.unknown()).optional(),
    client_selected: z.boolean().optional(),
    client_name: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
  })
  .passthrough();

const tripGetOutputSchema = z
  .object({
    ok: z.literal(true).optional(),
    trip_id: z.string().uuid().optional(),
    trip: z.unknown().optional(),
    stage: z.string().nullable().optional(),
    next_step: z.string().nullable().optional(),
    readiness: z.array(z.string()).optional(),
    open_rate_offers: z.array(z.unknown()).optional(),
    error: z.string().optional(),
  })
  .passthrough();

const placeNotesOutputSchema = z
  .object({
    ...tripAttach,
    matched: z.boolean().optional(),
    title: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    hotels: z
      .array(
        z
          .object({
            name: z.string(),
            city: z.string().optional(),
            contracted: z.boolean().nullable().optional(),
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
            guide_type: z.string().nullable().optional(),
            who_it_suits: z.string().nullable().optional(),
            lead_time: z.string().nullable().optional(),
            veg_jain: z.string().nullable().optional(),
            why: z.string().nullable().optional(),
            client_fit: z.string().optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    client_selected: z.boolean().optional(),
    client_name: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
  })
  .passthrough();

const quoteReviewSchema = z
  .object({
    title: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    document_status: z.string().nullable().optional(),
    has_file: z.boolean().optional(),
    lines: z
      .array(
        z
          .object({
            id: z.string(),
            label: z.string(),
            text: z.string(),
          })
          .passthrough(),
      )
      .optional(),
    rooms: z.array(z.unknown()).optional(),
    review_flags: z.array(z.string()).optional(),
    client_pdf_notes: z.array(z.string()).optional(),
  })
  .passthrough();

const quotePreviewOutputSchema = z
  .object({
    ...tripAttach,
    ok: z.boolean().optional(),
    summary: z.string().optional(),
    url: z.string().optional(),
    expires_in: z.number().optional(),
    quote_review: quoteReviewSchema.optional(),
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
            room_label: z.string().nullable().optional(),
            rate_kind: z.string().optional(),
            rate_label: z.string().optional(),
            rate_source_label: z.string().optional(),
            programme: z.string().nullable().optional(),
            cost_internal: z.number().optional(),
            average_nightly_rate: z.number().nullable().optional(),
            rate_ref: z.string().nullable().optional(),
            client_fit: z.string().optional(),
            recommended_for_client: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    rooms: z.array(z.unknown()).optional(),
    hotel_facts: z.array(z.unknown()).optional(),
    compare_planning: z.array(z.unknown()).optional(),
    client_selected: z.boolean().optional(),
    client_name: z.string().nullable().optional(),
    client_note: z.string().nullable().optional(),
  })
  .passthrough();

const ratesPriceCheckOutputSchema = TEAM_MCP_RESULT_SCHEMA;

const OUTPUT_BY_TOOL: Record<string, ZodTypeAny> = {
  ping: mcpPingResultSchema,
  list_my_access: mcpListMyAccessResultSchema,
  connector_metrics: mcpConnectorMetricsResultSchema,
  hotel_find: hotelFindOutputSchema,
  hotel_get: hotelGetOutputSchema,
  place_get_notes: placeNotesOutputSchema,
  rates_search: ratesSearchOutputSchema,
  rates_get_snapshot: ratesGetSnapshotOutputSchema,
  rates_price_check: ratesPriceCheckOutputSchema,
  trip_get: tripGetOutputSchema,
  quote_preview: quotePreviewOutputSchema,
};

/** MCP output schema for one team connector tool. */
export function teamMcpOutputSchema(name: string): ZodTypeAny {
  return OUTPUT_BY_TOOL[name] ?? TEAM_MCP_RESULT_SCHEMA;
}

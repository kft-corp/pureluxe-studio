import {
  deleteTripLineItemsByIds,
  findTripDocument,
  insertTripLineItem,
  listPricedAccommodationLineItems,
  updateStayOption,
  upsertTripDocumentDraft,
  type TripLineItem,
} from "@pureluxe/db";

import { refreshOptionsQuotePdfAfterChange } from "../options-quote/options-quote";
import { syncTripCommercials } from "../pricing/sync-trip-commercials";
import { getTripDetail } from "../trip/get-trip-detail";
import { parseLineEdits, parseQuoteNarrative, type TripDetail } from "../trip/trip-detail";

import { applyTripShape } from "./apply-trip-shape";
import { sameCityStay } from "./plan-trip";
import { tripShapeOf, type TripShape } from "./trip-shape";

export const TRIP_UNDO_SNAPSHOT = "trip_undo_snapshot" as const;

export type QuoteUndoRoom = {
  id: string;
  leg_id: string | null;
  title: string;
  subtitle: string | null;
  details: string | null;
  property_id: string | null;
  property_name: string | null;
  unit: TripLineItem["unit"];
  quantity: number | null;
  unit_count: number;
  rate_per_unit: number | null;
  tax_percentage: number | null;
  currency: string | null;
  sell_amount: number | null;
  cost_internal: number | null;
  rate_source_code: string | null;
  inclusions: unknown[];
  cancellation_policy: string | null;
  payment_policy: string | null;
  breakdown: Record<string, unknown> | null;
  status: TripLineItem["status"];
  selected: boolean;
  guest_leaning: boolean;
  source: TripLineItem["source"];
  availability_status: TripLineItem["availability_status"];
  raw_input: string | null;
  extracted_json: Record<string, unknown> | null;
  rate_search_result_id: string | null;
  markup_percent: number | null;
  option_rank: number | null;
  added_via: TripLineItem["added_via"];
};

export type TripUndoSnapshot = {
  kind: typeof TRIP_UNDO_SNAPSHOT;
  shape: TripShape;
  quote: {
    title: string | null;
    notes: string | null;
    line_edits: Record<string, string>;
    rooms: QuoteUndoRoom[];
  };
};

function toUndoRoom(row: TripLineItem): QuoteUndoRoom {
  return {
    id: row.id,
    leg_id: row.leg_id,
    title: row.title,
    subtitle: row.subtitle,
    details: row.details,
    property_id: row.property_id,
    property_name: row.property_name,
    unit: row.unit,
    quantity: row.quantity,
    unit_count: row.unit_count,
    rate_per_unit: row.rate_per_unit,
    tax_percentage: row.tax_percentage,
    currency: row.currency,
    sell_amount: row.sell_amount,
    cost_internal: row.cost_internal,
    rate_source_code: row.rate_source_code,
    inclusions: row.inclusions ?? [],
    cancellation_policy: row.cancellation_policy,
    payment_policy: row.payment_policy,
    breakdown: row.breakdown,
    status: row.status,
    selected: row.selected,
    guest_leaning: row.guest_leaning,
    source: row.source,
    availability_status: row.availability_status,
    raw_input: row.raw_input,
    extracted_json: row.extracted_json,
    rate_search_result_id: row.rate_search_result_id,
    markup_percent: row.markup_percent,
    option_rank: row.option_rank,
    added_via: row.added_via,
  };
}

/** Before/after copy for Undo: trip shape plus quote rooms and wording. */
export async function tripUndoSnapshotOf(detail: TripDetail): Promise<TripUndoSnapshot> {
  const rooms = await listPricedAccommodationLineItems(detail.trip.id);
  return {
    kind: TRIP_UNDO_SNAPSHOT,
    shape: tripShapeOf(detail),
    quote: {
      title: detail.options_quote.title ?? null,
      notes: detail.options_quote.notes ?? null,
      line_edits: detail.options_quote.line_edits ?? {},
      rooms: rooms.map(toUndoRoom),
    },
  };
}

export function isTripUndoSnapshot(
  payload: Record<string, unknown> | null | undefined,
): payload is TripUndoSnapshot {
  if (!payload || payload.kind !== TRIP_UNDO_SNAPSHOT) return false;
  const shape = payload.shape;
  const quote = payload.quote;
  return (
    shape != null &&
    typeof shape === "object" &&
    quote != null &&
    typeof quote === "object" &&
    Array.isArray((quote as { rooms?: unknown }).rooms)
  );
}

function listedStays(detail: TripDetail) {
  return detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
}

function remapLegId(
  oldLegId: string | null,
  snapshot: TripUndoSnapshot,
  detail: TripDetail,
): string | null {
  const stays = listedStays(detail);
  if (oldLegId && stays.some((stay) => stay.leg_id === oldLegId)) return oldLegId;
  const oldStay = snapshot.shape.stays.find((stay) => stay.leg_id === oldLegId) ?? null;
  if (oldStay) {
    const byDates = stays.filter(
      (stay) => stay.check_in === oldStay.check_in && stay.check_out === oldStay.check_out,
    );
    if (byDates.length === 1) return byDates[0]!.leg_id;
    const byCity = stays.filter((stay) => sameCityStay(stay.city, oldStay.city));
    if (byCity.length === 1) return byCity[0]!.leg_id;
  }
  return stays.length === 1 ? stays[0]!.leg_id : null;
}

async function restoreQuoteWording(
  tripId: string,
  snapshot: TripUndoSnapshot,
): Promise<void> {
  const existing = await findTripDocument(tripId, "options");
  if (!existing && snapshot.quote.rooms.length === 0) return;
  const previous = parseQuoteNarrative(existing?.narrative_json);
  const currentEdits = parseLineEdits(existing?.narrative_json);
  const sameTitle = (snapshot.quote.title ?? null) === (previous.title ?? null);
  const sameNotes = (snapshot.quote.notes ?? null) === (previous.notes ?? null);
  const sameEdits = JSON.stringify(currentEdits) === JSON.stringify(snapshot.quote.line_edits);
  if (sameTitle && sameNotes && sameEdits) return;
  await upsertTripDocumentDraft({
    trip_id: tripId,
    type: "options",
    narrative_json: {
      title: snapshot.quote.title,
      intro: previous.intro,
      notes: snapshot.quote.notes,
      highlights: previous.highlights,
      line_edits: snapshot.quote.line_edits,
    },
    status: existing?.status === "ready" ? "stale" : (existing?.status ?? "generating"),
  });
}

async function restoreQuoteRooms(
  tripId: string,
  snapshot: TripUndoSnapshot,
  detail: TripDetail,
  actor: { memberId: string },
): Promise<void> {
  const current = await listPricedAccommodationLineItems(tripId);
  const wanted = new Map(snapshot.quote.rooms.map((room) => [room.id, room]));
  const extraIds = current.filter((row) => !wanted.has(row.id)).map((row) => row.id);
  if (extraIds.length > 0) await deleteTripLineItemsByIds(extraIds);

  const remaining = new Set(
    current.filter((row) => wanted.has(row.id)).map((row) => row.id),
  );
  for (const room of snapshot.quote.rooms) {
    const legId = remapLegId(room.leg_id, snapshot, detail);
    if (remaining.has(room.id)) {
      await updateStayOption(room.id, {
        sell_amount: room.sell_amount,
        cost_internal: room.cost_internal ?? undefined,
        cancellation_policy: room.cancellation_policy,
        inclusions: room.inclusions.filter((item): item is string => typeof item === "string"),
        markup_percent: room.markup_percent,
        option_rank: room.option_rank,
        rate_search_result_id: room.rate_search_result_id,
        added_via: room.added_via,
      });
      continue;
    }
    if (room.cost_internal == null) continue;
    await insertTripLineItem({
      trip_id: tripId,
      leg_id: legId,
      category: "accommodation",
      title: room.title,
      subtitle: room.subtitle,
      details: room.details,
      property_id: room.property_id,
      property_name: room.property_name,
      unit: room.unit,
      quantity: room.quantity,
      unit_count: room.unit_count,
      rate_per_unit: room.rate_per_unit,
      tax_percentage: room.tax_percentage,
      currency: room.currency,
      sell_amount: room.sell_amount,
      cost_internal: room.cost_internal,
      rate_source_code: room.rate_source_code,
      inclusions: room.inclusions,
      cancellation_policy: room.cancellation_policy,
      payment_policy: room.payment_policy,
      breakdown: room.breakdown,
      status: room.status,
      selected: room.selected,
      guest_leaning: room.guest_leaning,
      source: room.source,
      availability_status: room.availability_status,
      raw_input: room.raw_input,
      extracted_json: room.extracted_json,
      created_by_id: actor.memberId,
      rate_search_result_id: room.rate_search_result_id,
      markup_percent: room.markup_percent,
      option_rank: room.option_rank,
      added_via: room.added_via,
    });
  }
}

/** Put the trip and quote rooms back to the snapshot from before the last change. */
export async function restoreTripUndoSnapshot(
  tripId: string,
  snapshot: TripUndoSnapshot,
  actor: { memberId: string },
  loaded?: TripDetail,
): Promise<TripDetail> {
  await applyTripShape(tripId, snapshot.shape, actor, loaded);
  const shaped = await getTripDetail(tripId, actor);
  await restoreQuoteRooms(tripId, snapshot, shaped, actor);
  await restoreQuoteWording(tripId, snapshot);
  await syncTripCommercials(tripId);
  await refreshOptionsQuotePdfAfterChange(tripId, actor);
  return getTripDetail(tripId, actor);
}

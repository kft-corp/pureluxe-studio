import { findTripChangeResult, recordTripChange } from "@pureluxe/db";

import { getTripDetail } from "../trip/get-trip-detail";
import type { TripDetail } from "../trip/trip-detail";

import { applyTripShape } from "./apply-trip-shape";
import { tripUndoSnapshotOf } from "./quote-undo";
import { sameShape, tripShapeOf, type TripShape } from "./trip-shape";

/** Who is changing which trip, and the key that makes a retry safe. */
export type TripChangeContext = {
  tripId: string;
  actor: { memberId: string };
  tool: string;
  args: Record<string, unknown>;
  /** The agent's tool-call id: the same call never applies twice. */
  idempotencyKey: string;
  /** The trip as the caller already loaded it; the change starts from it instead of loading it again. */
  loaded?: TripDetail | null;
  /** Receives the trip after a change, so the caller doesn't load it again. */
  onChanged?: (after: TripDetail) => void;
};

export type TripChangeResult = {
  ok: true;
  summary: string;
  /** True when this change can be undone. */
  undo: boolean;
  /** Nothing needed to change (or the same request already ran). */
  unchanged?: true;
  /** quote_add_options structured status for the agent. */
  add_status?:
    | "ok"
    | "need_markup"
    | "refreshed_and_added"
    | "not_found"
    | "stale_needs_refresh";
};

type ChangeOutcome = {
  summary: string;
  undoable: boolean;
  /** The trip after the change. Null when nothing changed. */
  after: TripDetail | null;
  /**
   * When set, stored as the Undo before/after copy instead of the trip shape.
   * Used when shape alone can't reverse the change (e.g. client's room → booking).
   */
  undoBefore?: Record<string, unknown> | null;
  undoAfter?: Record<string, unknown> | null;
  add_status?: TripChangeResult["add_status"];
};

/**
 * Run one agent change with duplicate protection, then record it in one transaction:
 * version + 1, the "before" copy for Undo (only when undoable), the duplicate record.
 */
export async function withTripChange(
  context: TripChangeContext,
  change: (before: TripDetail) => Promise<ChangeOutcome>,
): Promise<TripChangeResult> {
  const { tripId, actor } = context;
  const [done, before] = await Promise.all([
    findTripChangeResult({ tripId, memberId: actor.memberId, idempotencyKey: context.idempotencyKey }),
    context.loaded ?? getTripDetail(tripId, actor),
  ]);
  if (done) return { ok: true, summary: String(done.summary ?? ""), undo: false, unchanged: true };

  // Capture quote rooms before the change. Date shifts and stay edits delete
  // priced rooms, so a later read would store an empty Undo copy.
  const undoBeforeSnapshot = await tripUndoSnapshotOf(before);
  const { summary, undoable, after, undoBefore, undoAfter, add_status } = await change(before);
  if (!after) {
    return {
      ok: true,
      summary,
      undo: false,
      unchanged: true,
      ...(add_status ? { add_status } : {}),
    };
  }

  const version = await recordTripChange({
    tripId,
    memberId: actor.memberId,
    tool: context.tool,
    args: context.args,
    summary,
    before: undoable ? (undoBefore ?? undoBeforeSnapshot) : null,
    after: undoable ? (undoAfter ?? (await tripUndoSnapshotOf(after))) : null,
    idempotencyKey: context.idempotencyKey,
  });
  context.onChanged?.({ ...after, trip: { ...after.trip, version } });
  return {
    ok: true,
    summary,
    undo: undoable,
    ...(add_status ? { add_status } : {}),
  };
}

/** A change described as the trip it should become. Undo puts the earlier shape back. */
export function changeTripShape(
  context: TripChangeContext,
  plan: (before: TripDetail) => { target: TripShape; summary: string },
): Promise<TripChangeResult> {
  return withTripChange(context, async (before) => {
    const { target, summary } = plan(before);
    if (sameShape(tripShapeOf(before), target)) {
      return { summary: `Unchanged. ${summary}`, undoable: false, after: null };
    }
    return {
      summary,
      undoable: true,
      after: await applyTripShape(context.tripId, target, context.actor, before),
    };
  });
}

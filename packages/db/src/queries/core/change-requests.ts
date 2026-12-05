import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  ChangeRequest,
  ChangeRequestDoor,
  ChangeRequestStatus,
} from "../../schema/change-requests";

const CHANGE_REQUEST_COLUMNS =
  "id, trip_id, client_id, requested_by_role, requested_by_id, door, action, payload, status, review_note, reviewed_by_id, reviewed_at, created_at, updated_at";

export type InsertChangeRequestInput = {
  trip_id?: string | null;
  client_id?: string | null;
  requested_by_role: string;
  requested_by_id?: string | null;
  door: ChangeRequestDoor;
  action: string;
  payload?: Record<string, unknown>;
};

export type ListChangeRequestsInput = {
  status?: ChangeRequestStatus;
  trip_id?: string;
  client_id?: string;
  limit?: number;
};

export type ReviewChangeRequestInput = {
  id: string;
  status: Exclude<ChangeRequestStatus, "pending">;
  reviewed_by_id: string;
  review_note?: string | null;
};

/** Create a pending proposal. Does not change the trip. */
export async function insertChangeRequest(
  input: InsertChangeRequestInput,
): Promise<ChangeRequest> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("change_requests")
      .insert({
        trip_id: input.trip_id ?? null,
        client_id: input.client_id ?? null,
        requested_by_role: input.requested_by_role.trim().toLowerCase(),
        requested_by_id: input.requested_by_id ?? null,
        door: input.door,
        action: input.action.trim(),
        payload: input.payload ?? {},
        status: "pending",
      })
      .select(CHANGE_REQUEST_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ChangeRequest;
}

/** One proposal row, or null. */
export async function findChangeRequestById(
  id: string,
): Promise<ChangeRequest | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("change_requests")
      .select(CHANGE_REQUEST_COLUMNS)
      .eq("id", id)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ChangeRequest | null;
}

/** Proposal queue, newest first. */
export async function listChangeRequests(
  input: ListChangeRequestsInput = {},
): Promise<ChangeRequest[]> {
  const supabase = getServiceClient();
  const limit = input.limit && input.limit > 0 ? Math.min(input.limit, 100) : 50;

  let query = supabase
    .from("change_requests")
    .select(CHANGE_REQUEST_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (input.status) {
    query = query.eq("status", input.status);
  }
  if (input.trip_id) {
    query = query.eq("trip_id", input.trip_id);
  }
  if (input.client_id) {
    query = query.eq("client_id", input.client_id);
  }

  const { data, error } = await runSupabaseQuery(() => query);

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as ChangeRequest[];
}

/** Advisor write on the approval resource. Pending rows only. */
export async function reviewChangeRequest(
  input: ReviewChangeRequestInput,
): Promise<ChangeRequest | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("change_requests")
      .update({
        status: input.status,
        reviewed_by_id: input.reviewed_by_id,
        reviewed_at: new Date().toISOString(),
        review_note: input.review_note ?? null,
      })
      .eq("id", input.id)
      .eq("status", "pending")
      .select(CHANGE_REQUEST_COLUMNS)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as ChangeRequest | null;
}

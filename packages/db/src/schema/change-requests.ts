export const CHANGE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
] as const;

export type ChangeRequestStatus = (typeof CHANGE_REQUEST_STATUSES)[number];

export const CHANGE_REQUEST_DOORS = [
  "studio",
  "team_mcp",
  "client_mcp",
  "partner_mcp",
  "whatsapp",
] as const;

export type ChangeRequestDoor = (typeof CHANGE_REQUEST_DOORS)[number];

/** Row from public.change_requests. */
export type ChangeRequest = {
  id: string;
  trip_id: string | null;
  client_id: string | null;
  requested_by_role: string;
  requested_by_id: string | null;
  door: ChangeRequestDoor;
  action: string;
  payload: Record<string, unknown>;
  status: ChangeRequestStatus;
  review_note: string | null;
  reviewed_by_id: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

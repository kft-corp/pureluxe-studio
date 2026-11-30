/**
 * Hotel child tables for Atlas import — partner perks, amenities, consortia,
 * nearby POIs, customer feedback (import insert), property reports.
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  KbAmenityCatalog,
  KbCustomerFeedback,
  KbFeedbackVisibility,
  KbHotelConsortia,
  KbHotelPartnerPerk,
  KbNearbyPoi,
  KbNearbyPoiType,
  KbPartnerPerkKey,
  KbPropertyReport,
  KbPropertyReportStatus,
  KbTier,
  KbTripStyle,
} from "../../schema";

const PERK_COLUMNS =
  "id, entity_id, consortia_id, perk_key, label, notes, active, created_at, updated_at";
const AMENITY_COLUMNS = "amenity_key, label, category, sort_order, active";
const CONSORTIA_COLUMNS =
  "id, entity_id, club_key, club_name, negotiated_rate_code_id, created_at, updated_at";
const POI_COLUMNS =
  "id, entity_id, city_id, name, poi_type, distance_text, distance_m, latitude, longitude, sort_order, active, created_at, updated_at";
const FEEDBACK_COLUMNS =
  "id, entity_id, trip_id, rating, comments, category_tags, advisor_reviewed, used_in_advisor_take, visibility, travel_date, trip_style, category_scores, created_at";
const REPORT_COLUMNS =
  "id, entity_id, author_id, title, body, audience_tags, status, kb_tier, created_at, updated_at";

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

// -----------------------------------------------------------------------------
// Consortia
// -----------------------------------------------------------------------------

export async function findKbHotelConsortiaByClubKey(
  entityId: string,
  clubKey: string,
): Promise<KbHotelConsortia | null> {
  const key = clubKey.trim().toLowerCase();
  if (!key) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_consortia")
      .select(CONSORTIA_COLUMNS)
      .eq("entity_id", entityId)
      .eq("club_key", key)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelConsortia | null;
}

export type UpsertKbHotelConsortiaInput = {
  entity_id: string;
  club_key: string;
  club_name: string;
};

export async function upsertKbHotelConsortia(
  input: UpsertKbHotelConsortiaInput,
): Promise<KbHotelConsortia> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_consortia")
      .upsert(
        {
          entity_id: input.entity_id,
          club_key: input.club_key.trim().toLowerCase(),
          club_name: input.club_name.trim(),
        },
        { onConflict: "entity_id,club_key" },
      )
      .select(CONSORTIA_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbHotelConsortia;
}

/** Excel active=false — table has no active column. */
export async function deleteKbHotelConsortia(
  entityId: string,
  clubKey: string,
): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_consortia")
      .delete()
      .eq("entity_id", entityId)
      .eq("club_key", clubKey.trim().toLowerCase()),
  );

  if (error) {
    throw dbQueryError(error);
  }
}

// -----------------------------------------------------------------------------
// Partner perks
// -----------------------------------------------------------------------------

async function listKbHotelPartnerPerks(
  entityId: string,
): Promise<KbHotelPartnerPerk[]> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_partner_perks")
      .select(PERK_COLUMNS)
      .eq("entity_id", entityId),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data ?? []) as KbHotelPartnerPerk[];
}

export async function findPartnerPerkMatch(
  entityId: string,
  perkKey: KbPartnerPerkKey,
  label: string,
): Promise<KbHotelPartnerPerk | null> {
  const text = label.trim();
  if (!text) return null;

  const perks = await listKbHotelPartnerPerks(entityId);
  const matches = perks.filter(
    (p) => p.perk_key === perkKey && sameText(p.label, text),
  );
  return matches.find((p) => p.active) ?? matches[0] ?? null;
}

/** True when hotel already has this perk_key under a different label (rename orphan risk). */
export async function hasPartnerPerkOtherLabel(
  entityId: string,
  perkKey: KbPartnerPerkKey,
  label: string,
): Promise<boolean> {
  const perks = await listKbHotelPartnerPerks(entityId);
  return perks.some(
    (p) => p.perk_key === perkKey && !sameText(p.label, label),
  );
}

export type UpsertKbHotelPartnerPerkInput = {
  entity_id: string;
  perk_key: KbPartnerPerkKey;
  label: string;
  notes?: string | null;
  /** undefined = leave as-is on update; null = hotel-wide. */
  consortia_id?: string | null;
  active?: boolean;
};

export async function upsertKbHotelPartnerPerk(
  input: UpsertKbHotelPartnerPerkInput,
): Promise<KbHotelPartnerPerk> {
  const existing = await findPartnerPerkMatch(
    input.entity_id,
    input.perk_key,
    input.label,
  );
  const supabase = getServiceClient();

  const patch: Record<string, unknown> = {};
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.consortia_id !== undefined) patch.consortia_id = input.consortia_id;
  if (input.active !== undefined) patch.active = input.active;

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_hotel_partner_perks")
        .insert({
          entity_id: input.entity_id,
          perk_key: input.perk_key,
          label: input.label.trim(),
          ...patch,
        })
        .select(PERK_COLUMNS)
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbHotelPartnerPerk;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_hotel_partner_perks")
      .update(patch)
      .eq("id", existing.id)
      .select(PERK_COLUMNS)
      .single(),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return data as KbHotelPartnerPerk;
}

// -----------------------------------------------------------------------------
// Amenities
// -----------------------------------------------------------------------------

export async function findKbAmenityCatalog(
  amenityKey: string,
): Promise<KbAmenityCatalog | null> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_amenity_catalog")
      .select(AMENITY_COLUMNS)
      .eq("amenity_key", amenityKey)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbAmenityCatalog | null;
}

export type UpsertKbAmenityCatalogInput = {
  /** Must match ^[a-z][a-z0-9_]*$ (DB check). */
  amenity_key: string;
  label: string;
  category?: string | null;
  active?: boolean;
};

export async function upsertKbAmenityCatalog(
  input: UpsertKbAmenityCatalogInput,
): Promise<KbAmenityCatalog> {
  const row: Record<string, unknown> = {
    amenity_key: input.amenity_key,
    label: input.label.trim(),
  };
  if (input.category !== undefined) row.category = input.category;
  if (input.active !== undefined) row.active = input.active;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_amenity_catalog")
      .upsert(row, { onConflict: "amenity_key" })
      .select(AMENITY_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as KbAmenityCatalog;
}

export async function findKbEntityAmenityLink(
  entityId: string,
  amenityKey: string,
): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_amenities")
      .select("amenity_key")
      .eq("entity_id", entityId)
      .eq("amenity_key", amenityKey)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data != null;
}

/** active=true → insert link (idempotent); active=false → delete link. */
export async function upsertKbEntityAmenity(
  entityId: string,
  amenityKey: string,
  active = true,
): Promise<void> {
  const supabase = getServiceClient();

  if (!active) {
    const { error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_entity_amenities")
        .delete()
        .eq("entity_id", entityId)
        .eq("amenity_key", amenityKey),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return;
  }

  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entity_amenities")
      .upsert(
        { entity_id: entityId, amenity_key: amenityKey },
        { onConflict: "entity_id,amenity_key", ignoreDuplicates: true },
      ),
  );
  if (error) {
    throw dbQueryError(error);
  }
}

// -----------------------------------------------------------------------------
// Nearby POIs
// -----------------------------------------------------------------------------

export async function findNearbyPoiMatch(
  entityId: string,
  name: string,
  poiType: KbNearbyPoiType,
): Promise<KbNearbyPoi | null> {
  const text = name.trim();
  if (!text) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_nearby_pois")
      .select(POI_COLUMNS)
      .eq("entity_id", entityId)
      .eq("poi_type", poiType),
  );

  if (error) {
    throw dbQueryError(error);
  }

  const matches = ((data ?? []) as KbNearbyPoi[]).filter((p) =>
    sameText(p.name, text),
  );
  return matches.find((p) => p.active) ?? matches[0] ?? null;
}

/** True when hotel already has this poi_type under a different name (rename orphan risk). */
export async function hasNearbyPoiOtherName(
  entityId: string,
  name: string,
  poiType: KbNearbyPoiType,
): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_nearby_pois")
      .select(POI_COLUMNS)
      .eq("entity_id", entityId)
      .eq("poi_type", poiType),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return ((data ?? []) as KbNearbyPoi[]).some((p) => !sameText(p.name, name));
}

export type UpsertKbNearbyPoiInput = {
  entity_id: string;
  name: string;
  poi_type: KbNearbyPoiType;
  distance_text?: string | null;
  distance_m?: number | null;
  /** lat + lng must be set together (DB check). */
  lat?: number | null;
  lng?: number | null;
  sort_order?: number;
  active?: boolean;
};

export async function upsertKbNearbyPoi(
  input: UpsertKbNearbyPoiInput,
): Promise<KbNearbyPoi> {
  const existing = await findNearbyPoiMatch(
    input.entity_id,
    input.name,
    input.poi_type,
  );

  const patch: Record<string, unknown> = {};
  if (input.distance_text !== undefined) patch.distance_text = input.distance_text;
  if (input.distance_m !== undefined) patch.distance_m = input.distance_m;
  if (input.lat !== undefined && input.lng !== undefined) {
    patch.latitude = input.lat;
    patch.longitude = input.lng;
  }
  if (input.sort_order !== undefined) patch.sort_order = input.sort_order;
  if (input.active !== undefined) patch.active = input.active;

  const supabase = getServiceClient();

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_nearby_pois")
        .insert({
          entity_id: input.entity_id,
          name: input.name.trim(),
          poi_type: input.poi_type,
          ...patch,
        })
        .select(POI_COLUMNS)
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbNearbyPoi;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_nearby_pois")
      .update(patch)
      .eq("id", existing.id)
      .select(POI_COLUMNS)
      .single(),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return data as KbNearbyPoi;
}

// -----------------------------------------------------------------------------
// Customer feedback (import upsert by hotel+rating+travel_date+comments)
// -----------------------------------------------------------------------------

export type UpsertKbCustomerFeedbackImportInput = {
  entity_id: string;
  rating: number;
  comments?: string | null;
  visibility: KbFeedbackVisibility;
  travel_date?: string | null;
  trip_style?: KbTripStyle | null;
  /** Frozen keys: cleanliness, facilities, food, location, value, child_friendliness. */
  category_scores?: Record<string, number>;
};

function sameFeedbackText(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}

/**
 * Match import feedback by hotel + rating + travel_date + comments
 * so re-import updates instead of duplicating.
 */
export async function findKbCustomerFeedbackImportMatch(input: {
  entity_id: string;
  rating: number;
  comments?: string | null;
  travel_date?: string | null;
}): Promise<KbCustomerFeedback | null> {
  const supabase = getServiceClient();
  let query = supabase
    .from("kb_customer_feedback")
    .select(FEEDBACK_COLUMNS)
    .eq("entity_id", input.entity_id)
    .eq("rating", input.rating)
    .limit(40);

  if (input.travel_date) {
    query = query.eq("travel_date", input.travel_date);
  } else {
    query = query.is("travel_date", null);
  }

  const { data, error } = await runSupabaseQuery(() => query);
  if (error) {
    throw dbQueryError(error);
  }

  const rows = (data ?? []) as KbCustomerFeedback[];
  return (
    rows.find((row) => sameFeedbackText(row.comments, input.comments)) ?? null
  );
}

/** Insert or update matched feedback (dedupe on re-import). */
export async function upsertKbCustomerFeedbackImport(
  input: UpsertKbCustomerFeedbackImportInput,
): Promise<{ row: KbCustomerFeedback; action: "create" | "update" }> {
  const existing = await findKbCustomerFeedbackImportMatch({
    entity_id: input.entity_id,
    rating: input.rating,
    comments: input.comments,
    travel_date: input.travel_date,
  });
  const supabase = getServiceClient();

  if (existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_customer_feedback")
        .update({
          comments: input.comments ?? null,
          visibility: input.visibility,
          trip_style: input.trip_style ?? null,
          category_scores: input.category_scores ?? {},
        })
        .eq("id", existing.id)
        .select(FEEDBACK_COLUMNS)
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return { row: data as KbCustomerFeedback, action: "update" };
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_customer_feedback")
      .insert({
        entity_id: input.entity_id,
        rating: input.rating,
        comments: input.comments ?? null,
        visibility: input.visibility,
        travel_date: input.travel_date ?? null,
        trip_style: input.trip_style ?? null,
        category_scores: input.category_scores ?? {},
        category_tags: [],
        advisor_reviewed: false,
        used_in_advisor_take: false,
      })
      .select(FEEDBACK_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return { row: data as KbCustomerFeedback, action: "create" };
}

// -----------------------------------------------------------------------------
// Property reports
// -----------------------------------------------------------------------------

export async function findPropertyReportByEntityAndTitle(
  entityId: string,
  title: string,
): Promise<KbPropertyReport | null> {
  const text = title.trim();
  if (!text) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_property_reports")
      .select(REPORT_COLUMNS)
      .eq("entity_id", entityId),
  );

  if (error) {
    throw dbQueryError(error);
  }

  const matches = ((data ?? []) as KbPropertyReport[]).filter((r) =>
    sameText(r.title, text),
  );
  return matches.find((r) => r.status !== "archived") ?? matches[0] ?? null;
}

export type UpsertKbPropertyReportInput = {
  entity_id: string;
  title: string;
  body: string;
  status: KbPropertyReportStatus;
  kb_tier?: KbTier;
  /** team_members.id — Excel author UUID or signed-in import admin. */
  author_id?: string | null;
};

export async function upsertKbPropertyReport(
  input: UpsertKbPropertyReportInput,
): Promise<KbPropertyReport> {
  const existing = await findPropertyReportByEntityAndTitle(
    input.entity_id,
    input.title,
  );
  const supabase = getServiceClient();

  const fields: Record<string, unknown> = {
    title: input.title.trim(),
    body: input.body.trim(),
    status: input.status,
  };
  if (input.kb_tier !== undefined) fields.kb_tier = input.kb_tier;
  if (input.author_id !== undefined) fields.author_id = input.author_id;

  if (!existing) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("kb_property_reports")
        .insert({ entity_id: input.entity_id, ...fields })
        .select(REPORT_COLUMNS)
        .single(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as KbPropertyReport;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("kb_property_reports")
      .update(fields)
      .eq("id", existing.id)
      .select(REPORT_COLUMNS)
      .single(),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return data as KbPropertyReport;
}

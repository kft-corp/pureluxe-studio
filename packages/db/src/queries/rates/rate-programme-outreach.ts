/**
 * Programme-rate outreach (053): settings, miss log, dedupe claim, send log,
 * and the Atlas KB lookups the notifier needs (hotel entities + contacts).
 *
 * Service role only. Never throws for "nothing found" — returns null / [].
 */
import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  KbEntity,
  KbEntityContact,
  Property,
  RateProgrammeOutreachSetting,
  RateProgrammeOutreachStatus,
} from "../../schema";

const SETTING_KEY = "rate_programme_outreach";

export const DEFAULT_RATE_PROGRAMME_OUTREACH: RateProgrammeOutreachSetting = {
  enabled: true,
  dedupe_days: 30,
  pcc: null,
  iata: null,
  cc: [],
  programmes: ["V2M"],
};

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function nonBlank(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Parse company_settings.rate_programme_outreach jsonb. Missing row = defaults. */
export function parseRateProgrammeOutreachSetting(
  value: unknown,
): RateProgrammeOutreachSetting {
  const raw = asObject(value);
  const d = DEFAULT_RATE_PROGRAMME_OUTREACH;
  const days = raw.dedupe_days;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : d.enabled,
    dedupe_days:
      typeof days === "number" && Number.isFinite(days) && days >= 1
        ? Math.floor(days)
        : d.dedupe_days,
    pcc: nonBlank(raw.pcc),
    iata: nonBlank(raw.iata),
    cc: stringList(raw.cc, d.cc),
    programmes: stringList(raw.programmes, d.programmes),
  };
}

export async function getRateProgrammeOutreachSetting(): Promise<RateProgrammeOutreachSetting> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("company_settings")
      .select("value")
      .eq("key", SETTING_KEY)
      .maybeSingle(),
  );
  if (error) throw dbQueryError(error);
  return parseRateProgrammeOutreachSetting(
    (data as { value?: unknown } | null)?.value,
  );
}

/** Hotel + its active Atlas KB hotel entities, with active contacts per entity. */
export type ProgrammeOutreachHotel = {
  property: Pick<Property, "id" | "name" | "reservations_email">;
  entities: Array<{
    entity: Pick<KbEntity, "id" | "name" | "brand" | "source_name">;
    guide_partner: string | null;
    contacts: KbEntityContact[];
  }>;
};

export async function loadProgrammeOutreachHotel(
  propertyId: string,
): Promise<ProgrammeOutreachHotel | null> {
  const supabase = getServiceClient();

  const { data: property, error: propertyError } = await runSupabaseQuery(() =>
    supabase
      .from("properties")
      .select("id, name, reservations_email")
      .eq("id", propertyId)
      .maybeSingle(),
  );
  if (propertyError) throw dbQueryError(propertyError);
  if (!property) return null;

  const { data: entityRows, error: entityError } = await runSupabaseQuery(() =>
    supabase
      .from("kb_entities")
      .select("id, name, brand, source_name")
      .eq("property_id", propertyId)
      .eq("entity_type", "hotel")
      .eq("active", true)
      .limit(10),
  );
  if (entityError) throw dbQueryError(entityError);

  const entities = (entityRows ?? []) as Array<
    Pick<KbEntity, "id" | "name" | "brand" | "source_name">
  >;
  const ids = entities.map((row) => row.id);

  let details: Array<{ entity_id: string; guide_partner: string | null }> = [];
  let contacts: KbEntityContact[] = [];
  if (ids.length > 0) {
    const [detailsRes, contactsRes] = await Promise.all([
      runSupabaseQuery(() =>
        supabase
          .from("kb_hotel_details")
          .select("entity_id, guide_partner")
          .in("entity_id", ids),
      ),
      runSupabaseQuery(() =>
        supabase
          .from("kb_entity_contacts")
          .select("*")
          .in("entity_id", ids)
          .eq("active", true),
      ),
    ]);
    if (detailsRes.error) throw dbQueryError(detailsRes.error);
    if (contactsRes.error) throw dbQueryError(contactsRes.error);
    details = (detailsRes.data ?? []) as typeof details;
    contacts = (contactsRes.data ?? []) as KbEntityContact[];
  }

  return {
    property: property as ProgrammeOutreachHotel["property"],
    entities: entities.map((entity) => ({
      entity,
      guide_partner:
        details.find((row) => row.entity_id === entity.id)?.guide_partner ??
        null,
      contacts: contacts.filter((row) => row.entity_id === entity.id),
    })),
  };
}

export type InsertRateProgrammeMissInput = {
  programme_code: string;
  programme_label: string;
  property_id: string;
  kb_entity_id: string | null;
  hotel_name: string;
  sabre_hotel_code: string;
  pcc: string;
  check_in: string;
  check_out: string;
  public_rate_count: number;
};

export async function insertRateProgrammeMiss(
  input: InsertRateProgrammeMissInput,
): Promise<{ id: string }> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_misses")
      .insert(input)
      .select("id")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return data as { id: string };
}

export async function linkRateProgrammeMissToOutreach(
  missId: string,
  outreachId: string,
): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_misses")
      .update({ outreach_id: outreachId })
      .eq("id", missId),
  );
  if (error) throw dbQueryError(error);
}

/**
 * Atomically claim the right to email this hotel for this programme.
 * True only when nothing was claimed inside the last `dedupeDays` days.
 * Two concurrent searches can never both get true.
 */
export async function claimRateProgrammeOutreach(input: {
  programme_code: string;
  property_id: string;
  dedupe_days: number;
  now?: Date;
}): Promise<boolean> {
  const supabase = getServiceClient();
  const now = input.now ?? new Date();
  const cutoff = new Date(
    now.getTime() - input.dedupe_days * 24 * 60 * 60 * 1000,
  );

  const { error: seedError } = await runSupabaseQuery(() =>
    supabase.from("rate_programme_outreach_state").upsert(
      {
        programme_code: input.programme_code,
        property_id: input.property_id,
      },
      { onConflict: "programme_code,property_id", ignoreDuplicates: true },
    ),
  );
  if (seedError) throw dbQueryError(seedError);

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_outreach_state")
      .update({ last_claimed_at: now.toISOString() })
      .eq("programme_code", input.programme_code)
      .eq("property_id", input.property_id)
      .lt("last_claimed_at", cutoff.toISOString())
      .select("programme_code"),
  );
  if (error) throw dbQueryError(error);
  return (data ?? []).length > 0;
}

/** Give a claim back (send failed or no contact) so a later miss can retry. */
export async function releaseRateProgrammeOutreach(input: {
  programme_code: string;
  property_id: string;
}): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_outreach_state")
      .update({ last_claimed_at: new Date(0).toISOString() })
      .eq("programme_code", input.programme_code)
      .eq("property_id", input.property_id),
  );
  if (error) throw dbQueryError(error);
}

export async function markRateProgrammeOutreachSent(input: {
  programme_code: string;
  property_id: string;
}): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_outreach_state")
      .update({ last_sent_at: new Date().toISOString() })
      .eq("programme_code", input.programme_code)
      .eq("property_id", input.property_id),
  );
  if (error) throw dbQueryError(error);
}

export type InsertRateProgrammeOutreachInput = {
  programme_code: string;
  property_id: string;
  hotel_name: string;
  status: RateProgrammeOutreachStatus;
  to_emails?: string[];
  cc_emails?: string[];
  subject?: string | null;
  body?: string | null;
  provider_id?: string | null;
  error?: string | null;
  sent_at?: string | null;
};

export async function insertRateProgrammeOutreach(
  input: InsertRateProgrammeOutreachInput,
): Promise<{ id: string }> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("rate_programme_outreach")
      .insert({
        programme_code: input.programme_code,
        property_id: input.property_id,
        hotel_name: input.hotel_name,
        status: input.status,
        to_emails: input.to_emails ?? [],
        cc_emails: input.cc_emails ?? [],
        subject: input.subject ?? null,
        body: input.body ?? null,
        provider_id: input.provider_id ?? null,
        error: input.error ?? null,
        sent_at: input.sent_at ?? null,
      })
      .select("id")
      .single(),
  );
  if (error) throw dbQueryError(error);
  return data as { id: string };
}

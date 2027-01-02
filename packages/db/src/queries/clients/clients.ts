import type {
  CreateClientInput,
  ListClientsQuery,
  UpdateClientInput,
} from "@pureluxe/shared";

import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type { Client, ClientTierSummary } from "../../schema";
import { escapeIlike } from "../../utils/ilike";
import { searchFamilies } from "./client-profile";
import { findClientTierBySlug } from "./client-tiers";

const CLIENT_COLUMNS =
  "id, display_name, title, first_name, last_name, legal_name, email, phone, whatsapp, preferred_contact_method, preferred_language, timezone, nationality, date_of_birth, gender, city_of_residence, company, address_line_1, address_line_2, address_city, address_state, address_postal_code, address_country, relationship_owner_id, tier_id, client_since, last_verified_date, referred_by_client_id, important_dates, guest_notes, internal_notes, source, review_status, reviewed_by_id, reviewed_at, profile_completeness, avatar_url, agency_client_code, pan_number, contact_optional, active, is_demo, merged_into_client_id, deactivated_at, deactivated_by_id, created_by_id, updated_by_id, created_at, updated_at";

const TIER_EMBED = "client_tiers(id, slug, label, rank)";

const DIRECTORY_SELECT =
  `id, display_name, email, phone, preferred_contact_method, tier_id, review_status, client_since, profile_completeness, relationship_owner_id, created_at, updated_at, active, ${TIER_EMBED}, family_members(role, families(name))`;

const DIRECTORY_SELECT_HAS_FAMILY =
  `id, display_name, email, phone, preferred_contact_method, tier_id, review_status, client_since, profile_completeness, relationship_owner_id, created_at, updated_at, active, ${TIER_EMBED}, family_members!inner(role, families(name))`;

export type ClientDirectoryRow = Pick<
  Client,
  | "id"
  | "display_name"
  | "email"
  | "phone"
  | "preferred_contact_method"
  | "tier_id"
  | "review_status"
  | "client_since"
  | "profile_completeness"
  | "relationship_owner_id"
  | "created_at"
  | "updated_at"
  | "active"
> & {
  tier: ClientTierSummary;
  family_name: string | null;
  family_role: string | null;
};

export type ListClientsResult = {
  clients: ClientDirectoryRow[];
  total: number;
  limit: number;
  offset: number;
};

/** Create payload plus Studio lifecycle fields. */
export type InsertClientInput = CreateClientInput & {
  tier_id: string;
  source: Client["source"];
  review_status: Client["review_status"];
  reviewed_by_id: string | null;
  reviewed_at: string | null;
  profile_completeness: number;
  created_by_id: string;
  updated_by_id: string;
  relationship_owner_id: string | null;
};

/** Patch payload plus id / actor. Completeness is optional (RPC may update it). */
export type UpdateClientRecord = UpdateClientInput & {
  id: string;
  profile_completeness?: number;
  updated_by_id: string;
};

/** Advisor crumb search — name, contact, company, city, desk code (not full street). */
function contactSearchFilter(q: string): string {
  const pattern = `%${escapeIlike(q)}%`.replaceAll('"', '\\"');
  return [
    `display_name.ilike."${pattern}"`,
    `first_name.ilike."${pattern}"`,
    `last_name.ilike."${pattern}"`,
    `legal_name.ilike."${pattern}"`,
    `email.ilike."${pattern}"`,
    `phone.ilike."${pattern}"`,
    `whatsapp.ilike."${pattern}"`,
    `company.ilike."${pattern}"`,
    `city_of_residence.ilike."${pattern}"`,
    `address_city.ilike."${pattern}"`,
    `agency_client_code.ilike."${pattern}"`,
  ].join(",");
}

function ilikePattern(value: string): string {
  return `%${escapeIlike(value)}%`;
}

function parseTierEmbed(value: unknown): ClientTierSummary {
  const row = Array.isArray(value) ? value[0] : value;
  const tier = row as ClientTierSummary | null | undefined;
  if (!tier?.id || !tier.slug) {
    return {
      id: "",
      slug: "regular",
      label: "Regular",
      rank: 1,
    };
  }
  return {
    id: tier.id,
    slug: tier.slug,
    label: tier.label,
    rank: Number(tier.rank ?? 1),
  };
}

function toDirectoryRow(row: Record<string, unknown>): ClientDirectoryRow {
  const memberships = row.family_members as
    | Array<{
        role: string;
        families: { name: string } | { name: string }[] | null;
      }>
    | null
    | undefined;

  const membership = Array.isArray(memberships) ? memberships[0] : null;
  const family = membership?.families;
  const familyName = Array.isArray(family)
    ? (family[0]?.name ?? null)
    : (family?.name ?? null);

  const tier = parseTierEmbed(row.client_tiers);

  return {
    id: row.id as string,
    display_name: row.display_name as string,
    email: (row.email as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    preferred_contact_method:
      (row.preferred_contact_method as Client["preferred_contact_method"]) ??
      null,
    tier_id: (row.tier_id as string) || tier.id,
    tier,
    review_status: row.review_status as Client["review_status"],
    client_since: (row.client_since as string | null) ?? null,
    profile_completeness: Number(row.profile_completeness ?? 0),
    relationship_owner_id: (row.relationship_owner_id as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    active: Boolean(row.active),
    family_name: familyName,
    family_role: membership?.role ?? null,
  };
}

/** One client by id, or null. */
export async function findClientById(clientId: string): Promise<Client | null> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .select(CLIENT_COLUMNS)
      .eq("id", clientId)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data as unknown as Client | null) ?? null;
}

/** Lookup by desk workbook client_id (KFTC000001). */
export async function findClientByAgencyClientCode(
  agencyClientCode: string,
): Promise<Client | null> {
  const code = agencyClientCode.trim().toUpperCase();
  if (!code) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .select(CLIENT_COLUMNS)
      .eq("agency_client_code", code)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return (data as unknown as Client | null) ?? null;
}

/** Lightweight id → display_name map for profile embeds (one query). */
export async function findClientDisplayNamesByIds(
  clientIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(clientIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return new Map();
  }

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase.from("clients").select("id, display_name").in("id", uniqueIds),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return new Map(
    ((data as Array<{ id: string; display_name: string }> | null) ?? []).map(
      (row) => [row.id, row.display_name],
    ),
  );
}

/** Active client ids whose display_name matches (directory search). */
export async function findClientIdsByDisplayName(
  q: string,
  limit = 50,
): Promise<string[]> {
  const trimmed = q.trim();
  if (!trimmed) return [];

  const pattern = `%${escapeIlike(trimmed)}%`;
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .select("id")
      .eq("active", true)
      .eq("is_demo", false)
      .ilike("display_name", pattern)
      .limit(limit),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return ((data as Array<{ id: string }> | null) ?? []).map((row) => row.id);
}

/** Directory list — search, chips + advanced filters, sort, paginate. */
export async function listClients(
  query: ListClientsQuery & { actorMemberId?: string | null },
): Promise<ListClientsResult> {
  const supabase = getServiceClient();
  const {
    q,
    filters,
    tier,
    review_status,
    has_family,
    missing_contact,
    owner,
    sources,
    completeness,
    created_from,
    created_to,
    sort,
    limit,
    offset,
    actorMemberId,
  } = query;

  // Bookings not shipped yet — spend / last-booking sorts use created_at.
  const orderColumn =
    sort === "name_desc" || sort === "name_asc"
      ? "display_name"
      : "created_at";
  const ascending = sort === "name_asc";

  const select =
    has_family || filters.includes("has_family")
      ? DIRECTORY_SELECT_HAS_FAMILY
      : DIRECTORY_SELECT;

  let tierIdFilter: string | null = null;
  if (tier !== "any") {
    const matched = await findClientTierBySlug(tier);
    tierIdFilter = matched?.id ?? "00000000-0000-0000-0000-000000000000";
  }

  const { data, error, count } = await runSupabaseQuery(() => {
    let request = supabase
      .from("clients")
      .select(select, { count: "estimated" })
      .eq("active", true);

    if (q) {
      request = request.or(contactSearchFilter(q));
    }

    if (tierIdFilter) {
      request = request.eq("tier_id", tierIdFilter);
    }

    if (review_status !== "any") {
      request = request.eq("review_status", review_status);
    }

    if (missing_contact || filters.includes("missing_contact")) {
      request = request.is("email", null).is("phone", null);
    }

    if (sources.length > 0) {
      request = request.in("source", sources);
    }

    if (completeness === "under_25") {
      request = request.lt("profile_completeness", 25);
    } else if (completeness === "under_50") {
      request = request.lt("profile_completeness", 50);
    } else if (completeness === "under_75") {
      request = request.lt("profile_completeness", 75);
    } else if (completeness === "complete") {
      request = request.eq("profile_completeness", 100);
    }

    if (created_from) {
      request = request.gte("created_at", `${created_from}T00:00:00.000Z`);
    }
    if (created_to) {
      request = request.lte("created_at", `${created_to}T23:59:59.999Z`);
    }

    // Owner: panel wins over Me chip when panel is not "any".
    const wantsMine = filters.includes("mine");
    if (owner === "unassigned") {
      request = request.is("relationship_owner_id", null);
    } else if (owner === "me" || (owner === "any" && wantsMine)) {
      if (actorMemberId) {
        request = request.eq("relationship_owner_id", actorMemberId);
      }
    } else if (owner !== "any") {
      request = request.eq("relationship_owner_id", owner);
    }

    return request
      .order(orderColumn, { ascending })
      .range(offset, offset + limit - 1);
  });

  if (error) {
    throw dbQueryError(error);
  }

  const clients = (
    (data as unknown as Record<string, unknown>[] | null) ?? []
  ).map(toDirectoryRow);

  return {
    clients,
    total: count ?? clients.length,
    limit,
    offset,
  };
}

type ClientSearchRow = Pick<
  Client,
  | "id"
  | "display_name"
  | "email"
  | "phone"
  | "tier_id"
  | "review_status"
  | "company"
  | "city_of_residence"
  | "agency_client_code"
> & { tier: ClientTierSummary; family_id: string | null };

const EMPTY_CLIENT_SEARCH = { clients: [] as ClientSearchRow[], total: 0 };
/** Rank on this many matches, then keep `limit`. Exact name/contact must not be cut by A–Z. */
const CLIENT_SEARCH_RANK_SCAN = 1000;

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** Lower is better: exact name, then phone/email/code, then name starts with, then the rest. */
function clientSearchRank(
  q: string,
  row: {
    display_name: string;
    first_name: string | null;
    last_name: string | null;
    legal_name: string | null;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    agency_client_code: string | null;
  },
): number {
  const query = normalizeSearchText(q);
  const display = normalizeSearchText(row.display_name);
  const legal = row.legal_name ? normalizeSearchText(row.legal_name) : "";
  const fullName = [row.first_name, row.last_name]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");
  const joined = fullName ? normalizeSearchText(fullName) : "";

  if (display === query || legal === query || joined === query) return 0;

  const email = row.email ? normalizeSearchText(row.email) : "";
  const code = row.agency_client_code ? normalizeSearchText(row.agency_client_code) : "";
  if (email === query || code === query) return 1;

  const queryDigits = digitsOnly(q);
  if (queryDigits.length >= 6) {
    const phoneDigits = row.phone ? digitsOnly(row.phone) : "";
    const whatsappDigits = row.whatsapp ? digitsOnly(row.whatsapp) : "";
    if (
      phoneDigits === queryDigits ||
      whatsappDigits === queryDigits ||
      phoneDigits.endsWith(queryDigits) ||
      whatsappDigits.endsWith(queryDigits)
    ) {
      return 1;
    }
  }

  if (display.startsWith(query)) return 2;
  return 3;
}

/** Autocomplete — max 10 for Trip Builder / mid-call. `total` is every match, not only the page. */
export async function searchClients(input: {
  /** Free-text crumb; optional when city / company / householdName is set. */
  q?: string;
  limit: number;
  /** Optional tier slug filter (regular | vip | vvip). */
  tier?: "regular" | "vip" | "vvip";
  /** Optional household id — only members of that family. */
  householdId?: string;
  /** Resolve households by name, then restrict to those members. */
  householdName?: string;
  /** Only the advisor's owned clients. */
  owner?: "mine";
  /** Required when owner is mine. */
  actorMemberId?: string | null;
  /** Residence / address city fragment. */
  city?: string;
  /** Company name fragment. */
  company?: string;
  /** ISO 3166-1 alpha-2 nationality. */
  nationality?: string;
}): Promise<{ clients: ClientSearchRow[]; total: number }> {
  const supabase = getServiceClient();
  const tierRow = input.tier ? await findClientTierBySlug(input.tier) : null;
  const q = input.q?.trim() ?? "";
  // Never return an unfiltered client directory from autocomplete.
  if (
    !q &&
    !input.householdId &&
    !input.householdName?.trim() &&
    !input.city?.trim() &&
    !input.company?.trim()
  ) {
    return EMPTY_CLIENT_SEARCH;
  }

  let householdIds: string[] | null = null;
  if (input.householdId) {
    householdIds = [input.householdId];
  } else if (input.householdName?.trim()) {
    const families = await searchFamilies(input.householdName.trim());
    if (families.length === 0) {
      return EMPTY_CLIENT_SEARCH;
    }
    householdIds = families.map((family) => family.family_id);
  }

  const needsFamilyInner = householdIds != null && householdIds.length > 0;

  let query = supabase
    .from("clients")
    .select(
      `id, display_name, first_name, last_name, legal_name, email, phone, whatsapp, tier_id, review_status, company, city_of_residence, agency_client_code, ${TIER_EMBED}, family_members${
        needsFamilyInner ? "!inner" : ""
      }(family_id)`,
      { count: "exact" },
    )
    .eq("active", true);

  if (q) {
    query = query.or(contactSearchFilter(q));
  }

  if (tierRow?.id) {
    query = query.eq("tier_id", tierRow.id);
  }
  if (householdIds?.length === 1) {
    query = query.eq("family_members.family_id", householdIds[0]!);
  } else if (householdIds && householdIds.length > 1) {
    query = query.in("family_members.family_id", householdIds);
  }
  if (input.owner === "mine" && input.actorMemberId) {
    query = query.eq("relationship_owner_id", input.actorMemberId);
  }
  if (input.city?.trim()) {
    const city = ilikePattern(input.city.trim()).replaceAll('"', '\\"');
    query = query.or(
      `city_of_residence.ilike."${city}",address_city.ilike."${city}"`,
    );
  }
  if (input.company?.trim()) {
    query = query.ilike("company", ilikePattern(input.company.trim()));
  }
  if (input.nationality?.trim()) {
    query = query.eq("nationality", input.nationality.trim().toUpperCase());
  }

  const { data, error, count } = await runSupabaseQuery(() =>
    query
      .order("display_name", { ascending: true })
      .limit(q ? CLIENT_SEARCH_RANK_SCAN : input.limit),
  );

  if (error) {
    throw dbQueryError(error);
  }

  const ranked = ((data as Record<string, unknown>[] | null) ?? []).map((row) => {
    const tier = parseTierEmbed(row.client_tiers);
    const memberships = row.family_members as
      | Array<{ family_id: string }>
      | null
      | undefined;
    const familyId = memberships?.[0]?.family_id ?? null;
    const client = {
      id: row.id as string,
      display_name: row.display_name as string,
      email: (row.email as string | null) ?? null,
      phone: (row.phone as string | null) ?? null,
      tier_id: (row.tier_id as string) || tier.id,
      tier,
      review_status: row.review_status as Client["review_status"],
      company: (row.company as string | null) ?? null,
      city_of_residence: (row.city_of_residence as string | null) ?? null,
      agency_client_code: (row.agency_client_code as string | null) ?? null,
      family_id: familyId,
    };
    return {
      client,
      rank: q
        ? clientSearchRank(q, {
            display_name: client.display_name,
            first_name: (row.first_name as string | null) ?? null,
            last_name: (row.last_name as string | null) ?? null,
            legal_name: (row.legal_name as string | null) ?? null,
            email: client.email,
            phone: client.phone,
            whatsapp: (row.whatsapp as string | null) ?? null,
            agency_client_code: client.agency_client_code,
          })
        : 3,
    };
  });

  ranked.sort((left, right) => {
    if (left.rank !== right.rank) return left.rank - right.rank;
    return left.client.display_name.localeCompare(right.client.display_name);
  });

  return {
    clients: ranked.slice(0, input.limit).map((row) => row.client),
    total: count ?? ranked.length,
  };
}

/** Insert a client row. */
export async function insertClient(input: InsertClientInput): Promise<Client> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .insert({
        display_name: input.display_name,
        title: input.title ?? null,
        first_name: input.first_name ?? null,
        last_name: input.last_name ?? null,
        legal_name: input.legal_name ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        whatsapp: input.whatsapp ?? null,
        preferred_contact_method: input.preferred_contact_method ?? null,
        preferred_language: input.preferred_language ?? null,
        timezone: input.timezone ?? null,
        nationality: input.nationality ?? null,
        date_of_birth: input.date_of_birth ?? null,
        gender: input.gender ?? null,
        city_of_residence: input.city_of_residence ?? null,
        company: input.company ?? null,
        address_line_1: input.address_line_1 ?? null,
        address_line_2: input.address_line_2 ?? null,
        address_city: input.address_city ?? null,
        address_state: input.address_state ?? null,
        address_postal_code: input.address_postal_code ?? null,
        address_country: input.address_country ?? null,
        relationship_owner_id: input.relationship_owner_id,
        tier_id: input.tier_id,
        client_since: input.client_since ?? null,
        last_verified_date: input.last_verified_date ?? null,
        referred_by_client_id: input.referred_by_client_id ?? null,
        important_dates: input.important_dates ?? [],
        guest_notes: input.guest_notes ?? null,
        internal_notes: input.internal_notes ?? null,
        source: input.source,
        review_status: input.review_status,
        reviewed_by_id: input.reviewed_by_id,
        reviewed_at: input.reviewed_at,
        profile_completeness: input.profile_completeness,
        avatar_url: input.avatar_url ?? null,
        agency_client_code: input.agency_client_code?.trim().toUpperCase() || null,
        pan_number: input.pan_number ?? null,
        contact_optional: input.contact_optional ?? false,
        created_by_id: input.created_by_id,
        updated_by_id: input.updated_by_id,
      })
      .select(CLIENT_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as unknown as Client;
}

/** Update active client fields. */
export async function updateClient(
  input: UpdateClientRecord,
): Promise<Client> {
  const supabase = getServiceClient();
  const { id, updated_by_id, profile_completeness, ...patch } = input;
  const { tier_slug: _ignored, ...safePatch } = patch as UpdateClientInput & {
    tier_slug?: string;
  };

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .update({
        ...safePatch,
        ...(profile_completeness !== undefined
          ? { profile_completeness }
          : {}),
        updated_by_id,
      })
      .eq("id", id)
      .eq("active", true)
      .select(CLIENT_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as unknown as Client;
}

/** Soft-deactivate a client. */
export async function deactivateClient(input: {
  id: string;
  deactivatedById: string;
}): Promise<Client> {
  const supabase = getServiceClient();
  const now = new Date().toISOString();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .update({
        active: false,
        deactivated_at: now,
        deactivated_by_id: input.deactivatedById,
        updated_by_id: input.deactivatedById,
      })
      .eq("id", input.id)
      .eq("active", true)
      .select(CLIENT_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as unknown as Client;
}

/** Mark a pending client as approved. */
export async function approveClientRecord(input: {
  id: string;
  reviewedById: string;
}): Promise<Client> {
  const supabase = getServiceClient();
  const now = new Date().toISOString();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("clients")
      .update({
        review_status: "approved",
        reviewed_by_id: input.reviewedById,
        reviewed_at: now,
        updated_by_id: input.reviewedById,
      })
      .eq("id", input.id)
      .eq("active", true)
      .eq("review_status", "pending")
      .select(CLIENT_COLUMNS)
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as unknown as Client;
}

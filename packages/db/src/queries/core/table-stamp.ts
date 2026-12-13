import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";

type StampTable = {
  table: string;
  idColumn?: string;
  timeColumn?: string;
};

async function readOneTableStamp(input: StampTable): Promise<string> {
  const supabase = getServiceClient();
  const idColumn = input.idColumn ?? "id";
  const timeColumn = input.timeColumn ?? "updated_at";

  const [{ count, error: countError }, latest] = await Promise.all([
    runSupabaseQuery(() =>
      supabase.from(input.table).select(idColumn, { count: "exact", head: true }),
    ),
    runSupabaseQuery(() =>
      supabase
        .from(input.table)
        .select(timeColumn)
        .order(timeColumn, { ascending: false })
        .limit(1),
    ),
  ]);

  if (countError) throw dbQueryError(countError);
  if (latest.error) throw dbQueryError(latest.error);

  const row = Array.isArray(latest.data) ? latest.data[0] : null;
  const stampTime =
    row && typeof row === "object" && timeColumn in row
      ? String((row as Record<string, unknown>)[timeColumn] ?? "")
      : "";
  return `${count ?? 0}:${stampTime}`;
}

const stampInflight = new Map<string, Promise<string>>();
const roleStampInflight = new Map<string, Promise<string>>();

function stampKey(tables: StampTable[]): string {
  return tables
    .map(
      (table) =>
        `${table.table}:${table.idColumn ?? "id"}:${table.timeColumn ?? "updated_at"}`,
    )
    .join("|");
}

/** Combined row-count and latest timestamp stamp for one or more tables. */
export async function readTablesStamp(tables: StampTable[]): Promise<string> {
  const key = stampKey(tables);
  const pending = stampInflight.get(key);
  if (pending) return pending;

  const load = Promise.all(tables.map((table) => readOneTableStamp(table)))
    .then((parts) => parts.join("|"))
    .finally(() => {
      stampInflight.delete(key);
    });
  stampInflight.set(key, load);
  return load;
}

const HOTEL_CATALOG_TABLES: StampTable[] = [
  { table: "properties" },
  { table: "property_supplier_codes" },
  { table: "property_contracts" },
  { table: "property_contracted_rates" },
  { table: "property_rate_addons" },
  { table: "property_contract_offers" },
  { table: "property_rate_perks" },
  { table: "kb_entities" },
  { table: "kb_hotel_details", idColumn: "entity_id" },
  { table: "kb_hotel_stay_info", idColumn: "entity_id" },
  { table: "kb_hotel_room_categories" },
];

/** Hotel catalog stamp: properties, Sabre codes, contracts, Atlas hotel rows. */
export async function readHotelCatalogStamp(): Promise<string> {
  return readTablesStamp(HOTEL_CATALOG_TABLES);
}

/** Hotel facts stamp, including contract lines used by hotel_get. */
export async function readHotelFactsStamp(): Promise<string> {
  return readHotelCatalogStamp();
}

/** Discover-place stamp for city geo, airports, and country names. */
export async function readDiscoverPlaceStamp(): Promise<string> {
  return readTablesStamp([
    { table: "kb_cities" },
    { table: "kb_airports" },
    { table: "kb_countries" },
  ]);
}

/** Atlas place-note stamp for countries, cities, facts, hotels, and experiences. */
export async function readAtlasPlaceStamp(): Promise<string> {
  return readTablesStamp([
    { table: "kb_countries" },
    { table: "kb_cities" },
    { table: "kb_country_facts", idColumn: "country_id" },
    { table: "kb_country_season_windows" },
    { table: "kb_country_visa_rules" },
    { table: "kb_destination_facts", idColumn: "city_id" },
    { table: "kb_destination_audience_notes" },
    { table: "kb_entities" },
    { table: "kb_facts" },
    { table: "kb_hotel_details", idColumn: "entity_id" },
    { table: "kb_hotel_stay_info", idColumn: "entity_id" },
    { table: "kb_hotel_room_categories" },
    { table: "kb_restaurant_details", idColumn: "entity_id" },
    { table: "kb_activity_details", idColumn: "entity_id" },
    { table: "kb_itineraries" },
    { table: "kb_itinerary_items" },
    { table: "properties" },
    { table: "property_contracts" },
  ]);
}

/** Native-currency stamp for Atlas countries and cities. */
export async function readCurrencyStamp(): Promise<string> {
  return readTablesStamp([{ table: "kb_countries" }, { table: "kb_cities" }]);
}

/** Active negotiated programme stamp. */
export async function readNegotiatedCodesStamp(): Promise<string> {
  return readTablesStamp([{ table: "negotiated_rate_codes" }]);
}

/** Role grant stamp. Permission or role edits change this value. */
export async function readRolePermissionStamp(roleSlug: string): Promise<string> {
  const role = roleSlug.trim().toLowerCase();
  const pending = roleStampInflight.get(role);
  if (pending) return pending;

  const load = loadRolePermissionStamp(role).finally(() => {
    roleStampInflight.delete(role);
  });
  roleStampInflight.set(role, load);
  return load;
}

async function loadRolePermissionStamp(role: string): Promise<string> {
  const supabase = getServiceClient();
  const [roleRow, grants, permissions] = await Promise.all([
    runSupabaseQuery(() =>
      supabase
        .from("studio_roles")
        .select("updated_at, active, studio_login")
        .eq("slug", role)
        .maybeSingle(),
    ),
    runSupabaseQuery(() =>
      supabase
        .from("studio_role_permissions")
        .select("permission_slug, created_at")
        .eq("role_slug", role),
    ),
    readOneTableStamp({ table: "studio_permissions", idColumn: "slug" }),
  ]);

  if (roleRow.error) throw dbQueryError(roleRow.error);
  if (grants.error) throw dbQueryError(grants.error);

  const grantStamp = (grants.data ?? [])
    .map((row) => `${row.permission_slug}:${row.created_at}`)
    .sort()
    .join(",");
  const roleData = roleRow.data;
  return [
    roleData?.updated_at ?? "",
    roleData?.active === true ? "1" : "0",
    roleData?.studio_login === true ? "1" : "0",
    grantStamp,
    permissions,
  ].join("|");
}

/**
 * Member access stamp: member row, role, and current permission grants.
 * A Studio change to active, role, or grants changes this stamp.
 */
export async function readMemberAccessStamp(
  memberId: string,
  roleSlug: string,
): Promise<string> {
  const supabase = getServiceClient();
  const [member, roleStamp] = await Promise.all([
    runSupabaseQuery(() =>
      supabase
        .from("team_members")
        .select("updated_at, active, role")
        .eq("id", memberId)
        .maybeSingle(),
    ),
    readRolePermissionStamp(roleSlug),
  ]);

  if (member.error) throw dbQueryError(member.error);

  const memberRow = member.data;
  return [
    memberRow?.updated_at ?? "",
    memberRow?.active === true ? "1" : "0",
    memberRow?.role ?? "",
    roleStamp,
  ].join("|");
}

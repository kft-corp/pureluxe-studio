/**
 * Sync Atlas KB hotels (`kb_entities`) -> `properties` + `property_supplier_codes` (Sabre GLOBAL).
 *
 * Strictly uses live Sabre discovery + clear-match confidence gate (`resolveOpenHotelForRates`).
 * Never invents or guesses Sabre codes: `"several"` and `"none"` are skipped and reported.
 *
 * Usage (from repo root):
 *   pnpm --filter @pureluxe/mcp exec tsx scripts/sync-kb-hotels-sabre-codes.ts --city London
 *   pnpm --filter @pureluxe/mcp exec tsx scripts/sync-kb-hotels-sabre-codes.ts --city London --apply
 *   pnpm --filter @pureluxe/mcp exec tsx scripts/sync-kb-hotels-sabre-codes.ts --limit 100 --apply
 */

import { getServiceClient } from "@pureluxe/db";
import { resolveOpenHotelForRates } from "@pureluxe/domain";

import { loadRootEnv } from "../src/load-root-env";

loadRootEnv();

type CliArgs = {
  apply: boolean;
  city: string | null;
  limit: number;
  markNotFound: boolean;
  recheckOffSabre: boolean;
};

function parseArgs(argv: string[]): CliArgs {
  let apply = false;
  let city: string | null = null;
  let limit = 50;
  let markNotFound = false;
  let recheckOffSabre = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") {
      apply = true;
    } else if (arg === "--mark-not-found") {
      markNotFound = true;
    } else if (arg === "--recheck-off-sabre") {
      recheckOffSabre = true;
    } else if (arg === "--city" && argv[i + 1]) {
      city = argv[i + 1]!.trim() || null;
      i += 1;
    } else if (arg === "--limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
      i += 1;
    }
  }

  return { apply, city, limit, markNotFound, recheckOffSabre };
}

type KbHotelRow = {
  id: string;
  name: string;
  city_id: string | null;
  property_id: string | null;
};

type CityRow = {
  id: string;
  name: string;
  country_id: string;
};

type CountryRow = {
  id: string;
  name: string;
  currency_code?: string | null;
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const supabase = getServiceClient();

  console.log(
    `[sync-kb-hotels-sabre] mode=${args.apply ? "APPLY" : "DRY-RUN"} city=${args.city ?? "ALL"} limit=${args.limit}`,
  );

  // 1. Load active cities & countries for geography + native currency.
  const [{ data: citiesData, error: citiesErr }, { data: countriesData, error: countriesErr }] =
    await Promise.all([
      supabase.from("kb_cities").select("id, name, country_id").eq("active", true),
      supabase.from("kb_countries").select("id, name, currency_code").eq("active", true),
    ]);

  if (citiesErr) throw new Error(`Failed to load kb_cities: ${citiesErr.message}`);
  if (countriesErr) throw new Error(`Failed to load kb_countries: ${countriesErr.message}`);

  const cityById = new Map<string, CityRow>();
  const matchingCityIds = new Set<string>();
  for (const row of (citiesData ?? []) as CityRow[]) {
    cityById.set(row.id, row);
    if (args.city && row.name.trim().toLowerCase() === args.city.toLowerCase()) {
      matchingCityIds.add(row.id);
    }
  }

  const countryById = new Map<string, CountryRow>();
  for (const row of (countriesData ?? []) as CountryRow[]) {
    countryById.set(row.id, row);
  }

  if (args.city && matchingCityIds.size === 0) {
    console.log(`[sync-kb-hotels-sabre] No active kb_cities found for "${args.city}".`);
    return;
  }

  // 2. Load active hotel entities.
  let entitiesQuery = supabase
    .from("kb_entities")
    .select("id, name, city_id, property_id")
    .eq("entity_type", "hotel")
    .eq("active", true)
    .order("name", { ascending: true });

  if (args.city) {
    entitiesQuery = entitiesQuery.in("city_id", Array.from(matchingCityIds));
  }

  const { data: entitiesData, error: entitiesErr } = await entitiesQuery;
  if (entitiesErr) throw new Error(`Failed to load kb_entities: ${entitiesErr.message}`);

  const entities = (entitiesData ?? []) as KbHotelRow[];
  if (entities.length === 0) {
    console.log("[sync-kb-hotels-sabre] No active hotel entities found.");
    return;
  }

  // 3. Load existing active Sabre codes + off-Sabre properties so we skip already-handled rows.
  const [{ data: existingCodesData, error: codesErr }, { data: offSabreData }] =
    await Promise.all([
      supabase
        .from("property_supplier_codes")
        .select("property_id, supplier_property_code")
        .eq("supplier_key", "sabre")
        .eq("active", true),
      supabase
        .from("properties")
        .select("id")
        .eq("sabre_status", "not_on_sabre")
        .eq("active", true),
    ]);

  if (codesErr) throw new Error(`Failed to load property_supplier_codes: ${codesErr.message}`);

  const sabreByPropertyId = new Map<string, string>();
  for (const row of (existingCodesData ?? []) as Array<{
    property_id: string;
    supplier_property_code: string;
  }>) {
    sabreByPropertyId.set(row.property_id, row.supplier_property_code);
  }

  const offSabrePropertyIds = new Set<string>(
    ((offSabreData ?? []) as Array<{ id: string }>).map((r) => r.id),
  );

  const pending = entities
    .filter((entity) => {
      if (entity.property_id && sabreByPropertyId.has(entity.property_id)) return false;
      if (
        !args.recheckOffSabre &&
        entity.property_id &&
        offSabrePropertyIds.has(entity.property_id)
      ) {
        return false;
      }
      return true;
    })
    .slice(0, args.limit);

  console.log(
    `[sync-kb-hotels-sabre] total=${entities.length} skipped=${entities.length - pending.length} to_check=${pending.length}`,
  );

  const summary = {
    clear: 0,
    several: 0,
    none: 0,
    markedNotOnSabre: 0,
    createdProperties: 0,
    upsertedCodes: 0,
    errors: 0,
  };

  for (const entity of pending) {
    const city = entity.city_id ? cityById.get(entity.city_id) : undefined;
    const country = city ? countryById.get(city.country_id) : undefined;
    const destination = city?.name ?? country?.name ?? "";

    if (!destination) {
      console.log(`  [SKIP] ${entity.name} — missing city/country`);
      summary.none += 1;
      continue;
    }

    try {
      const resolved = await resolveOpenHotelForRates({
        destination,
        hotelName: entity.name,
      });

      if (resolved.status === "several") {
        summary.several += 1;
        console.log(
          `  [SEVERAL] ${entity.name} (${destination}) -> candidates: ${resolved.names.join(" | ")}`,
        );
        continue;
      }

      if (resolved.status === "none") {
        summary.none += 1;
        console.log(`  [NONE] ${entity.name} (${destination}) -> not found on Sabre`);
        if (args.apply && args.markNotFound) {
          const defaultCurrency =
            country?.currency_code && /^[A-Z]{3}$/.test(country.currency_code)
              ? country.currency_code
              : "USD";
          const nowIso = new Date().toISOString();
          if (entity.property_id) {
            const { error: markErr } = await supabase
              .from("properties")
              .update({ sabre_status: "not_on_sabre", sabre_checked_at: nowIso })
              .eq("id", entity.property_id);
            if (markErr) throw new Error(`Mark not_on_sabre failed: ${markErr.message}`);
          } else {
            const { data: created, error: createErr } = await supabase
              .from("properties")
              .insert({
                name: entity.name.trim(),
                destination,
                city: city?.name ?? null,
                country: country?.name ?? null,
                kb_city_id: city?.id ?? null,
                kb_country_id: country?.id ?? null,
                property_type: "hotel",
                default_currency: defaultCurrency,
                preferred_partner: false,
                sabre_status: "not_on_sabre",
                sabre_checked_at: nowIso,
                active: true,
              })
              .select("id")
              .single();
            if (createErr || !created?.id) {
              throw new Error(`Insert off-Sabre property failed: ${createErr?.message ?? "unknown"}`);
            }
            summary.createdProperties += 1;
            const { error: linkErr } = await supabase
              .from("kb_entities")
              .update({ property_id: created.id as string })
              .eq("id", entity.id);
            if (linkErr) throw new Error(`Link kb_entities.property_id failed: ${linkErr.message}`);
          }
          summary.markedNotOnSabre += 1;
        }
        continue;
      }

      summary.clear += 1;
      const defaultCurrency =
        country?.currency_code && /^[A-Z]{3}$/.test(country.currency_code)
          ? country.currency_code
          : "USD";

      console.log(
        `  [CLEAR] ${entity.name} (${destination}) -> Sabre ${resolved.hotelCode} ("${resolved.hotelName}", ${defaultCurrency})`,
      );

      if (!args.apply) continue;

      let propertyId = entity.property_id;

      // Ensure property exists and is linked to kb_entities.
      if (!propertyId) {
        const { data: created, error: createErr } = await supabase
          .from("properties")
          .insert({
            name: entity.name.trim(),
            destination,
            city: city?.name ?? null,
            country: country?.name ?? null,
            kb_city_id: city?.id ?? null,
            kb_country_id: country?.id ?? null,
            property_type: "hotel",
            default_currency: defaultCurrency,
            preferred_partner: false,
            sabre_status: "mapped",
            sabre_checked_at: new Date().toISOString(),
            active: true,
          })
          .select("id")
          .single();

        if (createErr || !created?.id) {
          throw new Error(`Insert properties failed: ${createErr?.message ?? "unknown"}`);
        }

        propertyId = created.id as string;
        summary.createdProperties += 1;

        const { error: linkErr } = await supabase
          .from("kb_entities")
          .update({ property_id: propertyId })
          .eq("id", entity.id);

        if (linkErr) {
          throw new Error(`Link kb_entities.property_id failed: ${linkErr.message}`);
        }
      }

      // Upsert verified Sabre GLOBAL hotel code.
      const { error: upsertErr } = await supabase
        .from("property_supplier_codes")
        .upsert(
          {
            property_id: propertyId,
            supplier_key: "sabre",
            supplier_property_code: resolved.hotelCode,
            active: true,
            meta: {
              code_context: "GLOBAL",
              sabre_name: resolved.hotelName,
              source: "kb_sabre_sync",
              verified_at: new Date().toISOString(),
            },
          },
          { onConflict: "property_id,supplier_key" },
        );

      if (upsertErr) {
        throw new Error(`Upsert property_supplier_codes failed: ${upsertErr.message}`);
      }

      await supabase
        .from("properties")
        .update({ sabre_status: "mapped", sabre_checked_at: new Date().toISOString() })
        .eq("id", propertyId);

      summary.upsertedCodes += 1;
    } catch (err) {
      summary.errors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  [ERROR] ${entity.name} (${destination}): ${msg}`);
    }
  }

  console.log("\n[sync-kb-hotels-sabre] Summary:", JSON.stringify(summary));
}

main().catch((err) => {
  console.error("[sync-kb-hotels-sabre] Fatal:", err);
  process.exit(1);
});

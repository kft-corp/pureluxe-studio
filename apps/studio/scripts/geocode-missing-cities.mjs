/**
 * Geocode kb_cities missing lat/lng via OpenStreetMap Nominatim.
 * Writes SQL UPDATE file. Respects Nominatim 1 req/sec usage policy.
 *
 * Usage:
 *   node apps/studio/scripts/geocode-missing-cities.mjs
 *   node apps/studio/scripts/geocode-missing-cities.mjs --scope=properties
 *   node apps/studio/scripts/geocode-missing-cities.mjs --scope=all --limit=50
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(path.join(root, "packages/db/package.json"));
const { createClient } = require("@supabase/supabase-js");

const args = process.argv.slice(2);
const scope =
  args.find((a) => a.startsWith("--scope="))?.split("=")[1] || "properties";
const limit = Number(
  args.find((a) => a.startsWith("--limit="))?.split("=")[1] || "0",
);

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    const k = m[1].trim();
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnv(path.join(root, ".env.local"));

const sb = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

async function page(table, select, filter) {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    let q = sb.from(table).select(select).range(from, from + pageSize - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sqlEscape(s) {
  return String(s).replace(/'/g, "''");
}

function looksLikeGarbageCity(name) {
  const n = String(name || "").trim();
  if (!n) return true;
  if (/^\d+(\.\d+)?$/.test(n)) return true; // "96100.0"
  if (n.toLowerCase() === "unspecified") return true;
  return false;
}

async function nominatim(cityName, countryName, countryCode) {
  const q = [cityName, countryName].filter(Boolean).join(", ");
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("q", q);
  if (countryCode) url.searchParams.set("countrycodes", countryCode.toLowerCase());

  const res = await fetch(url, {
    headers: {
      "User-Agent": "PureLuxeStudio-CityGeoBackfill/1.0 (internal ops)",
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`Nominatim ${res.status}`);
  }
  const data = await res.json();
  const hit = Array.isArray(data) ? data[0] : null;
  if (!hit) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, display: hit.display_name || null };
}

const [cities, countries, props, hotels] = await Promise.all([
  page(
    "kb_cities",
    "id,name,country_id,latitude,longitude,active",
    (q) => q.eq("active", true),
  ),
  page("kb_countries", "id,name,country_code,active", (q) =>
    q.eq("active", true),
  ),
  page(
    "properties",
    "id,name,city,destination,kb_city_id,active",
    (q) => q.eq("active", true),
  ),
  page(
    "kb_entities",
    "id,city_id,property_id,active",
    (q) => q.eq("entity_type", "hotel").eq("active", true),
  ),
]);

const countryById = new Map(countries.map((c) => [c.id, c]));
const cityById = new Map(cities.map((c) => [c.id, c]));

const needed = new Map();

function addCity(id, reason) {
  if (!id || needed.has(id)) {
    if (id && needed.has(id)) needed.get(id).reasons.add(reason);
    return;
  }
  const c = cityById.get(id);
  if (!c) return;
  if (c.latitude != null && c.longitude != null) return;
  needed.set(id, { city: c, reasons: new Set([reason]) });
}

if (scope === "properties" || scope === "all") {
  for (const p of props) {
    if (p.kb_city_id) addCity(p.kb_city_id, "property.kb_city_id");
    for (const label of [p.city, p.destination].filter(Boolean)) {
      const hit = cities.find(
        (c) => c.name.toLowerCase() === String(label).toLowerCase(),
      );
      if (hit) addCity(hit.id, `property_text:${label}`);
    }
  }
}

if (scope === "hotels" || scope === "all") {
  for (const h of hotels) {
    if (h.city_id) addCity(h.city_id, "hotel.city_id");
  }
}

let work = [...needed.values()].sort((a, b) =>
  a.city.name.localeCompare(b.city.name),
);
if (limit > 0) work = work.slice(0, limit);

console.log(
  `Scope=${scope} cities to geocode=${work.length} (missing geo only)`,
);

const found = [];
const failed = [];
const skipped = [];

for (let i = 0; i < work.length; i++) {
  const { city, reasons } = work[i];
  const country = countryById.get(city.country_id);
  process.stdout.write(
    `[${i + 1}/${work.length}] ${city.name} (${country?.country_code || "?"})… `,
  );

  if (looksLikeGarbageCity(city.name)) {
    console.log("SKIP garbage name");
    skipped.push({ id: city.id, name: city.name, reason: "garbage_name" });
    continue;
  }

  try {
    const geo = await nominatim(
      city.name,
      country?.name || null,
      country?.country_code || null,
    );
    if (!geo) {
      console.log("NOT FOUND");
      failed.push({
        id: city.id,
        name: city.name,
        country: country?.name,
        country_code: country?.country_code,
      });
    } else {
      console.log(`OK ${geo.lat}, ${geo.lon}`);
      found.push({
        id: city.id,
        name: city.name,
        country_code: country?.country_code || null,
        lat: geo.lat,
        lon: geo.lon,
        display: geo.display,
        reasons: [...reasons],
      });
    }
  } catch (err) {
    console.log(`ERROR ${err.message}`);
    failed.push({
      id: city.id,
      name: city.name,
      country: country?.name,
      country_code: country?.country_code,
      error: err.message,
    });
  }

  await sleep(1100); // Nominatim polite rate limit
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.join(root, "docs", "excel sheets", "issues sheets");
fs.mkdirSync(outDir, { recursive: true });
const reportPath = path.join(outDir, `city-geo-backfill-${scope}-${stamp}.json`);
const sqlPath = path.join(outDir, `city-geo-backfill-${scope}-${stamp}.sql`);

fs.writeFileSync(
  reportPath,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      scope,
      totals: {
        attempted: work.length,
        found: found.length,
        failed: failed.length,
        skipped: skipped.length,
      },
      found,
      failed,
      skipped,
    },
    null,
    2,
  ),
  "utf8",
);

const sql = [];
sql.push("-- kb_cities lat/lng backfill for Sabre GeoSearch");
sql.push(`-- Generated: ${new Date().toISOString()}`);
sql.push(`-- Scope: ${scope}; found ${found.length} / ${work.length}`);
sql.push("-- Source: OpenStreetMap Nominatim (approx city centers)");
sql.push("");
sql.push("BEGIN;");
sql.push("");

for (const row of found) {
  const radius =
    row.country_code === "MV" ? 50.0 : row.country_code === "JP" ? 20.0 : 25.0;
  sql.push(
    `-- ${sqlEscape(row.name)} (${row.country_code || "?"}) → ${row.lat}, ${row.lon}`,
  );
  sql.push(`UPDATE public.kb_cities`);
  sql.push(`SET`);
  sql.push(`  latitude = ${row.lat},`);
  sql.push(`  longitude = ${row.lon},`);
  sql.push(`  default_search_radius = COALESCE(default_search_radius, ${radius}),`);
  sql.push(`  default_search_uom = COALESCE(default_search_uom, 'MI'),`);
  sql.push(`  updated_at = now()`);
  sql.push(`WHERE id = '${row.id}'`);
  sql.push(`  AND (latitude IS NULL OR longitude IS NULL);`);
  sql.push("");
}

sql.push("COMMIT;");
sql.push("");
sql.push("-- Failed / skipped:");
for (const f of failed) {
  sql.push(
    `-- FAIL ${f.id} | ${sqlEscape(f.name)} | ${f.country_code || ""} | ${f.error || "not_found"}`,
  );
}
for (const s of skipped) {
  sql.push(`-- SKIP ${s.id} | ${sqlEscape(s.name)} | ${s.reason}`);
}

fs.writeFileSync(sqlPath, sql.join("\n"), "utf8");
console.log("\n=== SUMMARY ===");
console.log(
  JSON.stringify(
    {
      attempted: work.length,
      found: found.length,
      failed: failed.length,
      skipped: skipped.length,
      report: reportPath,
      sql: sqlPath,
    },
    null,
    2,
  ),
);

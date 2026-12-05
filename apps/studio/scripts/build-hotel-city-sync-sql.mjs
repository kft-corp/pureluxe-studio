/**
 * Restore kb_cities for founder Atlas hotels + sync hotel region/country/city
 * with lat/lng. Uses Open-Meteo geocoding (faster than Nominatim).
 *
 * Usage: node apps/studio/scripts/build-hotel-city-sync-sql.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(path.join(root, "packages/db/package.json"));
const { createClient } = require("@supabase/supabase-js");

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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function sqlEscape(s) {
  return String(s).replace(/'/g, "''");
}
function unquoteSql(s) {
  return String(s).replace(/''/g, "'");
}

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

function parseSeedCities(sqlText) {
  const cities = [];
  const blockRe =
    /INSERT INTO public\.kb_cities[\s\S]*?FROM \(VALUES([\s\S]*?)\) AS v\(country, city, destination\)/gi;
  let block;
  while ((block = blockRe.exec(sqlText))) {
    const values = block[1];
    const rowRe =
      /\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*(?:NULL|'((?:[^']|'')*)')\s*\)/g;
    let m;
    while ((m = rowRe.exec(values))) {
      const country = unquoteSql(m[1]).trim();
      const city = unquoteSql(m[2]).trim();
      if (!country || !city) continue;
      if (city.toLowerCase() === "unspecified") continue;
      cities.push({ country, city });
    }
  }
  return cities;
}

function parseSeedHotels(sqlText) {
  const rows = [];
  const re =
    /\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'(kb_scraped|kb_verified)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*\)/g;
  let m;
  while ((m = re.exec(sqlText))) {
    const name = unquoteSql(m[1]);
    const country = unquoteSql(m[5]).trim();
    const city = unquoteSql(m[6]).trim();
    const region = unquoteSql(m[7]).trim();
    const externalKey = unquoteSql(m[16]).trim();
    if (!name || !country || !city || city.toLowerCase() === "unspecified") {
      continue;
    }
    rows.push({
      name,
      country,
      city,
      region,
      externalKey: externalKey || null,
    });
  }
  return rows;
}

async function geocodeOpenMeteo(city, countryCode) {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", city);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  if (countryCode) url.searchParams.set("countryCode", countryCode);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`OpenMeteo ${res.status}`);
  const data = await res.json();
  const hit = Array.isArray(data?.results) ? data.results[0] : null;
  if (!hit) return null;
  const lat = Number(hit.latitude);
  const lon = Number(hit.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

const seedPath = path.join(root, "supabase/migrations/seeds/016_atlas_kb.sql");
const seedText = fs.readFileSync(seedPath, "utf8");
const seedCities = parseSeedCities(seedText);
const seedHotels = parseSeedHotels(seedText);
console.log(
  `Seed cities: ${seedCities.length}; seed hotels: ${seedHotels.length}`,
);

const [dbCities, dbCountries] = await Promise.all([
  page("kb_cities", "id,name,country_id,latitude,longitude,active"),
  page("kb_countries", "id,name,country_code,region_id,active"),
]);

const countryByName = new Map(
  dbCountries.map((c) => [c.name.toLowerCase(), c]),
);
const existingCity = new Map();
for (const c of dbCities) {
  const co = dbCountries.find((x) => x.id === c.country_id);
  if (!co) continue;
  existingCity.set(`${co.country_code}|||${c.name.toLowerCase()}`, c);
}

const uniqueCities = new Map();
for (const row of seedCities) {
  const co = countryByName.get(row.country.toLowerCase());
  if (!co) continue;
  const key = `${co.country_code}|||${row.city.toLowerCase()}`;
  if (!uniqueCities.has(key)) {
    uniqueCities.set(key, {
      countryCode: co.country_code,
      countryName: co.name,
      countryId: co.id,
      regionId: co.region_id,
      city: row.city,
    });
  }
}
// Also ensure every hotel city is included even if city-insert naming differs
for (const h of seedHotels) {
  const co = countryByName.get(h.country.toLowerCase());
  if (!co) continue;
  const key = `${co.country_code}|||${h.city.toLowerCase()}`;
  if (!uniqueCities.has(key)) {
    uniqueCities.set(key, {
      countryCode: co.country_code,
      countryName: co.name,
      countryId: co.id,
      regionId: co.region_id,
      city: h.city,
    });
  }
}

const cityList = [...uniqueCities.values()];
console.log(`Unique cities to ensure: ${cityList.length}`);

const CONCURRENCY = 4;
let done = 0;
async function geocodeOne(cityRow) {
  const existing = existingCity.get(
    `${cityRow.countryCode}|||${cityRow.city.toLowerCase()}`,
  );
  if (
    existing &&
    existing.latitude != null &&
    existing.longitude != null
  ) {
    cityRow.lat = existing.latitude;
    cityRow.lng = existing.longitude;
    cityRow.from = "db";
    return;
  }
  try {
    // Try full city name, then first segment before comma
    let geo = await geocodeOpenMeteo(cityRow.city, cityRow.countryCode);
    if (!geo && cityRow.city.includes(",")) {
      const short = cityRow.city.split(",")[0].trim();
      if (short.length >= 2) {
        geo = await geocodeOpenMeteo(short, cityRow.countryCode);
      }
    }
    if (geo) {
      cityRow.lat = geo.lat;
      cityRow.lng = geo.lon;
      cityRow.from = "open-meteo";
    } else {
      cityRow.lat = null;
      cityRow.lng = null;
      cityRow.from = "missing";
    }
  } catch (err) {
    cityRow.lat = null;
    cityRow.lng = null;
    cityRow.from = `error:${err.message}`;
  }
}

for (let i = 0; i < cityList.length; i += CONCURRENCY) {
  const batch = cityList.slice(i, i + CONCURRENCY);
  await Promise.all(batch.map((c) => geocodeOne(c)));
  done += batch.length;
  if (done % 40 === 0 || done >= cityList.length) {
    const ok = cityList.filter((c) => c.lat != null).length;
    console.log(`Geocoded ${done}/${cityList.length} (with coords ${ok})`);
  }
  await sleep(200);
}

const withGeo = cityList.filter((c) => c.lat != null && c.lng != null);
const withoutGeo = cityList.filter((c) => c.lat == null || c.lng == null);

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.join(root, "docs", "excel sheets", "issues sheets");
fs.mkdirSync(outDir, { recursive: true });
const sqlPath = path.join(outDir, `hotel-city-region-country-sync-${stamp}.sql`);
const reportPath = path.join(
  outDir,
  `hotel-city-region-country-sync-${stamp}.json`,
);

const sql = [];
sql.push("-- Restore/sync founder Atlas hotel cities + region/country + lat/lng");
sql.push(`-- Generated: ${new Date().toISOString()}`);
sql.push(
  `-- Cities with geo: ${withGeo.length} / ${cityList.length}; hotels mapped: ${seedHotels.length}`,
);
sql.push("-- Source: seeds/016_atlas_kb.sql + Open-Meteo geocoding");
sql.push("");
sql.push("BEGIN;");
sql.push("");

sql.push("-- 1) Ensure cities exist with lat/lng");
for (const c of withGeo.sort((a, b) =>
  `${a.countryCode}:${a.city}`.localeCompare(`${b.countryCode}:${b.city}`),
)) {
  const radius =
    c.countryCode === "MV" ? 50.0 : c.countryCode === "JP" ? 20.0 : 25.0;
  sql.push(`INSERT INTO public.kb_cities (`);
  sql.push(
    `  country_id, name, latitude, longitude, default_search_radius, default_search_uom, active`,
  );
  sql.push(`)`);
  sql.push(`SELECT co.id, '${sqlEscape(c.city)}', ${c.lat}, ${c.lng}, ${radius}, 'MI', true`);
  sql.push(`FROM public.kb_countries co`);
  sql.push(`WHERE co.country_code = '${sqlEscape(c.countryCode)}'`);
  sql.push(`  AND NOT EXISTS (`);
  sql.push(`    SELECT 1 FROM public.kb_cities x`);
  sql.push(`    WHERE x.country_id = co.id`);
  sql.push(
    `      AND lower(trim(x.name)) = lower(trim('${sqlEscape(c.city)}'))`,
  );
  sql.push(`  );`);
  sql.push(`UPDATE public.kb_cities x SET`);
  sql.push(`  latitude = ${c.lat},`);
  sql.push(`  longitude = ${c.lng},`);
  sql.push(
    `  default_search_radius = COALESCE(x.default_search_radius, ${radius}),`,
  );
  sql.push(`  default_search_uom = COALESCE(x.default_search_uom, 'MI'),`);
  sql.push(`  active = true,`);
  sql.push(`  updated_at = now()`);
  sql.push(`FROM public.kb_countries co`);
  sql.push(`WHERE co.country_code = '${sqlEscape(c.countryCode)}'`);
  sql.push(`  AND x.country_id = co.id`);
  sql.push(
    `  AND lower(trim(x.name)) = lower(trim('${sqlEscape(c.city)}'));`,
  );
  sql.push("");
}

sql.push("-- 2) Temp map: hotel external_key → country_code + city");
sql.push(`CREATE TEMP TABLE atlas_hotel_city_map (`);
sql.push(`  external_key text NOT NULL,`);
sql.push(`  country_code text NOT NULL,`);
sql.push(`  city_name text NOT NULL`);
sql.push(`) ON COMMIT DROP;`);
sql.push("");

const mappedHotels = seedHotels.filter((h) => {
  const co = countryByName.get(h.country.toLowerCase());
  if (!co || !h.externalKey) return false;
  return withGeo.some(
    (c) =>
      c.countryCode === co.country_code &&
      c.city.toLowerCase() === h.city.toLowerCase(),
  );
});

const CHUNK = 400;
for (let i = 0; i < mappedHotels.length; i += CHUNK) {
  const chunk = mappedHotels.slice(i, i + CHUNK);
  sql.push(`INSERT INTO atlas_hotel_city_map (external_key, country_code, city_name) VALUES`);
  sql.push(
    chunk
      .map((h) => {
        const co = countryByName.get(h.country.toLowerCase());
        return `  ('${sqlEscape(h.externalKey)}', '${sqlEscape(co.country_code)}', '${sqlEscape(h.city)}')`;
      })
      .join(",\n") + ";",
  );
  sql.push("");
}

sql.push("-- 3) Sync hotel city_id / country_id / region_id");
sql.push(`UPDATE public.kb_entities e`);
sql.push(`SET`);
sql.push(`  city_id = ci.id,`);
sql.push(`  country_id = co.id,`);
sql.push(`  region_id = COALESCE(co.region_id, e.region_id),`);
sql.push(`  updated_at = now()`);
sql.push(`FROM atlas_hotel_city_map m`);
sql.push(`JOIN public.kb_countries co ON co.country_code = m.country_code`);
sql.push(`JOIN public.kb_cities ci`);
sql.push(`  ON ci.country_id = co.id`);
sql.push(` AND lower(trim(ci.name)) = lower(trim(m.city_name))`);
sql.push(`WHERE e.entity_type = 'hotel'`);
sql.push(`  AND e.active = true`);
sql.push(`  AND e.external_key = m.external_key;`);
sql.push("");

sql.push("-- 4) Sync properties → city/country when city text matches");
sql.push(`UPDATE public.properties p`);
sql.push(`SET`);
sql.push(`  kb_city_id = c.id,`);
sql.push(`  kb_country_id = co.id,`);
sql.push(`  updated_at = now()`);
sql.push(`FROM public.kb_cities c`);
sql.push(`JOIN public.kb_countries co ON co.id = c.country_id`);
sql.push(`WHERE p.active = true`);
sql.push(`  AND c.active = true`);
sql.push(`  AND c.latitude IS NOT NULL`);
sql.push(`  AND lower(trim(p.city)) = lower(trim(c.name));`);
sql.push("");

sql.push("COMMIT;");
sql.push("");
sql.push(`-- Cities without geo (${withoutGeo.length}):`);
for (const c of withoutGeo.slice(0, 200)) {
  sql.push(`-- NO_GEO ${sqlEscape(c.city)} | ${c.countryCode}`);
}

fs.writeFileSync(sqlPath, sql.join("\n"), "utf8");
fs.writeFileSync(
  reportPath,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      seed_cities: seedCities.length,
      seed_hotels: seedHotels.length,
      unique_cities: cityList.length,
      with_geo: withGeo.length,
      without_geo: withoutGeo.length,
      mapped_hotels: mappedHotels.length,
      sql: sqlPath,
    },
    null,
    2,
  ),
  "utf8",
);

console.log("\n=== DONE ===");
console.log(
  JSON.stringify(
    {
      unique_cities: cityList.length,
      with_geo: withGeo.length,
      without_geo: withoutGeo.length,
      mapped_hotels: mappedHotels.length,
      sqlPath,
      reportPath,
    },
    null,
    2,
  ),
);

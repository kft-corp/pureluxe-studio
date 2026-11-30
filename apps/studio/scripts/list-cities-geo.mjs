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

const cities = await page(
  "kb_cities",
  "id,name,country_id,latitude,longitude,default_search_radius,default_search_uom,active",
  (q) => q.eq("active", true).order("name"),
);
const countries = await page(
  "kb_countries",
  "id,name,country_code,active",
  (q) => q.eq("active", true),
);
const countryById = new Map(countries.map((c) => [c.id, c]));

const withGeo = cities.filter(
  (c) => c.latitude != null && c.longitude != null,
);
const missing = cities.filter(
  (c) => c.latitude == null || c.longitude == null,
);

// Also: distinct property cities / destinations that may not map to kb_cities
const props = await page(
  "properties",
  "id,name,city,country,destination,kb_city_id,active",
  (q) => q.eq("active", true),
);

const propCitiesMissingKb = [];
for (const p of props) {
  if (p.kb_city_id) {
    const city = cities.find((c) => c.id === p.kb_city_id);
    if (city && (city.latitude == null || city.longitude == null)) {
      propCitiesMissingKb.push({
        property: p.name,
        city: city.name,
        city_id: city.id,
        via: "kb_city_id",
      });
    }
    continue;
  }
  // try name match
  const cityName = (p.city || p.destination || "").trim();
  if (!cityName) continue;
  const match = cities.find(
    (c) => c.name.toLowerCase() === cityName.toLowerCase(),
  );
  if (!match) {
    propCitiesMissingKb.push({
      property: p.name,
      city: cityName,
      country: p.country,
      city_id: null,
      via: "no_kb_city_row",
    });
  } else if (match.latitude == null || match.longitude == null) {
    propCitiesMissingKb.push({
      property: p.name,
      city: match.name,
      city_id: match.id,
      via: "kb_city_no_geo",
    });
  }
}

console.log(
  JSON.stringify(
    {
      totals: {
        active_cities: cities.length,
        with_lat_lng: withGeo.length,
        missing_lat_lng: missing.length,
      },
      missing_cities: missing.map((c) => ({
        id: c.id,
        name: c.name,
        country: countryById.get(c.country_id)?.name ?? null,
        country_code: countryById.get(c.country_id)?.country_code ?? null,
      })),
      with_geo_sample: withGeo.slice(0, 15).map((c) => ({
        name: c.name,
        lat: c.latitude,
        lng: c.longitude,
        country: countryById.get(c.country_id)?.country_code,
      })),
      property_city_gaps: propCitiesMissingKb,
    },
    null,
    2,
  ),
);

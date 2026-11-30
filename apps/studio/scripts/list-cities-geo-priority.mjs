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
    "id,name,city,country,destination,kb_city_id,active",
    (q) => q.eq("active", true),
  ),
  page(
    "kb_entities",
    "id,name,city_id,country_id,property_id,active",
    (q) => q.eq("entity_type", "hotel").eq("active", true),
  ),
]);

const countryById = new Map(countries.map((c) => [c.id, c]));
const cityById = new Map(cities.map((c) => [c.id, c]));

const referenced = new Map(); // cityId -> reasons

function touch(cityId, reason) {
  if (!cityId) return;
  const cur = referenced.get(cityId) || { reasons: new Set() };
  cur.reasons.add(reason);
  referenced.set(cityId, cur);
}

for (const p of props) {
  if (p.kb_city_id) touch(p.kb_city_id, "property.kb_city_id");
}
for (const h of hotels) {
  if (h.city_id) touch(h.city_id, "hotel.city_id");
}

// Name-match property city/destination text → kb_cities
for (const p of props) {
  const labels = [p.city, p.destination].filter(Boolean);
  for (const label of labels) {
    const hit = cities.find(
      (c) => c.name.toLowerCase() === String(label).toLowerCase(),
    );
    if (hit) touch(hit.id, `property_text:${label}`);
  }
}

const priority = [];
const priorityMissing = [];
const priorityOk = [];

for (const [cityId, meta] of referenced) {
  const c = cityById.get(cityId);
  if (!c) continue;
  const row = {
    id: c.id,
    name: c.name,
    country: countryById.get(c.country_id)?.name ?? null,
    country_code: countryById.get(c.country_id)?.country_code ?? null,
    latitude: c.latitude,
    longitude: c.longitude,
    reasons: [...meta.reasons],
  };
  priority.push(row);
  if (c.latitude == null || c.longitude == null) priorityMissing.push(row);
  else priorityOk.push(row);
}

// Property cities with no kb_cities row at all
const orphanPropertyCities = [];
for (const p of props) {
  if (p.kb_city_id && cityById.has(p.kb_city_id)) continue;
  const label = (p.city || p.destination || "").trim();
  if (!label) {
    orphanPropertyCities.push({
      property: p.name,
      city: null,
      country: p.country,
      issue: "no_city_text_or_kb_link",
    });
    continue;
  }
  const hit = cities.find((c) => c.name.toLowerCase() === label.toLowerCase());
  if (!hit) {
    orphanPropertyCities.push({
      property: p.name,
      city: label,
      country: p.country,
      issue: "no_kb_city_row",
    });
  }
}

priorityMissing.sort((a, b) => a.name.localeCompare(b.name));
priorityOk.sort((a, b) => a.name.localeCompare(b.name));

const out = {
  totals: {
    active_cities: cities.length,
    cities_with_geo: cities.filter(
      (c) => c.latitude != null && c.longitude != null,
    ).length,
    cities_missing_geo: cities.filter(
      (c) => c.latitude == null || c.longitude == null,
    ).length,
    referenced_by_properties_or_hotels: priority.length,
    referenced_missing_geo: priorityMissing.length,
    referenced_with_geo: priorityOk.length,
    orphan_property_cities: orphanPropertyCities.length,
  },
  priority_missing: priorityMissing,
  orphan_property_cities: orphanPropertyCities,
  priority_ok: priorityOk,
};

const outPath = path.join(
  root,
  "docs",
  "excel sheets",
  "issues sheets",
  "city-geo-priority.json",
);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");
console.log(JSON.stringify(out.totals, null, 2));
console.log("priority_missing", priorityMissing.length);
console.log(JSON.stringify(priorityMissing, null, 2));
console.log("orphan_property_cities", orphanPropertyCities.length);
console.log(JSON.stringify(orphanPropertyCities, null, 2));
console.log("wrote", outPath);

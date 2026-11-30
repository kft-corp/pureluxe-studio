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

const [cities, countries, props, contracts, rates] = await Promise.all([
  page("kb_cities", "id,name,country_id,latitude,longitude,active"),
  page("kb_countries", "id,name,country_code,active"),
  page(
    "properties",
    "id,name,city,country,destination,kb_city_id,active",
    (q) => q.eq("active", true),
  ),
  page(
    "property_contracts",
    "id,property_id,active",
    (q) => q.eq("active", true),
  ),
  page(
    "property_contracted_rates",
    "id,property_id,active",
    (q) => q.eq("active", true),
  ),
]);

const countryById = new Map(countries.map((c) => [c.id, c]));
const jpCountry = countries.find((c) => c.country_code === "JP");
const contractedPropertyIds = new Set([
  ...contracts.map((c) => c.property_id),
  ...rates.map((r) => r.property_id),
]);

const keep = new Map(); // id -> reason

function keepCity(id, reason) {
  if (!id) return;
  const cur = keep.get(id) || new Set();
  cur.add(reason);
  keep.set(id, cur);
}

// 1) All Japan cities
for (const c of cities) {
  if (jpCountry && c.country_id === jpCountry.id) {
    keepCity(c.id, "japan");
  }
}

// 2) Cities linked to active properties
for (const p of props) {
  if (p.kb_city_id) keepCity(p.kb_city_id, `property:${p.name}`);
  for (const label of [p.city, p.destination].filter(Boolean)) {
    const hit = cities.find(
      (c) => c.name.toLowerCase() === String(label).toLowerCase(),
    );
    if (hit) keepCity(hit.id, `property_text:${p.name}:${label}`);
  }
}

// 3) Extra known contracted destination names (even if property link missing)
const extraNames = [
  ["MV", "Malé"],
  ["MV", "Maldives"],
  ["MV", "South Malé Atoll"],
  ["MV", "South Male Atoll"],
  ["MV", "South Malé Atoll, Ithaafushi"],
  ["MV", "North Malé Atoll"],
  ["MV", "Raa Atoll"],
  ["MV", "Bodufushi Island, Raa Atoll"],
  ["MV", "Maalefushi"],
  ["MV", "Thaa Atoll, Maalefushi"],
  ["MV", "Baa Atoll"],
  ["MV", "Lhaviyani Atoll"],
  ["MV", "Kanuhura Island, Lhaviyani Atoll"],
  ["IN", "Jawai"],
  ["IN", "Jaisalmer"],
  ["IN", "Ranthambhore"],
  ["TH", "Bangkok"],
  ["TH", "Phuket"],
  ["TH", "Phang Nga"],
  ["ID", "Uluwatu"],
  ["ID", "Bali"],
];
for (const [cc, name] of extraNames) {
  const co = countries.find((c) => c.country_code === cc);
  if (!co) continue;
  const hit = cities.find(
    (c) =>
      c.country_id === co.id &&
      c.name.toLowerCase() === name.toLowerCase(),
  );
  if (hit) keepCity(hit.id, `extra:${cc}:${name}`);
}

const keepRows = [...keep.entries()]
  .map(([id, reasons]) => {
    const c = cities.find((x) => x.id === id);
    if (!c) return null;
    const co = countryById.get(c.country_id);
    return {
      id,
      name: c.name,
      country_code: co?.country_code,
      country: co?.name,
      latitude: c.latitude,
      longitude: c.longitude,
      active: c.active,
      reasons: [...reasons],
      missing_geo: c.latitude == null || c.longitude == null,
    };
  })
  .filter(Boolean)
  .sort((a, b) =>
    `${a.country_code}:${a.name}`.localeCompare(`${b.country_code}:${b.name}`),
  );

const deleteCandidates = cities
  .filter((c) => !keep.has(c.id))
  .map((c) => ({
    id: c.id,
    name: c.name,
    country_code: countryById.get(c.country_id)?.country_code,
  }));

console.log(
  JSON.stringify(
    {
      totals: {
        all_cities: cities.length,
        keep: keepRows.length,
        delete_candidates: deleteCandidates.length,
        keep_missing_geo: keepRows.filter((r) => r.missing_geo).length,
        contracted_properties: contractedPropertyIds.size,
      },
      keep: keepRows,
      keep_missing_geo: keepRows.filter((r) => r.missing_geo),
    },
    null,
    2,
  ),
);

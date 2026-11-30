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

const { data: props, error: e1 } = await sb
  .from("properties")
  .select("id,name,city,country,destination,kb_city_id,active")
  .eq("active", true)
  .order("name");
if (e1) throw e1;

const cityIds = [
  ...new Set((props || []).map((p) => p.kb_city_id).filter(Boolean)),
];
const { data: cities, error: e2 } = await sb
  .from("kb_cities")
  .select("id,name,latitude,longitude,country_id")
  .in("id", cityIds.length ? cityIds : ["00000000-0000-0000-0000-000000000000"]);
if (e2) throw e2;
const byId = new Map((cities || []).map((c) => [c.id, c]));

const rows = (props || []).map((p) => {
  const c = p.kb_city_id ? byId.get(p.kb_city_id) : null;
  return {
    property: p.name,
    property_city: p.city,
    property_destination: p.destination,
    kb_city: c?.name ?? null,
    lat: c?.latitude ?? null,
    lng: c?.longitude ?? null,
    has_geo: c?.latitude != null && c?.longitude != null,
  };
});

console.log(JSON.stringify(rows, null, 2));
console.log(
  "summary",
  JSON.stringify(
    {
      properties: rows.length,
      with_kb_city: rows.filter((r) => r.kb_city).length,
      with_geo: rows.filter((r) => r.has_geo).length,
      missing_geo: rows.filter((r) => r.kb_city && !r.has_geo),
      missing_kb_link: rows.filter((r) => !r.kb_city),
    },
    null,
    2,
  ),
);

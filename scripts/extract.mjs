// Normalise the SafeZone Malta `facilities` rows into src/data/factories.json.
//   node scripts/extract.mjs facilities.json        (rows saved from the site's network tab / your own export)
//   SUPABASE_URL=... SUPABASE_KEY=... node scripts/extract.mjs   (query the REST endpoint yourself)
// Output: [{ id, name, locality, lat, lon }]
import { readFileSync, writeFileSync } from "node:fs";

const [, , file] = process.argv;
let rows;
if (file) rows = JSON.parse(readFileSync(file, "utf8"));
else {
  const { SUPABASE_URL: u, SUPABASE_KEY: k } = process.env;
  if (!u || !k) throw new Error("Give a JSON file path, or set SUPABASE_URL and SUPABASE_KEY.");
  const r = await fetch(`${u}/rest/v1/facilities?select=*&order=official_name`, { headers: { apikey: k, Authorization: `Bearer ${k}` } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  rows = await r.json();
}
const out = rows
  .map((r) => ({
    id: String(r.official_ref ?? r.id),
    name: r.official_name ?? r.name,
    locality: r.locality_name ?? r.locality ?? undefined,
    lat: Number(r.latitude ?? r.lat),
    lon: Number(r.longitude ?? r.lon ?? r.lng),
  }))
  .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
writeFileSync(new URL("../src/data/factories.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(`wrote ${out.length} of ${rows.length} rows`);

// One-off: bake real town outlines into src/data/malta-towns.bin from OpenStreetMap:
// landuse=residential|commercial|industrial|retail areas (towns) and main roads (motorway..tertiary). No individual buildings.
// Output: u16 cols, u16 rows, then 1 byte per cell (row-major): bit 0 = town, bit 1 = street.
// Grid constants must match scripts/build-terrain.mjs and src/terrain.ts.
//   npm run towns                  download from Overpass
//   npm run towns -- export.json   use a file saved from overpass-turbo.eu (Export > raw OSM data); other features in it are ignored
import { readFileSync, writeFileSync } from "node:fs";

const LON0 = 14.18, LON1 = 14.58, LAT0 = 35.78, LAT1 = 36.08, KLON = 90100, KLAT = 110950, CELL = 40;
const COLS = Math.ceil(((LON1 - LON0) * KLON) / CELL), ROWS = Math.ceil(((LAT1 - LAT0) * KLAT) / CELL);
const LU = `"landuse"~"^(residential|commercial|industrial|retail)$"`, BB = `(${LAT0},${LON0},${LAT1},${LON1})`;
const HW = `"highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"`;
const Q = `[out:json][timeout:180];(way[${LU}]${BB};relation[${LU}]${BB};way[${HW}]${BB};);out geom;`;
const TOWN = /^(residential|commercial|industrial|retail)$/, ROAD = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;

async function download() {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(Q), headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "fw-map-terrain-build" } });
    let why = "HTTP " + res.status;
    if (res.ok) { // a busy server can answer 200 with an HTML error page or a JSON "remark" about a timeout
      try { const j = JSON.parse(await res.text()); if (!j.remark?.includes("error")) return j.elements; why = j.remark; } catch { why = "not JSON"; }
    }
    if (attempt >= 4) throw new Error("Overpass: " + why + " (try later, or save the query from overpass-turbo.eu and pass the file)");
    console.log(`${why}, retrying`); await new Promise((r) => setTimeout(r, 20000 * (attempt + 1)));
  }
}
const all = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")).elements : await download();
const elements = all.filter((e) => TOWN.test(e.tags?.landuse ?? "")), roads = all.filter((e) => e.type === "way" && ROAD.test(e.tags?.highway ?? ""));

// even-odd scanline fill of each area's rings (outer and inner) at cell centres
const town = new Uint8Array(COLS * ROWS);
const gx = (lon) => ((lon - LON0) * KLON) / CELL, gy = (lat) => ((LAT1 - lat) * KLAT) / CELL;
for (const el of elements) {
  const geoms = el.type === "way" ? [el.geometry] : (el.members ?? []).filter((m) => m.type === "way").map((m) => m.geometry);
  const rs = geoms.filter((g) => g && g.length > 2).map((g) => g.map((p) => [gx(p.lon), gy(p.lat)]));
  let y0 = Infinity, y1 = -Infinity;
  for (const r of rs) for (const [, y] of r) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  for (let j = Math.max(0, Math.ceil(y0 - 0.5)); j <= Math.min(ROWS - 1, Math.floor(y1 - 0.5)); j++) {
    const y = j + 0.5, xs = [];
    for (const r of rs) for (let i = 1; i < r.length; i++) {
      const [x1, ya] = r[i - 1], [x2, yb] = r[i];
      if ((ya > y) !== (yb > y)) xs.push(x1 + ((y - ya) / (yb - ya)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let i = Math.max(0, Math.ceil(xs[k] - 0.5)); i <= Math.min(COLS - 1, Math.floor(xs[k + 1] - 0.5)); i++) town[j * COLS + i] = 1;
  }
}

// streets: walk each road segment in 10 m steps and flag every cell it crosses
const street = new Uint8Array(COLS * ROWS);
for (const el of roads) {
  const g = el.geometry ?? [];
  for (let i = 1; i < g.length; i++) {
    const ax = gx(g[i - 1].lon), ay = gy(g[i - 1].lat), bx = gx(g[i].lon), by = gy(g[i].lat), n = Math.ceil(Math.hypot(bx - ax, by - ay) * 4) + 1;
    for (let t = 0; t <= n; t++) {
      const ci = Math.floor(ax + ((bx - ax) * t) / n), cj = Math.floor(ay + ((by - ay) * t) / n);
      if (ci >= 0 && cj >= 0 && ci < COLS && cj < ROWS) street[cj * COLS + ci] = 1;
    }
  }
}
for (let k = 0; k < town.length; k++) town[k] |= street[k] << 1;

const out = Buffer.alloc(4 + COLS * ROWS);
out.writeUInt16LE(COLS, 0); out.writeUInt16LE(ROWS, 2); out.set(town, 4);
writeFileSync(new URL("../src/data/malta-towns.bin", import.meta.url), out);
const n = town.reduce((a, b) => a + (b & 1), 0), s = street.reduce((a, b) => a + b, 0);
console.log(`${elements.length} town areas -> ${n} cells (${((n * CELL * CELL) / 1e6).toFixed(1)} km2), ${roads.length} roads -> ${s} street cells, on ${COLS}x${ROWS}`);

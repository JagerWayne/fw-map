// One-off: bake real Malta/Gozo/Comino terrain into src/data/malta-height.bin.
//   coastline  = OpenStreetMap natural=coastline (Overpass)   -> land/sea mask
//   elevation  = AWS Terrarium tiles (SRTM-derived), zoom 12   -> heights
// Output: u16 cols, u16 rows, then Int16 metres per cell (row-major, 0 = sea). Keep constants in sync with src/terrain.ts.
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const LON0 = 14.18, LON1 = 14.58, LAT0 = 35.78, LAT1 = 36.08, KLON = 90100, KLAT = 110950, CELL = 40, Z = 12;
const COLS = Math.ceil(((LON1 - LON0) * KLON) / CELL), ROWS = Math.ceil(((LAT1 - LAT0) * KLAT) / CELL);

// ---- coastline rings -------------------------------------------------------
const q = `[out:json][timeout:90];way["natural"="coastline"](${LAT0},${LON0},${LAT1},${LON1});out geom;`;
const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "fw-map-terrain-build" } });
if (!res.ok) throw new Error("Overpass HTTP " + res.status);
const ways = (await res.json()).elements.filter((e) => e.geometry).map((e) => e.geometry.map((p) => [p.lon, p.lat]));
const key = (p) => p[0].toFixed(7) + "," + p[1].toFixed(7);
const rings = [];
const pool = ways.slice();
while (pool.length) {
  let ring = pool.pop();
  for (let grew = true; grew && key(ring[0]) !== key(ring[ring.length - 1]); ) {
    grew = false;
    for (let i = 0; i < pool.length; i++) {
      const w = pool[i], a = key(ring[ring.length - 1]);
      if (key(w[0]) === a) ring = ring.concat(w.slice(1));
      else if (key(w[w.length - 1]) === a) ring = ring.concat(w.slice().reverse().slice(1));
      else continue;
      pool.splice(i, 1); grew = true; break;
    }
  }
  if (key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring); // open rings (leave bbox) are dropped
}
console.log(`${ways.length} ways -> ${rings.length} closed rings`);

// ---- scanline fill (even-odd) ----------------------------------------------
const land = new Uint8Array(COLS * ROWS);
for (let j = 0; j < ROWS; j++) {
  const lat = LAT1 - ((j + 0.5) * CELL) / KLAT, xs = [];
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const [x1, y1] = r[i - 1], [x2, y2] = r[i];
    if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
  }
  xs.sort((a, b) => a - b);
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const a = Math.max(0, Math.ceil(((xs[k] - LON0) * KLON) / CELL - 0.5)), b = Math.min(COLS - 1, Math.floor(((xs[k + 1] - LON0) * KLON) / CELL - 0.5));
    for (let i = a; i <= b; i++) land[j * COLS + i] = 1;
  }
}

// ---- elevation tiles -------------------------------------------------------
const n = 2 ** Z, tx = (lon) => ((lon + 180) / 360) * n;
const ty = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
const x0 = Math.floor(tx(LON0)), x1 = Math.floor(tx(LON1)), y0 = Math.floor(ty(LAT1)), y1 = Math.floor(ty(LAT0));
const tiles = new Map();
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
  const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);
  if (!r.ok) throw new Error(`tile ${x}/${y} HTTP ${r.status}`);
  tiles.set(`${x},${y}`, PNG.sync.read(Buffer.from(await r.arrayBuffer())));
}
console.log(`${tiles.size} tiles`);
const elev = (px, py) => { // px,py in global pixel coords
  const t = tiles.get(`${Math.floor(px / 256)},${Math.floor(py / 256)}`);
  if (!t) return 0;
  const o = ((Math.floor(py) % 256) * 256 + (Math.floor(px) % 256)) * 4;
  return t.data[o] * 256 + t.data[o + 1] + t.data[o + 2] / 256 - 32768;
};
function sample(lon, lat) { // bilinear
  const px = tx(lon) * 256 - 0.5, py = ty(lat) * 256 - 0.5, i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j;
  return elev(i, j) * (1 - fx) * (1 - fy) + elev(i + 1, j) * fx * (1 - fy) + elev(i, j + 1) * (1 - fx) * fy + elev(i + 1, j + 1) * fx * fy;
}

const out = Buffer.alloc(4 + COLS * ROWS * 2);
out.writeUInt16LE(COLS, 0); out.writeUInt16LE(ROWS, 2);
let landCells = 0, max = 0;
for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
  const k = j * COLS + i;
  if (!land[k]) continue;
  const h = Math.max(1, Math.round(sample(LON0 + ((i + 0.5) * CELL) / KLON, LAT1 - ((j + 0.5) * CELL) / KLAT)));
  out.writeInt16LE(h, 4 + k * 2); landCells++; max = Math.max(max, h);
}
writeFileSync(new URL("../src/data/malta-height.bin", import.meta.url), out);
console.log(`cells ${COLS}x${ROWS}, land ${landCells} (${((landCells * CELL * CELL) / 1e6).toFixed(0)} km2), max ${max} m`);

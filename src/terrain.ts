import * as THREE from "three";
import { toon } from "./gfx/pixel.ts";

// Local equirectangular grid. x = metres east of LON0, z = metres SOUTH of LAT1 (so +z is south).
export const LON0 = 14.18, LON1 = 14.58, LAT0 = 35.78, LAT1 = 36.08;
export const KLON = 90_100, KLAT = 110_950; // metres per degree near 35.9N
// The baked height data is 40 m. Low quality = 80 m columns (half resolution, a quarter of the voxels),
// picked at load from localStorage because every grid constant below derives from it.
const lowq = typeof localStorage !== "undefined" ? localStorage.getItem("fw-map.lowq") : "0";
// phones/tablets default to Low until the user picks; desktop defaults to High
export const LOW_QUALITY = lowq === "1" || (lowq === null && typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
const BASE_CELL = 40;
export const CELL = LOW_QUALITY ? BASE_CELL * 2 : BASE_CELL; // voxel column footprint, m
const BASE_COLS = Math.ceil(((LON1 - LON0) * KLON) / BASE_CELL), BASE_ROWS = Math.ceil(((LAT1 - LAT0) * KLAT) / BASE_CELL);
export const COLS = Math.ceil(((LON1 - LON0) * KLON) / CELL);
export const ROWS = Math.ceil(((LAT1 - LAT0) * KLAT) / CELL);
export const WU = 1 / CELL; // metres -> world units
export const view = { ve: 2 }; // vertical exaggeration (display only): 2 on the map, 1 in flight

export const toXZ = (lon: number, lat: number): [number, number] =>
  [(lon - LON0) * KLON, (LAT1 - lat) * KLAT];

export interface Locality { name: string; lon: number; lat: number; r: number; x: number; z: number }
// Approximate locality centres (km radius), used to name sites; the town layout itself comes from malta-towns.bin.
const LOC: [string, number, number, number][] = [
  ["Valletta",14.5147,35.8989,.6],["Sliema",14.5045,35.9122,.8],["St Julian's",14.488,35.9183,.8],["Birkirkara",14.4614,35.8972,1],
  ["Qormi",14.4721,35.8764,.9],["Żebbuġ",14.4417,35.8719,.8],["Mosta",14.4256,35.9092,.9],["Naxxar",14.4444,35.9139,.8],
  ["St Paul's Bay",14.3981,35.9503,1],["Mellieħa",14.3622,35.9564,.8],["Rabat",14.3987,35.8819,.8],["Dingli",14.3825,35.8617,.6],
  ["Siġġiewi",14.4375,35.8514,.8],["Żurrieq",14.4739,35.8319,.7],["Qrendi",14.4575,35.8317,.5],["Mqabba",14.4686,35.8472,.5],
  ["Birżebbuġa",14.5264,35.8264,.8],["Marsaxlokk",14.5436,35.8417,.5],["Żejtun",14.5333,35.8553,.8],["Marsaskala",14.5681,35.8631,.7],
  ["Paola",14.5006,35.8728,.7],["Fgura",14.5239,35.8728,.6],["Żabbar",14.5469,35.8736,.6],["Gżira",14.4961,35.9061,.5],
  ["Ħamrun",14.4883,35.8858,.5],["Mġarr",14.3631,35.9189,.6],["Għargħur",14.4506,35.9239,.5],["Attard",14.4425,35.8886,.7],
  ["Luqa",14.4894,35.8583,.7],["Għaxaq",14.5169,35.845,.5],["Tarxien",14.5111,35.8658,.5],["Cospicua",14.5222,35.8864,.5],
  ["Victoria",14.2397,36.0447,.9],["Xewkija",14.2606,36.03,.6],["Nadur",14.2944,36.0381,.6],["Xagħra",14.2661,36.0508,.6],
  ["Għajnsielem",14.28,36.0264,.5],["Qala",14.3125,36.0361,.5],["Munxar",14.2167,36.0286,.4],["Marsalforn",14.2569,36.0728,.4],
  ["Sannat",14.2431,36.0175,.4],["Għarb",14.2025,36.0722,.4],
];
export const LOCALITIES: Locality[] = LOC.map(([name, lon, lat, r]) => {
  const [x, z] = toXZ(lon, lat);
  return { name, lon, lat, r: r * 1000, x, z };
});

export const nearestLocality = (x: number, z: number) =>
  LOCALITIES.reduce((b, l) => (Math.hypot(l.x - x, l.z - z) < Math.hypot(b.x - x, b.z - z) ? l : b));

const hash = (i: number, j: number) => {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
export interface Removed { x: number; y: number; z: number; color: THREE.Color; n: number }

// Stylised "green islands" palette (pixel-art reference), sRGB hex
const GREENS = [0x6cc644, 0x58b83a, 0x7fd04c, 0x4fae36, 0x8fd558].map((h) => new THREE.Color(h));
const HIGH = new THREE.Color(0xa6cc5e), SAND = new THREE.Color(0xf2dc98), CLIFF = new THREE.Color(0xc9a46e), TOWN = new THREE.Color(0xa9bf6a); // village ground: dry green, so the houses read as clusters
const STREET = new THREE.Color(0xb4ada0); // main roads: grey asphalt
const TREE = [0x2f7f2b, 0x27702a, 0x3a8c30].map((h) => new THREE.Color(h));
const HOUSE = [0xf7efd8, 0xeadbb5, 0xffffff, 0xd8b98a, 0xc8724a].map((h) => new THREE.Color(h));
const CH = 64; // cells per chunk side; each chunk is its own frustum-culled InstancedMesh
const NCX = Math.ceil(COLS / CH), NCY = Math.ceil(ROWS / CH);

export class Terrain {
  h0 = new Float32Array(COLS * ROWS);
  h = new Float32Array(COLS * ROWS);
  land = new Uint8Array(COLS * ROWS);
  urban = new Uint8Array(COLS * ROWS); // inside an OSM town area
  street = new Uint8Array(COLS * ROWS); // a main road crosses the cell
  col = new Float32Array(COLS * ROWS * 3); // current colour per cell
  coast = new Uint8Array(COLS * ROWS); // land cell touching the sea
  cliff = new Uint8Array(COLS * ROWS); // steep land cell
  /** Distance from the nearest land in cells (0 on land, capped at 255), for the shallow-water bands. */
  seaDist = new Uint8Array(COLS * ROWS);
  // props: at most one tree or house per cell, drawn as two instanced meshes on top of the columns
  private propId = new Int32Array(COLS * ROWS).fill(-1);
  private propH = new Float32Array(COLS * ROWS);
  private propCells: number[][] = [[], []]; // [trees, houses] -> cell index per instance
  private props: THREE.InstancedMesh[] = [];
  inst = new Int32Array(COLS * ROWS).fill(-1); // instance id inside the cell's chunk
  group = new THREE.Group();
  private chunks: (THREE.InstancedMesh | null)[] = new Array(NCX * NCY).fill(null);
  private chunkCells: number[][] = Array.from({ length: NCX * NCY }, () => []);
  private dirty = new Set<number>();
  private m4 = new THREE.Matrix4();
  private tmp = new THREE.Color();

  /** heights: Int16 metres; towns: 1 byte per cell, bit 0 = town, bit 1 = street; both on the 40 m grid. */
  constructor(heights: Int16Array, towns: Uint8Array) {
    this.generate(heights, towns);
    this.build();
  }

  private generate(heights: Int16Array, towns: Uint8Array) {
    if (heights.length !== BASE_COLS * BASE_ROWS) throw new Error("malta-height.bin does not match the 40 m grid; rerun npm run terrain");
    if (towns.length !== BASE_COLS * BASE_ROWS) throw new Error("malta-towns.bin does not match the 40 m grid; rerun npm run towns");
    const f = CELL / BASE_CELL; // 1 or 2
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      let n = 0, sum = 0, tot = 0; // a coarse cell is land when most of its source cells are; height = their mean
      for (let dj = 0; dj < f; dj++) for (let di = 0; di < f; di++) {
        const si = i * f + di, sj = j * f + dj;
        if (si >= BASE_COLS || sj >= BASE_ROWS) continue;
        tot++;
        const h = heights[sj * BASE_COLS + si];
        if (h > 0) { n++; sum += h; }
      }
      if (n * 2 >= tot && n > 0) { const k = j * COLS + i; this.h0[k] = this.h[k] = Math.round(sum / n); this.land[k] = 1; }
      let t = 0, st = 0; // a coarse cell is town when at least half its source cells are; street when any is
      for (let dj = 0; dj < f; dj++) for (let di = 0; di < f; di++) { const b = towns[Math.min(BASE_ROWS - 1, j * f + dj) * BASE_COLS + Math.min(BASE_COLS - 1, i * f + di)]; t += b & 1; st |= b >> 1 & 1; }
      const k = j * COLS + i;
      if (this.land[k]) { this.urban[k] = t * 2 >= f * f ? 1 : 0; this.street[k] = st; }
    }
    // coast, cliffs, sea distance (BFS out from the land)
    const T = 18 * (CELL / BASE_CELL);
    const q: number[] = [];
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      if (!this.land[k]) { this.seaDist[k] = 255; continue; }
      q.push(k);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        const nk = a < 0 || b < 0 || a >= COLS || b >= ROWS ? -1 : b * COLS + a;
        if (nk < 0 || !this.land[nk]) this.coast[k] = 1;
        else if (Math.abs(this.h0[nk] - this.h0[k]) > T) this.cliff[k] = 1;
      }
    }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], i = k % COLS, j = (k / COLS) | 0, d = this.seaDist[k];
      if (d >= 254) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= COLS || b >= ROWS) continue;
        const nk = b * COLS + a;
        if (this.seaDist[nk] > d + 1) { this.seaDist[nk] = d + 1; q.push(nk); }
      }
    }
  }

  private chunkOf(k: number) { return (Math.floor(k / COLS / CH)) * NCX + Math.floor((k % COLS) / CH); }

  private colorFor(k: number) {
    const i = k % COLS, j = (k / COLS) | 0, c = this.tmp;
    if (this.coast[k]) c.copy(SAND);
    else if (this.cliff[k]) c.copy(CLIFF);
    else if (this.street[k]) c.copy(STREET);
    else if (this.urban[k]) c.copy(TOWN);
    else { // patchwork fields, staggered rows, some striped like terraces
      const s = CELL === BASE_CELL ? 1 : 0.5, fj = Math.floor((j * s) / 9), fi = Math.floor((i * s + (fj % 2) * 6) / 13), hp = hash(fi, fj);
      c.copy(GREENS[Math.floor(hp * GREENS.length)]).lerp(HIGH, Math.min(0.6, Math.max(0, (this.h0[k] - 120) / 250)));
      if (hp > 0.55 && Math.floor(j * s) % 2 === 0) c.multiplyScalar(0.9); // terrace stripes
    }
    c.multiplyScalar(0.96 + 0.08 * hash(k, 7));
    this.col.set([c.r, c.g, c.b], k * 3);
  }

  /** Trees on open ground, houses in towns. One per cell at most. */
  private buildProps() {
    // dense house blocks across each OSM town area, with gaps for streets; trees clumped into small woods
    const w = 0.86;
    const tree = new THREE.BoxGeometry(0.9, 1, 0.9).translate(0, 0.5, 0), house = new THREE.BoxGeometry(w, 1, w * 0.8).translate(0, 0.5, 0);
    const wood = Math.max(1, Math.round(200 / CELL));
    for (let k = 0; k < this.land.length; k++) {
      if (!this.land[k] || this.coast[k] || this.street[k]) continue;
      const i = k % COLS, j = (k / COLS) | 0, r = hash(k, 11);
      if (this.urban[k]) {
        if (r < 0.6) { this.propCells[1].push(k); this.propH[k] = 7 + 10 * hash(k, 13); }
      } else if (!this.cliff[k] && (hash(Math.floor(i / wood), Math.floor(j / wood) + 999) > 0.86 ? r < 0.6 : r < 0.006)) {
        this.propCells[0].push(k); this.propH[k] = 10 + 6 * hash(k, 17);
      }
    }
    [tree, house].forEach((geo, kind) => {
      const cells = this.propCells[kind], mesh = new THREE.InstancedMesh(geo, toon(), Math.max(1, cells.length));
      mesh.count = cells.length; mesh.frustumCulled = false;
      const pal = kind ? HOUSE : TREE;
      cells.forEach((k, id) => { this.propId[k] = id; mesh.setColorAt(id, pal[Math.floor(hash(k, 19) * pal.length)]); });
      this.props.push(mesh); this.group.add(mesh);
    });
    for (const cells of this.propCells) for (const k of cells) this.setProp(k, true);
  }

  private setProp(k: number, visible: boolean) {
    const id = this.propId[k];
    if (id < 0) return;
    const kind = this.urban[k] ? 1 : 0, i = k % COLS, j = (k / COLS) | 0;
    const s = visible ? 1 : 0, rot = hash(k, 23) * Math.PI;
    this.m4.makeRotationY(rot).scale(new THREE.Vector3(s, Math.max(0.01, this.propH[k] * WU * view.ve) * s, s))
      .setPosition(i + 0.5, Math.max(this.h[k], 0.2) * WU * view.ve, j + 0.5);
    this.props[kind].setMatrixAt(id, this.m4);
  }
  private propsDirty() { for (const m of this.props) m.instanceMatrix.needsUpdate = true; }
  private propVisible = new Uint8Array(COLS * ROWS).fill(1);

  private setInstance(k: number) {
    const mesh = this.chunks[this.chunkOf(k)]!, i = k % COLS, j = (k / COLS) | 0;
    this.m4.makeScale(1, Math.max(this.h[k], 0.2) * WU * view.ve, 1).setPosition(i + 0.5, 0, j + 0.5);
    mesh.setMatrixAt(this.inst[k], this.m4);
  }

  private setColor(k: number) {
    this.tmp.setRGB(this.col[k * 3], this.col[k * 3 + 1], this.col[k * 3 + 2]);
    this.chunks[this.chunkOf(k)]!.setColorAt(this.inst[k], this.tmp);
  }

  private build() {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat = toon();
    for (let k = 0; k < this.land.length; k++) if (this.land[k]) this.chunkCells[this.chunkOf(k)].push(k);
    this.chunkCells.forEach((cells, c) => {
      if (!cells.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, cells.length);
      cells.forEach((k, id) => { this.inst[k] = id; this.colorFor(k); });
      this.chunks[c] = mesh;
      this.group.add(mesh);
      cells.forEach((k) => { this.setInstance(k); this.setColor(k); });
    });
    this.updateBounds();
    this.buildProps();
  }

  /** Tight-ish culling sphere per chunk; heights only ever decrease so max height stays valid. */
  private updateBounds() {
    this.chunks.forEach((mesh, c) => {
      if (!mesh) return;
      let mh = 1;
      for (const k of this.chunkCells[c]) mh = Math.max(mh, this.h0[k]);
      const hy = (mh * WU * view.ve) / 2, ci = c % NCX, cj = (c / NCX) | 0;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3((ci + 0.5) * CH, hy, (cj + 0.5) * CH), Math.hypot((CH / 2) * 1.42, hy) + 1);
    });
  }

  /** Change vertical exaggeration (2 for the map, 1 for true-scale flight). */
  setVE(ve: number) {
    if (view.ve === ve) return;
    view.ve = ve;
    for (const k of this.land.keys()) if (this.land[k]) { this.setInstance(k); this.setProp(k, this.propVisible[k] === 1); }
    this.chunks.forEach((m) => { if (m) m.instanceMatrix.needsUpdate = true; });
    this.propsDirty();
    this.updateBounds();
  }

  /** Terrain height in metres at metre coords (0 over sea). */
  heightAt(x: number, z: number) {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    return i < 0 || j < 0 || i >= COLS || j >= ROWS ? 0 : this.h[j * COLS + i];
  }
  isLand = (x: number, z: number) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    return i >= 0 && j >= 0 && i < COLS && j < ROWS && this.land[j * COLS + i] === 1;
  };

  /**
   * Carve a bowl of radius `rv` / depth `dv` (metres, already visual-scaled) and scorch out to `scorchR`.
   * Returns the removed material as debris seeds.
   */
  carve(cx: number, cz: number, rv: number, dv: number, scorchR: number): Removed[] {
    const out: Removed[] = [];
    const R = Math.max(rv, scorchR);
    const hc = this.heightAt(cx, cz);
    const i0 = Math.max(0, Math.floor((cx - R) / CELL)), i1 = Math.min(COLS - 1, Math.ceil((cx + R) / CELL));
    const j0 = Math.max(0, Math.floor((cz - R) / CELL)), j1 = Math.min(ROWS - 1, Math.ceil((cz + R) / CELL));
    const char = new THREE.Color(0.07, 0.06, 0.06);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * COLS + i;
      if (this.inst[k] < 0) continue;
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, r = Math.hypot(x - cx, z - cz);
      if (r > R) continue;
      if (rv > 0 && r <= rv) {
        const nh = Math.max(0.2, Math.min(this.h[k], hc - dv * (1 - (r / rv) ** 2)));
        const lost = this.h[k] - nh;
        if (lost > 0.5) {
          out.push({ x, y: this.h[k], z, color: new THREE.Color(this.col[k * 3], this.col[k * 3 + 1], this.col[k * 3 + 2]), n: 1 + Math.min(3, Math.floor(lost / 4)) });
        }
        this.h[k] = nh;
      }
      const f = Math.min(0.95, Math.pow(Math.max(0, 1 - r / scorchR), 0.6));
      this.tmp.setRGB(this.col[k * 3], this.col[k * 3 + 1], this.col[k * 3 + 2]).lerp(char, f);
      this.col.set([this.tmp.r, this.tmp.g, this.tmp.b], k * 3);
      this.setColor(k);
      this.setInstance(k);
      if (f > 0.45 || (rv > 0 && r <= rv)) this.propVisible[k] = 0; // flattened / burnt
      this.setProp(k, this.propVisible[k] === 1);
      this.dirty.add(this.chunkOf(k));
    }
    for (const c of this.dirty) { const m = this.chunks[c]!; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
    this.dirty.clear();
    this.propsDirty();
    return out;
  }

  reset() {
    this.h.set(this.h0);
    this.propVisible.fill(1);
    for (const k of this.land.keys()) if (this.land[k]) { this.colorFor(k); this.setColor(k); this.setInstance(k); this.setProp(k, true); }
    this.propsDirty();
    this.chunks.forEach((m) => { if (m) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; } });
  }

  /** Land area fractions (urban, rural) of a disc, sampled on the grid; discs under 1.5 cells use a 1.5-cell sample. */
  footprint(cx: number, cz: number, radius: number) {
    const rs = Math.max(radius, CELL * 1.5);
    let tot = 0, urb = 0, rur = 0;
    for (let j = Math.floor((cz - rs) / CELL); j <= Math.ceil((cz + rs) / CELL); j++)
      for (let i = Math.floor((cx - rs) / CELL); i <= Math.ceil((cx + rs) / CELL); i++) {
        if (Math.hypot((i + 0.5) * CELL - cx, (j + 0.5) * CELL - cz) > rs) continue;
        tot++;
        if (i < 0 || j < 0 || i >= COLS || j >= ROWS || !this.land[j * COLS + i]) continue;
        if (this.urban[j * COLS + i]) urb++; else rur++;
      }
    const area = (Math.PI * radius * radius) / 1e6;
    return { urbanKm2: tot ? (area * urb) / tot : 0, ruralKm2: tot ? (area * rur) / tot : 0 };
  }
}

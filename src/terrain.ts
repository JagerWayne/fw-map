import * as THREE from "three";

// Local equirectangular grid. x = metres east of LON0, z = metres SOUTH of LAT1 (so +z is south).
export const LON0 = 14.18, LON1 = 14.58, LAT0 = 35.78, LAT1 = 36.08;
export const KLON = 90_100, KLAT = 110_950; // metres per degree near 35.9N
export const CELL = 40; // voxel column footprint, m
export const COLS = Math.ceil(((LON1 - LON0) * KLON) / CELL);
export const ROWS = Math.ceil(((LAT1 - LAT0) * KLAT) / CELL);
export const WU = 1 / CELL; // metres -> world units
export const VE = 2; // vertical exaggeration (display only)

export const toXZ = (lon: number, lat: number): [number, number] =>
  [(lon - LON0) * KLON, (LAT1 - lat) * KLAT];

export interface Locality { name: string; lon: number; lat: number; r: number; x: number; z: number }
// Approximate locality centres and urban radius (km).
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

export class Terrain {
  h0 = new Float32Array(COLS * ROWS);
  h = new Float32Array(COLS * ROWS);
  land = new Uint8Array(COLS * ROWS);
  urban = new Uint8Array(COLS * ROWS);
  base: THREE.Color[] = [];
  inst = new Int32Array(COLS * ROWS).fill(-1);
  cells: number[] = [];
  mesh!: THREE.InstancedMesh;
  private dirty = new Set<number>();
  private m4 = new THREE.Matrix4();
  private tmp = new THREE.Color();

  constructor(heights: Int16Array) {
    this.generate(heights);
    this.build();
  }

  private generate(heights: Int16Array) {
    if (heights.length !== COLS * ROWS) throw new Error("malta-height.bin does not match CELL/bbox; rerun npm run terrain");
    for (let k = 0; k < heights.length; k++) {
      if (heights[k] > 0) { this.h0[k] = this.h[k] = heights[k]; this.land[k] = 1; }
    }
    for (const l of LOCALITIES) {
      const i0 = Math.max(0, Math.floor((l.x - l.r) / CELL)), i1 = Math.min(COLS - 1, Math.ceil((l.x + l.r) / CELL));
      const j0 = Math.max(0, Math.floor((l.z - l.r) / CELL)), j1 = Math.min(ROWS - 1, Math.ceil((l.z + l.r) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (Math.hypot((i + 0.5) * CELL - l.x, (j + 0.5) * CELL - l.z) < l.r) this.urban[j * COLS + i] = 1;
      }
    }
  }

  private colorFor(k: number, out: THREE.Color) {
    const jit = 0.92 + 0.16 * hash(k, 7), hh = this.h0[k];
    if (this.urban[k]) out.setRGB(0.83 * jit, 0.8 * jit, 0.72 * jit);
    else {
      const g = hash(k >> 3, 3) * 0.5 + Math.min(1, hh / 250) * 0.3;
      out.setRGB((0.74 - 0.18 * g) * jit, (0.66 + 0.02 * g) * jit, (0.45 - 0.05 * g) * jit);
    }
    return out;
  }

  private setInstance(k: number, id: number) {
    const i = k % COLS, j = (k / COLS) | 0;
    const sy = Math.max(this.h[k], 0.2) * WU * VE;
    this.m4.makeScale(1, sy, 1).setPosition((i + 0.5), 0, (j + 0.5));
    this.mesh.setMatrixAt(id, this.m4);
  }

  private build() {
    let n = 0;
    for (let k = 0; k < this.land.length; k++) if (this.land[k]) { this.inst[k] = n++; this.cells.push(k); }
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial(), n);
    this.mesh.frustumCulled = false; // single huge instance bounds; GPU clips anyway
    this.cells.forEach((k, id) => {
      this.base[id] = this.colorFor(k, new THREE.Color());
      this.setInstance(k, id);
      this.mesh.setColorAt(id, this.base[id]);
    });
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
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * COLS + i, id = this.inst[k];
      if (id < 0) continue;
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, r = Math.hypot(x - cx, z - cz);
      if (r > R) continue;
      if (rv > 0 && r <= rv) {
        const nh = Math.max(0.2, Math.min(this.h[k], hc - dv * (1 - (r / rv) ** 2)));
        const lost = this.h[k] - nh;
        if (lost > 0.5) {
          this.tmp.copy(this.base[id]);
          out.push({ x, y: this.h[k], z, color: this.tmp.clone(), n: 1 + Math.min(3, Math.floor(lost / 4)) });
        }
        this.h[k] = nh;
      }
      const f = Math.pow(Math.max(0, 1 - r / scorchR), 0.6);
      this.tmp.copy(this.base[id]).lerp(new THREE.Color(0.07, 0.06, 0.06), Math.min(0.95, f));
      this.mesh.setColorAt(id, this.tmp);
      this.base[id].copy(this.tmp);
      this.dirty.add(k);
    }
    this.flush();
    return out;
  }

  private flush() {
    for (const k of this.dirty) this.setInstance(k, this.inst[k]);
    this.dirty.clear();
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  reset() {
    this.h.set(this.h0);
    this.cells.forEach((k, id) => {
      this.colorFor(k, this.base[id]);
      this.mesh.setColorAt(id, this.base[id]);
      this.setInstance(k, id);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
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


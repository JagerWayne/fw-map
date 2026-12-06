import * as THREE from "three";
import { CELL, COLS, ROWS, view, WU, type Terrain } from "../terrain.ts";
import { toon } from "./pixel.ts";

const DRIFT = 4; // clouds move 4x the wind speed so the drift is visible
const SUN = new THREE.Vector2(300 / 500, -200 / 500); // shadow shift per metre of altitude, from the sun direction in main.ts

interface Cloud { x: number; z: number; alt: number; puffs: { dx: number; dz: number; dy: number; r: number }[]; extent: number }

/** Chunky cotton-ball clouds at 600-1100 m with soft shadows on the land and sea; they drift with the wind and wrap. */
export class Clouds {
  group = new THREE.Group();
  private list: Cloud[] = [];
  private puffs: THREE.InstancedMesh;
  private shadows: THREE.InstancedMesh;
  private m4 = new THREE.Matrix4();
  private W = COLS * CELL; private H = ROWS * CELL;

  constructor(private terrain: Terrain, count: number) {
    const rnd = mulberry(7);
    let n = 0;
    for (let c = 0; c < count; c++) {
      const k = 4 + Math.floor(rnd() * 6), puffs = [];
      let extent = 0;
      for (let p = 0; p < k; p++) {
        const r = 150 + rnd() * 160, a = rnd() * Math.PI * 2, d = p === 0 ? 0 : 120 + rnd() * 260;
        puffs.push({ dx: Math.cos(a) * d, dz: Math.sin(a) * d * 0.7, dy: rnd() * 80, r });
        extent = Math.max(extent, d + r);
      }
      this.list.push({ x: (rnd() * 1.2 - 0.1) * this.W, z: (rnd() * 1.2 - 0.1) * this.H, alt: 600 + rnd() * 500, puffs, extent });
      n += k;
    }
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), toon(0xffffff, { emissive: 0x44566e }), n); // emissive lifts the shadow side so clouds stay bright
    this.shadows = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x0b2c5c, transparent: true, opacity: 0.3, depthWrite: false, fog: false }), count);
    this.puffs.frustumCulled = this.shadows.frustumCulled = false;
    this.group.add(this.shadows, this.puffs);
    this.place();
  }

  private place() {
    let id = 0;
    const s = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3();
    this.list.forEach((c, ci) => {
      for (const f of c.puffs) {
        p.set((c.x + f.dx) * WU, (c.alt + f.dy) * WU * view.ve, (c.z + f.dz) * WU);
        s.set(f.r * WU, f.r * WU * 0.75 * Math.min(view.ve, 1.5), f.r * WU);
        this.puffs.setMatrixAt(id++, this.m4.compose(p, q, s));
      }
      const sx = c.x + SUN.x * c.alt, sz = c.z + SUN.y * c.alt, gy = Math.max(this.terrain.heightAt(sx, sz), 0.6);
      const r = c.extent * 0.8 * WU;
      this.shadows.setMatrixAt(ci, this.m4.compose(p.set(sx * WU, gy * WU * view.ve + 0.25, sz * WU), q, s.set(r, 1, r * 0.75)));
    });
    this.puffs.instanceMatrix.needsUpdate = true; this.shadows.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, windMs: [number, number]) {
    const pad = 0.1;
    for (const c of this.list) {
      c.x += windMs[0] * DRIFT * dt; c.z += windMs[1] * DRIFT * dt;
      if (c.x > this.W * (1 + pad)) c.x -= this.W * (1 + 2 * pad); else if (c.x < -this.W * pad) c.x += this.W * (1 + 2 * pad);
      if (c.z > this.H * (1 + pad)) c.z -= this.H * (1 + 2 * pad); else if (c.z < -this.H * pad) c.z += this.H * (1 + 2 * pad);
    }
    this.place();
  }
}

/** Small seeded PRNG so the cloud layout is the same every load. */
function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

import * as THREE from "three";
import { toon } from "./gfx/pixel.ts";
import { CELL, Removed, Terrain, view, WU } from "./terrain.ts";

export const MAX_DEBRIS = 5000;
const G = 9.81;
const enum S { Free, Flying, Settled, Sunk }

/** Pooled ballistic debris (metres internally). Ring-buffer reuse once the pool is full. */
export class Debris {
  mesh: THREE.InstancedMesh;
  private pos = new Float32Array(MAX_DEBRIS * 3);
  private vel = new Float32Array(MAX_DEBRIS * 3);
  private st = new Uint8Array(MAX_DEBRIS);
  private t = new Float32Array(MAX_DEBRIS);
  private head = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  wind = { x: 0, z: 0 }; // m/s
  onLand: (x: number, y: number, z: number, water: boolean) => void = () => {};

  constructor(private terrain: Terrain) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon(), MAX_DEBRIS);
    this.mesh.frustumCulled = false;
    this.hideAll();
  }

  private hideAll() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_DEBRIS; i++) { this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
    this.st.fill(S.Free);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  clear() { this.hideAll(); this.head = 0; }

  /** Launch debris from removed voxels; yield-scaled outward speed, blast vector away from centre. */
  launch(seeds: Removed[], cx: number, cz: number, w13: number) {
    const total = seeds.reduce((a, s) => a + s.n, 0), keep = Math.min(1, MAX_DEBRIS / Math.max(total, 1));
    const v0 = 8 * Math.pow(w13, 0.5);
    for (const s of seeds) for (let n = 0; n < s.n; n++) {
      if (Math.random() > keep) continue;
      const id = this.head; this.head = (this.head + 1) % MAX_DEBRIS;
      const ang = Math.atan2(s.z - cz, s.x - cx) + (Math.random() - 0.5) * 0.8;
      const el = (0.9 + Math.random() * 0.6), sp = v0 * (0.5 + Math.random() * 1.5);
      this.pos.set([s.x, s.y + 1, s.z], id * 3);
      this.vel.set([Math.cos(ang) * Math.cos(el) * sp * 0.5, Math.sin(el) * sp, Math.sin(ang) * Math.cos(el) * sp * 0.5], id * 3);
      this.st[id] = S.Flying; this.t[id] = 0;
      this.mesh.setColorAt(id, s.color);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Far-field debris: pieces thrown on ballistic arcs out to hundreds of metres (range grows with yield), landing everywhere around the blast. */
  launchField(cx: number, cz: number, tntKg: number, count: number) {
    const rMax = Math.min(6000, Math.max(80, 40 * Math.pow(tntKg, 0.4))), rMin = Math.min(20, rMax / 3), gh = this.terrain.heightAt(cx, cz);
    const palette = [new THREE.Color(0x6b5a45), new THREE.Color(0x8a8a86), new THREE.Color(0xb8a88a), new THREE.Color(0x4a4a48)];
    for (let n = 0; n < count; n++) {
      const id = this.head; this.head = (this.head + 1) % MAX_DEBRIS;
      const range = rMin * Math.pow(rMax / rMin, Math.random()), el = 0.5 + Math.random() * 0.7, a = Math.random() * Math.PI * 2;
      const sp = Math.sqrt((range * G) / Math.sin(2 * el)), hs = Math.cos(el) * sp;
      this.pos.set([cx, gh + 3, cz], id * 3);
      this.vel.set([Math.cos(a) * hs, Math.sin(el) * sp, Math.sin(a) * hs], id * 3);
      this.st[id] = S.Flying; this.t[id] = 0;
      this.mesh.setColorAt(id, palette[(Math.random() * palette.length) | 0]);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number) {
    let any = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const s = this.st[i];
      if (s === S.Free || s === S.Settled) continue;
      any = true;
      const k = i * 3, size = CELL * 0.4;
      if (s === S.Sunk) {
        this.t[i] += dt;
        const f = Math.max(0, 1 - this.t[i] / 0.6);
        this.put(i, this.pos[k], this.pos[k + 1] - this.t[i] * 3, this.pos[k + 2], size * f);
        if (f === 0) this.st[i] = S.Free;
        continue;
      }
      this.vel[k + 1] -= G * dt;
      this.vel[k] += (this.wind.x - this.vel[k]) * 0.1 * dt;
      this.vel[k + 2] += (this.wind.z - this.vel[k + 2]) * 0.1 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const gh = this.terrain.heightAt(this.pos[k], this.pos[k + 2]);
      if (this.pos[k + 1] <= gh) {
        if (!this.terrain.isLand(this.pos[k], this.pos[k + 2]) || gh < 0.5) { this.pos[k + 1] = 0; this.st[i] = S.Sunk; this.t[i] = 0; if (Math.random() < 0.15) this.onLand(this.pos[k], 0, this.pos[k + 2], true); } // splash
        else {
          this.pos[k + 1] = gh;
          if (this.vel[k + 1] < -8 && Math.random() < 0.12) this.onLand(this.pos[k], gh, this.pos[k + 2], false); // dust where a piece hits hard
          this.vel[k + 1] = -this.vel[k + 1] * 0.3; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6;
          if (Math.hypot(this.vel[k], this.vel[k + 1], this.vel[k + 2]) < 3) { this.vel.fill(0, k, k + 3); this.st[i] = S.Settled; }
        }
      }
      this.put(i, this.pos[k], this.pos[k + 1], this.pos[k + 2], size);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private put(i: number, x: number, y: number, z: number, size: number) {
    this.p.set(x * WU, y * WU * view.ve, z * WU);
    this.s.setScalar(size * WU);
    this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
  }

  get activeCount() { return this.st.reduce((a, s) => a + (s === S.Flying ? 1 : 0), 0); }
}

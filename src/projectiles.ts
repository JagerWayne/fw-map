import * as THREE from "three";
import { Impact, Shot, stepShot, Weapon } from "./sim/weapons.ts";
import { Terrain, view, WU } from "./terrain.ts";

const MAX_TRAIL = 500;
export interface Hit extends Impact { aglM: number } // aglM > 0 only for proximity-fuzed airbursts

interface P { w: Weapon; s: Shot; t: number; delay: number; fuzeAgl: number; mesh: THREE.Mesh; trail: THREE.Line; pts: Float32Array; n: number }

/** Flying munitions: fixed-step ballistics, glowing head + trail, calls onImpact once per round. */
export class Projectiles {
  group = new THREE.Group();
  list: P[] = [];
  timeScale = 1;
  onLaunch?: (w: Weapon) => void;
  private fading: { line: THREE.Line; life: number }[] = [];
  private head = new THREE.SphereGeometry(0.12, 8, 6);

  constructor(private terrain: Terrain, private camera: THREE.Camera, private onImpact: (w: Weapon, hit: Hit) => void) {}

  launch(w: Weapon, s: Shot, o: { delay?: number; fuzeAgl?: number } = {}) {
    const mesh = new THREE.Mesh(this.head, new THREE.MeshBasicMaterial({ color: w.kind === "bomb" ? 0xfff2c0 : 0xffa040 }));
    const pts = new Float32Array(MAX_TRAIL * 3), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pts, 3)); g.setDrawRange(0, 0);
    const trail = new THREE.Line(g, new THREE.LineBasicMaterial({ color: w.kind === "bomb" ? 0xdddddd : 0xffb060, transparent: true, opacity: 0.8 }));
    trail.frustumCulled = false; mesh.visible = false;
    this.group.add(mesh, trail);
    this.list.push({ w, s: { ...s }, t: 0, delay: o.delay ?? 0, fuzeAgl: o.fuzeAgl ?? 0, mesh, trail, pts, n: 0 });
  }

  /** Newest active projectile, for follow cameras. */
  get lead(): P | undefined { return [...this.list].reverse().find((p) => p.delay <= 0); }
  worldPos(p: P, v = new THREE.Vector3()) { return v.set(p.s.x * WU, p.s.y * WU * view.ve, p.s.z * WU); }

  update(dt: number) {
    const sim = dt * this.timeScale;
    for (const p of [...this.list]) {
      if (p.delay > 0) { p.delay -= sim; continue; }
      if (!p.mesh.visible) this.onLaunch?.(p.w);
      p.mesh.visible = true;
      let rem = sim, hit: Hit | null = null;
      while (rem > 1e-6 && !hit) {
        const h = Math.min(rem, 0.02), px = p.s.x, py = p.s.y, pz = p.s.z;
        stepShot(p.w, p.s, p.t, h); p.t += h; rem -= h;
        const gh = this.terrain.heightAt(p.s.x, p.s.z), speed = Math.hypot(p.s.vx, p.s.vy, p.s.vz);
        if (p.fuzeAgl && p.s.vy < 0 && p.s.y - gh <= p.fuzeAgl && p.s.y > gh) hit = { x: p.s.x, y: p.s.y, z: p.s.z, t: p.t, speed, airburst: true, aglM: p.s.y - gh };
        else if (p.s.y <= gh) {
          const d0 = py - this.terrain.heightAt(px, pz), d1 = p.s.y - gh, f = d0 / (d0 - d1 || 1);
          const x = px + (p.s.x - px) * f, z = pz + (p.s.z - pz) * f;
          hit = { x, y: this.terrain.heightAt(x, z), z, t: p.t, speed, airburst: false, aglM: 0 };
        }
      }
      // trail + head
      const wp = this.worldPos(p);
      if (p.n >= MAX_TRAIL) { p.pts.copyWithin(0, 3); p.n = MAX_TRAIL - 1; }
      p.pts.set([wp.x, wp.y, wp.z], p.n * 3); p.n++;
      p.trail.geometry.setDrawRange(0, p.n);
      p.trail.geometry.getAttribute("position").needsUpdate = true;
      p.mesh.position.copy(wp);
      p.mesh.scale.setScalar(Math.min(8, Math.max(1, this.camera.position.distanceTo(wp) / 60))); // stay visible at distance
      if (hit) {
        this.list.splice(this.list.indexOf(p), 1);
        this.group.remove(p.mesh); (p.mesh.material as THREE.Material).dispose();
        this.fading.push({ line: p.trail, life: 6 });
        this.onImpact(p.w, hit);
      }
    }
    for (const f of [...this.fading]) {
      f.life -= dt;
      (f.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, f.life / 6) * 0.8;
      if (f.life <= 0) { this.group.remove(f.line); f.line.geometry.dispose(); (f.line.material as THREE.Material).dispose(); this.fading.splice(this.fading.indexOf(f), 1); }
    }
  }

  clear() {
    for (const p of this.list) { this.group.remove(p.mesh, p.trail); p.trail.geometry.dispose(); }
    for (const f of this.fading) { this.group.remove(f.line); f.line.geometry.dispose(); }
    this.list = []; this.fading = [];
  }
}

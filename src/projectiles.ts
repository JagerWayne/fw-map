import * as THREE from "three";
import { toon } from "./gfx/pixel.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Impact, Shot, stepShot, Weapon } from "./sim/weapons.ts";
import { Terrain, view, WU } from "./terrain.ts";

const MAX_TRAIL = 500;
const MODEL_SCALE = 3; // drawn 3x true size so rounds read at map scale (like the ships)

// Low-poly munitions, unit diameter, nose toward +Z (Object3D.lookAt aims +Z). LEN = length / diameter.
type Shape = "bomb" | "rocket" | "shell" | "mortar" | "fatbomb" | "littleboy" | "fatman" | "slimnuke" | "cruise" | "ballistic";
const LEN: Record<Shape, number> = { bomb: 7, rocket: 14, shell: 4.5, mortar: 5, fatbomb: 4, littleboy: 4.3, fatman: 2.2, slimnuke: 11, cruise: 12, ballistic: 12 };
const along = (g: THREE.BufferGeometry, z: number) => g.rotateX(Math.PI / 2).translate(0, 0, z);
const fins = (span: number, chord: number, z: number) => [new THREE.BoxGeometry(span, 0.04, chord).translate(0, 0, z), new THREE.BoxGeometry(0.04, span, chord).translate(0, 0, z)];
const strip = (g: THREE.BufferGeometry) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; };
/** Square box tail (WWII bombs): four plates around the axis. */
const boxTail = (w: number, len: number, z: number) => [
  new THREE.BoxGeometry(w, 0.05, len).translate(0, w / 2, z), new THREE.BoxGeometry(w, 0.05, len).translate(0, -w / 2, z),
  new THREE.BoxGeometry(0.05, w, len).translate(w / 2, 0, z), new THREE.BoxGeometry(0.05, w, len).translate(-w / 2, 0, z),
  ...fins(w, len, z)];
function shape(s: Shape) {
  const parts: THREE.BufferGeometry[] = [];
  if (s === "bomb") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 4, 10), 0.5), along(new THREE.ConeGeometry(0.5, 1.8, 10), 3.4), along(new THREE.CylinderGeometry(0.5, 0.22, 1.2, 10), -2.1), ...fins(1.5, 0.9, -3));
  else if (s === "rocket") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 11, 8), -0.5), along(new THREE.ConeGeometry(0.5, 2.5, 8), 6.25), ...fins(1.8, 1.3, -5.3));
  else if (s === "shell") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 2.5, 10), -1), along(new THREE.ConeGeometry(0.5, 2, 10), 1.25));
  else if (s === "mortar") parts.push(along(new THREE.SphereGeometry(0.5, 10, 8).scale(1, 1.8, 1), 0.6), along(new THREE.CylinderGeometry(0.2, 0.2, 1.8, 6), -1.4), ...fins(1, 0.7, -2.2));
  else if (s === "fatbomb") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 2.4, 12), 0.2), new THREE.SphereGeometry(0.5, 12, 8).scale(1, 1, 0.8).translate(0, 0, 1.4), along(new THREE.CylinderGeometry(0.5, 0.3, 0.8, 12), -1.4), ...fins(1.9, 0.5, -1.7), ...fins(1.9, 0.08, -1.45)); // lattice-style fins
  else if (s === "littleboy") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 12), 0.3), new THREE.SphereGeometry(0.5, 12, 8).scale(1, 1, 0.6).translate(0, 0, 1.6), along(new THREE.CylinderGeometry(0.5, 0.35, 0.6, 12), -1.3), ...boxTail(1, 0.7, -1.85));
  else if (s === "fatman") parts.push(new THREE.SphereGeometry(0.5, 14, 10).scale(1, 1, 0.75).translate(0, 0, 0.35), along(new THREE.ConeGeometry(0.3, 0.6, 10).rotateX(Math.PI), -0.6), ...boxTail(0.62, 0.45, -0.85));
  else if (s === "slimnuke") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 7, 10), 0), along(new THREE.ConeGeometry(0.5, 2, 10), 4.5), along(new THREE.CylinderGeometry(0.5, 0.3, 1.5, 10), -4.25), ...fins(1.6, 1, -4.6));
  else if (s === "cruise") parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 10, 10), 0), new THREE.SphereGeometry(0.5, 10, 8).scale(1, 1, 1.6).translate(0, 0, 5), new THREE.BoxGeometry(5.5, 0.08, 0.9).translate(0, 0.2, 0.6), new THREE.BoxGeometry(0.5, 0.35, 1.6).translate(0, -0.5, -3.5), ...fins(1.6, 0.8, -4.7));
  else parts.push(along(new THREE.CylinderGeometry(0.5, 0.5, 9, 12), -1.5), along(new THREE.ConeGeometry(0.5, 3, 12), 4.5), ...fins(2, 1.4, -5.3)); // ballistic missile
  return mergeGeometries(parts.map(strip))!;
}
const SHAPES = Object.fromEntries((Object.keys(LEN) as Shape[]).map((s) => [s, shape(s)])) as Record<Shape, THREE.BufferGeometry>;
const MATS: Record<Shape, THREE.Material> = {
  bomb: toon(0x5d6448), rocket: toon(0xd8dcd8),
  shell: toon(0x8a7d48), mortar: toon(0x4f5a3c),
  fatbomb: toon(0x6b6f4e), littleboy: toon(0x4a5a3a), fatman: toon(0xd8c048), slimnuke: toon(0xc8ccd0),
  cruise: toon(0xb8bec4), ballistic: toon(0x5d6b45),
};
const MODEL: Record<string, Shape> = {
  moab: "fatbomb", blu82: "fatbomb", littleboy: "littleboy", fatman: "fatman", b61: "slimnuke", b83: "slimnuke",
  tomahawk: "cruise", stormshadow: "cruise", harpoon: "cruise", iskander: "ballistic", scud: "ballistic",
};
const FLAME = new THREE.ConeGeometry(0.45, 3, 8).rotateX(-Math.PI / 2).translate(0, 0, -7.5);
const FLAME_MAT = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const shapeOf = (w: Weapon): Shape => MODEL[w.id] ?? (w.kind === "shell" ? (w.id.startsWith("mortar") ? "mortar" : "shell") : w.kind);
export interface Hit extends Impact { aglM: number } // aglM > 0 only for proximity-fuzed airbursts

interface P { w: Weapon; s: Shot; t: number; delay: number; fuzeAgl: number; mesh: THREE.Group; flame?: THREE.Mesh; len: number; trail: THREE.Line; pts: Float32Array; n: number }

/** Flying munitions: fixed-step ballistics, glowing head + trail, calls onImpact once per round. */
export class Projectiles {
  group = new THREE.Group();
  list: P[] = [];
  timeScale = 1;
  onLaunch?: (w: Weapon) => void;
  private fading: { line: THREE.Line; life: number }[] = [];
  private look = new THREE.Vector3();

  constructor(private terrain: Terrain, private camera: THREE.Camera, private onImpact: (w: Weapon, hit: Hit) => void) {}

  launch(w: Weapon, s: Shot, o: { delay?: number; fuzeAgl?: number } = {}) {
    const sh = shapeOf(w), mesh = new THREE.Group(), len = LEN[sh] * w.diameterM;
    mesh.add(new THREE.Mesh(SHAPES[sh], MATS[sh]));
    const flame = w.kind === "rocket" ? new THREE.Mesh(FLAME, FLAME_MAT) : undefined;
    if (flame) mesh.add(flame);
    const pts = new Float32Array(MAX_TRAIL * 3), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pts, 3)); g.setDrawRange(0, 0);
    const trail = new THREE.Line(g, new THREE.LineBasicMaterial({ color: w.kind === "bomb" ? 0xdddddd : 0xffb060, transparent: true, opacity: 0.8 }));
    trail.frustumCulled = false; mesh.visible = false;
    this.group.add(mesh, trail);
    this.list.push({ w, s: { ...s }, t: 0, delay: o.delay ?? 0, fuzeAgl: o.fuzeAgl ?? 0, mesh, flame, len, trail, pts, n: 0 });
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
      // 3x true size, grown with distance so a round never shrinks below ~2.5% of the view distance
      const worldLen = Math.max(p.len * WU * MODEL_SCALE, this.camera.position.distanceTo(wp) * 0.025);
      p.mesh.scale.setScalar((worldLen / p.len) * p.w.diameterM);
      p.mesh.lookAt(this.look.set(wp.x + p.s.vx, wp.y + p.s.vy * view.ve, wp.z + p.s.vz));
      if (p.flame) p.flame.visible = p.t < (p.w.burnS ?? 0);
      if (hit) {
        this.list.splice(this.list.indexOf(p), 1);
        this.group.remove(p.mesh); // geometry + materials are shared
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

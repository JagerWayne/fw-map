import * as THREE from "three";
import { BlastInput, overpressureAtGround } from "./sim/blastPhysics.ts";
import { toXZ, view, WU } from "./terrain.ts";

const SHIP_SCALE = 3; // ships are drawn 3x so they read at map scale; damage uses true positions
// sinkKPa: cumulative peak overpressure (kPa) that sinks the type. Rough engineering guesses, not naval survivability data.
const TYPES = {
  patrol: { label: "Patrol boat", len: 40, speed: 18, sinkKPa: 40, color: 0x7d8a96 },
  ferry: { label: "Ferry", len: 110, speed: 10, sinkKPa: 70, color: 0xe8e8e8 },
  tanker: { label: "Tanker", len: 250, speed: 7, sinkKPa: 150, color: 0x8a3a30 },
} as const;
type Kind = keyof typeof TYPES;

// Ellipse routes around the islands (centre lon/lat, half-axes in degrees); chosen to stay clear of land.
const ROUTES = [
  { lon: 14.37, lat: 35.94, a: 0.40, b: 0.24 },
  { lon: 14.37, lat: 35.94, a: 0.34, b: 0.20 },
];
const FLEET: { kind: Kind; route: number; dir: 1 | -1; phase: number }[] = [
  { kind: "ferry", route: 1, dir: 1, phase: 0.3 }, { kind: "tanker", route: 0, dir: 1, phase: 2.2 }, { kind: "tanker", route: 0, dir: -1, phase: 4.4 },
  { kind: "patrol", route: 1, dir: -1, phase: 1.1 }, { kind: "patrol", route: 0, dir: -1, phase: 5.5 },
];

interface Ship { vx: number; vz: number; kind: Kind; group: THREE.Group; hull: THREE.Mesh; x: number; z: number; th: number; route: number; dir: 1 | -1; damage: number; sinkT: number; alive: boolean; init: number }

/** Moving vessels on fixed routes. Blasts damage them by overpressure at their position. */
export class Ships {
  group = new THREE.Group();
  sunk = 0;
  private list: Ship[] = [];
  onSunk?: (label: string) => void;

  constructor() {
    for (const f of FLEET) {
      const t = TYPES[f.kind], L = t.len, g = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(L * 0.15, L * 0.08, L).translate(0, L * 0.04, 0), new THREE.MeshLambertMaterial({ color: t.color }));
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, L * 0.07, L * 0.18).translate(0, L * 0.115, L * 0.28), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
      g.add(hull, bridge);
      g.scale.setScalar(WU * SHIP_SCALE);
      this.group.add(g);
      this.list.push({ vx: 0, vz: 0, kind: f.kind, group: g, hull, x: 0, z: 0, th: f.phase, route: f.route, dir: f.dir, damage: 0, sinkT: 0, alive: true, init: f.phase });
    }
    this.place(0);
  }

  get total() { return this.list.length; }
  private place(dt: number) {
    for (const s of this.list) {
      const r = ROUTES[s.route], [cx, cz] = toXZ(r.lon, r.lat), rx = r.a * 90_100, rz = r.b * 110_950;
      if (s.alive) s.th += s.dir * (TYPES[s.kind].speed / ((rx + rz) / 2)) * dt;
      s.x = cx + rx * Math.cos(s.th); s.z = cz + rz * Math.sin(s.th);
      const vx = -rx * Math.sin(s.th) * s.dir, vz = rz * Math.cos(s.th) * s.dir; // direction of travel
      const w = s.alive ? TYPES[s.kind].speed / ((rx + rz) / 2) : 0; s.vx = vx * w; s.vz = vz * w; // m/s
      s.group.position.set(s.x * WU, 0.5 * WU * view.ve - s.sinkT * WU * SHIP_SCALE * TYPES[s.kind].len * 0.02, s.z * WU);
      s.group.rotation.set(0, Math.atan2(-vx, -vz), 0, "YXZ");
      s.group.rotateZ(Math.min(1.3, s.damage * 0.35 + s.sinkT * 0.25)); // list to port as it takes damage
      (s.hull.material as THREE.MeshLambertMaterial).color.setHex(TYPES[s.kind].color).multiplyScalar(1 - 0.6 * Math.min(1, s.damage));
    }
  }

  update(dt: number) {
    for (const s of this.list) if (!s.alive && s.sinkT < 12) { s.sinkT += dt; if (s.sinkT >= 12) s.group.visible = false; }
    this.place(dt);
  }

  /** Apply a detonation at ground coords (m). */
  blast(cx: number, cz: number, inp: BlastInput) {
    for (const s of this.list) {
      if (!s.alive) continue;
      const d = Math.max(Math.hypot(s.x - cx, s.z - cz), 5);
      s.damage += overpressureAtGround(inp, d) / 1000 / TYPES[s.kind].sinkKPa;
      if (s.damage >= 1) { s.alive = false; this.sunk++; this.onSunk?.(TYPES[s.kind].label); }
    }
  }

  nearest(x: number, z: number) {
    let best: Ship | null = null, bd = Infinity;
    for (const s of this.list) { const d = Math.hypot(s.x - x, s.z - z); if (s.alive && d < bd) { bd = d; best = s; } }
    return best && { x: best.x, z: best.z, vx: best.vx, vz: best.vz };
  }

  reset() {
    this.sunk = 0;
    for (const s of this.list) { s.damage = 0; s.sinkT = 0; s.alive = true; s.th = s.init; s.group.visible = true; }
    this.place(0);
  }
}

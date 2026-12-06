import * as THREE from "three";
import type { Terrain } from "./terrain.ts";
import { CELL, COLS, ROWS, view, WU } from "./terrain.ts";

const G = 9.81 * WU;
const TIMELAPSE = 12; // plumes drift like Blast's smoke: a few m/s of wind visibly shears them within ~30 s

interface Spec { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; life: number; alpha: number; color: [number, number, number]; gravity?: number; drag?: number; wind?: number; buoy?: number }

/** Pooled soft-disc particles in world units (ring buffer; the oldest are reused when full). */
class Particles {
  points: THREE.Points;
  private n: number; private head = 0;
  private pos: Float32Array; private vel: Float32Array; private size: Float32Array; private alpha: Float32Array; private col: Float32Array;
  private age: Float32Array; private life: Float32Array; private a0: Float32Array; private grow: Float32Array; private s0: Float32Array;
  private par: Float32Array; // gravity, drag, wind, buoy per particle
  uScale = { value: 800 };
  constructor(n: number, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.col = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1e9); this.life = new Float32Array(n).fill(1); this.a0 = new Float32Array(n); this.grow = new Float32Array(n); this.s0 = new Float32Array(n);
    this.par = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1)); g.setAttribute("aColor", new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uScale: this.uScale },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC;
        void main(){ vA=aAlpha; vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(aSize*uScale/-mv.z,400.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main(){ vec2 c=gl_PointCoord-.5; float d=length(c)*2.; float a=smoothstep(1.,.25,d)*vA; if(a<.01) discard; gl_FragColor=vec4(vC*(1.-d*.25),a); }`,
    }));
    this.points.frustumCulled = false;
  }
  emit(s: Spec) {
    const i = this.head; this.head = (this.head + 1) % this.n;
    this.pos.set([s.x, s.y, s.z], i * 3); this.vel.set([s.vx, s.vy, s.vz], i * 3); this.col.set(s.color, i * 3);
    this.s0[i] = s.size; this.grow[i] = s.grow; this.life[i] = s.life; this.a0[i] = s.alpha; this.age[i] = 0;
    this.par.set([s.gravity ?? 0, s.drag ?? 0, s.wind ?? 0, s.buoy ?? 0], i * 4);
  }
  update(dt: number, wind: THREE.Vector2) {
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) { this.alpha[i] = 0; continue; }
      this.age[i] += dt;
      const k = i * 3, p = i * 4, f = this.age[i] / this.life[i], dr = Math.exp(-this.par[p + 1] * dt);
      this.vel[k] = this.vel[k] * dr + (wind.x * this.par[p + 2] - this.vel[k] * dr) * 0.15 * dt;
      this.vel[k + 2] = this.vel[k + 2] * dr + (wind.y * this.par[p + 2] - this.vel[k + 2] * dr) * 0.15 * dt;
      this.vel[k + 1] = this.vel[k + 1] * dr - this.par[p] * dt + this.par[p + 3] * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] = this.s0[i] + this.grow[i] * this.age[i];
      this.alpha[i] = this.a0[i] * Math.min(1, f * 8) * (1 - f) ** 1.2;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = a.aColor.needsUpdate = true;
  }
  clear() { this.age.fill(1e9); this.alpha.fill(0); this.points.geometry.attributes.aAlpha.needsUpdate = true; }
}

export interface EffectsStart {
  x: number; y: number; z: number; // metres: burst point (y = height above sea level)
  arrival: [number, number][]; // [ground radius m, seconds] shock front samples
  tntKg: number; fireballM: number; visual: number; windMs: [number, number]; sea: boolean;
  ringRadiusM: number[]; // overpressure ring radii, largest ring last
}

/** Shock ring + condensation halo, glass glints, fires with smoke columns, water splash, landing dust. All driven by the blast's own arrival times. */
export class Effects {
  group = new THREE.Group();
  private smoke = new Particles(2600, false);
  private glow = new Particles(1200, true);
  private ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  private halo = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  private wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  private wind = new THREE.Vector2();
  private t = -1; private s: EffectsStart | null = null;
  private glints: { x: number; z: number; at: number; done: boolean }[] = [];
  private fires: { x: number; z: number; at: number; end: number }[] = [];
  private splashed = false; private haloOn = false;

  constructor(private terrain: Terrain) {
    this.group.add(this.smoke.points, this.glow.points, this.ring, this.halo, this.wave);
    this.ring.visible = this.halo.visible = this.wave.visible = false;
  }
  setViewport(h: number, fovDeg: number) { const k = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); this.smoke.uScale.value = this.glow.uScale.value = k; }
  clear() { this.t = -1; this.s = null; this.smoke.clear(); this.glow.clear(); this.ring.visible = this.halo.visible = this.wave.visible = false; this.glints = []; this.fires = []; }

  private radiusAt(t: number) {
    const a = this.s!.arrival;
    if (t >= a[a.length - 1][1]) return a[a.length - 1][0];
    for (let i = 1; i < a.length; i++) if (t <= a[i][1]) { const f = (t - a[i - 1][1]) / (a[i][1] - a[i - 1][1] || 1); return a[i - 1][0] + f * (a[i][0] - a[i - 1][0]); }
    return 0;
  }
  private arrivalAt(r: number) {
    const a = this.s!.arrival;
    for (let i = 1; i < a.length; i++) if (r <= a[i][0]) { const f = (r - a[i - 1][0]) / (a[i][0] - a[i - 1][0] || 1); return a[i - 1][1] + f * (a[i][1] - a[i - 1][1]); }
    return a[a.length - 1][1];
  }
  private pickCells(count: number, maxR: number, urbanOnly: boolean) {
    const s = this.s!, out: { x: number; z: number }[] = [];
    for (let k = 0; k < count * 40 && out.length < count; k++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * maxR, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      if (!this.terrain.isLand(x, z)) continue;
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
      if (ci < 0 || cj < 0 || ci >= COLS || cj >= ROWS) continue;
      if (urbanOnly && !this.terrain.urban[cj * COLS + ci]) continue;
      out.push({ x, z });
    }
    return out;
  }
  private at(x: number, z: number, dy = 0) { return new THREE.Vector3(x * WU, (this.terrain.heightAt(x, z) + dy) * WU * view.ve, z * WU); }

  start(s: EffectsStart) {
    this.s = s; this.t = 0; this.splashed = false; this.haloOn = s.tntKg > 400 && s.y < s.fireballM * 3;
    this.wind.set(s.windMs[0] * WU * TIMELAPSE, s.windMs[1] * WU * TIMELAPSE);
    const o = this.at(s.x, s.z, s.y);
    this.ring.position.copy(o); this.halo.position.copy(o); this.wave.position.set(s.x * WU, 0.35 * WU * view.ve, s.z * WU);
    this.ring.visible = true; this.halo.visible = this.haloOn; this.wave.visible = s.sea;
    const rOuter = s.ringRadiusM[s.ringRadiusM.length - 1] || 100, r1 = s.ringRadiusM[Math.max(0, s.ringRadiusM.length - 2)] || rOuter;
    // glass glints: sparkle over towns as the front passes, out to the weak rings
    this.glints = this.pickCells(Math.min(420, 60 + Math.round(Math.cbrt(s.tntKg) * 12)), r1, true).map((c) => ({ ...c, at: this.arrivalAt(Math.hypot(c.x - s.x, c.z - s.z)), done: false }));
    // fires inside the strong rings; smoke columns last about a minute
    const nf = Math.max(1, Math.min(14, Math.round(Math.cbrt(s.tntKg) / 2.5)));
    const fireR = s.ringRadiusM[Math.min(1, s.ringRadiusM.length - 1)] * 1.1 || rOuter * 0.4;
    this.fires = this.pickCells(nf, fireR, false).map((c) => { const at = this.arrivalAt(Math.hypot(c.x - s.x, c.z - s.z)) + 0.5; return { ...c, at, end: at + 25 + Math.random() * 25 }; });
  }

  /** A landing puff of dust (or spray over water), called by the debris pool. */
  puff(x: number, y: number, z: number, water: boolean) {
    const p = new THREE.Vector3(x * WU, y * WU * view.ve, z * WU), sz = (water ? 1.0 : 1.4) * CELL * WU;
    const col: [number, number, number] = water ? [0.9, 0.95, 1] : [0.55, 0.47, 0.35];
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0.6 * WU, vz: 0, size: sz * 0.5, grow: sz * 0.7, life: 1.8, alpha: 0.5, color: col, drag: 1.5, wind: 0.3, buoy: 0.2 * WU });
  }

  update(dt: number) {
    if (this.t < 0 || !this.s) return;
    const s = this.s; this.t += dt; const t = this.t, tEnd = s.arrival[s.arrival.length - 1][1];
    // shock front ring on the ground, brightest at the front and fading as it weakens
    const r = this.radiusAt(t) * WU, rel = this.radiusAt(t) / (s.arrival[s.arrival.length - 1][0] || 1);
    this.ring.scale.set(Math.max(r, 0.01), 1, Math.max(r, 0.01));
    (this.ring.material as THREE.MeshBasicMaterial).opacity = t > tEnd ? 0 : 0.55 * (1 - rel) ** 0.8;
    // Prandtl-Glauert style condensation halo around a large fireball, brief
    if (this.haloOn) {
      const f = s.fireballM * WU * Math.sqrt(s.visual);
      this.halo.scale.setScalar(f * (1.6 + 2.2 * t)); (this.halo.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.35 * (1 - t / 1.6));
      if (t > 1.6) this.halo.visible = false;
    }
    // glints flash when the front reaches them
    for (const g of this.glints) if (!g.done && t >= g.at) {
      g.done = true;
      const p = this.at(g.x, g.z, 6 + Math.random() * 10);
      for (let k = 0; k < 3; k++) this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 4 * WU, vy: Math.random() * 6 * WU, vz: (Math.random() - 0.5) * 4 * WU, size: 0.22 * WU * 30, grow: 0, life: 0.5 + Math.random() * 0.9, alpha: 1, color: [0.75, 0.9, 1], gravity: 9.81 * WU * 0.6 });
    }
    // fires: ember glow and a dark rising smoke column that leans with the wind
    for (const f of this.fires) if (t >= f.at && t < f.end) {
      const p = this.at(f.x, f.z, 1), n = Math.max(1, Math.round(dt * 18));
      for (let k = 0; k < n; k++) {
        const j = () => (Math.random() - 0.5);
        this.smoke.emit({ x: p.x + j() * 3 * WU, y: p.y, z: p.z + j() * 3 * WU, vx: j() * WU, vy: (6 + Math.random() * 6) * WU, vz: j() * WU, size: 2.2 * WU * 3, grow: 3.5 * WU * 3, life: 9 + Math.random() * 5, alpha: 0.55, color: [0.12, 0.11, 0.11], drag: 0.25, wind: 1, buoy: 1.5 * WU });
      }
      if (Math.random() < dt * 14) this.glow.emit({ x: p.x + j2() * 2 * WU, y: p.y + 0.5 * WU, z: p.z + j2() * 2 * WU, vx: 0, vy: 4 * WU, vz: 0, size: 3 * WU * 3, grow: 0, life: 1.2, alpha: 0.9, color: [1, 0.45, 0.1], drag: 1, wind: 0.5 });
    }
    // water: splash column and a ring wave when the target is sea
    if (s.sea) {
      if (!this.splashed) {
        this.splashed = true;
        const p = new THREE.Vector3(s.x * WU, 0.4 * WU * view.ve, s.z * WU), h = Math.max(20, s.fireballM * 2.4), n = Math.min(260, 80 + Math.round(Math.cbrt(s.tntKg) * 8));
        for (let k = 0; k < n; k++) {
          const a = Math.random() * 6.283, sp = Math.random() * h * 0.5, vy = Math.sqrt(2 * 9.81 * h) * (0.4 + Math.random() * 0.7);
          this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * sp * WU * 0.4, vy: vy * WU, vz: Math.sin(a) * sp * WU * 0.4, size: (3 + Math.random() * 4) * WU * 3, grow: 1.2 * WU * 3, life: 5 + Math.random() * 3, alpha: 0.75, color: [0.92, 0.97, 1], gravity: 9.81 * WU, drag: 0.1, wind: 0.2 });
        }
      }
      const rr = Math.min(t * 40, s.fireballM * 6 + 60) * WU; this.wave.scale.set(Math.max(rr, 0.01), 1, Math.max(rr, 0.01));
      (this.wave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.5 * (1 - t / 7));
    }
    this.smoke.update(dt, this.wind); this.glow.update(dt, this.wind);
  }
}
const j2 = () => Math.random() - 0.5;

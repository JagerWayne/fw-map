import * as THREE from "three";
import { CELL, COLS, ROWS, view, WU, type Terrain } from "../terrain.ts";

const DRIFT = 4; // clouds move 4x the wind speed so the drift is visible
const SUN = new THREE.Vector2(300 / 500, -200 / 500); // shadow shift per metre of altitude, from the sun direction in main.ts

interface Puff { dx: number; dz: number; dy: number; r: number; vx: number; vy: number; vz: number; fade: number; kill: number; hit: number[] }
interface Cloud { x: number; z: number; alt: number; puffs: Puff[]; extent: number }
/** A blast the clouds react to: shock front samples [ground radius m, s], and overpressure (Pa) at a 3-D distance. */
export interface CloudBlast { x: number; y: number; z: number; arrival: [number, number][]; psAt: (d: number) => number }
const C0 = 340, P0 = 101325;

const VERT = `
attribute float seed; attribute float fade; varying vec3 vC; varying vec3 vW; varying float vR; varying float vSeed; varying float vF;
void main() { // camera-facing quad around each puff; the fragment shader marches the volume inside it
  vec4 c = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
  float r = length(instanceMatrix[0].xyz);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = c.xyz + (right * position.x + up * position.y) * r;
  vC = c.xyz; vW = w; vR = r; vSeed = seed; vF = fade;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;
const FRAG = `
uniform vec3 uSun; varying vec3 vC; varying vec3 vW; varying float vR; varying float vSeed; varying float vF;
float h(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float dens(vec3 q) { // q in the puff's unit sphere, flattened a little
  float d = 1. - length(q * vec3(1., 1.4, 1.));
  if (d <= 0.) return 0.;
  float n = noise(q * 3. + vSeed) * .55 + noise(q * 7. + vSeed * 1.7) * .3 + noise(q * 15.) * .15;
  return clamp((d * 1.3 + n - .55) * 2.5, 0., 1.);
}
void main() {
  if (vF < .02) discard;
  vec3 rd = normalize(vW - cameraPosition), oc = cameraPosition - vC;
  float R = vR * (.35 + .6 * vF), b = dot(oc, rd), disc = b * b - (dot(oc, oc) - R * R);
  if (disc <= 0.) discard;
  float sq = sqrt(disc), t0 = max(-b - sq, 0.), t1 = -b + sq;
  if (t1 <= 0.) discard;
  const int N = 10; float dt = (t1 - t0) / float(N), T = 1.; vec3 col = vec3(0.);
  for (int i = 0; i < N; i++) {
    vec3 q = (cameraPosition + rd * (t0 + dt * (float(i) + .5)) - vC) / R;
    float d = dens(q);
    if (d > 0.) {
      float lit = clamp(1. - dens(q + uSun * .35) * .8, 0., 1.);
      float a = 1. - exp(-d * dt / R * 4.);
      col += T * a * mix(vec3(.58, .66, .8), vec3(1.), lit); T *= 1. - a;
    }
  }
  if (T > .99) discard;
  gl_FragColor = vec4(col, 1. - T) * vF; // premultiplied, faded while dissipating
}`;

/** Volumetric clouds at 600-1100 m: each puff is a raymarched density volume (noise, self-shadowed toward the sun), with soft shadows on the land and sea; they drift with the wind and wrap. */
export class Clouds {
  group = new THREE.Group();
  private list: Cloud[] = [];
  private puffs: THREE.InstancedMesh;
  private shadows: THREE.InstancedMesh;
  private m4 = new THREE.Matrix4();
  private fadeAttr!: THREE.InstancedBufferAttribute;
  private blasts: { b: CloudBlast; t0: number }[] = [];
  private now = 0;
  private W = COLS * CELL; private H = ROWS * CELL;

  constructor(private terrain: Terrain, count: number) {
    const rnd = mulberry(7);
    let n = 0;
    for (let c = 0; c < count; c++) {
      const k = 4 + Math.floor(rnd() * 6), puffs = [];
      let extent = 0;
      for (let p = 0; p < k; p++) {
        const r = 150 + rnd() * 160, a = rnd() * Math.PI * 2, d = p === 0 ? 0 : 120 + rnd() * 260;
        puffs.push({ dx: Math.cos(a) * d, dz: Math.sin(a) * d * 0.7, dy: rnd() * 80, r, vx: 0, vy: 0, vz: 0, fade: 1, kill: 0, hit: [] });
        extent = Math.max(extent, d + r);
      }
      this.list.push({ x: (rnd() * 1.2 - 0.1) * this.W, z: (rnd() * 1.2 - 0.1) * this.H, alt: 600 + rnd() * 500, puffs, extent });
      n += k;
    }
    const geo = new THREE.PlaneGeometry(2.4, 2.4);
    this.fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1); this.fadeAttr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("fade", this.fadeAttr);
    geo.setAttribute("seed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, () => rnd() * 50), 1));
    this.puffs = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uSun: { value: new THREE.Vector3(-0.6, 0.8, 0.4).normalize() } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }), n);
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

  /** A blast passing through the cloud layer: each puff is shoved by the post-shock wind and fades in proportion to the overpressure that hits it. */
  disturb(b: CloudBlast) { this.blasts.push({ b, t0: this.now }); }
  private frontR(b: CloudBlast, age: number) {
    const a = b.arrival;
    if (age >= a[a.length - 1][1]) return a[a.length - 1][0];
    for (let i = 1; i < a.length; i++) if (age <= a[i][1]) { const f = (age - a[i - 1][1]) / (a[i][1] - a[i - 1][1] || 1); return a[i - 1][0] + f * (a[i][0] - a[i - 1][0]); }
    return 0;
  }
  private react(dt: number) {
    this.now += dt;
    this.blasts = this.blasts.filter((e) => this.now - e.t0 < 40);
    let id = 0;
    for (const c of this.list) for (const f of c.puffs) {
      for (const e of this.blasts) {
        const wx = c.x + f.dx, wz = c.z + f.dz, wy = c.alt + f.dy, dx = wx - e.b.x, dz = wz - e.b.z, dy = wy - e.b.y, d = Math.max(1, Math.hypot(dx, dy, dz));
        if (f.hit.includes(e.t0) || this.frontR(e.b, this.now - e.t0) < Math.hypot(dx, dz)) continue;
        f.hit.push(e.t0); // the front just reached this puff
        const ps = e.b.psAt(d), q = (5 * ps) / (7 * P0), u = (q * C0) / Math.sqrt(1 + 6 * q) * 0.8; // wind behind the shock, m/s
        f.vx += (dx / d) * u; f.vy += (dy / d) * u * 0.7; f.vz += (dz / d) * u;
        f.kill = Math.max(f.kill, ps / 12000); // >12 kPa vaporises it, weaker shocks only thin it
      }
      const drag = Math.exp(-0.45 * dt);
      f.vx *= drag; f.vy *= drag; f.vz *= drag; f.dx += f.vx * dt; f.dz += f.vz * dt; f.dy += f.vy * dt;
      f.fade = Math.min(1, Math.max(0, f.fade - Math.min(1, f.kill) * 0.9 * dt + (f.kill < 0.05 ? dt / 50 : 0))); // dissipates, then slowly re-forms
      f.kill *= Math.exp(-dt / 5);
      this.fadeAttr.setX(id++, f.fade);
    }
    this.fadeAttr.needsUpdate = true;
  }

  update(dt: number, windMs: [number, number]) {
    this.react(dt);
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

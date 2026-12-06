import * as THREE from "three";

export const MIN_EL = Math.PI / 2 - 1.45, MAX_EL = Math.PI / 2 - 0.02; // camera elevation limits (same as the old OrbitControls polar clamp)

/** Rotate / tilt an offset (camera minus target) about the target; elevation is clamped. Mutates and returns `off`. */
export function orbitOffset(off: THREE.Vector3, dYaw: number, dEl: number): THREE.Vector3 {
  const len = off.length(), yaw = Math.atan2(off.x, off.z) + dYaw;
  const el = Math.min(MAX_EL, Math.max(MIN_EL, Math.asin(off.y / len) + dEl));
  return off.set(Math.sin(yaw) * Math.cos(el) * len, Math.sin(el) * len, Math.cos(yaw) * Math.cos(el) * len);
}
export const clampDist = (len: number, min: number, max: number) => Math.min(max, Math.max(min, len));
export const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

type Pt = { x: number; y: number };
type Mode = "none" | "pan" | "orbit" | "pinch";

/**
 * Map camera, written from scratch for touch and mouse. It keeps no pose of its own: every gesture reads the camera and target,
 * edits them and writes them back, so code that moves the camera directly (follow cam, flight) can never fight it.
 * One finger drags the ground (with inertia); two fingers pinch-zoom and twist about the point between them.
 * Mouse: left-drag orbits, right/Shift-drag pans, wheel zooms to the cursor. `flyTo` eases the camera and is cancelled by any input.
 */
export class MapCamera extends EventTarget {
  target = new THREE.Vector3();
  enabled = true; minDistance = 3; maxDistance = 1800;
  private pointers = new Map<number, Pt>();
  private mode: Mode = "none";
  private pinch = { dist: 1, angle: 0, mid: { x: 0, y: 0 } };
  private vel = new THREE.Vector3(); private lastT = 0;
  private fly: { t0: number; ms: number; t: THREE.Vector3; to: THREE.Vector3; fo: THREE.Vector3; ft: THREE.Vector3 } | null = null;
  private last = 0;
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private camera: THREE.PerspectiveCamera; private el: HTMLElement;
  constructor(camera: THREE.PerspectiveCamera, el: HTMLElement) {
    super();
    this.camera = camera; this.el = el;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(t, (e) => this.up(e as PointerEvent));
    el.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("blur", () => this.reset()); document.addEventListener("visibilitychange", () => { if (document.hidden) this.reset(); });
  }

  /** Drop every gesture and animation (focus lost, pointercancel). */
  reset() { this.pointers.clear(); this.mode = "none"; this.vel.set(0, 0, 0); this.fly = null; }
  get moving() { return this.mode !== "none" || !!this.fly || this.vel.lengthSq() > 0; }

  /** Ease to a new target and camera offset (camera = target + offset). Any touch or wheel cancels it, so it can never pull the camera back. */
  flyTo(target: THREE.Vector3, offset: THREE.Vector3, ms = 600) {
    this.vel.set(0, 0, 0);
    this.fly = { t0: performance.now(), ms, t: target.clone(), to: offset.clone(), ft: this.target.clone(), fo: this.camera.position.clone().sub(this.target) };
  }

  /** Call once per frame: runs the fly-to and the release inertia, then points the camera at the target. */
  update() {
    const now = performance.now(), dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
    if (this.fly) {
      const f = this.fly, k = ease((now - f.t0) / f.ms);
      this.target.lerpVectors(f.ft, f.t, k);
      this.camera.position.copy(this.target).add(new THREE.Vector3().lerpVectors(f.fo, f.to, k));
      if (now - f.t0 >= f.ms) this.fly = null;
    } else if (this.mode === "none" && this.vel.lengthSq() > 0) {
      const d = this.vel.clone().multiplyScalar(dt);
      this.camera.position.add(d); this.target.add(d);
      this.vel.multiplyScalar(Math.exp(-5 * dt));
      if (this.vel.length() < this.camera.position.distanceTo(this.target) * 0.02) this.vel.set(0, 0, 0);
    }
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Ground point (on the plane through the target) under a client position. */
  private groundAt(p: Pt): THREE.Vector3 | null {
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((p.x - r.left) / r.width) * 2 - 1, -((p.y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.plane.constant = -this.target.y;
    return this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
  }
  private shift(d: THREE.Vector3) {
    const max = this.camera.position.distanceTo(this.target) * 3; // near the horizon a pixel is miles: never jump
    if (d.length() > max) d.setLength(max);
    d.y = 0; this.camera.position.add(d); this.target.add(d); this.camera.updateMatrixWorld();
  }
  /** Keep the ground point that was under `from` under `to` (after the camera changed). */
  private pin(g: THREE.Vector3 | null, to: Pt) {
    const g2 = g && this.groundAt(to);
    if (g && g2) this.shift(g.sub(g2));
  }
  private begin() { this.fly = null; this.vel.set(0, 0, 0); this.dispatchEvent(new Event("start")); }

  private down(e: PointerEvent) {
    if (!this.enabled) return;
    if (!this.pointers.size) this.begin();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (this.pointers.size === 1) { this.mode = e.pointerType === "mouse" && e.button === 0 && !e.shiftKey ? "orbit" : "pan"; this.lastT = e.timeStamp; }
    else if (this.pointers.size === 2) { this.mode = "pinch"; this.pinch = this.measure(); }
  }
  private measure() {
    const [a, b] = [...this.pointers.values()];
    return { dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), angle: Math.atan2(b.y - a.y, b.x - a.x), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  private move(e: PointerEvent) {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.enabled) return;
    const cur = { x: e.clientX, y: e.clientY };
    this.pointers.set(e.pointerId, cur);
    if (this.mode === "pan" && this.pointers.size === 1) {
      const a = this.groundAt(prev), b = this.groundAt(cur);
      if (!a || !b) return;
      const d = a.sub(b), dt = Math.max(0.001, (e.timeStamp - this.lastT) / 1000); this.lastT = e.timeStamp;
      this.shift(d); this.vel.lerp(d.clone().divideScalar(dt), 0.4); // smoothed release speed
    } else if (this.mode === "orbit") {
      const off = this.camera.position.clone().sub(this.target);
      orbitOffset(off, -(cur.x - prev.x) * 0.005, (cur.y - prev.y) * 0.005);
      this.camera.position.copy(this.target).add(off); this.camera.lookAt(this.target); this.camera.updateMatrixWorld();
    } else if (this.mode === "pinch" && this.pointers.size === 2) {
      const m = this.measure(), g = this.groundAt(this.pinch.mid);
      const off = this.camera.position.clone().sub(this.target);
      orbitOffset(off, m.angle - this.pinch.angle, 0); // twist turns the bearing
      off.setLength(clampDist(off.length() * (this.pinch.dist / m.dist), this.minDistance, this.maxDistance)); // spread zooms in
      this.camera.position.copy(this.target).add(off); this.camera.lookAt(this.target); this.camera.updateMatrixWorld();
      this.pin(g, m.mid); // the point between the fingers stays between the fingers
      this.pinch = m;
    }
  }
  private up(e: PointerEvent) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 1) { // one finger of a pinch lifted: carry on as a pan from where it is, without a jump or a fling
      this.mode = "pan"; this.vel.set(0, 0, 0); this.lastT = e.timeStamp;
    } else if (!this.pointers.size) {
      const fling = this.mode === "pan" && e.type === "pointerup" && e.timeStamp - this.lastT < 80;
      this.mode = "none"; if (!fling) this.vel.set(0, 0, 0);
    }
  }
  private wheel(e: WheelEvent) {
    if (!this.enabled) return;
    e.preventDefault(); this.begin();
    const p = { x: e.clientX, y: e.clientY }, g = this.groundAt(p), off = this.camera.position.clone().sub(this.target);
    off.setLength(clampDist(off.length() * Math.exp(e.deltaY * 0.0012), this.minDistance, this.maxDistance));
    this.camera.position.copy(this.target).add(off); this.camera.lookAt(this.target); this.camera.updateMatrixWorld();
    this.pin(g, p);
  }
}

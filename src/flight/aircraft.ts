import * as THREE from "three";
import type { FlightInput } from "../input.ts";

const G = 9.81;
export const STALL_MS = 62, VMAX_MS = 330, VIDLE_MS = 75;
const FWD = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);

/**
 * Arcade-realistic fighter: metres, m/s, +X east, +Y up, +Z south. Local forward is -Z, so an identity
 * quaternion is level flight due north. Velocity always follows the nose; banking turns the aircraft.
 */
export class Aircraft {
  pos = new THREE.Vector3();
  q = new THREE.Quaternion();
  speed = 150;
  throttle = 0.55;
  stalled = false;
  readonly model = new THREE.Group();
  private flame: THREE.Mesh;
  private dq = new THREE.Quaternion();

  constructor() {
    const grey = new THREE.MeshLambertMaterial({ color: 0x8c96a0 }), dark = new THREE.MeshLambertMaterial({ color: 0x424a52 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 12, 10).rotateX(Math.PI / 2), grey);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4, 10).rotateX(-Math.PI / 2).translate(0, 0, -8), grey);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(12, 0.2, 3.2), grey); wing.position.set(0, 0, 0.8);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(5, 0.15, 1.6), grey); tail.position.set(0, 0.1, 5.3);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.6, 2), dark); fin.position.set(0, 1.5, 5);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), new THREE.MeshLambertMaterial({ color: 0x1a2a3a })); canopy.scale.set(1, 0.8, 2); canopy.position.set(0, 0.9, -2);
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 5, 8).rotateX(Math.PI / 2).translate(0, 0, 8.5),
      new THREE.MeshBasicMaterial({ color: 0xff9a30, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.model.add(body, nose, wing, tail, fin, canopy, this.flame);
  }

  reset(pos: THREE.Vector3, headingDeg: number, speed = 150) {
    this.pos.copy(pos);
    this.q.setFromAxisAngle(AY, -(headingDeg * Math.PI) / 180); // heading 0 = north (-Z); clockwise from above
    this.speed = speed; this.throttle = 0.55; this.stalled = false;
  }

  get forward() { return FWD.clone().applyQuaternion(this.q); }
  get up() { return UP.clone().applyQuaternion(this.q); }
  get right() { return RIGHT.clone().applyQuaternion(this.q); }
  get headingDeg() { const f = this.forward; return (((Math.atan2(f.x, -f.z) * 180) / Math.PI) + 360) % 360; }
  get pitchDeg() { return (Math.asin(THREE.MathUtils.clamp(this.forward.y, -1, 1)) * 180) / Math.PI; }
  get rollDeg() { const r = this.right, u = this.up; return (Math.atan2(-r.y, u.y) * 180) / Math.PI; } // + = right wing down

  update(dt: number, inp: FlightInput) {
    this.throttle = THREE.MathUtils.clamp(this.throttle + inp.throttleRate * 0.4 * dt, 0, 1);
    this.stalled = this.speed < STALL_MS;
    const auth = this.stalled ? 0.25 : THREE.MathUtils.clamp(this.speed / 110, 0.45, 1.15);

    // local-frame rotations: pitch up = +X, roll right = -Z, yaw right = -Y (see header note)
    const pitch = inp.pitch * 0.95 * auth - (this.stalled ? 0.6 : 0);
    const roll = inp.roll * 2.3 * auth, yaw = inp.yaw * 0.4 * auth;
    this.dq.setFromAxisAngle(AX, pitch * dt); this.q.multiply(this.dq);
    this.dq.setFromAxisAngle(AZ, -roll * dt); this.q.multiply(this.dq);
    this.dq.setFromAxisAngle(AY, -yaw * dt); this.q.multiply(this.dq);

    // coordinated turn: bank swings the nose around the world vertical, g*tan(bank)/v
    const bank = THREE.MathUtils.clamp((this.rollDeg * Math.PI) / 180, -1.25, 1.25);
    if (Math.abs(this.up.y) > 0.05 || true) {
      const turn = (G * Math.tan(bank)) / Math.max(this.speed, 70) * 0.85 * (this.up.y >= 0 ? 1 : 0.4);
      this.dq.setFromAxisAngle(AY, -turn * dt); this.q.premultiply(this.dq);
    }
    this.q.normalize();

    // speed: throttle sets a target, climbing bleeds energy and diving adds it
    const target = VIDLE_MS + this.throttle * (VMAX_MS - VIDLE_MS);
    this.speed += (target - this.speed) * 0.35 * dt - G * this.forward.y * 0.9 * dt - (inp.airbrake ? 28 * dt : 0);
    this.speed = THREE.MathUtils.clamp(this.speed, 25, VMAX_MS * 1.25);
    this.pos.addScaledVector(this.forward, this.speed * dt);

    this.flame.scale.set(1, 1, 0.3 + 1.4 * this.throttle);
    (this.flame.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.65 * this.throttle;
  }
}

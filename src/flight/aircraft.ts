import * as THREE from "three";
import type { FlightInput } from "../input.ts";
import { toon } from "../gfx/pixel.ts";

/** Wingtip offsets in model space (metres, before MODEL_SCALE), used for the vapour trails. */
export const WINGTIP = new THREE.Vector3(6.3, 0, 3.4);

/** Swept wing (right side) as a thin extruded plate; mirrored for the left. Local: forward -Z, right +X. */
function wingGeo(mirror: boolean) {
  const s = new THREE.Shape([new THREE.Vector2(0.8, 1.5), new THREE.Vector2(6.4, -2.6), new THREE.Vector2(6.4, -3.8), new THREE.Vector2(0.8, -4.6)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.1, 0);
  if (mirror) g.scale(-1, 1, 1);
  return g;
}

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
    // dark fighter with red accents (pixel-art reference): swept wings, twin canted fins, tinted canopy
    const dark = toon(0x3a4048), mid = toon(0x50575f), red = toon(0xd2392b), glass = toon(0x16222e, { emissive: 0x0a1a2a });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.3, 12), dark);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4.2, 8).rotateX(-Math.PI / 2).rotateZ(Math.PI / 8).translate(0, 0, -8.1), mid);
    const wingR = new THREE.Mesh(wingGeo(false), dark), wingL = new THREE.Mesh(wingGeo(true), toon(0x3a4048, { side: THREE.DoubleSide })); // mirrored geometry flips the winding
    const tipR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 1.6), red); tipR.position.set(6.3, 0, 3.2);
    const tipL = tipR.clone(); tipL.position.x = -6.3;
    const intakeR = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 3), red); intakeR.position.set(1.2, -0.1, -1.5);
    const intakeL = intakeR.clone(); intakeL.position.x = -1.2;
    const stab = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.15, 1.8), mid); stab.position.set(0, 0, 5.4);
    const finR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 2.2), dark); finR.position.set(0.9, 1.5, 4.6); finR.rotation.z = -0.35;
    const finL = finR.clone(); finL.position.x = -0.9; finL.rotation.z = 0.35;
    const capR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 1.4), red); capR.position.set(1.35, 2.75, 4.9); capR.rotation.z = -0.35;
    const capL = capR.clone(); capL.position.x = -1.35; capL.rotation.z = 0.35;
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), glass); canopy.scale.set(1, 0.75, 2.4); canopy.position.set(0, 0.85, -3);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 1, 8).rotateX(Math.PI / 2), mid); nozzle.position.set(0, 0, 6.4);
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.75, 5, 8).rotateX(Math.PI / 2).translate(0, 0, 9.4),
      new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.4, 3, 8).rotateX(Math.PI / 2).translate(0, 0, 8.4),
      new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.flame.add(core);
    this.model.add(body, nose, wingR, wingL, tipR, tipL, intakeR, intakeL, stab, finR, finL, capR, capL, canopy, nozzle, this.flame);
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
